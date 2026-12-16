import prisma from '../db';
import { DashboardStats, TaskStatus, WorkerState } from '@pr-worker/shared';
import { ApiConfigService } from './apiConfigService';
import { SettingsService } from './settingsService';

export class StatsService {
  public static async getDashboardStats(): Promise<DashboardStats> {
    const now = new Date();
    const hourAgo = new Date(now.getTime() - 3600_000);
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const [
      totalAccounts,
      linkedAccounts,
      confirmedAccounts,
      loggedInAccounts,
      cooldownAccountsCount,
      availableServices,
      taskCounts,
      onCheckOrders,
      settledTodayAgg,
      followHourCount,
      likeHourCount,
      workerRecord,
      apiConfigRow,
      browserSession,
      settings,
      runtimeMetrics,
      client,
    ] = await Promise.all([
      prisma.account.count(),
      prisma.account.count({ where: { remoteStatus: 'active', status: 'ACTIVE' } }),
      prisma.account.count({ where: { remoteStatus: 'active', confirmState: 'confirmed' } }),
      prisma.account.count({ where: { sessionStatus: 'logged_in' } }),
      prisma.account.count({ where: { cooldownUntil: { gt: now } } }),
      prisma.service.count({ where: { enabled: true } }),
      prisma.task.groupBy({ by: ['status'], _count: true }),
      prisma.task.count({ where: { reportStatus: 'on_check' } }),
      prisma.task.aggregate({
        where: {
          status: TaskStatus.COMPLETED,
          reportStatus: { in: ['settled', 'on_check'] },
          completedAt: { gte: startOfToday },
        },
        _count: true,
        _sum: { reward: true },
      }),
      prisma.accountActionLog.count({
        where: {
          action: 'follow',
          outcome: { in: ['followed', 'already'] },
          createdAt: { gte: hourAgo },
        },
      }),
      prisma.accountActionLog.count({
        where: {
          action: { in: ['like', 'confirm_post'] },
          outcome: { in: ['liked', 'already'] },
          createdAt: { gte: hourAgo },
        },
      }),
      prisma.worker.findFirst({ orderBy: { createdAt: 'desc' } }),
      prisma.apiConfiguration.findFirst({ where: { name: 'default' } }),
      prisma.browserSession.findFirst({ orderBy: { createdAt: 'desc' } }),
      SettingsService.getSettings(),
      SettingsService.getRuntimeMetrics(),
      ApiConfigService.getClient(),
    ]);

    const countByStatus = Object.fromEntries(taskCounts.map((r) => [r.status, r._count]));

    return {
      totalAccounts,
      linkedAccounts,
      confirmedAccounts,
      loggedInAccounts,
      cooldownAccountsCount,
      availableServices,
      totalTasks: Object.values(countByStatus).reduce((a, b) => a + b, 0),
      pendingTasks: countByStatus['PENDING'] ?? 0,
      completedTasks: countByStatus['COMPLETED'] ?? 0,
      failedTasks: countByStatus['FAILED'] ?? 0,
      onCheckOrders,
      settledOrdersToday: settledTodayAgg._count || 0,
      earnedToday: Number((settledTodayAgg._sum.reward || 0).toFixed(6)),
      earnedSession: runtimeMetrics.earnedSession || 0,
      followThisHour: followHourCount,
      likeThisHour: likeHourCount,
      workerState: (workerRecord?.state as WorkerState) ?? WorkerState.IDLE,
      browserConnected: browserSession?.status === 'connected',
      apiConnected: Boolean(apiConfigRow?.token || client.hasToken() || client.mockMode),
      mockMode: client.mockMode,
      executionMode: settings.executionMode,
      serviceCooldowns: client.getAllServiceCooldowns(),
      uptime: process.uptime(),
    };
  }
}
