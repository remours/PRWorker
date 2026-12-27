import prisma from '../db';
import {
  AccountLocalCounts,
  LogLevel,
  PR_SOCIAL_ORDER_TTL_SEC,
  PrSocialAccountLimitsItem,
  SOCKET_EVENTS,
  TaskStatus,
} from '@pr-worker/shared';
import { ApiConfigService } from './apiConfigService';
import { PrSocialApiError } from './prSocialClient';
import { SettingsService } from './settingsService';
import { QueueService, VerifiedTaskResult } from './queueService';
import { normalizeIgUsername } from './accountSessionService';
import { broadcastStats, emitSocketEvent } from '../socket';

export class PrSocialOrchestrator {
  private static pullLock = false;
  private static settleLock = false;
  private static lastAutoConfirmCheckAt = 0;
  private static lastPullWarnMsg = '';
  private static lastPullWarnAt = 0;
  private static postConfirmCooldownUntilMs = 0;
  private static accountServiceCooldowns = new Map<string, number>();

  // ─────────────────────────────────────────────
  //  Rolling 1h & 24h Quota Helpers (from extension-ig)
  // ─────────────────────────────────────────────

  public static async getAccountRollingCountsMap(
    usernames?: string[]
  ): Promise<Map<string, AccountLocalCounts>> {
    const now = Date.now();
    const hourAgo = new Date(now - 3600_000);
    const dayAgo = new Date(now - 86400_000);

    const rows = await prisma.accountActionLog.findMany({
      where: {
        createdAt: { gte: dayAgo },
        outcome: { in: ['followed', 'liked', 'already'] },
        ...(usernames && usernames.length > 0 ? { username: { in: usernames } } : {}),
      },
      select: { username: true, action: true, createdAt: true },
    });

    const map = new Map<string, AccountLocalCounts>();
    for (const r of rows) {
      const key = r.username.toLowerCase();
      let entry = map.get(key);
      if (!entry) {
        entry = { followHour: 0, followDay: 0, likeHour: 0, likeDay: 0 };
        map.set(key, entry);
      }
      const inHour = r.createdAt >= hourAgo;
      if (r.action === 'follow') {
        entry.followDay++;
        if (inHour) entry.followHour++;
      } else if (r.action === 'like' || r.action === 'confirm_post') {
        entry.likeDay++;
        if (inHour) entry.likeHour++;
      }
    }
    return map;
  }

  public static parseServerLimits(jsonStr?: string | null): PrSocialAccountLimitsItem | null {
    if (!jsonStr) return null;
    try {
      return JSON.parse(jsonStr) as PrSocialAccountLimitsItem;
    } catch {
      return null;
    }
  }

  private static async checkAccountActionEligibility(
    account: {
      id: string;
      username: string;
      status: string;
      remoteStatus: string;
      checkStatus: string;
      confirmState: string;
      confirmHow: string | null;
      sessionStatus: string;
      cooldownUntil: Date | null;
      serverLimitsJson: string | null;
    },
    action: 'follow' | 'like',
    counts: AccountLocalCounts,
    settings: Awaited<ReturnType<typeof SettingsService.getSettings>>,
    hasConnectedExtension: boolean
  ): Promise<{ eligible: boolean; reason?: string }> {
    const now = new Date();
    if (account.status !== 'ACTIVE' || account.remoteStatus !== 'active') {
      return { eligible: false, reason: 'inactive_or_unlinked' };
    }
    if (account.checkStatus === 'failed') {
      return { eligible: false, reason: 'account_check_failed' };
    }
    if (account.cooldownUntil && account.cooldownUntil > now) {
      return { eligible: false, reason: 'account_cooldown' };
    }

    // Runner availability check
    const mode = settings.executionMode;
    const playwrightOk = account.sessionStatus === 'logged_in';
    const extMatchOk =
      hasConnectedExtension &&
      (!settings.extensionUsername ||
        normalizeIgUsername(settings.extensionUsername) === account.username.toLowerCase());

    if (mode === 'playwright' && !playwrightOk) {
      return { eligible: false, reason: 'playwright_login_required' };
    }
    if (mode === 'extension' && !extMatchOk) {
      return { eligible: false, reason: 'extension_not_matched' };
    }
    if (mode === 'hybrid' && !playwrightOk && !extMatchOk) {
      return { eligible: false, reason: 'no_browser_session' };
    }

    // Instagram confirmation gate per doc.md:
    // - While 'checking' or active 'post' exam ('waiting' + 'post'), account takes no other tasks
    // - 'follow' is strictly blocked until confirmState === 'confirmed'
    if (
      account.confirmState === 'checking' ||
      (account.confirmState === 'waiting' && account.confirmHow === 'post')
    ) {
      return { eligible: false, reason: 'account_confirm_in_progress' };
    }
    if (action === 'follow' && account.confirmState !== 'confirmed') {
      return { eligible: false, reason: 'account_not_confirmed' };
    }

    // Local rolling quota checks
    if (action === 'follow') {
      if (!settings.followEnabled) return { eligible: false, reason: 'follow_disabled' };
      if (settings.followMaxPerHour > 0 && counts.followHour >= settings.followMaxPerHour) {
        return { eligible: false, reason: 'local_follow_hour_cap' };
      }
      if (settings.followMaxPerDay > 0 && counts.followDay >= settings.followMaxPerDay) {
        return { eligible: false, reason: 'local_follow_day_cap' };
      }
    } else {
      if (!settings.likeEnabled) return { eligible: false, reason: 'like_disabled' };
      if (settings.likeMaxPerHour > 0 && counts.likeHour >= settings.likeMaxPerHour) {
        return { eligible: false, reason: 'local_like_hour_cap' };
      }
      if (settings.likeMaxPerDay > 0 && counts.likeDay >= settings.likeMaxPerDay) {
        return { eligible: false, reason: 'local_like_day_cap' };
      }
    }

    // PR.Social server quota snapshot check
    const serverLimits = this.parseServerLimits(account.serverLimitsJson);
    if (serverLimits) {
      if (serverLimits.rest_until && new Date(serverLimits.rest_until) > now) {
        return { eligible: false, reason: 'server_rest_until' };
      }
      const bucket = action === 'follow' ? serverLimits.follow : serverLimits.like;
      if (bucket) {
        if (bucket.wait > 0 || bucket.limit) {
          return { eligible: false, reason: bucket.limit || 'server_wait' };
        }
        if (bucket.hour.cap > 0 && bucket.hour.used >= bucket.hour.cap) {
          return { eligible: false, reason: 'server_hour_cap' };
        }
        if (bucket.day.cap > 0 && bucket.day.used >= bucket.day.cap) {
          return { eligible: false, reason: 'server_day_cap' };
        }
      }
    }

    return { eligible: true };
  }

  // ─────────────────────────────────────────────
  //  Services Sync (GET /services)
  // ─────────────────────────────────────────────

  public static async syncServices() {
    const client = await ApiConfigService.getClient();
    const items = await client.getServices();
    const results = [];

    for (const item of items) {
      const slug = `${item.platform}-${item.action}-${item.service_id}`;
      const isSupportedIg = item.platform === 'instagram' && ['like', 'follow'].includes(item.action);

      const existing = await prisma.service.findFirst({
        where: {
          OR: [{ remoteServiceId: item.service_id }, { slug }, { name: item.name }],
        },
      });

      const saved = existing
        ? await prisma.service.update({
            where: { id: existing.id },
            data: {
              remoteServiceId: item.service_id,
              name: item.name,
              slug,
              platform: item.platform,
              action: item.action,
              reward: item.reward,
              available: item.available,
              delaySeconds: item.delay,
              description: `${item.platform.toUpperCase()} ${item.action} • $${item.reward.toFixed(4)} • ${item.available} open`,
              metadata: JSON.stringify(item),
            },
          })
        : await prisma.service.create({
            data: {
              remoteServiceId: item.service_id,
              name: item.name,
              slug,
              platform: item.platform,
              action: item.action,
              reward: item.reward,
              available: item.available,
              delaySeconds: item.delay,
              description: `${item.platform.toUpperCase()} ${item.action} • $${item.reward.toFixed(4)} • ${item.available} open`,
              enabled: isSupportedIg,
              metadata: JSON.stringify(item),
            },
          });

      results.push(saved);
    }

    // Remove stale/mock services that no longer exist in live PR.Social /services
    if (!client.mockMode && items.length > 0) {
      const liveIds = items.map((i) => i.service_id);
      const stale = await prisma.service.findMany({
        where: {
          OR: [
            { remoteServiceId: null },
            { remoteServiceId: { notIn: liveIds } },
          ],
        },
        select: { id: true },
      });
      if (stale.length > 0) {
        const staleIds = stale.map((s) => s.id);
        await prisma.task.updateMany({
          where: { serviceId: { in: staleIds } },
          data: { serviceId: null },
        });
        await prisma.service.deleteMany({
          where: { id: { in: staleIds } },
        });
      }
    }

    await prisma.activityLog.create({
      data: {
        level: LogLevel.INFO,
        source: 'api',
        message: `Sinkronisasi ${results.length} layanan resmi PR.Social selesai`,
      },
    });

    await broadcastStats();
    return results;
  }

  // ─────────────────────────────────────────────
  //  Accounts Link, Unlink & Sync (/accounts/*)
  // ─────────────────────────────────────────────

  public static async linkAccounts(
    platform: string,
    rawUsernames: string[],
    syncToPrSocial = true,
    country?: string
  ) {
    const cleanList = Array.from(
      new Set(rawUsernames.map(normalizeIgUsername).filter(Boolean))
    );

    if (cleanList.length === 0) {
      throw new Error('Tidak ada username valid untuk ditautkan.');
    }

    const client = await ApiConfigService.getClient();
    let remoteResult = null;

    if (syncToPrSocial && (client.hasToken() || client.mockMode)) {
      const payloadList =
        country && /^[a-zA-Z]{2}$/.test(country.trim())
          ? cleanList.map((u) => ({ username: u, country: country.trim().toUpperCase() }))
          : cleanList;
      remoteResult = await client.addAccounts(platform, payloadList);
    }

    const addedOrActive = new Set([
      ...(remoteResult?.added ?? []),
      ...(remoteResult?.reactivated ?? []),
      ...(remoteResult?.already_yours ?? []),
    ].map(normalizeIgUsername));

    for (const username of cleanList) {
      const isTaken = remoteResult?.taken?.map(normalizeIgUsername).includes(username);
      const isInvalid = remoteResult?.invalid?.map(normalizeIgUsername).includes(username);
      if (isTaken || isInvalid) continue;

      const linkedOnRemote = addedOrActive.size === 0 ? !syncToPrSocial : addedOrActive.has(username);

      await prisma.account.upsert({
        where: { username },
        create: {
          username,
          platform,
          status: 'ACTIVE',
          remoteStatus: linkedOnRemote ? 'active' : 'unlinked',
          verified: linkedOnRemote,
          checkStatus: remoteResult?.check_queued ? 'pending' : 'none',
          confirmState: remoteResult?.confirm ? 'waiting' : 'none',
        },
        update: {
          platform,
          status: 'ACTIVE',
          ...(linkedOnRemote ? { remoteStatus: 'active', verified: true } : {}),
        },
      });
    }

    if (client.hasToken() || client.mockMode) {
      await this.syncAccountsFromPrSocial().catch(() => {});
    }

    await prisma.activityLog.create({
      data: {
        level: LogLevel.INFO,
        source: 'api',
        message: `Link akun (${platform}): diproses ${cleanList.length}, ditambahkan=${remoteResult?.added_count ?? 0}, diaktifkan ulang=${remoteResult?.reactivated_count ?? 0}, sudah ada=${remoteResult?.already_yours_count ?? 0}, taken=${remoteResult?.taken?.length ?? 0}${remoteResult?.taken?.length ? ` (${remoteResult.taken.join(', ')})` : ''}, invalid=${remoteResult?.invalid?.length ?? 0}, limit=${remoteResult?.limit_reached?.length ?? 0}`,
      },
    });

    emitSocketEvent(SOCKET_EVENTS.ACCOUNTS_UPDATE, { synced: true });
    await broadcastStats();
    return { cleanList, remoteResult };
  }

  public static async unlinkAccounts(platform: string, rawUsernames: string[]) {
    const cleanList = Array.from(new Set(rawUsernames.map(normalizeIgUsername).filter(Boolean)));
    const client = await ApiConfigService.getClient();
    let remoteResult = null;

    if (client.hasToken() || client.mockMode) {
      remoteResult = await client.unlinkAccounts(platform, cleanList);
    }

    await prisma.account.updateMany({
      where: { username: { in: cleanList } },
      data: {
        remoteStatus: 'unlinked',
        status: 'INACTIVE',
      },
    });

    await prisma.activityLog.create({
      data: {
        level: LogLevel.INFO,
        source: 'api',
        message: `Unlink akun (${platform}): ${cleanList.join(', ')}`,
      },
    });

    emitSocketEvent(SOCKET_EVENTS.ACCOUNTS_UPDATE, { synced: true });
    await broadcastStats();
    return remoteResult;
  }

  public static async syncAccountsFromPrSocial() {
    const client = await ApiConfigService.getClient();
    if (!client.hasToken() && !client.mockMode) {
      return [];
    }

    // Paginate GET /accounts (500 per page)
    const allRemote: NonNullable<Awaited<ReturnType<typeof client.listAccounts>>['accounts']> = [];
    let page = 1;
    while (true) {
      const res = await client.listAccounts({ page, limit: 500 });
      const items = res.accounts ?? [];
      allRemote.push(...items);
      if (items.length < 500 || allRemote.length >= (res.total ?? items.length)) break;
      page++;
    }

    for (const item of allRemote) {
      const clean = normalizeIgUsername(item.username);
      const localStatus =
        item.status === 'banned'
          ? 'BANNED'
          : item.status === 'active'
          ? 'ACTIVE'
          : 'INACTIVE';

      await prisma.account.upsert({
        where: { username: clean },
        create: {
          username: clean,
          platform: item.platform || 'instagram',
          status: localStatus,
          verified: item.check_status === 'passed',
          remoteId: item.id ?? null,
          remoteStatus: item.status,
          checkStatus: item.check_status || 'none',
          checkReason: item.check_reason || null,
          followers: item.followers ?? null,
          posts: item.posts ?? null,
          tasksCompleted: item.tasks_completed ?? 0,
          lastTaskAt: item.last_task_at ? new Date(item.last_task_at) : null,
        },
        update: {
          platform: item.platform || 'instagram',
          status: localStatus,
          verified: item.check_status === 'passed',
          remoteId: item.id ?? null,
          remoteStatus: item.status,
          checkStatus: item.check_status || 'none',
          checkReason: item.check_reason || null,
          followers: item.followers ?? null,
          posts: item.posts ?? null,
          tasksCompleted: item.tasks_completed ?? undefined,
        },
      });
    }

    // Fetch confirmation state & limits for active Instagram accounts
    const igActive = allRemote.filter((a) => a.platform === 'instagram' && a.status === 'active');
    if (igActive.length > 0) {
      try {
        const confirmRes = await client.getAccountConfirm();
        for (const c of confirmRes.accounts ?? []) {
          const clean = normalizeIgUsername(c.username);
          await prisma.account
            .update({
              where: { username: clean },
              data: {
                confirmState: c.state || 'none',
                confirmHow: c.how || null,
                confirmPostUrl: c.post_url || null,
                confirmUntil: c.until ? new Date(c.until) : null,
              },
            })
            .catch(() => {});
        }
      } catch {}

      try {
        const limitsRes = await client.getAccountLimits();
        for (const lim of limitsRes.accounts ?? []) {
          const clean = normalizeIgUsername(lim.username);
          await prisma.account
            .update({
              where: { username: clean },
              data: {
                serverLimitsJson: JSON.stringify(lim),
                ...(lim.rest_until
                  ? {
                      cooldownUntil: new Date(lim.rest_until),
                      cooldownReason: 'PR.Social rest_until pause',
                    }
                  : {}),
              },
            })
            .catch(() => {});
        }
      } catch {}
    }

    emitSocketEvent(SOCKET_EVENTS.ACCOUNTS_UPDATE, { synced: true, total: allRemote.length });
    await broadcastStats();
    return allRemote;
  }

  public static async enqueueConfirmPostIfReady(
    accountId?: string,
    requestPost = true,
    forcePost = false
  ): Promise<{ queued: number; confirmUnavailable?: boolean; cooldownRemainingSec?: number }> {
    const client = await ApiConfigService.getClient();
    const accounts = await prisma.account.findMany({
      where: {
        ...(accountId ? { id: accountId } : {}),
        platform: 'instagram',
        remoteStatus: 'active',
        sessionStatus: 'logged_in',
        confirmState: { in: ['none', 'waiting', 'failed'] },
      },
    });

    if (accounts.length === 0) return { queued: 0 };

    if (requestPost && !forcePost && Date.now() < this.postConfirmCooldownUntilMs) {
      return {
        queued: 0,
        confirmUnavailable: true,
        cooldownRemainingSec: Math.ceil((this.postConfirmCooldownUntilMs - Date.now()) / 1000),
      };
    }

    const usernames = accounts.map((a) => a.username);
    let confirmRes;
    try {
      confirmRes = await client.getAccountConfirm({ usernames, post: requestPost, fresh: false });
    } catch (err) {
      if (err instanceof PrSocialApiError && err.code === 'confirm_unavailable') {
        const hadCooldown = Date.now() < this.postConfirmCooldownUntilMs;
        this.postConfirmCooldownUntilMs = Date.now() + 15 * 60_000;
        if (!hadCooldown) {
          await prisma.activityLog.create({
            data: {
              level: LogLevel.INFO,
              source: 'api',
              message:
                'PR.Social belum menyediakan post ujian konfirmasi (confirm_unavailable). Bot akan menunggu order Like on Instagram (cek post=1 lagi dalam 15 menit).',
            },
          });
        }
        return { queued: 0, confirmUnavailable: true, cooldownRemainingSec: 900 };
      }
      throw err;
    }

    let queued = 0;

    for (const item of confirmRes.accounts ?? []) {
      const clean = normalizeIgUsername(item.username);
      const acc = accounts.find((a) => a.username === clean);
      if (!acc) continue;

      await prisma.account.update({
        where: { id: acc.id },
        data: {
          confirmState: item.state,
          confirmHow: item.how || null,
          confirmPostUrl: item.post_url || null,
          confirmUntil: item.until ? new Date(item.until) : null,
        },
      });

      if (item.state === 'waiting' && item.post_url) {
        const existingPending = await prisma.task.findFirst({
          where: {
            accountId: acc.id,
            action: 'confirm_post',
            targetUrl: item.post_url,
            status: { in: [TaskStatus.PENDING, TaskStatus.PROCESSING, TaskStatus.COMPLETED] },
            createdAt: { gte: new Date(Date.now() - 30 * 60_000) },
          },
        });
        if (!existingPending) {
          await prisma.task.create({
            data: {
              accountId: acc.id,
              platform: 'instagram',
              action: 'confirm_post',
              targetUrl: item.post_url,
              assignedAccount: acc.username,
              priority: 95,
              status: TaskStatus.PENDING,
              reportStatus: 'pending',
              sourceMode: 'manual',
              payload: JSON.stringify({
                targetUrl: item.post_url,
                action: 'confirm_post',
                account: acc.username,
              }),
            },
          });
          await prisma.activityLog.create({
            data: {
              level: LogLevel.INFO,
              source: 'api',
              message: `Konfirmasi IG @${acc.username}: PR.Social memberi post ujian (${item.post_url}). Auto-Like dijadwalkan...`,
            },
          });
          queued++;
        }
      }
    }

    if (queued > 0) {
      emitSocketEvent(SOCKET_EVENTS.ORDERS_UPDATE, { pulled: queued });
      await broadcastStats();
    }

    return { queued };
  }

  // ─────────────────────────────────────────────
  //  Pull Orders Cycle (/getOrders + /getOrder)
  // ─────────────────────────────────────────────

  public static async pullAndQueueOrders(options?: {
    serviceId?: string;
    remoteServiceId?: number;
    count?: number;
    mode?: 'batch' | 'single';
    accountIdentity?: string;
  }): Promise<{ pulled: number; ignored: number; errors: string[] }> {
    if (this.pullLock) {
      return { pulled: 0, ignored: 0, errors: [] };
    }
    this.pullLock = true;

    const errors: string[] = [];
    let pulled = 0;
    let ignored = 0;

    try {
      const client = await ApiConfigService.getClient();
      if (!client.hasToken() && !client.mockMode) {
        return { pulled: 0, ignored: 0, errors: ['API token prsa_ belum dikonfigurasi.'] };
      }
      if (client.isCoolingDown()) {
        const rem = Math.ceil(client.getCooldownRemainingMs() / 1000);
        return { pulled: 0, ignored: 0, errors: [`Global API cooldown aktif (${rem}s).`] };
      }

      const settings = await SettingsService.getSettings();
      const browserSession = await prisma.browserSession.findFirst({
        orderBy: { updatedAt: 'desc' },
      });
      const hasExtension = browserSession?.status === 'connected';

      // Ensure local catalog has official services synced
      let services = await prisma.service.findMany({
        where: {
          enabled: true,
          platform: 'instagram',
          action: { in: ['like', 'follow'] },
          remoteServiceId: { not: null },
          ...(options?.serviceId ? { id: options.serviceId } : {}),
          ...(options?.remoteServiceId ? { remoteServiceId: options.remoteServiceId } : {}),
        },
        orderBy: { reward: 'desc' },
      });

      if (services.length === 0) {
        await this.syncServices();
        services = await prisma.service.findMany({
          where: {
            enabled: true,
            platform: 'instagram',
            action: { in: ['like', 'follow'] },
            remoteServiceId: { not: null },
          },
        });
      }

      if (services.length === 0) {
        return { pulled: 0, ignored: 0, errors: ['Tidak ada layanan Instagram Likes/Follows aktif.'] };
      }

      const accounts = await prisma.account.findMany({
        where: {
          platform: 'instagram',
          remoteStatus: 'active',
          status: 'ACTIVE',
          ...(options?.accountIdentity
            ? { username: normalizeIgUsername(options.accountIdentity) }
            : {}),
        },
      });

      if (accounts.length === 0) {
        return { pulled: 0, ignored: 0, errors: ['Belum ada akun Instagram aktif yang ditautkan ke API key.'] };
      }

      const activeTasks = await prisma.task.findMany({
        where: {
          status: { in: [TaskStatus.PENDING, TaskStatus.PROCESSING] },
          assignedAccount: { not: null },
        },
        select: { assignedAccount: true },
      });
      const busyUsers = new Set(
        activeTasks.map((t) => t.assignedAccount!.toLowerCase())
      );

      const rollingCounts = await this.getAccountRollingCountsMap(
        accounts.map((a) => a.username)
      );

      // Process 'like' services before 'follow' if accounts are awaiting like_task confirmation
      const orderedServices = [...services].sort((a, b) => {
        if (a.action === 'like' && b.action !== 'like') return -1;
        if (a.action !== 'like' && b.action === 'like') return 1;
        return b.reward - a.reward;
      });

      for (const srv of orderedServices) {
        const remoteSid = srv.remoteServiceId!;
        const actionType = srv.action as 'follow' | 'like';
        if (actionType === 'follow' && !settings.followEnabled) continue;
        if (actionType === 'like' && !settings.likeEnabled) continue;

        const cooldown = client.getServiceCooldown(remoteSid);
        if (cooldown.remainingMs > 0) continue;

        // Evaluate which local accounts are free and eligible for THIS action
        const freeEligibleAccounts: typeof accounts = [];
        for (const acc of accounts) {
          if (busyUsers.has(acc.username.toLowerCase())) continue;
          const counts = rollingCounts.get(acc.username.toLowerCase()) || {
            followHour: 0,
            followDay: 0,
            likeHour: 0,
            likeDay: 0,
          };
          const check = await this.checkAccountActionEligibility(
            acc,
            actionType,
            counts,
            settings,
            hasExtension
          );
          if (check.eligible) {
            freeEligibleAccounts.push(acc);
          }
        }

        if (freeEligibleAccounts.length === 0) continue;

        const useSingle =
          options?.mode === 'single' ||
          Boolean(options?.accountIdentity) ||
          (settings.useSingleModeFallback && freeEligibleAccounts.length < accounts.length);

        if (useSingle) {
          // Targeted single pulls only for locally ready accounts (prevents wasting 24h ignores on unlogged/busy remote accounts)
          const nowMs = Date.now();
          let singleEmptyCount = 0;
          let singleTried = 0;
          for (const acc of freeEligibleAccounts.slice(0, options?.count ?? 10)) {
            const cdKey = `${remoteSid}:${acc.username.toLowerCase()}`;
            if ((this.accountServiceCooldowns.get(cdKey) || 0) > nowMs) continue;
            singleTried++;
            try {
              const single = await client.getOrderSingle(remoteSid, acc.username);
              const order = single.response;
              if (!order) continue;

              await prisma.task.create({
                data: {
                  serviceId: srv.id,
                  accountId: acc.id,
                  externalOrderId: order.id,
                  platform: order.platform || 'instagram',
                  action: order.action || actionType,
                  targetUrl: order.url,
                  assignedAccount: acc.username,
                  reward: order.reward ?? srv.reward,
                  expiresAt: new Date(Date.now() + PR_SOCIAL_ORDER_TTL_SEC * 1000),
                  reportStatus: 'pending',
                  sourceMode: 'single',
                  status: TaskStatus.PENDING,
                  priority: actionType === 'like' ? 20 : 10,
                  payload: JSON.stringify({
                    order_id: order.id,
                    service_id: remoteSid,
                    targetUrl: order.url,
                    account: acc.username,
                    action: order.action || actionType,
                    reward: order.reward ?? srv.reward,
                  }),
                },
              });

              busyUsers.add(acc.username.toLowerCase());
              pulled++;
            } catch (err) {
              if (err instanceof PrSocialApiError) {
                await this.handleRemoteAccountError(acc.id, acc.username, err);
                if (err.code === 'empty') {
                  // Per official PR.Social docs: /getOrder empty cooldown is per-account — keep asking other accounts!
                  const waitSec = Math.max(30, err.retryAfterSec ?? 60);
                  this.accountServiceCooldowns.set(cdKey, Date.now() + waitSec * 1000);
                  singleEmptyCount++;
                  continue;
                }
                if (err.code === 'flood') break;
              }
            }
          }
          if (singleTried > 0 && singleEmptyCount === singleTried) {
            client.setServiceCooldown(remoteSid, 60, 'empty');
          }
        } else {
          // Official high-throughput Batch Pull: POST /getOrders
          try {
            const desiredCount = Math.min(
              options?.count ?? settings.batchPullCount,
              Math.max(1, freeEligibleAccounts.length)
            );
            const batch = await client.getOrders(remoteSid, desiredCount);

            // Sync skipped items returned by PR.Social
            if ((batch.skipped?.length ?? 0) > 0) {
              const skipSummary = batch.skipped!
                .map((s) => `@${s.account}:${s.error}${s.limit ? `(${s.limit})` : ''}`)
                .join(', ');
              await prisma.activityLog.create({
                data: {
                  level: LogLevel.INFO,
                  source: 'api',
                  message: `PR.Social melewati akun di [${srv.name}]: ${skipSummary}`,
                  metadata: JSON.stringify({ skipped: batch.skipped }),
                },
              });
              for (const skip of batch.skipped!) {
                const cleanSkip = normalizeIgUsername(skip.account);
                const acc = accounts.find((a) => a.username === cleanSkip);
                if (acc) {
                  await this.applySkipState(acc.id, cleanSkip, skip.error, skip.retry_after);
                }
              }
            }

            const ttlSec = batch.ttl ?? PR_SOCIAL_ORDER_TTL_SEC;
            const expiresAt = new Date(Date.now() + ttlSec * 1000);
            const eligibleByUsername = new Map(
              freeEligibleAccounts.map((a) => [a.username.toLowerCase(), a])
            );

            for (const o of batch.orders ?? []) {
              const cleanAcc = normalizeIgUsername(o.account);
              const localAcc = eligibleByUsername.get(cleanAcc) ||
                accounts.find((a) => a.username === cleanAcc);

              // If PR.Social handed an order for an account that is NOT locally ready/eligible, ignore it cleanly right away!
              if (!localAcc || !eligibleByUsername.has(cleanAcc) || busyUsers.has(cleanAcc)) {
                await client.ignoreOrder(o.order_id, cleanAcc).catch(() => {});
                ignored++;
                continue;
              }

              await prisma.task.create({
                data: {
                  serviceId: srv.id,
                  accountId: localAcc.id,
                  externalOrderId: o.order_id,
                  platform: batch.platform || 'instagram',
                  action: batch.action || actionType,
                  targetUrl: o.url,
                  assignedAccount: cleanAcc,
                  reward: o.reward ?? srv.reward,
                  expiresAt,
                  reportStatus: 'pending',
                  sourceMode: 'batch',
                  status: TaskStatus.PENDING,
                  priority: actionType === 'like' ? 20 : 10,
                  payload: JSON.stringify({
                    order_id: o.order_id,
                    service_id: remoteSid,
                    targetUrl: o.url,
                    account: cleanAcc,
                    action: batch.action || actionType,
                    reward: o.reward ?? srv.reward,
                  }),
                },
              });

              busyUsers.add(cleanAcc);
              pulled++;
            }
          } catch (err) {
            if (err instanceof PrSocialApiError) {
              const rawSuffix =
                err.raw && Object.keys(err.raw).length > 0 ? ` raw=${JSON.stringify(err.raw)}` : '';
              errors.push(`[${srv.name}] ${err.code}: ${err.message}${rawSuffix}`);
              if (err.code === 'account_not_confirmed') {
                await this.enqueueConfirmPostIfReady(undefined, true).catch(() => {});
              } else if (err.code === 'empty' && actionType === 'like') {
                await this.enqueueConfirmPostIfReady(undefined, true).catch(() => {});
              }
            } else {
              errors.push(err instanceof Error ? err.message : 'Batch pull failed');
            }
          }
        }
      }

      if (pulled > 0 || ignored > 0) {
        await prisma.activityLog.create({
          data: {
            level: LogLevel.INFO,
            source: 'api',
            message: `Tarik order PR.Social: ${pulled} order siap dieksekusi${ignored > 0 ? `, ${ignored} dikembalikan (/ignore)` : ''}`,
          },
        });
        emitSocketEvent(SOCKET_EVENTS.ORDERS_UPDATE, { pulled, ignored });
        await broadcastStats();
      }
    } finally {
      this.pullLock = false;
    }

    return { pulled, ignored, errors };
  }

  private static async applySkipState(
    accountId: string,
    username: string,
    errorCode: string,
    retryAfterSec?: number
  ) {
    if (errorCode === 'account_not_confirmed') {
      await prisma.account.update({
        where: { id: accountId },
        data: { confirmState: 'waiting' },
      });
    } else if (errorCode === 'account_check_pending') {
      await prisma.account.update({
        where: { id: accountId },
        data: { checkStatus: 'pending' },
      });
    } else if (errorCode === 'account_check_failed') {
      await prisma.account.update({
        where: { id: accountId },
        data: { checkStatus: 'failed' },
      });
    } else if (errorCode === 'account_limit' || errorCode === 'account_paused') {
      const waitSec = retryAfterSec && retryAfterSec > 0 ? retryAfterSec : 600;
      await prisma.account.update({
        where: { id: accountId },
        data: {
          cooldownUntil: new Date(Date.now() + waitSec * 1000),
          cooldownReason: `PR.Social ${errorCode} (${Math.ceil(waitSec / 60)}m)`,
        },
      });
    }
    void username;
  }

  private static async handleRemoteAccountError(
    accountId: string,
    username: string,
    err: PrSocialApiError
  ) {
    await this.applySkipState(accountId, username, err.code, err.retryAfterSec);
    if (err.code === 'account_not_confirmed' && typeof err.raw.post_url === 'string') {
      await prisma.account.update({
        where: { id: accountId },
        data: {
          confirmState: 'waiting',
          confirmHow: String(err.raw.how || 'post'),
          confirmPostUrl: err.raw.post_url,
        },
      });
    }
  }

  // ─────────────────────────────────────────────
  //  Completion Settlement (/report + /check + /ignore + /cancel)
  // ─────────────────────────────────────────────

  public static async handleTaskExecutionResult(
    taskId: string,
    result: VerifiedTaskResult,
    executionLog: string
  ) {
    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: { account: true },
    });
    if (!task) throw new Error('Task tidak ditemukan');

    const settings = await SettingsService.getSettings();
    const outcome = result.outcome || (result.verified ? 'verified' : 'failed');

    // 1. Rate-limit detection (from extension-ig): NEVER report! Ignore order + pause account for igCooldownMinutes
    if (outcome === 'rate_limited') {
      if (task.externalOrderId && task.assignedAccount) {
        const client = await ApiConfigService.getClient();
        await client.ignoreOrder(task.externalOrderId, task.assignedAccount).catch(() => {});
      }

      if (task.accountId) {
        const cooldownMs = settings.igCooldownMinutes * 60_000;
        await prisma.account.update({
          where: { id: task.accountId },
          data: {
            cooldownUntil: new Date(Date.now() + cooldownMs),
            cooldownReason: `Instagram rate limit / Try Again Later (${settings.igCooldownMinutes}m)`,
          },
        });
      }

      await QueueService.cancelTask(taskId, 'Instagram rate limit terdeteksi — akun masuk cooldown', 'ignored');
      emitSocketEvent(SOCKET_EVENTS.ORDERS_UPDATE, { ignored: 1 });
      return { status: 'cooldown', reportStatus: 'ignored' };
    }

    // 2. Broken / deleted target (404 / "Sorry, this page isn't available"): call /cancel!
    if (outcome === 'broken_link') {
      if (task.externalOrderId && task.assignedAccount) {
        const client = await ApiConfigService.getClient();
        await client.cancelOrder(task.externalOrderId, task.assignedAccount).catch(() => {});
      }
      await QueueService.cancelTask(taskId, 'Link Instagram rusak / halaman tidak tersedia (/cancel)', 'cancelled');
      emitSocketEvent(SOCKET_EVENTS.ORDERS_UPDATE, { cancelled: 1 });
      return { status: 'cancelled', reportStatus: 'cancelled' };
    }

    // 3. Session expired or IG checkpoint -> mark sessionStatus & return order via /ignore
    if (outcome === 'login_required' || outcome === 'checkpoint_required') {
      if (task.externalOrderId && task.assignedAccount) {
        const client = await ApiConfigService.getClient();
        await client.ignoreOrder(task.externalOrderId, task.assignedAccount).catch(() => {});
      }
      if (task.accountId) {
        await prisma.account.update({
          where: { id: task.accountId },
          data: {
            sessionStatus: outcome === 'checkpoint_required' ? 'checkpoint' : 'expired',
          },
        });
      }
      await QueueService.cancelTask(
        taskId,
        outcome === 'checkpoint_required'
          ? 'Akun terkena checkpoint IG — login ulang diperlukan'
          : 'Sesi Instagram kedaluwarsa — login ulang diperlukan',
        'ignored'
      );
      emitSocketEvent(SOCKET_EVENTS.ACCOUNTS_UPDATE, { synced: false });
      return { status: outcome, reportStatus: 'ignored' };
    }

    // 3b. Unverified execution failure (button_not_found / failed) -> release order cleanly so it never sticks in PROCESSING
    if (!result.verified) {
      const evUrl = typeof result.evidence?.finalUrl === 'string' ? ` | url=${result.evidence.finalUrl}` : '';
      const evSnip = typeof result.evidence?.pageSnippet === 'string' && result.evidence.pageSnippet
        ? ` | page="${result.evidence.pageSnippet.slice(0, 90)}"`
        : '';
      const accTag = task.assignedAccount ? `@${task.assignedAccount} ` : '';
      const reason = `${accTag}Eksekusi belum terverifikasi (${outcome}${evUrl}${evSnip}) — order dilepas (/ignore)`;
      if (task.externalOrderId && task.assignedAccount) {
        const client = await ApiConfigService.getClient();
        await client.ignoreOrder(task.externalOrderId, task.assignedAccount).catch(() => {});
        await QueueService.cancelTask(taskId, reason, 'ignored');
        emitSocketEvent(SOCKET_EVENTS.ORDERS_UPDATE, { ignored: 1 });
        return { status: outcome, reportStatus: 'ignored' };
      }
      await QueueService.failTask(taskId, reason, false, executionLog);
      return { status: outcome, reportStatus: 'error' };
    }

    // 4. Verified Action (followed / liked / already)
    await QueueService.completeTask(taskId, result, executionLog);

    if (task.assignedAccount) {
      await prisma.accountActionLog.create({
        data: {
          accountId: task.accountId,
          username: task.assignedAccount,
          action: task.action || 'follow',
          targetUrl: task.targetUrl || result.targetUrl || null,
          reward: task.reward || 0,
          outcome: outcome,
          reportStatus: 'pending',
        },
      });
    }

    // Special path: confirmation post liked -> poll GET /accounts/confirm (without post=1)
    if (task.action === 'confirm_post' && task.assignedAccount) {
      const client = await ApiConfigService.getClient();
      const conf = await client
        .getAccountConfirm({ usernames: [task.assignedAccount] })
        .catch(() => null);
      const entry = conf?.accounts?.[0];
      if (task.accountId && entry) {
        await prisma.account.update({
          where: { id: task.accountId },
          data: {
            confirmState: entry.state,
            confirmPostUrl: entry.post_url || task.targetUrl,
          },
        });
      }
      await prisma.task.update({
        where: { id: taskId },
        data: { reportStatus: 'settled' },
      });
      await prisma.activityLog.create({
        data: {
          level: LogLevel.INFO,
          source: 'api',
          message: `✓ Post konfirmasi IG @${task.assignedAccount} sudah di-Like! Status server: ${entry?.state || 'checking'}. PR.Social akan memverifikasi dalam beberapa menit.`,
        },
      });
      emitSocketEvent(SOCKET_EVENTS.ACCOUNTS_UPDATE, { synced: true });
      await broadcastStats();
      return { status: 'completed', reportStatus: 'settled' };
    }

    // Immediately settle PR.Social order (/report)
    if (task.externalOrderId && task.assignedAccount) {
      await this.settleCompletedOrders([taskId]);
    }

    return { status: 'completed' };
  }

  public static async settleCompletedOrders(specificTaskIds?: string[]) {
    if (this.settleLock) return { settled: 0 };
    this.settleLock = true;
    let totalSettled = 0;

    try {
      const client = await ApiConfigService.getClient();
      if (!client.hasToken() && !client.mockMode) return { settled: 0 };

      const tasks = await prisma.task.findMany({
        where: {
          ...(specificTaskIds ? { id: { in: specificTaskIds } } : {}),
          status: TaskStatus.COMPLETED,
          externalOrderId: { not: null },
          assignedAccount: { not: null },
          reportStatus: 'pending',
        },
        take: 500,
      });

      if (tasks.length === 0) return { settled: 0 };

      // Single mode (/check) if only 1 single-sourced task and preference matches
      if (tasks.length === 1 && tasks[0].sourceMode === 'single') {
        const t = tasks[0];
        try {
          const checkRes = await client.checkOrderSingle(t.externalOrderId!, t.assignedAccount!);
          const status = checkRes.status === 'on_check' ? 'on_check' : 'settled';
          const reward = checkRes.reward ?? t.reward;
          await prisma.task.update({
            where: { id: t.id },
            data: { reportStatus: status, reward },
          });
          if (status === 'settled' || status === 'on_check') {
            await SettingsService.addSessionReward(reward);
            totalSettled++;
          }
          await prisma.activityLog.create({
            data: {
              level: LogLevel.INFO,
              source: 'api',
              message:
                status === 'on_check'
                  ? `⏳ Order #${t.externalOrderId} (@${t.assignedAccount}) dilaporkan [on_check] • estimasi +$${reward.toFixed(4)}`
                  : `✓ Terkonfirmasi PR.Social! Order #${t.externalOrderId} (@${t.assignedAccount}) +$${reward.toFixed(4)}`,
            },
          });
          emitSocketEvent(SOCKET_EVENTS.ORDERS_UPDATE, { settled: totalSettled });
          await broadcastStats();
          return { settled: totalSettled };
        } catch (err) {
          const msg = err instanceof PrSocialApiError ? err.code : 'report_error';
          await prisma.task.update({
            where: { id: t.id },
            data: { reportStatus: 'error', errorMsg: `PR.Social check error: ${msg}` },
          });
          return { settled: 0 };
        }
      }

      // Batch /report (up to 500 per call)
      const reportRes = await client.reportOrders(
        tasks.map((t) => ({
          order_id: t.externalOrderId!,
          account: t.assignedAccount!,
        }))
      );

      for (const item of reportRes.results ?? []) {
        const matchedTask = tasks.find(
          (t) =>
            t.externalOrderId === item.order_id &&
            t.assignedAccount?.toLowerCase() === item.account.toLowerCase()
        );
        if (!matchedTask) continue;

        if (item.ok) {
          const status = item.status === 'on_check' ? 'on_check' : 'settled';
          const reward = item.reward ?? matchedTask.reward;
          await prisma.task.update({
            where: { id: matchedTask.id },
            data: { reportStatus: status, reward },
          });
          if (matchedTask.accountId) {
            await prisma.account.update({
              where: { id: matchedTask.accountId },
              data: { tasksCompleted: { increment: 1 } },
            });
          }
          await SettingsService.addSessionReward(reward);
          totalSettled++;

          await prisma.activityLog.create({
            data: {
              level: LogLevel.INFO,
              source: 'api',
              message:
                status === 'on_check'
                  ? `⏳ Order #${item.order_id} (@${item.account}) terkirim -> [on_check] • +$${reward.toFixed(4)}`
                  : `✓ Terkonfirmasi PR.Social! Order #${item.order_id} (@${item.account}) +$${reward.toFixed(4)}`,
            },
          });
        } else {
          await prisma.task.update({
            where: { id: matchedTask.id },
            data: {
              reportStatus: 'error',
              errorMsg: `Report error: ${item.error || 'unknown'}`,
            },
          });
          await prisma.activityLog.create({
            data: {
              level: LogLevel.WARN,
              source: 'api',
              message: `Report ditolak untuk #${item.order_id} (@${item.account}): ${item.error}`,
            },
          });
        }
      }

      emitSocketEvent(SOCKET_EVENTS.ORDERS_UPDATE, { settled: totalSettled });
      await broadcastStats();
      return { settled: totalSettled };
    } finally {
      this.settleLock = false;
    }
  }

  /**
   * Auto-return pending assignments before the 10-minute (600s) PR.Social TTL expires
   */
  public static async sweepExpiringOrders() {
    const settings = await SettingsService.getSettings();
    const safetyDeadline = new Date(Date.now() + settings.ttlSafetyMarginSec * 1000);

    const expiring = await prisma.task.findMany({
      where: {
        status: TaskStatus.PENDING,
        externalOrderId: { not: null },
        assignedAccount: { not: null },
        expiresAt: { lte: safetyDeadline },
      },
    });

    if (expiring.length === 0) return 0;

    const client = await ApiConfigService.getClient();
    for (const task of expiring) {
      if (task.expiresAt && task.expiresAt > new Date()) {
        await client.ignoreOrder(task.externalOrderId!, task.assignedAccount!).catch(() => {});
      }
      await QueueService.cancelTask(
        task.id,
        'Mendekati batas 10 menit PR.Social — dikembalikan otomatis (/ignore)',
        'ignored'
      );
    }

    emitSocketEvent(SOCKET_EVENTS.ORDERS_UPDATE, { ignored: expiring.length });
    return expiring.length;
  }

  /**
   * Periodic orchestration tick while Worker is RUNNING
   */
  public static async autoTickForWorker(desiredBatchSize = 50) {
    await this.sweepExpiringOrders().catch(() => {});
    await this.settleCompletedOrders().catch(() => {});

    // Periodically poll account confirmation state every ~60s if any account is unconfirmed
    const now = Date.now();
    if (now - this.lastAutoConfirmCheckAt >= 60_000) {
      this.lastAutoConfirmCheckAt = now;
      const pendingConfirmCount = await prisma.account.count({
        where: {
          platform: 'instagram',
          remoteStatus: 'active',
          confirmState: { in: ['none', 'waiting', 'checking', 'failed'] },
        },
      });
      if (pendingConfirmCount > 0) {
        await this.syncAccountsFromPrSocial().catch(() => {});
        await this.enqueueConfirmPostIfReady(undefined, true).catch(() => {});
      }
    }

    const pendingCount = await prisma.task.count({
      where: { status: TaskStatus.PENDING },
    });

    if (pendingCount < 3) {
      const pullRes = await this.pullAndQueueOrders({ count: desiredBatchSize }).catch(() => null);
      if (pullRes && pullRes.pulled === 0 && pullRes.errors.length > 0) {
        const msg = pullRes.errors.join(' | ');
        if (msg !== this.lastPullWarnMsg || now - this.lastPullWarnAt >= 60_000) {
          this.lastPullWarnMsg = msg;
          this.lastPullWarnAt = now;
          await prisma.activityLog.create({
            data: {
              level: LogLevel.WARN,
              source: 'api',
              message: `Menunggu order PR.Social: ${msg}`,
            },
          });
        }
      }
    }
  }
}
