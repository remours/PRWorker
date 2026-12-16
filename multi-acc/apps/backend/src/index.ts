import 'dotenv/config';
import http from 'http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config';
import { initSocket } from './socket';
import { errorHandler } from './middleware/errorHandler';
import healthRouter from './routes/health';
import statsRouter from './routes/stats';
import workerRouter from './routes/worker';
import activityRouter from './routes/activity';
import apiConfigRouter from './routes/apiConfig';
import servicesRouter from './routes/services';
import accountsRouter from './routes/accounts';
import tasksRouter from './routes/tasks';
import browserRouter from './routes/browser';
import analyticsRouter from './routes/analytics';
import prisma from './db';
import { PrSocialOrchestrator } from './services/prSocialOrchestrator';
import { SettingsService } from './services/settingsService';
import { AccountSessionService } from './services/accountSessionService';
import { WorkerState } from '@pr-worker/shared';

const app = express();

// ── Security middleware ─────────────────────────────────────
app.use(helmet());
app.use(cors({ origin: config.cors.origin, credentials: true }));
app.use(
  rateLimit({
    windowMs: 60_000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many requests' },
  })
);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// ── Routes ──────────────────────────────────────────────────
app.use('/health', healthRouter);
app.use('/api/v1/stats', statsRouter);
app.use('/api/v1/worker', workerRouter);
app.use('/api/v1/activity', activityRouter);
app.use('/api/v1/api-config', apiConfigRouter);
app.use('/api/v1/services', servicesRouter);
app.use('/api/v1/accounts', accountsRouter);
app.use('/api/v1/tasks', tasksRouter);
app.use('/api/v1/browser', browserRouter);
app.use('/api/v1/analytics', analyticsRouter);

// 404
app.use((_req, res) => {
  res.status(404).json({ success: false, error: 'Not found' });
});

// Error handler
app.use(errorHandler);

// ── Bootstrap ───────────────────────────────────────────────
const httpServer = http.createServer(app);
initSocket(httpServer);

let orchestratorInterval: ReturnType<typeof setInterval> | null = null;

async function runOrchestratorTick() {
  try {
    const worker = await prisma.worker.findFirst({ orderBy: { createdAt: 'desc' } });
    if (worker?.state === WorkerState.RUNNING) {
      const settings = await SettingsService.getSettings();
      await PrSocialOrchestrator.autoTickForWorker(settings.batchPullCount);
    } else {
      // Even when worker is idle/paused, sweep expiring 10m assignments cleanly
      await PrSocialOrchestrator.sweepExpiringOrders();
    }
  } catch (err) {
    console.error('[orchestrator] tick error:', err);
  }
}

async function bootstrap() {
  try {
    await prisma.$connect();
    try {
      await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
      await prisma.$queryRawUnsafe('PRAGMA synchronous = NORMAL;');
      await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
      console.log('[db] Connected to SQLite (WAL mode)');
    } catch {
      console.log('[db] Connected to SQLite');
    }

    await AccountSessionService.resetStaleInProgressLogins();

    const existing = await prisma.worker.findFirst();
    if (!existing) {
      await prisma.worker.create({ data: { state: 'IDLE', concurrency: config.worker.concurrency } });
    }

    await prisma.activityLog.create({
      data: { level: 'INFO', source: 'system', message: 'Backend Auto Task Multi-Acc dimulai' },
    });

    orchestratorInterval = setInterval(() => {
      void runOrchestratorTick();
    }, 15_000);

    httpServer.listen(config.port, () => {
      console.log(`[server] Auto Task Multi-Acc backend running on http://localhost:${config.port}`);
      console.log(`[server] Environment: ${config.nodeEnv}`);
    });
  } catch (err) {
    console.error('[server] Failed to start:', err);
    process.exit(1);
  }
}

// ── Graceful shutdown ───────────────────────────────────────
async function shutdown(signal: string) {
  console.log(`\n[server] ${signal} received. Shutting down gracefully...`);
  if (orchestratorInterval) {
    clearInterval(orchestratorInterval);
    orchestratorInterval = null;
  }
  httpServer.close(async () => {
    await prisma.$disconnect();
    console.log('[server] Closed. Goodbye.');
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

bootstrap();
