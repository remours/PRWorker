import prisma from '../db';
import { AnalyticsOverview, TimeSeriesPoint, LogLevel } from '@pr-worker/shared';
import { subHours, format, startOfHour, endOfHour } from 'date-fns';

export class AnalyticsService {
  /**
   * Secret Sanitization: redacts tokens, authorization keys, passwords, and secrets
   */
  public static sanitizeString(input: string): string {
    if (!input || typeof input !== 'string') return input;

    return input
      // Redact Bearer tokens
      .replace(/Bearer\s+[A-Za-z0-9_\-\.]+/gi, 'Bearer [REDACTED]')
      // Redact PR.Social prsa_ API keys
      .replace(/prsa_[A-Za-z0-9_\-\.]+/gi, 'prsa_[REDACTED]')
      // Redact standard sk_ API keys
      .replace(/sk_[A-Za-z0-9_\-\.]+/gi, 'sk_[REDACTED]')
      // Redact api_token= / token= / secret= / password=
      .replace(/(api_token|token|secret|password|key|auth)=([^\s&"']+)/gi, '$1=[REDACTED]')
      // Redact JSON string values for sensitive keys: "token": "..."
      .replace(/("(?:api_token|token|secret|password|key|auth)":\s*")[^"]+(")/gi, '$1[REDACTED]$2');
  }

  /**
   * Deep sanitize object / record
   */
  public static sanitizeObject<T = any>(obj: T): T {
    if (!obj) return obj;

    if (typeof obj === 'string') {
      return this.sanitizeString(obj) as unknown as T;
    }

    if (Array.isArray(obj)) {
      return obj.map((item) => this.sanitizeObject(item)) as unknown as T;
    }

    if (typeof obj === 'object') {
      const sanitized: Record<string, any> = {};
      const sensitiveKeys = ['token', 'secret', 'password', 'apikey', 'auth', 'privatekey'];

      for (const [key, value] of Object.entries(obj)) {
        if (sensitiveKeys.some((k) => key.toLowerCase().includes(k))) {
          sanitized[key] = '[REDACTED]';
        } else {
          sanitized[key] = this.sanitizeObject(value);
        }
      }
      return sanitized as T;
    }

    return obj;
  }

  /**
   * Calculate aggregated metrics and 24-hour time series
   */
  public static async getOverview(): Promise<AnalyticsOverview> {
    const now = new Date();
    const past24h = subHours(now, 24);

    const [taskCounts, executions, errorLogs24h] = await Promise.all([
      prisma.task.groupBy({
        by: ['status'],
        _count: true,
      }),
      prisma.taskExecution.findMany({
        where: {
          endedAt: { not: null },
          createdAt: { gte: past24h },
        },
        select: { startedAt: true, endedAt: true, status: true },
      }),
      prisma.activityLog.findMany({
        where: {
          level: { in: ['ERROR', 'WARN'] },
          createdAt: { gte: past24h },
        },
        select: { source: true, level: true },
      }),
    ]);

    const countByStatus = Object.fromEntries(
      taskCounts.map((r) => [r.status, r._count])
    );

    const completed = countByStatus['COMPLETED'] ?? 0;
    const failed = countByStatus['FAILED'] ?? 0;
    const totalFinished = completed + failed;
    const successRate = totalFinished > 0 ? Math.round((completed / totalFinished) * 100) : 100;

    // Calculate average execution duration in milliseconds
    let totalDurationMs = 0;
    let measuredCount = 0;

    for (const ex of executions) {
      if (ex.endedAt && ex.startedAt) {
        const dur = ex.endedAt.getTime() - ex.startedAt.getTime();
        if (dur >= 0) {
          totalDurationMs += dur;
          measuredCount++;
        }
      }
    }

    const avgDurationMs = measuredCount > 0 ? Math.round(totalDurationMs / measuredCount) : 0;

    // Group errors by source
    const errorsBySource: Record<string, number> = {
      worker: 0,
      api: 0,
      browser: 0,
      system: 0,
    };

    let errorCount24h = 0;
    for (const log of errorLogs24h) {
      if (log.level === 'ERROR') errorCount24h++;
      const src = log.source.toLowerCase();
      errorsBySource[src] = (errorsBySource[src] || 0) + 1;
    }

    // Build 24h hourly time series data
    const timeSeries: TimeSeriesPoint[] = [];

    // Pre-fetch 24h tasks with completedAt
    const recentTasks = await prisma.task.findMany({
      where: {
        createdAt: { gte: past24h },
        status: { in: ['COMPLETED', 'FAILED'] },
      },
      select: { status: true, completedAt: true, createdAt: true },
    });

    for (let i = 23; i >= 0; i--) {
      const slotTime = subHours(now, i);
      const slotStart = startOfHour(slotTime);
      const slotEnd = endOfHour(slotTime);

      const inSlot = recentTasks.filter((t) => {
        const timeToCheck = t.completedAt || t.createdAt;
        return timeToCheck >= slotStart && timeToCheck <= slotEnd;
      });

      const slotCompleted = inSlot.filter((t) => t.status === 'COMPLETED').length;
      const slotFailed = inSlot.filter((t) => t.status === 'FAILED').length;

      timeSeries.push({
        time: format(slotTime, 'HH:mm'),
        completed: slotCompleted,
        failed: slotFailed,
      });
    }

    return {
      totalExecutions: executions.length,
      completedTasks: completed,
      failedTasks: failed,
      successRate,
      avgDurationMs,
      errorCount24h,
      errorsBySource,
      timeSeries,
    };
  }

  /**
   * Query activity logs with secret redaction
   */
  public static async getLogs(params: {
    page?: number;
    pageSize?: number;
    level?: string;
    source?: string;
    search?: string;
  }) {
    const page = Math.max(1, params.page || 1);
    const pageSize = Math.min(200, Math.max(1, params.pageSize || 50));
    const skip = (page - 1) * pageSize;

    const where: any = {};
    if (params.level && params.level !== 'ALL') {
      where.level = params.level;
    }
    if (params.source && params.source !== 'ALL') {
      where.source = params.source;
    }
    if (params.search) {
      where.OR = [
        { message: { contains: params.search } },
        { metadata: { contains: params.search } },
      ];
    }

    const [logs, total] = await Promise.all([
      prisma.activityLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
      }),
      prisma.activityLog.count({ where }),
    ]);

    const sanitizedLogs = logs.map((log) => {
      let parsedMetadata: any = undefined;
      if (log.metadata) {
        try {
          parsedMetadata = this.sanitizeObject(JSON.parse(log.metadata));
        } catch {
          parsedMetadata = this.sanitizeString(log.metadata);
        }
      }

      return {
        ...log,
        message: this.sanitizeString(log.message),
        metadata: parsedMetadata,
      };
    });

    return {
      logs: sanitizedLogs,
      total,
      page,
      pageSize,
    };
  }

  /**
   * Generate RFC-4180 compliant CSV stream of activity logs
   */
  public static async generateLogsCsv(params: {
    level?: string;
    source?: string;
    search?: string;
  }): Promise<string> {
    const where: any = {};
    if (params.level && params.level !== 'ALL') where.level = params.level;
    if (params.source && params.source !== 'ALL') where.source = params.source;
    if (params.search) {
      where.OR = [
        { message: { contains: params.search } },
        { metadata: { contains: params.search } },
      ];
    }

    const logs = await prisma.activityLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });

    const headers = ['ID', 'Timestamp', 'Level', 'Source', 'Message', 'Metadata'];
    const rows: string[] = [headers.map(escapeCsv).join(',')];

    for (const log of logs) {
      const sanitizedMsg = this.sanitizeString(log.message);
      const sanitizedMeta = log.metadata ? this.sanitizeString(log.metadata) : '';

      const row = [
        escapeCsv(log.id),
        escapeCsv(log.createdAt.toISOString()),
        escapeCsv(log.level),
        escapeCsv(log.source),
        escapeCsv(sanitizedMsg),
        escapeCsv(sanitizedMeta),
      ];

      rows.push(row.join(','));
    }

    return rows.join('\r\n');
  }
}

function escapeCsv(val: string): string {
  if (val === null || val === undefined) return '""';
  const str = String(val).replace(/"/g, '""');
  return `"${str}"`;
}
