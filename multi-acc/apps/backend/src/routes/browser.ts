import { Router, Request, Response } from 'express';
import prisma from '../db';
import { requireLocalAuth } from '../middleware/auth';
import { QueueService, VerifiedTaskResult } from '../services/queueService';
import { PrSocialOrchestrator } from '../services/prSocialOrchestrator';
import { normalizeIgUsername } from '../services/accountSessionService';
import { getIO, broadcastStats } from '../socket';

const router = Router();

router.use(requireLocalAuth);

router.post('/register', async (req: Request, res: Response) => {
  try {
    const { extensionId, version, userAgent, igUsername } = req.body;

    let session = await prisma.browserSession.findFirst({
      orderBy: { createdAt: 'desc' },
    });

    const now = new Date();
    const metadata = JSON.stringify({
      version,
      userAgent,
      igUsername: igUsername ? normalizeIgUsername(igUsername) : undefined,
      lastSeen: now.toISOString(),
    });

    if (session) {
      session = await prisma.browserSession.update({
        where: { id: session.id },
        data: {
          extensionId: extensionId || session.extensionId,
          status: 'connected',
          connectedAt: now,
          metadata,
        },
      });
    } else {
      session = await prisma.browserSession.create({
        data: {
          extensionId: extensionId || 'chrome-extension-mv3',
          status: 'connected',
          connectedAt: now,
          metadata,
        },
      });
    }

    await prisma.activityLog.create({
      data: {
        level: 'INFO',
        source: 'browser',
        message: `Chrome Extension terhubung (Session: ${session.id}${igUsername ? `, IG: @${normalizeIgUsername(igUsername)}` : ''})`,
      },
    });

    try {
      getIO().emit('browser:status', {
        connected: true,
        extensionId: session.extensionId || undefined,
      });
    } catch {}

    await broadcastStats();

    res.json({
      success: true,
      message: 'Extension registered successfully',
      data: session,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Registration failed';
    res.status(500).json({ success: false, error: msg });
  }
});

router.post('/heartbeat', async (req: Request, res: Response) => {
  try {
    const { extensionId, currentTabUrl, tabId, isPaused, igUsername } = req.body;
    const now = new Date();

    const session = await prisma.browserSession.findFirst({
      orderBy: { createdAt: 'desc' },
    });

    if (session) {
      let existingMeta: Record<string, unknown> = {};
      try {
        existingMeta = session.metadata ? JSON.parse(session.metadata) : {};
      } catch {}

      await prisma.browserSession.update({
        where: { id: session.id },
        data: {
          status: 'connected',
          metadata: JSON.stringify({
            ...existingMeta,
            extensionId,
            currentTabUrl,
            tabId,
            isPaused: isPaused || false,
            ...(igUsername ? { igUsername: normalizeIgUsername(igUsername) } : {}),
            lastPing: now.toISOString(),
          }),
        },
      });
    }

    res.json({ success: true, status: 'connected' });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Heartbeat error';
    res.status(500).json({ success: false, error: msg });
  }
});

router.get('/task', async (req: Request, res: Response) => {
  try {
    let extUsername = typeof req.query.igUsername === 'string' ? req.query.igUsername : undefined;

    if (!extUsername) {
      const session = await prisma.browserSession.findFirst({ orderBy: { createdAt: 'desc' } });
      if (session?.metadata) {
        try {
          const meta = JSON.parse(session.metadata) as { igUsername?: string };
          extUsername = meta.igUsername;
        } catch {}
      }
    }

    const tasks = await QueueService.leaseTasks(1, {
      forRunner: 'extension',
      extensionUsername: extUsername,
    });
    const task = tasks.length > 0 ? tasks[0] : null;

    res.json({
      success: true,
      data: task,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Task lease error';
    res.status(500).json({ success: false, error: msg });
  }
});

router.post('/report', async (req: Request, res: Response) => {
  try {
    const { taskId, result, executionLog } = req.body;

    if (!taskId || !result) {
      res.status(400).json({ success: false, error: 'taskId and result are required' });
      return;
    }

    const existingTask = await prisma.task.findUnique({ where: { id: taskId } });

    const verifiedResult: VerifiedTaskResult = {
      verified: Boolean(result.verified),
      action: result.action || existingTask?.action || 'browser-navigation-inspection',
      targetUrl: result.targetUrl || existingTask?.targetUrl || undefined,
      timestamp: new Date().toISOString(),
      outcome: result.outcome,
      metrics: result.metrics || {},
      evidence: {
        httpStatus: result.httpStatus || 200,
        pageTitle: result.pageTitle,
        loadDurationMs: result.loadDurationMs,
        domElementsCount: result.domElementsCount,
        sslValid: result.sslValid ?? true,
        outcome: result.outcome,
        reportedBy: 'chrome-extension-mv3',
      },
    };

    // Route real PR.Social API orders or explicit IG outcomes through PrSocialOrchestrator
    if (existingTask?.externalOrderId || (result.outcome && result.outcome !== 'verified')) {
      const outcomeRes = await PrSocialOrchestrator.handleTaskExecutionResult(
        taskId,
        verifiedResult,
        executionLog || 'Executed via Chrome Extension Companion.'
      );
      res.json({ success: true, data: outcomeRes });
      return;
    }

    const task = await QueueService.completeTask(
      taskId,
      verifiedResult,
      executionLog || 'Browser task completed via Chrome Extension.'
    );

    res.json({ success: true, data: task });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Report error';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/disconnect', async (_req: Request, res: Response) => {
  try {
    const session = await prisma.browserSession.findFirst({
      orderBy: { createdAt: 'desc' },
    });

    if (session) {
      await prisma.browserSession.update({
        where: { id: session.id },
        data: { status: 'disconnected' },
      });
    }

    await prisma.activityLog.create({
      data: {
        level: 'INFO',
        source: 'browser',
        message: 'Chrome Extension disconnected',
      },
    });

    try {
      getIO().emit('browser:status', { connected: false });
    } catch {}

    await broadcastStats();
    res.json({ success: true, status: 'disconnected' });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: 'Disconnect failed' });
  }
});

export default router;
