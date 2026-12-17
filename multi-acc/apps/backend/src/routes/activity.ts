import { Router, Request, Response } from 'express';
import prisma from '../db';
import { broadcastStats } from '../socket';
import { PaginationSchema } from '@pr-worker/shared';

const router = Router();

/** GET /api/v1/activity?page=1&pageSize=20 */
router.get('/', async (req: Request, res: Response) => {
  try {
    const { page, pageSize } = PaginationSchema.parse(req.query);
    const skip = (page - 1) * pageSize;

    const [logs, total] = await Promise.all([
      prisma.activityLog.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
      }),
      prisma.activityLog.count(),
    ]);

    res.json({
      success: true,
      data: logs.map((l) => ({
        ...l,
        metadata: l.metadata ? JSON.parse(l.metadata) : undefined,
      })),
      total,
      page,
      pageSize,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to fetch activity' });
  }
});

/** DELETE /api/v1/activity */
router.delete('/', async (_req: Request, res: Response) => {
  try {
    const deleted = await prisma.activityLog.deleteMany({});
    await broadcastStats();
    res.json({ success: true, deleted: deleted.count });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to clear activity' });
  }
});

export default router;
