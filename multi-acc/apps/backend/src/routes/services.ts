import { Router, Request, Response } from 'express';
import prisma from '../db';
import { ToggleServiceSchema } from '@pr-worker/shared';
import { PrSocialOrchestrator } from '../services/prSocialOrchestrator';
import { broadcastStats } from '../socket';

const router = Router();

router.get('/', async (_req: Request, res: Response) => {
  try {
    const services = await prisma.service.findMany({
      orderBy: [{ platform: 'asc' }, { action: 'asc' }, { reward: 'desc' }],
    });

    const formatted = services.map((s) => ({
      ...s,
      metadata: s.metadata ? JSON.parse(s.metadata) : {},
    }));

    res.json({ success: true, data: formatted });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to list services';
    res.status(500).json({ success: false, error: msg });
  }
});

router.post('/sync', async (_req: Request, res: Response) => {
  try {
    const results = await PrSocialOrchestrator.syncServices();
    res.json({
      success: true,
      message: `Synchronized ${results.length} official services from PR.Social`,
      data: results.map((s) => ({
        ...s,
        metadata: s.metadata ? JSON.parse(s.metadata) : {},
      })),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Service synchronization failed';
    res.status(500).json({ success: false, error: msg });
  }
});

router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const body = ToggleServiceSchema.parse(req.body);
    const updated = await prisma.service.update({
      where: { id: req.params.id },
      data: { enabled: body.enabled },
    });

    await prisma.activityLog.create({
      data: {
        level: 'INFO',
        source: 'api',
        message: `Layanan '${updated.name}' ${updated.enabled ? 'diaktifkan' : 'dinonaktifkan'}`,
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
    const msg = err instanceof Error ? err.message : 'Failed to update service';
    res.status(400).json({ success: false, error: msg });
  }
});

export default router;
