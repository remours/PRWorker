import path from 'path';
import dotenv from 'dotenv';
dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../backend/.env') });
import axios from 'axios';
import { TASK_DEFAULTS, WorkerOperationalSettings, WorkerState } from '@pr-worker/shared';
import { InstagramExecutor } from './instagramExecutor';

const BACKEND_URL = (process.env.BACKEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
const POLL_INTERVAL_MS = 2500;
const HEARTBEAT_INTERVAL_MS = 5000;

let isShuttingDown = false;
let workerState: WorkerState = WorkerState.IDLE;
let maxConcurrency = 2;
let activeCount = 0;
let currentSettings: WorkerOperationalSettings | null = null;
const activeTasks = new Set<string>();

const api = axios.create({
  baseURL: `${BACKEND_URL}/api/v1`,
  timeout: 15_000,
});

async function sendHeartbeat() {
  try {
    const res = await api.post('/worker/heartbeat', {
      activeCount,
      pid: process.pid,
    });
    if (res.data?.success && res.data.data) {
      workerState = res.data.data.state;
      maxConcurrency = res.data.data.concurrency ?? 2;
      if (res.data.data.settings) {
        currentSettings = res.data.data.settings;
      }
    }
  } catch {
    // Backend may still be booting
  }
}

async function processTask(task: any, settings: WorkerOperationalSettings) {
  activeCount++;
  activeTasks.add(task.id);
  const startTime = Date.now();
  const label = task.assignedAccount ? `@${task.assignedAccount}` : task.id;
  console.log(`[worker] Slot acquired (${activeCount}/${maxConcurrency}) -> ${task.action || 'task'} ${label}`);

  try {
    const timeoutMs = TASK_DEFAULTS.TIMEOUT_MS;
    const outcome = await Promise.race([
      InstagramExecutor.executeTask(task, settings),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Task execution timed out after ${timeoutMs}ms`)), timeoutMs)
      ),
    ]);

    const duration = Date.now() - startTime;

    await api.post(`/worker/${task.id}/complete`, {
      result: {
        verified: outcome.verified,
        action: outcome.action,
        targetUrl: outcome.targetUrl,
        timestamp: outcome.timestamp,
        outcome: outcome.outcome,
        evidence: outcome.evidence,
      },
      executionLog: `${outcome.log}\nDuration: ${duration}ms`,
    });

    console.log(`[worker] Task ${task.id} (${label}) -> ${outcome.outcome} in ${duration}ms`);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown worker error';
    const isTransient = !task.externalOrderId && (errorMsg.includes('timed out') || errorMsg.includes('Network'));

    console.error(`[worker] Task ${task.id} failed: ${errorMsg}`);

    await api
      .post(`/worker/${task.id}/fail`, {
        errorMsg,
        retryable: isTransient,
        executionLog: `[${new Date().toISOString()}] Worker failure: ${errorMsg}`,
      })
      .catch(() => {});
  } finally {
    activeTasks.delete(task.id);
    activeCount--;
  }
}

async function pollLoop() {
  while (!isShuttingDown) {
    try {
      await sendHeartbeat();

      if (workerState === WorkerState.RUNNING && activeCount < maxConcurrency) {
        const availableSlots = maxConcurrency - activeCount;
        const leaseRes = await api.post('/worker/lease', { limit: availableSlots });
        const leasedTasks = leaseRes.data?.data || [];
        const settings: WorkerOperationalSettings =
          leaseRes.data?.settings ||
          currentSettings || {
            locale: 'id',
            executionMode: 'hybrid',
            browserChannel: 'chrome',
            headless: true,
            followEnabled: true,
            likeEnabled: true,
            followMaxPerHour: 12,
            followMaxPerDay: 100,
            likeMaxPerHour: 15,
            likeMaxPerDay: 120,
            igCooldownMinutes: 65,
            followDelayMinSec: 10,
            followDelayMaxSec: 18,
            likeDelayMinSec: 2,
            likeDelayMaxSec: 5,
            batchPullCount: 50,
            ttlSafetyMarginSec: 90,
            useSingleModeFallback: true,
          };

        for (const task of leasedTasks) {
          if (activeCount < maxConcurrency) {
            void processTask(task, settings);
          }
        }
      }
    } catch {
      // Tolerate transient backend downtime
    }

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

async function bootstrap() {
  console.log('[worker] Auto Task Playwright & PR.Social Worker Engine starting...');
  console.log(`[worker] Backend endpoint: ${BACKEND_URL}`);

  try {
    await api.post('/worker/recover');
    console.log('[worker] Crash recovery check completed.');
  } catch {
    console.log('[worker] Waiting for backend to finish booting...');
  }

  setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);
  void pollLoop();
}

async function shutdown(signal: string) {
  console.log(`\n[worker] ${signal} received. Waiting for ${activeCount} running task(s)...`);
  isShuttingDown = true;

  const deadline = Date.now() + 10_000;
  while (activeCount > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  await InstagramExecutor.closeAll();
  console.log('[worker] Worker cleanly stopped.');
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

void bootstrap();
