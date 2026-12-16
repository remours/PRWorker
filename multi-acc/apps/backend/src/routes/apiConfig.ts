import { Router, Request, Response } from 'express';
import { SaveApiConfigSchema, TestApiConfigSchema } from '@pr-worker/shared';
import { ApiConfigService } from '../services/apiConfigService';
import { getIO, broadcastStats } from '../socket';

const router = Router();

router.get('/', async (_req: Request, res: Response) => {
  try {
    const cfg = await ApiConfigService.getConfig();
    res.json({ success: true, data: cfg });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to load API configuration';
    res.status(500).json({ success: false, error: msg });
  }
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const body = SaveApiConfigSchema.parse(req.body);
    const saved = await ApiConfigService.saveConfig({
      baseUrl: body.baseUrl,
      token: body.token,
      enabled: body.enabled,
      mockMode: body.mockMode,
    });

    await broadcastStats();
    res.json({ success: true, data: saved });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Invalid API configuration';
    res.status(400).json({ success: false, error: msg });
  }
});

router.post('/test', async (req: Request, res: Response) => {
  try {
    const body = TestApiConfigSchema.parse(req.body || {});
    const result = await ApiConfigService.testConnection({
      baseUrl: body.baseUrl,
      token: body.token,
      mockMode: body.mockMode,
    });

    try {
      getIO().emit('api:status', {
        connected: result.success,
        message: result.message,
      });
    } catch {}

    res.json({
      success: result.success,
      data: result,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Connection test error';
    res.status(400).json({ success: false, error: msg });
  }
});

export default router;
