import { Router, Request, Response } from 'express';
import prisma from '../db';
import {
  CreateTaskSchema,
  PullOrdersSchema,
  ReportOrdersSchema,
  TaskQuerySchema,
  TaskStatus,
} from '@pr-worker/shared';
import { QueueService } from '../services/queueService';
import { PrSocialOrchestrator } from '../services/prSocialOrchestrator';
import { ApiConfigService } from '../services/apiConfigService';
import { broadcastStats } from '../socket';

const router = Router();

router.get('/', async (req: Request, res: Response) => {
  try {
    const query = TaskQuerySchema.parse(req.query);
    const where: any = {};

    if (query.status) where.status = query.status;
    if (query.action) where.action = query.action;
    if (query.reportStatus) where.reportStatus = query.reportStatus;
    if (query.serviceId) where.serviceId = query.serviceId;
    if (query.accountId) where.accountId = query.accountId;
    if (query.search) {
      where.OR = [
        { payload: { contains: query.search } },
        { assignedAccount: { contains: query.search } },
        { targetUrl: { contains: query.search } },
        { errorMsg: { contains: query.search } },
      ];
    }

    const [total, items] = await Promise.all([
      prisma.task.count({ where }),
      prisma.task.findMany({
        where,
        orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          account: { select: { id: true, username: true, platform: true, sessionStatus: true } },
          service: { select: { id: true, name: true, slug: true, action: true, reward: true } },
          executions: {
            orderBy: { createdAt: 'desc' },
            take: 3,
          },
        },
      }),
    ]);

    const formatted = items.map((t) => ({
      ...t,
      payload: t.payload ? JSON.parse(t.payload) : {},
      result: t.result ? JSON.parse(t.result) : null,
    }));

    res.json({
      success: true,
      data: formatted,
      total,
      page: query.page,
      pageSize: query.pageSize,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Invalid task query';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/pull', async (req: Request, res: Response) => {
  try {
    const body = PullOrdersSchema.parse(req.body || {});
    const result = await PrSocialOrchestrator.pullAndQueueOrders(body);
    res.json({
      success: result.pulled > 0 || result.errors.length === 0,
      data: result,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to pull orders from PR.Social';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/report', async (req: Request, res: Response) => {
  try {
    const body = ReportOrdersSchema.parse(req.body || {});
    const result = await PrSocialOrchestrator.settleCompletedOrders(body.taskIds);
    res.json({ success: true, data: result });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to report orders to PR.Social';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const body = CreateTaskSchema.parse(req.body);
    const task = await prisma.task.create({
      data: {
        serviceId: body.serviceId || null,
        accountId: body.accountId || null,
        priority: body.priority,
        payload: JSON.stringify(body.payload),
        targetUrl: typeof body.payload.targetUrl === 'string' ? body.payload.targetUrl : null,
        action: typeof body.payload.action === 'string' ? body.payload.action : 'follow',
        maxRetries: body.maxRetries,
        scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
        status: TaskStatus.PENDING,
        sourceMode: 'manual',
      },
      include: {
        service: true,
        account: true,
      },
    });

    await broadcastStats();

    res.status(201).json({
      success: true,
      data: {
        ...task,
        payload: JSON.parse(task.payload),
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to create task';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/:id/ignore', async (req: Request, res: Response) => {
  try {
    const task = await prisma.task.findUnique({ where: { id: req.params.id } });
    if (!task) {
      res.status(404).json({ success: false, error: 'Task not found' });
      return;
    }

    if (task.externalOrderId && task.assignedAccount) {
      const client = await ApiConfigService.getClient();
      await client.ignoreOrder(task.externalOrderId, task.assignedAccount).catch(() => {});
    }

    const cancelled = await QueueService.cancelTask(
      req.params.id,
      'Dikembalikan ke pool PR.Social (/ignore)',
      'ignored'
    );
    res.json({ success: true, data: cancelled });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Ignore failed';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/:id/cancel', async (req: Request, res: Response) => {
  try {
    const task = await prisma.task.findUnique({ where: { id: req.params.id } });
    if (!task) {
      res.status(404).json({ success: false, error: 'Task not found' });
      return;
    }

    const isBroken = req.query.broken === '1' || req.body?.broken === true;
    if (task.externalOrderId && task.assignedAccount) {
      const client = await ApiConfigService.getClient();
      if (isBroken) {
        await client.cancelOrder(task.externalOrderId, task.assignedAccount).catch(() => {});
      } else {
        await client.ignoreOrder(task.externalOrderId, task.assignedAccount).catch(() => {});
      }
    }

    const updated = await QueueService.cancelTask(
      req.params.id,
      isBroken ? 'Link rusak dilaporkan ke PR.Social (/cancel)' : 'Dibatalkan oleh operator',
      isBroken ? 'cancelled' : 'ignored'
    );
    res.json({ success: true, data: updated });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to cancel task';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/:id/retry', async (req: Request, res: Response) => {
  try {
    const task = await QueueService.retryTask(req.params.id);
    res.json({ success: true, data: task });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to retry task';
    res.status(400).json({ success: false, error: msg });
  }
});

export default router;
