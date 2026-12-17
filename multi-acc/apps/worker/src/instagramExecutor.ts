import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import axios from 'axios';
import { BrowserContext, Cookie, Page, chromium, LaunchOptions } from 'playwright-core';
import { BrowserChannel, WorkerOperationalSettings } from '@pr-worker/shared';

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../backend/.env') });

const BACKEND_URL = (process.env.BACKEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
const LOCAL_AUTH_TOKEN = process.env.LOCAL_AUTH_TOKEN || 'change-me-before-first-run';
const WORKER_PROFILES_ROOT = path.resolve(__dirname, '../../../data/ig-worker-profiles');
const MAX_POOLED_CONTEXTS = Math.min(8, Math.max(1, parseInt(process.env.WORKER_MAX_CONTEXTS || '2', 10) || 2));

export interface IgExecutionOutcome {
  verified: boolean;
  action: string;
  targetUrl: string;
  timestamp: string;
  outcome:
    | 'followed'
    | 'liked'
    | 'already'
    | 'rate_limited'
    | 'broken_link'
    | 'login_required'
    | 'checkpoint_required'
    | 'button_not_found'
    | 'verified'
    | 'failed';
  evidence: Record<string, unknown>;
  log: string;
}

interface PooledContext {
  username: string;
  context: BrowserContext;
  lastUsedAt: number;
  headless: boolean;
  channel: BrowserChannel;
}

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function shouldKeepChromeSandbox(): boolean {
  if (process.platform === 'win32' || process.platform === 'darwin') return true;
  return typeof process.getuid === 'function' ? process.getuid() !== 0 : false;
}

function resolveLaunchOptions(channel: BrowserChannel, headless: boolean): LaunchOptions {
  const args = [
    '--disable-blink-features=AutomationControlled',
    '--no-first-run',
    '--no-default-browser-check',
  ];
  const ignoreDefaultArgs = [
    '--enable-automation',
    ...(shouldKeepChromeSandbox() ? ['--no-sandbox'] : []),
  ];

  const chromeWin = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const chromeWinX86 = 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe';
  const edgeWin = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const edgeWin64 = 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe';

  if (channel === 'chrome') {
    if (fs.existsSync(chromeWin) || fs.existsSync(chromeWinX86)) {
      return { channel: 'chrome', headless, args, ignoreDefaultArgs };
    }
    if (fs.existsSync(edgeWin) || fs.existsSync(edgeWin64)) {
      return { channel: 'msedge', headless, args, ignoreDefaultArgs };
    }
  } else if (channel === 'msedge') {
    if (fs.existsSync(edgeWin) || fs.existsSync(edgeWin64)) {
      return { channel: 'msedge', headless, args, ignoreDefaultArgs };
    }
    if (fs.existsSync(chromeWin) || fs.existsSync(chromeWinX86)) {
      return { channel: 'chrome', headless, args, ignoreDefaultArgs };
    }
  }

  return { headless, args, ignoreDefaultArgs };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class InstagramExecutor {
  private static contextPool = new Map<string, PooledContext>();
  private static accountLocks = new Set<string>();

  public static async closeAll() {
    for (const [key, entry] of this.contextPool.entries()) {
      await entry.context.close().catch(() => {});
      this.contextPool.delete(key);
    }
  }

  private static async fetchBackendCookies(username: string): Promise<Cookie[] | null> {
    try {
      const res = await axios.get(
        `${BACKEND_URL}/api/v1/accounts/session/${encodeURIComponent(username)}`,
        {
          headers: { 'x-local-token': LOCAL_AUTH_TOKEN },
          timeout: 5000,
        }
      );
      const state = res.data?.data;
      if (state && Array.isArray(state.cookies)) {
        return state.cookies as Cookie[];
      }
    } catch {}
    return null;
  }

  private static async pushBackendCookies(
    username: string,
    cookies: Cookie[],
    sessionStatus?: string
  ) {
    try {
      await axios.put(
        `${BACKEND_URL}/api/v1/accounts/session/${encodeURIComponent(username)}`,
        { cookies, sessionStatus },
        {
          headers: { 'x-local-token': LOCAL_AUTH_TOKEN },
          timeout: 5000,
        }
      );
    } catch {}
  }

  private static async acquireContext(
    username: string,
    settings: WorkerOperationalSettings
  ): Promise<BrowserContext> {
    const key = username.toLowerCase();
    const existing = this.contextPool.get(key);

    if (existing) {
      if (
        existing.headless === settings.headless &&
        existing.channel === settings.browserChannel &&
        existing.context.pages().length >= 0
      ) {
        existing.lastUsedAt = Date.now();
        // Refresh cookies from backend in case user just re-logged via UI
        const freshCookies = await this.fetchBackendCookies(key);
        if (freshCookies?.length) {
          await existing.context.addCookies(freshCookies).catch(() => {});
        }
        return existing.context;
      }
      await existing.context.close().catch(() => {});
      this.contextPool.delete(key);
    }

    // Evict least-recently-used context if pool reaches capacity (supports 1-500 accounts safely)
    if (this.contextPool.size >= MAX_POOLED_CONTEXTS) {
      let oldestKey: string | null = null;
      let oldestAt = Infinity;
      for (const [k, v] of this.contextPool.entries()) {
        if (v.lastUsedAt < oldestAt) {
          oldestAt = v.lastUsedAt;
          oldestKey = k;
        }
      }
      if (oldestKey) {
        const victim = this.contextPool.get(oldestKey);
        if (victim) {
          await victim.context.close().catch(() => {});
        }
        this.contextPool.delete(oldestKey);
      }
    }

    const profileDir = path.join(WORKER_PROFILES_ROOT, key);
    ensureDir(profileDir);

    const launchOpts = resolveLaunchOptions(settings.browserChannel, settings.headless);
    const context = await chromium.launchPersistentContext(profileDir, {
      ...launchOpts,
      viewport: { width: 1280, height: 840 },
    });

    const cookies = await this.fetchBackendCookies(key);
    if (cookies?.length) {
      await context.addCookies(cookies).catch(() => {});
    }

    this.contextPool.set(key, {
      username: key,
      context,
      lastUsedAt: Date.now(),
      headless: settings.headless,
      channel: settings.browserChannel,
    });

    return context;
  }

  public static async executeTask(
    task: {
      id: string;
      action?: string;
      targetUrl?: string;
      assignedAccount?: string;
      payload?: string | Record<string, unknown>;
      service?: { action?: string; slug?: string };
      account?: { username?: string };
    },
    settings: WorkerOperationalSettings
  ): Promise<IgExecutionOutcome> {
    const payloadObj =
      typeof task.payload === 'string' ? JSON.parse(task.payload || '{}') : task.payload || {};

    const action = (
      task.action ||
      String(payloadObj.action || '') ||
      task.service?.action ||
      'follow'
    ).toLowerCase();
    const targetUrl = String(task.targetUrl || payloadObj.targetUrl || '');
    const username = (
      task.assignedAccount ||
      task.account?.username ||
      String(payloadObj.account || '')
    )
      .replace(/^@+/, '')
      .trim()
      .toLowerCase();

    if (!targetUrl) {
      return {
        verified: false,
        action,
        targetUrl: '',
        timestamp: new Date().toISOString(),
        outcome: 'failed',
        evidence: { reason: 'missing_target_url' },
        log: 'Task ditolak: targetUrl kosong.',
      };
    }

    if (!username) {
      // Non-Instagram generic URL verification path (using lightweight HTTP probe)
      return this.executeGenericUrlAudit(targetUrl, action);
    }

    if (this.accountLocks.has(username)) {
      return {
        verified: false,
        action,
        targetUrl,
        timestamp: new Date().toISOString(),
        outcome: 'failed',
        evidence: { reason: 'account_busy_concurrent' },
        log: `Akun @${username} sedang dipakai slot lain.`,
      };
    }

    this.accountLocks.add(username);
    const logs: string[] = [];
    const log = (msg: string) => {
      logs.push(`[${new Date().toISOString()}] ${msg}`);
    };

    let page: Page | null = null;
    try {
      log(`Menjalankan aksi ${action.toUpperCase()} untuk @${username} -> ${targetUrl}`);
      const context = await this.acquireContext(username, settings);
      page = context.pages()[0] || (await context.newPage());

      // Intercept Instagram HTTP 403/429 & spam/challenge API signals
      let apiRateLimited = false;
      let apiLoginRequired = false;
      let apiCheckpoint = false;

      const responseListener = async (res: Awaited<ReturnType<Page['waitForResponse']>>) => {
        try {
          const url = res.url();
          if (!url.includes('instagram.com')) return;
          if (res.status() === 429 || res.status() === 403) {
            if (url.includes('/api/v1/web/') || url.includes('/graphql')) {
              apiRateLimited = true;
            }
          }
          const ct = res.headers()['content-type'] || '';
          if (ct.includes('json') && (url.includes('/api/v1/') || url.includes('/graphql'))) {
            const txt = await res.text().catch(() => '');
            if (/feedback_required|"spam":\s*true|try again later|rate_limit/i.test(txt)) {
              apiRateLimited = true;
            } else if (/checkpoint_required|challenge_required/i.test(txt)) {
              apiCheckpoint = true;
            } else if (/login_required/i.test(txt)) {
              apiLoginRequired = true;
            }
          }
        } catch {}
      };

      page.on('response', responseListener);

      try {
        const navResponse = await page.goto(targetUrl, {
          waitUntil: 'domcontentloaded',
          timeout: 25_000,
        });

        await sleep(1600);
        await this.dismissCommonPopups(page);

        const httpStatus = navResponse?.status() ?? 200;
        const pageState = await this.inspectPageState(page);

        if (httpStatus === 404 || pageState === 'broken_link') {
          log(`Halaman Instagram tidak tersedia (HTTP ${httpStatus}) — broken_link`);
          return {
            verified: false,
            action,
            targetUrl,
            timestamp: new Date().toISOString(),
            outcome: 'broken_link',
            evidence: { httpStatus, pageState },
            log: logs.join('\n'),
          };
        }

        if (apiCheckpoint || pageState === 'checkpoint_required') {
          log(`Akun @${username} terkena checkpoint/challenge IG.`);
          return {
            verified: false,
            action,
            targetUrl,
            timestamp: new Date().toISOString(),
            outcome: 'checkpoint_required',
            evidence: { url: page.url() },
            log: logs.join('\n'),
          };
        }

        if (apiLoginRequired || pageState === 'login_required') {
          log(`Sesi login @${username} tidak aktif (diarahkan ke /accounts/login).`);
          return {
            verified: false,
            action,
            targetUrl,
            timestamp: new Date().toISOString(),
            outcome: 'login_required',
            evidence: { url: page.url() },
            log: logs.join('\n'),
          };
        }

        if (apiRateLimited || pageState === 'rate_limited') {
          log(`Rate limit IG terdeteksi sebelum klik aksi.`);
          return {
            verified: false,
            action,
            targetUrl,
            timestamp: new Date().toISOString(),
            outcome: 'rate_limited',
            evidence: { detectedBy: 'pre_action_check' },
            log: logs.join('\n'),
          };
        }

        let actionOutcome:
          | 'followed'
          | 'liked'
          | 'already'
          | 'rate_limited'
          | 'button_not_found'
          | 'broken_link'
          | 'failed';

        if (action === 'like' || action === 'confirm_post') {
          actionOutcome = await this.performLikeAction(page, () => apiRateLimited);
        } else {
          actionOutcome = await this.performFollowAction(page, () => apiRateLimited);
        }

        if (actionOutcome === 'button_not_found') {
          // Tolerance retry once with reload (for slow network/CSR or popup)
          log('Tombol aksi belum terlihat — mencoba tutup popup & muat ulang 1x...');
          await page.reload({ waitUntil: 'domcontentloaded', timeout: 25_000 }).catch(() => {});
          await sleep(2500);
          await this.dismissCommonPopups(page);
          const retryState = await this.inspectPageState(page);
          if (
            retryState === 'broken_link' ||
            retryState === 'login_required' ||
            retryState === 'checkpoint_required' ||
            retryState === 'rate_limited'
          ) {
            return {
              verified: false,
              action,
              targetUrl,
              timestamp: new Date().toISOString(),
              outcome: retryState,
              evidence: { username, httpStatus, finalUrl: page.url(), retryState },
              log: logs.join('\n'),
            };
          } else {
            actionOutcome =
              action === 'like' || action === 'confirm_post'
                ? await this.performLikeAction(page, () => apiRateLimited)
                : await this.performFollowAction(page, () => apiRateLimited);
          }
        }

        const pageSnippet =
          actionOutcome === 'button_not_found'
            ? await page
                .evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 140))
                .catch(() => '')
            : '';

        // Persist refreshed cookies back to backend session file
        const latestCookies = await context.cookies('https://www.instagram.com').catch(() => []);
        if (latestCookies.length > 0) {
          await this.pushBackendCookies(username, latestCookies);
        }

        const isSuccess =
          actionOutcome === 'followed' || actionOutcome === 'liked' || actionOutcome === 'already';

        log(`Hasil eksekusi ${action}: ${actionOutcome}${pageSnippet ? ` | ${pageSnippet}` : ''}`);

        return {
          verified: isSuccess,
          action,
          targetUrl,
          timestamp: new Date().toISOString(),
          outcome: actionOutcome,
          evidence: {
            username,
            httpStatus,
            finalUrl: page.url(),
            apiRateLimited,
            ...(pageSnippet ? { pageSnippet } : {}),
            reportedBy: 'playwright-executor',
          },
          log: logs.join('\n'),
        };
      } finally {
        page.off('response', responseListener);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Playwright error';
      log(`Exception eksekusi Playwright: ${msg}`);
      return {
        verified: false,
        action,
        targetUrl,
        timestamp: new Date().toISOString(),
        outcome: 'failed',
        evidence: { error: msg },
        log: logs.join('\n'),
      };
    } finally {
      this.accountLocks.delete(username);
    }
  }

  private static async dismissCommonPopups(page: Page): Promise<void> {
    try {
      const clicked = await page.evaluate(() => {
        const rx = /^(?:allow all cookies|accept all|izinkan semua cookie|terima semua|not now|lain kali|nanti saja|dismiss|tutup|ok|oke)$/i;
        const btns = Array.from(document.querySelectorAll('button, [role="button"]'));
        for (const btn of btns) {
          const t = ((btn as HTMLElement).innerText || btn.textContent || '').replace(/\s+/g, ' ').trim();
          if (!rx.test(t)) continue;
          const r = btn.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) continue;
          if (!btn.closest('[role="dialog"], [aria-modal="true"]') && !/cookies?|not now|lain kali|dismiss/i.test(t)) continue;
          (btn as HTMLElement).click();
          return t;
        }
        return null;
      });
      if (clicked) await sleep(900);
    } catch {}
  }

  private static async inspectPageState(
    page: Page
  ): Promise<'ok' | 'login_required' | 'checkpoint_required' | 'broken_link' | 'rate_limited'> {
    const url = page.url();
    if (url.includes('/accounts/login')) return 'login_required';
    if (
      url.includes('/challenge') ||
      url.includes('/checkpoint') ||
      url.includes('/auth_platform') ||
      url.includes('/two_factor') ||
      url.includes('/accounts/suspended')
    ) {
      return 'checkpoint_required';
    }

    return await page.evaluate(() => {
      const dialogs = Array.from(
        document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')
      );
      const dialogText = dialogs.map((d) => `${d.textContent || ''}`).join(' ');
      if (
        /try again later|we limit how often|action blocked|coba lagi nanti|tindakan diblokir|kami membatasi seberapa sering|silakan coba beberapa saat lagi|kami membatasi aktivitas tertentu/i.test(
          dialogText
        )
      ) {
        return 'rate_limited';
      }

      if (document.querySelector('input[name="username"][type="text"]')) {
        return 'login_required';
      }

      const bodyTxt = (document.body?.innerText || '').toLowerCase();
      if (
        (bodyTxt.includes('never miss a post from') && bodyTxt.includes('sign up for instagram')) ||
        (bodyTxt.includes('log in') && bodyTxt.includes('sign up') && !document.querySelector('svg[aria-label="Home" i], svg[aria-label="Beranda" i], svg[aria-label="Direct" i], svg[aria-label="Messenger" i]'))
      ) {
        return 'login_required';
      }
      if (
        bodyTxt.includes("sorry, this page isn't available") ||
        bodyTxt.includes('the link you followed may be broken') ||
        bodyTxt.includes("profile isn't available") ||
        bodyTxt.includes('profile may have been removed') ||
        bodyTxt.includes('halaman ini tidak tersedia') ||
        bodyTxt.includes('maaf, halaman ini tidak tersedia') ||
        bodyTxt.includes('profil tidak tersedia') ||
        bodyTxt.includes('tautan yang anda ikuti mungkin rusak')
      ) {
        return 'broken_link';
      }

      return 'ok';
    });
  }

  /**
   * Battle-tested Follow button handler (English & Indonesian labels, top profile scope)
   */
  private static async performFollowAction(
    page: Page,
    isApiLimited: () => boolean
  ): Promise<'followed' | 'already' | 'rate_limited' | 'button_not_found'> {
    const deadline = Date.now() + 8000;
    let initialState: 'follow' | 'already' | 'none' = 'none';

    while (Date.now() < deadline) {
      if (isApiLimited()) return 'rate_limited';
      initialState = await page.evaluate(() => {
        const getVisibleText = (el: Element) =>
          ((el as HTMLElement).innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        const scope = document.querySelector('main') || document.body;
        const findBtn = (regex: RegExp) => {
          const matches = Array.from(scope.querySelectorAll('button, [role="button"]'))
            .filter((btn) => {
              const txt = getVisibleText(btn);
              if (!regex.test(txt)) return false;
              const rect = btn.getBoundingClientRect();
              return rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.top < 750;
            })
            .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
          return matches[0] || null;
        };

        if (findBtn(/^(follow|follow back|ikuti|ikuti balik)$/i)) return 'follow';
        if (findBtn(/^(following|requested|mengikuti|diminta)$/i)) return 'already';
        return 'none';
      });
      if (initialState !== 'none') break;
      await sleep(400);
    }

    if (initialState === 'already') return 'already';
    if (initialState === 'none') return 'button_not_found';

    const clicked = await page.evaluate(() => {
      const getVisibleText = (el: Element) =>
        ((el as HTMLElement).innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      const scope = document.querySelector('main') || document.body;
      const matches = Array.from(scope.querySelectorAll('button, [role="button"]'))
        .filter((btn) => {
          const txt = getVisibleText(btn);
          if (!/^(follow|follow back|ikuti|ikuti balik)$/i.test(txt)) return false;
          const rect = btn.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.top < 750;
        })
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
      const target = matches[0] as HTMLElement | undefined;
      if (!target) return false;
      target.scrollIntoView({ block: 'center', behavior: 'instant' });
      target.click();
      return true;
    });

    if (!clicked) return 'button_not_found';

    // Poll confirmation for up to 10s
    let confirmedAt = 0;
    for (let i = 0; i < 32; i++) {
      await sleep(300);
      if (isApiLimited()) return 'rate_limited';
      const state = await page.evaluate(() => {
        const dialogs = Array.from(
          document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')
        );
        const dialogText = dialogs.map((d) => `${d.textContent || ''}`).join(' ');
        if (
          /try again later|we limit how often|action blocked|coba lagi nanti|tindakan diblokir|kami membatasi seberapa sering|silakan coba beberapa saat lagi|kami membatasi aktivitas tertentu/i.test(
            dialogText
          )
        ) {
          return 'rate_limited';
        }
        const getVisibleText = (el: Element) =>
          ((el as HTMLElement).innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        const scope = document.querySelector('main') || document.body;
        const confirmed = Array.from(scope.querySelectorAll('button, [role="button"]')).some((btn) => {
          const txt = getVisibleText(btn);
          if (!/^(following|requested|mengikuti|diminta)$/i.test(txt)) return false;
          const rect = btn.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.top < 750;
        });
        return confirmed ? 'followed' : 'pending';
      });

      if (state === 'rate_limited') return 'rate_limited';
      if (state === 'followed') {
        if (!confirmedAt) confirmedAt = Date.now();
        else if (Date.now() - confirmedAt >= 1200) return 'followed';
      }
    }

    return confirmedAt > 0 ? 'followed' : 'button_not_found';
  }

  /**
   * Battle-tested Like button handler (excludes comment likes inside dialogs, supports EN & ID)
   */
  private static async performLikeAction(
    page: Page,
    isApiLimited: () => boolean
  ): Promise<'liked' | 'already' | 'rate_limited' | 'button_not_found'> {
    // Close any open Comments overlay first
    await page.evaluate(() => {
      const openDialog = Array.from(document.querySelectorAll('div[role="dialog"]')).find(
        (d) =>
          /\b(comments|komentar)\b/i.test(d.textContent || '') ||
          d.querySelector('input[placeholder*="comment" i], input[placeholder*="komentar" i]')
      );
      if (openDialog) {
        const closeSvg = openDialog.querySelector('svg[aria-label="Close" i], svg[aria-label="Tutup" i]');
        const closeBtn = closeSvg?.closest('[role="button"], button') as HTMLElement | null;
        if (closeBtn) closeBtn.click();
      }
    });
    await sleep(400);

    const deadline = Date.now() + 8000;
    let foundStatus: 'ready' | 'already' | 'none' = 'none';

    while (Date.now() < deadline) {
      if (isApiLimited()) return 'rate_limited';
      foundStatus = await page.evaluate(() => {
        const getPostActionRow = () => {
          const commentSvgs = Array.from(
            document.querySelectorAll('svg[aria-label="Comment" i], svg[aria-label="Komentar" i]')
          ).filter((svg) => !svg.closest('div[role="dialog"]'));
          for (const commentSvg of commentSvgs) {
            const commentBtn = commentSvg.closest('button, [role="button"]') || commentSvg.parentElement;
            let row = commentBtn?.parentElement;
            for (let i = 0; i < 3 && row; i++) {
              if (
                row.querySelector(
                  'svg[aria-label="Like" i], svg[aria-label="Suka" i], svg[aria-label="Unlike" i], svg[aria-label="Batal Suka" i]'
                )
              ) {
                return row;
              }
              row = row.parentElement;
            }
          }
          return null;
        };

        const row = getPostActionRow();
        if (row) {
          if (row.querySelector('svg[aria-label="Unlike" i], svg[aria-label="Batal Suka" i]')) {
            return 'already';
          }
          if (row.querySelector('svg[aria-label="Like" i], svg[aria-label="Suka" i]')) {
            return 'ready';
          }
        }

        const bigUnlikes = Array.from(
          document.querySelectorAll('svg[aria-label="Unlike" i], svg[aria-label="Batal Suka" i]')
        ).filter((svg) => !svg.closest('div[role="dialog"]'));
        if (
          bigUnlikes.some((svg) => {
            const r = svg.getBoundingClientRect();
            return r.width >= 20 || r.height >= 20;
          })
        ) {
          return 'already';
        }

        const bigLikes = Array.from(
          document.querySelectorAll('svg[aria-label="Like" i], svg[aria-label="Suka" i]')
        ).filter((svg) => !svg.closest('div[role="dialog"]'));
        if (
          bigLikes.some((svg) => {
            const r = svg.getBoundingClientRect();
            return r.width >= 20 || r.height >= 20;
          })
        ) {
          return 'ready';
        }

        return 'none';
      });
      if (foundStatus !== 'none') break;
      await sleep(400);
    }

    if (foundStatus === 'already') return 'already';
    if (foundStatus === 'none') return 'button_not_found';

    const clicked = await page.evaluate(() => {
      const commentSvgs = Array.from(
        document.querySelectorAll('svg[aria-label="Comment" i], svg[aria-label="Komentar" i]')
      ).filter((svg) => !svg.closest('div[role="dialog"]'));
      for (const commentSvg of commentSvgs) {
        const commentBtn = commentSvg.closest('button, [role="button"]') || commentSvg.parentElement;
        let row = commentBtn?.parentElement;
        for (let i = 0; i < 3 && row; i++) {
          const likeSvg = row.querySelector('svg[aria-label="Like" i], svg[aria-label="Suka" i]');
          if (likeSvg) {
            const target = (likeSvg.closest('button, [role="button"]') ||
              likeSvg.parentElement ||
              likeSvg) as HTMLElement;
            target.scrollIntoView({ block: 'center', behavior: 'instant' });
            target.click();
            return true;
          }
          row = row.parentElement;
        }
      }

      const bigLikeSvg = Array.from(
        document.querySelectorAll('svg[aria-label="Like" i], svg[aria-label="Suka" i]')
      )
        .filter((svg) => !svg.closest('div[role="dialog"]'))
        .find((svg) => {
          const r = svg.getBoundingClientRect();
          return r.width >= 20 || r.height >= 20;
        });

      if (bigLikeSvg) {
        const target = (bigLikeSvg.closest('button, [role="button"]') ||
          bigLikeSvg.parentElement ||
          bigLikeSvg) as HTMLElement;
        target.scrollIntoView({ block: 'center', behavior: 'instant' });
        target.click();
        return true;
      }
      return false;
    });

    if (!clicked) return 'button_not_found';

    let confirmedAt = 0;
    for (let i = 0; i < 25; i++) {
      await sleep(300);
      if (isApiLimited()) return 'rate_limited';
      const state = await page.evaluate(() => {
        const dialogs = Array.from(
          document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')
        );
        const dialogText = dialogs.map((d) => `${d.textContent || ''}`).join(' ');
        if (
          /try again later|we limit how often|action blocked|coba lagi nanti|tindakan diblokir|kami membatasi seberapa sering|silakan coba beberapa saat lagi|kami membatasi aktivitas tertentu/i.test(
            dialogText
          )
        ) {
          return 'rate_limited';
        }
        const hasUnlike = Array.from(
          document.querySelectorAll('svg[aria-label="Unlike" i], svg[aria-label="Batal Suka" i]')
        ).some((svg) => !svg.closest('div[role="dialog"]'));
        return hasUnlike ? 'liked' : 'pending';
      });
      if (state === 'rate_limited') return 'rate_limited';
      if (state === 'liked') {
        if (!confirmedAt) confirmedAt = Date.now();
        else if (Date.now() - confirmedAt >= 1000) return 'liked';
      }
    }

    return confirmedAt > 0 ? 'liked' : 'button_not_found';
  }

  private static async executeGenericUrlAudit(
    targetUrl: string,
    action: string
  ): Promise<IgExecutionOutcome> {
    const start = Date.now();
    try {
      const res = await axios.get(targetUrl, {
        timeout: 15_000,
        validateStatus: () => true,
      });
      return {
        verified: res.status >= 200 && res.status < 400,
        action,
        targetUrl,
        timestamp: new Date().toISOString(),
        outcome: res.status >= 200 && res.status < 400 ? 'verified' : 'failed',
        evidence: {
          httpStatus: res.status,
          latencyMs: Date.now() - start,
        },
        log: `HTTP verification ${targetUrl} -> status ${res.status}`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Request failed';
      return {
        verified: false,
        action,
        targetUrl,
        timestamp: new Date().toISOString(),
        outcome: 'failed',
        evidence: { error: msg },
        log: `HTTP error ${targetUrl}: ${msg}`,
      };
    }
  }
}
