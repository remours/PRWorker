import { Router, Request, Response } from 'express';
import { StatsService } from '../services/statsService';

const router = Router();

router.get('/', async (_req: Request, res: Response) => {
  try {
    const stats = await StatsService.getDashboardStats();
    res.json({ success: true, data: stats });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to fetch stats' });
  }
});

export default router;
