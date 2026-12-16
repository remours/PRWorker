import { Router, Request, Response } from 'express';
import prisma from '../db';
import {
  WorkerState,
  WorkerConcurrencySchema,
  WorkerOperationalSettingsSchema,
  SOCKET_EVENTS,
} from '@pr-worker/shared';
import { QueueService, VerifiedTaskResult } from '../services/queueService';
import { SettingsService } from '../services/settingsService';
import { PrSocialOrchestrator } from '../services/prSocialOrchestrator';
import { ApiConfigService } from '../services/apiConfigService';
import { emitSocketEvent, broadcastStats } from '../socket';

const router = Router();

router.get('/status', async (_req: Request, res: Response) => {
  try {
    const [worker, taskCounts, settings] = await Promise.all([
      prisma.worker.findFirst({ orderBy: { createdAt: 'desc' } }),
      prisma.task.groupBy({ by: ['status'], _count: true }),
      SettingsService.getSettings(),
    ]);

    const countByStatus = Object.fromEntries(taskCounts.map((r) => [r.status, r._count]));

    res.json({
      success: true,
      data: {
        state: worker?.state ?? WorkerState.IDLE,
        concurrency: worker?.concurrency ?? 2,
        startedAt: worker?.startedAt,
        stoppedAt: worker?.stoppedAt,
        pendingCount: countByStatus['PENDING'] ?? 0,
        processingCount: countByStatus['PROCESSING'] ?? 0,
        settings,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Status check error';
    res.status(500).json({ success: false, error: msg });
  }
});

router.get('/settings', async (_req: Request, res: Response) => {
  try {
    const settings = await SettingsService.getSettings();
    res.json({ success: true, data: settings });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to load operational settings';
    res.status(500).json({ success: false, error: msg });
  }
});

router.put('/settings', async (req: Request, res: Response) => {
  try {
    const parsed = WorkerOperationalSettingsSchema.parse(req.body);
    const updated = await SettingsService.updateSettings(parsed);

    emitSocketEvent(SOCKET_EVENTS.SETTINGS_UPDATE, updated);
    await broadcastStats();
    res.json({ success: true, data: updated });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Invalid operational settings';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/start', async (_req: Request, res: Response) => {
  try {
    let worker = await prisma.worker.findFirst();
    if (!worker) {
      worker = await prisma.worker.create({
        data: { state: WorkerState.RUNNING, concurrency: 2, startedAt: new Date() },
      });
    } else {
      worker = await prisma.worker.update({
        where: { id: worker.id },
        data: { state: WorkerState.RUNNING, startedAt: new Date() },
      });
    }

    await SettingsService.resetSessionMetrics();

    await prisma.activityLog.create({
      data: { level: 'INFO', source: 'worker', message: 'Bot Worker API PR.Social dijalankan.' },
    });

    // Kick off initial sync + order pull without blocking HTTP response
    void (async () => {
      const client = await ApiConfigService.getClient();
      if (client.hasToken() || client.mockMode) {
        await PrSocialOrchestrator.syncServices().catch(() => {});
        await PrSocialOrchestrator.syncAccountsFromPrSocial().catch(() => {});
        await PrSocialOrchestrator.autoTickForWorker().catch(() => {});
      }
    })();

    await broadcastStats();
    res.json({ success: true, data: worker });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to start worker';
    res.status(500).json({ success: false, error: msg });
  }
});

router.post('/stop', async (_req: Request, res: Response) => {
  try {
    const worker = await prisma.worker.findFirst();
    if (worker) {
      await prisma.worker.update({
        where: { id: worker.id },
        data: { state: WorkerState.STOPPED, stoppedAt: new Date() },
      });
    }

    await prisma.activityLog.create({
      data: { level: 'INFO', source: 'worker', message: 'Bot Worker dihentikan manual.' },
    });

    await broadcastStats();
    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to stop worker';
    res.status(500).json({ success: false, error: msg });
  }
});

router.post('/pause', async (_req: Request, res: Response) => {
  try {
    const worker = await prisma.worker.findFirst();
    if (worker) {
      await prisma.worker.update({
        where: { id: worker.id },
        data: { state: WorkerState.PAUSED },
      });
    }

    await prisma.activityLog.create({
      data: { level: 'INFO', source: 'worker', message: 'Bot Worker dijeda sementara.' },
    });

    await broadcastStats();
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: 'Pause failed' });
  }
});

router.post('/resume', async (_req: Request, res: Response) => {
  try {
    const worker = await prisma.worker.findFirst();
    if (worker) {
      await prisma.worker.update({
        where: { id: worker.id },
        data: { state: WorkerState.RUNNING },
      });
    }

    await prisma.activityLog.create({
      data: { level: 'INFO', source: 'worker', message: 'Bot Worker dilanjutkan.' },
    });

    await broadcastStats();
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: 'Resume failed' });
  }
});

router.post('/concurrency', async (req: Request, res: Response) => {
  try {
    const body = WorkerConcurrencySchema.parse(req.body);
    let worker = await prisma.worker.findFirst();
    if (!worker) {
      worker = await prisma.worker.create({
        data: { state: WorkerState.IDLE, concurrency: body.concurrency },
      });
    } else {
      worker = await prisma.worker.update({
        where: { id: worker.id },
        data: { concurrency: body.concurrency },
      });
    }

    await prisma.activityLog.create({
      data: {
        level: 'INFO',
        source: 'worker',
        message: `Konkurensi worker diubah menjadi ${body.concurrency} slot paralel`,
      },
    });

    await broadcastStats();
    res.json({ success: true, data: worker });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Invalid concurrency';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/heartbeat', async (_req: Request, res: Response) => {
  try {
    const [worker, settings] = await Promise.all([
      prisma.worker.findFirst({ orderBy: { createdAt: 'desc' } }),
      SettingsService.getSettings(),
    ]);
    res.json({
      success: true,
      data: {
        state: worker?.state ?? WorkerState.IDLE,
        concurrency: worker?.concurrency ?? 2,
        settings,
      },
    });
  } catch {
    res.status(500).json({ success: false, error: 'Heartbeat failure' });
  }
});

router.post('/lease', async (req: Request, res: Response) => {
  try {
    const limit = Math.min(20, Math.max(1, Number(req.body.limit) || 1));
    const worker = await prisma.worker.findFirst({ orderBy: { createdAt: 'desc' } });

    if (worker?.state !== WorkerState.RUNNING) {
      res.json({ success: true, data: [] });
      return;
    }

    const settings = await SettingsService.getSettings();
    const tasks = await QueueService.leaseTasks(limit, { forRunner: 'worker' });
    res.json({ success: true, data: tasks, settings });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Lease failed';
    res.status(500).json({ success: false, error: msg });
  }
});

router.post('/:id/complete', async (req: Request, res: Response) => {
  try {
    const { result, executionLog } = req.body as {
      result: VerifiedTaskResult;
      executionLog: string;
    };

    const outcome = await PrSocialOrchestrator.handleTaskExecutionResult(
      req.params.id,
      result,
      executionLog || ''
    );
    res.json({ success: true, data: outcome });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Completion rejected';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/:id/fail', async (req: Request, res: Response) => {
  try {
    const { errorMsg, retryable, executionLog } = req.body;
    const task = await prisma.task.findUnique({ where: { id: req.params.id } });

    // For PR.Social external orders, never sit idle looping retries near 600s deadline if non-retryable
    if (task?.externalOrderId && !retryable) {
      if (task.assignedAccount) {
        const client = await ApiConfigService.getClient();
        await client.ignoreOrder(task.externalOrderId, task.assignedAccount).catch(() => {});
      }
      await QueueService.cancelTask(req.params.id, errorMsg || 'Order dilepas (/ignore)', 'ignored');
      res.json({ success: true });
      return;
    }

    await QueueService.failTask(
      req.params.id,
      errorMsg || 'Task execution failed',
      retryable ?? false,
      executionLog || ''
    );
    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Fail report error';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/recover', async (_req: Request, res: Response) => {
  try {
    const recoveredCount = await QueueService.recoverInterruptedTasks();
    res.json({ success: true, recoveredCount });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: 'Recovery failed' });
  }
});

export default router;
