import { Router, Request, Response } from 'express';
import prisma from '../db';
import { AnalyticsService } from '../services/analyticsService';
import { broadcastStats } from '../socket';
import { LogQuerySchema } from '@pr-worker/shared';

const router = Router();

/**
 * GET /api/v1/analytics/overview
 * Real-time performance metrics & 24h throughput series
 */
router.get('/overview', async (_req: Request, res: Response) => {
  try {
    const overview = await AnalyticsService.getOverview();
    res.json({ success: true, data: overview });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to generate analytics overview';
    res.status(500).json({ success: false, error: msg });
  }
});

/**
 * GET /api/v1/analytics/logs
 * Filterable, secret-redacted log entries
 */
router.get('/logs', async (req: Request, res: Response) => {
  try {
    const query = LogQuerySchema.parse(req.query);
    const result = await AnalyticsService.getLogs(query);

    res.json({
      success: true,
      data: result.logs,
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to retrieve logs';
    res.status(500).json({ success: false, error: msg });
  }
});

/**
 * GET /api/v1/analytics/logs/export
 * Export filtered activity and error logs to CSV
 */
router.get('/logs/export', async (req: Request, res: Response) => {
  try {
    const { level, source, search } = req.query as {
      level?: string;
      source?: string;
      search?: string;
    };

    const csvContent = await AnalyticsService.generateLogsCsv({ level, source, search });

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `pr-worker-logs-${timestamp}.csv`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csvContent);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Export failed';
    res.status(500).json({ success: false, error: msg });
  }
});

/**
 * DELETE /api/v1/analytics/logs
 * Clear all activity logs (keeps accounts, tasks, and earnings intact)
 */
router.delete('/logs', async (_req: Request, res: Response) => {
  try {
    const deleted = await prisma.activityLog.deleteMany({});
    await broadcastStats();
    res.json({ success: true, deleted: deleted.count });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to clear logs';
    res.status(500).json({ success: false, error: msg });
  }
});

export default router;
