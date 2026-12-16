import { Request, Response, NextFunction } from 'express';
import { config } from '../config';

/**
 * Optional local token auth — used by the Chrome extension and worker process.
 * Frontend calls do NOT require auth (they're same-machine CORS-restricted).
 */
export function requireLocalAuth(req: Request, res: Response, next: NextFunction): void {
  const token = req.headers['x-local-token'] ?? req.query['token'];
  if (!token || token !== config.localAuthToken) {
    res.status(401).json({ success: false, error: 'Unauthorized' });
    return;
  }
  next();
}
