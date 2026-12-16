import { Router, Request, Response } from 'express';
import prisma from '../db';

const router = Router();

router.get('/', async (_req: Request, res: Response) => {
  try {
    // Test DB connectivity with a cheap query
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      success: true,
      data: {
        status: 'ok',
        uptime: process.uptime(),
        db: 'connected',
        version: process.env.npm_package_version ?? '1.0.0',
        timestamp: new Date().toISOString(),
      },
    });
  } catch (err) {
    res.status(503).json({
      success: false,
      data: { status: 'degraded', db: 'error', uptime: process.uptime() },
    });
  }
});

export default router;
