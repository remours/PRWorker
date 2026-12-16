import prisma from '../db';
import { LogLevel, TaskStatus } from '@pr-worker/shared';
import { broadcastStats } from '../socket';
import { SettingsService } from './settingsService';

export interface VerifiedTaskResult {
  verified: boolean;
  action: string;
  targetUrl?: string;
  timestamp: string;
  outcome?: string;
  metrics?: Record<string, unknown>;
  evidence: Record<string, unknown>;
}

export interface LeaseFilterOptions {
  forRunner?: 'worker' | 'extension';
  extensionUsername?: string;
}

export class QueueService {
  /**
   * Recover tasks left in PROCESSING state after a process crash or restart
   */
  public static async recoverInterruptedTasks(): Promise<number> {
    const interrupted = await prisma.task.findMany({
      where: { status: TaskStatus.PROCESSING },
    });

    let recoveredCount = 0;

    for (const task of interrupted) {
      const nextRetry = task.retryCount + 1;
      const willRetry = nextRetry <= task.maxRetries;

      if (willRetry) {
        await prisma.task.update({
          where: { id: task.id },
          data: {
            status: TaskStatus.PENDING,
            retryCount: nextRetry,
            errorMsg: 'Recovered from unexpected process interruption',
            startedAt: null,
          },
        });

        await prisma.taskExecution.create({
          data: {
            taskId: task.id,
            status: TaskStatus.PENDING,
            startedAt: task.startedAt || new Date(),
            endedAt: new Date(),
            log: `Job recovered after restart. Scheduling retry attempt ${nextRetry}/${task.maxRetries}.`,
          },
        });
      } else {
        await prisma.task.update({
          where: { id: task.id },
          data: {
            status: TaskStatus.FAILED,
            errorMsg: 'Process interrupted and maximum retries exceeded',
            completedAt: new Date(),
          },
        });

        await prisma.taskExecution.create({
          data: {
            taskId: task.id,
            status: TaskStatus.FAILED,
            startedAt: task.startedAt || new Date(),
            endedAt: new Date(),
            log: 'Job aborted: interrupted and reached maximum retry threshold.',
          },
        });
      }

      recoveredCount++;
    }

    if (recoveredCount > 0) {
      await prisma.activityLog.create({
        data: {
          level: LogLevel.WARN,
          source: 'worker',
          message: `Crash recovery: restored ${recoveredCount} orphaned in-progress task(s)`,
        },
      });
      await broadcastStats();
    }

    return recoveredCount;
  }

  /**
   * Atomically leases up to `limit` pending tasks ordered by priority and age,
   * guaranteeing:
   * - At most ONE concurrent PROCESSING task per IG account
   * - Account is not on cooldown (`cooldownUntil`)
   * - Execution mode & session eligibility match runner capability
   */
  public static async leaseTasks(limit: number, options?: LeaseFilterOptions): Promise<any[]> {
    if (limit <= 0) return [];

    const now = new Date();
    const settings = options?.forRunner ? await SettingsService.getSettings() : null;

    return await prisma.$transaction(async (tx) => {
      const activeProcessing = await tx.task.findMany({
        where: { status: TaskStatus.PROCESSING },
        select: { accountId: true, assignedAccount: true },
      });

      const busyAccounts = new Set<string>();
      for (const p of activeProcessing) {
        if (p.accountId) busyAccounts.add(`id:${p.accountId}`);
        if (p.assignedAccount) busyAccounts.add(`user:${p.assignedAccount.toLowerCase()}`);
      }

      const candidates = await tx.task.findMany({
        where: {
          status: TaskStatus.PENDING,
          AND: [
            { OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }] },
            { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          ],
        },
        orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
        take: Math.max(limit * 5, 25),
        include: {
          service: true,
          account: true,
        },
      });

      if (candidates.length === 0) return [];

      const picked: typeof candidates = [];

      for (const task of candidates) {
        if (picked.length >= limit) break;

        if (task.accountId && busyAccounts.has(`id:${task.accountId}`)) continue;
        if (task.assignedAccount && busyAccounts.has(`user:${task.assignedAccount.toLowerCase()}`)) continue;

        if (task.account?.cooldownUntil && task.account.cooldownUntil > now) {
          continue;
        }

        // Apply runner routing rules only when explicitly leased by worker/extension runner
        if (options?.forRunner && task.externalOrderId && task.account) {
          const mode = settings?.executionMode || 'hybrid';
          const isPlaywrightReady = task.account.sessionStatus === 'logged_in';

          if (options.forRunner === 'worker') {
            if (mode === 'extension') continue;
            if (!isPlaywrightReady) continue;
          } else if (options.forRunner === 'extension') {
            if (mode === 'playwright') continue;
            const extUser = (options.extensionUsername || settings?.extensionUsername || '')
              .replace(/^@+/, '')
              .trim()
              .toLowerCase();
            if (extUser && task.account.username.toLowerCase() !== extUser) {
              continue;
            }
          }
        }

        picked.push(task);
        if (task.accountId) busyAccounts.add(`id:${task.accountId}`);
        if (task.assignedAccount) busyAccounts.add(`user:${task.assignedAccount.toLowerCase()}`);
      }

      if (picked.length === 0) return [];

      const ids = picked.map((t) => t.id);

      await tx.task.updateMany({
        where: { id: { in: ids } },
        data: {
          status: TaskStatus.PROCESSING,
          startedAt: now,
        },
      });

      return picked.map((t) => ({
        ...t,
        status: TaskStatus.PROCESSING,
        startedAt: now,
      }));
    });
  }

  /**
   * Completes a task with verified evidence and applies human-like action delay to same-account tasks
   */
  public static async completeTask(
    taskId: string,
    result: VerifiedTaskResult,
    executionLog: string
  ) {
    if (!result || !result.verified) {
      throw new Error('Task completion rejected: verified evidence is required.');
    }

    const completedAt = new Date();
    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: { service: true, account: true },
    });

    if (!task) throw new Error(`Task ${taskId} not found`);

    const updated = await prisma.task.update({
      where: { id: taskId },
      data: {
        status: TaskStatus.COMPLETED,
        result: JSON.stringify(result),
        completedAt,
        errorMsg: null,
      },
    });

    await prisma.taskExecution.create({
      data: {
        taskId,
        status: TaskStatus.COMPLETED,
        startedAt: task.startedAt || completedAt,
        endedAt: completedAt,
        log: executionLog,
      },
    });

    await prisma.activityLog.create({
      data: {
        level: LogLevel.INFO,
        source: 'worker',
        message: `Task selesai: ${task.assignedAccount ? '@' + task.assignedAccount + ' ' : ''}${task.action || result.action} (${result.outcome || 'verified'})`,
        metadata: JSON.stringify({ verified: result.verified, taskId, externalOrderId: task.externalOrderId }),
      },
    });

    // Enforce safety delay between two actions of the SAME account
    if (task.accountId) {
      const settings = await SettingsService.getSettings();
      const serviceDelay = task.service?.delaySeconds ?? 5;

      let minSec = serviceDelay;
      let maxSec = serviceDelay;

      if (task.action === 'like' || task.action === 'confirm_post') {
        minSec = Math.max(serviceDelay, settings.likeDelayMinSec);
        maxSec = Math.max(minSec, settings.likeDelayMaxSec);
      } else if (task.action === 'follow') {
        minSec = Math.max(serviceDelay, settings.followDelayMinSec);
        maxSec = Math.max(minSec, settings.followDelayMaxSec);
      } else if (task.service?.metadata) {
        try {
          const meta = JSON.parse(task.service.metadata);
          const metaDelay = meta.delay || meta.requirements?.cooldownSeconds || 5;
          minSec = metaDelay;
          maxSec = metaDelay + 3;
        } catch {}
      }

      const spanMs = Math.max(0, (maxSec - minSec) * 1000);
      const delayMs = minSec * 1000 + Math.floor(Math.random() * (spanMs + 1));
      const delayUntil = new Date(Date.now() + delayMs);

      await prisma.account.update({
        where: { id: task.accountId },
        data: { lastTaskAt: completedAt },
      });

      await prisma.task.updateMany({
        where: {
          accountId: task.accountId,
          status: TaskStatus.PENDING,
          id: { not: taskId },
        },
        data: {
          scheduledAt: delayUntil,
        },
      });
    }

    await broadcastStats();
    return updated;
  }

  /**
   * Handles task execution failure with exponential retry
   */
  public static async failTask(
    taskId: string,
    errorMsg: string,
    retryable: boolean,
    executionLog: string
  ) {
    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) throw new Error(`Task ${taskId} not found`);

    const now = new Date();
    const nextRetry = task.retryCount + 1;
    const shouldRetry = retryable && nextRetry <= task.maxRetries;

    if (shouldRetry) {
      const baseDelayMs = Math.min(300_000, 5000 * Math.pow(2, task.retryCount));
      const jitterMs = Math.floor(Math.random() * 2000);
      const delayMs = baseDelayMs + jitterMs;
      const scheduledAt = new Date(Date.now() + delayMs);

      await prisma.task.update({
        where: { id: taskId },
        data: {
          status: TaskStatus.PENDING,
          retryCount: nextRetry,
          errorMsg,
          scheduledAt,
          startedAt: null,
        },
      });

      await prisma.taskExecution.create({
        data: {
          taskId,
          status: TaskStatus.PENDING,
          startedAt: task.startedAt || now,
          endedAt: now,
          log: `Attempt ${nextRetry}/${task.maxRetries} failed: ${errorMsg}\nNext attempt scheduled in ${Math.round(delayMs / 1000)}s.\n${executionLog}`,
        },
      });

      await prisma.activityLog.create({
        data: {
          level: LogLevel.WARN,
          source: 'worker',
          message: `Task ${taskId} gagal sementara, retry ${nextRetry}/${task.maxRetries}: ${errorMsg}`,
        },
      });
    } else {
      await prisma.task.update({
        where: { id: taskId },
        data: {
          status: TaskStatus.FAILED,
          errorMsg,
          completedAt: now,
        },
      });

      await prisma.taskExecution.create({
        data: {
          taskId,
          status: TaskStatus.FAILED,
          startedAt: task.startedAt || now,
          endedAt: now,
          log: `Task execution failed permanently: ${errorMsg}\n${executionLog}`,
        },
      });

      await prisma.activityLog.create({
        data: {
          level: LogLevel.ERROR,
          source: 'worker',
          message: `Task ${taskId} gagal permanen: ${errorMsg}`,
        },
      });
    }

    await broadcastStats();
  }

  /**
   * Cancel task locally
   */
  public static async cancelTask(taskId: string, reason = 'Cancelled by operator', reportStatus?: string) {
    const task = await prisma.task.update({
      where: { id: taskId },
      data: {
        status: TaskStatus.CANCELLED,
        completedAt: new Date(),
        errorMsg: reason,
        ...(reportStatus ? { reportStatus } : {}),
      },
    });

    await prisma.activityLog.create({
      data: {
        level: LogLevel.INFO,
        source: 'worker',
        message: `Task ${taskId} dibatalkan (${reason})`,
      },
    });

    await broadcastStats();
    return task;
  }

  /**
   * Re-enqueue failed or cancelled task
   */
  public static async retryTask(taskId: string) {
    const task = await prisma.task.update({
      where: { id: taskId },
      data: {
        status: TaskStatus.PENDING,
        retryCount: 0,
        errorMsg: null,
        scheduledAt: null,
        startedAt: null,
        completedAt: null,
      },
    });

    await prisma.activityLog.create({
      data: {
        level: LogLevel.INFO,
        source: 'worker',
        message: `Task ${taskId} dijadwalkan ulang`,
      },
    });

    await broadcastStats();
    return task;
  }
}
