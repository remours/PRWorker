import { Router, Request, Response } from 'express';
import prisma from '../db';
import {
  AccountQuerySchema,
  BulkLinkAccountsSchema,
  CreateAccountSchema,
  ImportAccountCookiesSchema,
  UnlinkAccountsSchema,
  UpdateAccountSchema,
  LogLevel,
} from '@pr-worker/shared';
import { requireLocalAuth } from '../middleware/auth';
import { AccountSessionService, normalizeIgUsername } from '../services/accountSessionService';
import { PrSocialOrchestrator } from '../services/prSocialOrchestrator';
import { broadcastStats } from '../socket';

const router = Router();

/**
 * Worker-authenticated session state fetch/update
 * Must be declared before /:id parameterized routes
 */
router.get('/session/:username', requireLocalAuth, async (req: Request, res: Response) => {
  try {
    const clean = normalizeIgUsername(req.params.username);
    const state = AccountSessionService.getStorageState(clean);
    res.json({ success: true, data: state });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to load session';
    res.status(500).json({ success: false, error: msg });
  }
});

router.put('/session/:username', requireLocalAuth, async (req: Request, res: Response) => {
  try {
    const clean = normalizeIgUsername(req.params.username);
    const { cookies, origins, sessionStatus } = req.body as {
      cookies?: any[];
      origins?: any[];
      sessionStatus?: string;
    };

    if (Array.isArray(cookies) && cookies.length > 0) {
      AccountSessionService.saveStorageState(clean, { cookies, origins: origins || [] });
    }

    if (sessionStatus) {
      await prisma.account
        .update({
          where: { username: clean },
          data: { sessionStatus },
        })
        .catch(() => {});
    }

    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to persist session';
    res.status(400).json({ success: false, error: msg });
  }
});

router.get('/', async (req: Request, res: Response) => {
  try {
    const query = AccountQuerySchema.parse(req.query);
    const where: any = {};

    if (query.status) where.status = query.status;
    if (query.platform) where.platform = query.platform;
    if (query.search) {
      where.OR = [
        { username: { contains: query.search } },
        { platform: { contains: query.search } },
      ];
    }

    const [total, items] = await Promise.all([
      prisma.account.count({ where }),
      prisma.account.findMany({
        where,
        orderBy: [{ remoteStatus: 'asc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);

    const rollingMap = await PrSocialOrchestrator.getAccountRollingCountsMap(
      items.map((a) => a.username)
    );

    const formatted = items.map((a) => ({
      ...a,
      localCounts: rollingMap.get(a.username.toLowerCase()) || {
        followHour: 0,
        followDay: 0,
        likeHour: 0,
        likeDay: 0,
      },
      serverLimits: PrSocialOrchestrator.parseServerLimits(a.serverLimitsJson),
      metadata: a.metadata ? JSON.parse(a.metadata) : {},
    }));

    res.json({
      success: true,
      data: formatted,
      total,
      page: query.page,
      pageSize: query.pageSize,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Invalid query parameters';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const body = CreateAccountSchema.parse(req.body);
    const { cleanList, remoteResult } = await PrSocialOrchestrator.linkAccounts(
      body.platform,
      [body.username],
      body.syncToPrSocial,
      body.country
    );

    const account = await prisma.account.findUnique({
      where: { username: cleanList[0] },
    });

    res.status(201).json({
      success: true,
      data: account ? { ...account, metadata: account.metadata ? JSON.parse(account.metadata) : {} } : null,
      remoteResult,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to create account';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/bulk-link', async (req: Request, res: Response) => {
  try {
    const body = BulkLinkAccountsSchema.parse(req.body);
    const result = await PrSocialOrchestrator.linkAccounts(
      body.platform,
      body.usernames,
      body.syncToPrSocial,
      body.country
    );
    res.json({ success: true, data: result });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Bulk link failed';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/unlink', async (req: Request, res: Response) => {
  try {
    const body = UnlinkAccountsSchema.parse(req.body);
    const result = await PrSocialOrchestrator.unlinkAccounts(body.platform, body.usernames);
    res.json({ success: true, data: result });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unlink failed';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/sync', async (_req: Request, res: Response) => {
  try {
    const accounts = await PrSocialOrchestrator.syncAccountsFromPrSocial();
    res.json({
      success: true,
      message: `Disinkronkan ${accounts.length} akun dari PR.Social API`,
      data: accounts,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Sync accounts failed';
    res.status(500).json({ success: false, error: msg });
  }
});

router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const body = UpdateAccountSchema.parse(req.body);
    const updated = await prisma.account.update({
      where: { id: req.params.id },
      data: {
        ...(body.username ? { username: normalizeIgUsername(body.username) } : {}),
        ...(body.platform ? { platform: body.platform } : {}),
        ...(body.status ? { status: body.status } : {}),
        ...(typeof body.verified === 'boolean' ? { verified: body.verified } : {}),
        ...(body.cooldownUntil !== undefined
          ? { cooldownUntil: body.cooldownUntil ? new Date(body.cooldownUntil) : null }
          : {}),
        ...(body.cooldownReason !== undefined ? { cooldownReason: body.cooldownReason } : {}),
        ...(body.sessionStatus ? { sessionStatus: body.sessionStatus } : {}),
        ...(body.metadata ? { metadata: JSON.stringify(body.metadata) } : {}),
      },
    });

    await broadcastStats();
    res.json({
      success: true,
      data: {
        ...updated,
        metadata: updated.metadata ? JSON.parse(updated.metadata) : {},
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Update failed';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/:id/verify', async (req: Request, res: Response) => {
  try {
    const account = await prisma.account.findUnique({ where: { id: req.params.id } });
    if (!account) {
      res.status(404).json({ success: false, error: 'Account not found' });
      return;
    }

    await PrSocialOrchestrator.syncAccountsFromPrSocial();
    const conf = await PrSocialOrchestrator.enqueueConfirmPostIfReady(account.id, true, false);
    const refreshed = await prisma.account.findUnique({ where: { id: req.params.id } });

    res.json({
      success: true,
      data: refreshed,
      confirmQueued: conf.queued,
      confirmUnavailable: Boolean(conf.confirmUnavailable),
      cooldownRemainingSec: conf.cooldownRemainingSec ?? 0,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Verification check error';
    res.status(500).json({ success: false, error: msg });
  }
});

router.post('/:id/login-browser', async (req: Request, res: Response) => {
  try {
    const result = await AccountSessionService.launchInteractiveLogin(req.params.id);
    res.json({ success: true, data: result });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to open login browser';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/:id/import-cookies', async (req: Request, res: Response) => {
  try {
    const body = ImportAccountCookiesSchema.parse(req.body);
    const updated = await AccountSessionService.importCookies(req.params.id, body.cookies);
    res.json({ success: true, data: updated });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Import cookies failed';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/:id/reset-cooldown', async (req: Request, res: Response) => {
  try {
    const updated = await prisma.account.update({
      where: { id: req.params.id },
      data: { cooldownUntil: null, cooldownReason: null },
    });

    await prisma.activityLog.create({
      data: {
        level: LogLevel.INFO,
        source: 'browser',
        message: `Cooldown di-reset manual untuk @${updated.username}`,
      },
    });

    await broadcastStats();
    res.json({ success: true, data: updated });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Reset cooldown failed';
    res.status(400).json({ success: false, error: msg });
  }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const account = await prisma.account.findUnique({ where: { id: req.params.id } });
    if (!account) {
      res.status(404).json({ success: false, error: 'Account not found' });
      return;
    }

    if (account.remoteStatus === 'active' && req.query.unlinkRemote !== '0') {
      await PrSocialOrchestrator.unlinkAccounts(account.platform, [account.username]).catch(() => {});
    }

    await prisma.account.delete({ where: { id: req.params.id } });

    await prisma.activityLog.create({
      data: {
        level: LogLevel.INFO,
        source: 'api',
        message: `Akun @${account.username} dihapus dari daftar lokal`,
      },
    });

    await broadcastStats();
    res.json({ success: true, message: 'Account removed' });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to delete account';
    res.status(400).json({ success: false, error: msg });
  }
});

export default router;
