import prisma from '../db';
import { SAFETY_DEFAULTS, WorkerOperationalSettings } from '@pr-worker/shared';

const OPERATIONAL_SETTINGS_KEY = 'operational_settings';
const RUNTIME_METRICS_KEY = 'runtime_metrics';

export const DEFAULT_OPERATIONAL_SETTINGS: WorkerOperationalSettings = {
  locale: 'id',
  executionMode: 'hybrid',
  browserChannel: 'chrome',
  headless: true,
  followEnabled: true,
  likeEnabled: true,
  followMaxPerHour: SAFETY_DEFAULTS.FOLLOW_MAX_PER_HOUR,
  followMaxPerDay: SAFETY_DEFAULTS.FOLLOW_MAX_PER_DAY,
  likeMaxPerHour: SAFETY_DEFAULTS.LIKE_MAX_PER_HOUR,
  likeMaxPerDay: SAFETY_DEFAULTS.LIKE_MAX_PER_DAY,
  igCooldownMinutes: SAFETY_DEFAULTS.IG_COOLDOWN_MINUTES,
  followDelayMinSec: SAFETY_DEFAULTS.FOLLOW_DELAY_MIN_SEC,
  followDelayMaxSec: SAFETY_DEFAULTS.FOLLOW_DELAY_MAX_SEC,
  likeDelayMinSec: SAFETY_DEFAULTS.LIKE_DELAY_MIN_SEC,
  likeDelayMaxSec: SAFETY_DEFAULTS.LIKE_DELAY_MAX_SEC,
  batchPullCount: SAFETY_DEFAULTS.BATCH_PULL_COUNT,
  ttlSafetyMarginSec: SAFETY_DEFAULTS.TTL_SAFETY_MARGIN_SEC,
  useSingleModeFallback: true,
  extensionUsername: '',
};

export interface RuntimeMetrics {
  earnedSession: number;
  sessionStartedAt: string;
}

export class SettingsService {
  private static cachedSettings: WorkerOperationalSettings | null = null;

  public static async getSettings(): Promise<WorkerOperationalSettings> {
    if (this.cachedSettings) {
      return { ...this.cachedSettings };
    }

    const row = await prisma.systemSetting.findUnique({
      where: { key: OPERATIONAL_SETTINGS_KEY },
    });

    if (!row) {
      this.cachedSettings = { ...DEFAULT_OPERATIONAL_SETTINGS };
      return { ...this.cachedSettings };
    }

    try {
      const parsed = JSON.parse(row.value) as Partial<WorkerOperationalSettings>;
      this.cachedSettings = this.normalize({ ...DEFAULT_OPERATIONAL_SETTINGS, ...parsed });
    } catch {
      this.cachedSettings = { ...DEFAULT_OPERATIONAL_SETTINGS };
    }

    return { ...this.cachedSettings };
  }

  public static async updateSettings(
    partial: Partial<WorkerOperationalSettings>
  ): Promise<WorkerOperationalSettings> {
    const current = await this.getSettings();
    const merged = this.normalize({ ...current, ...partial });

    await prisma.systemSetting.upsert({
      where: { key: OPERATIONAL_SETTINGS_KEY },
      create: {
        key: OPERATIONAL_SETTINGS_KEY,
        value: JSON.stringify(merged),
      },
      update: {
        value: JSON.stringify(merged),
      },
    });

    this.cachedSettings = merged;
    return { ...merged };
  }

  private static normalize(s: WorkerOperationalSettings): WorkerOperationalSettings {
    const rawFollowHour = Math.round(s.followMaxPerHour);
    const followMaxPerHour = rawFollowHour <= 0 ? 0 : Math.min(100, rawFollowHour);
    const rawFollowDay = Math.round(s.followMaxPerDay);
    const followMaxPerDay = rawFollowDay <= 0 ? 0 : Math.min(1000, Math.max(followMaxPerHour, rawFollowDay));
    const rawLikeHour = Math.round(s.likeMaxPerHour);
    const likeMaxPerHour = rawLikeHour <= 0 ? 0 : Math.min(150, rawLikeHour);
    const rawLikeDay = Math.round(s.likeMaxPerDay);
    const likeMaxPerDay = rawLikeDay <= 0 ? 0 : Math.min(1000, Math.max(likeMaxPerHour, rawLikeDay));

    const followDelayMinSec = Math.min(300, Math.max(2, Math.round(s.followDelayMinSec)));
    const followDelayMaxSec = Math.min(600, Math.max(followDelayMinSec, Math.round(s.followDelayMaxSec)));
    const likeDelayMinSec = Math.min(120, Math.max(1, Math.round(s.likeDelayMinSec)));
    const likeDelayMaxSec = Math.min(300, Math.max(likeDelayMinSec, Math.round(s.likeDelayMaxSec)));

    return {
      ...s,
      followMaxPerHour,
      followMaxPerDay,
      likeMaxPerHour,
      likeMaxPerDay,
      followDelayMinSec,
      followDelayMaxSec,
      likeDelayMinSec,
      likeDelayMaxSec,
      igCooldownMinutes: Math.min(360, Math.max(1, Math.round(s.igCooldownMinutes))),
      batchPullCount: Math.min(200, Math.max(1, Math.round(s.batchPullCount))),
      ttlSafetyMarginSec: Math.min(300, Math.max(15, Math.round(s.ttlSafetyMarginSec))),
    };
  }

  public static async getRuntimeMetrics(): Promise<RuntimeMetrics> {
    const row = await prisma.systemSetting.findUnique({
      where: { key: RUNTIME_METRICS_KEY },
    });
    if (!row) {
      return { earnedSession: 0, sessionStartedAt: new Date().toISOString() };
    }
    try {
      return JSON.parse(row.value) as RuntimeMetrics;
    } catch {
      return { earnedSession: 0, sessionStartedAt: new Date().toISOString() };
    }
  }

  public static async resetSessionMetrics(): Promise<RuntimeMetrics> {
    const next: RuntimeMetrics = {
      earnedSession: 0,
      sessionStartedAt: new Date().toISOString(),
    };
    await prisma.systemSetting.upsert({
      where: { key: RUNTIME_METRICS_KEY },
      create: { key: RUNTIME_METRICS_KEY, value: JSON.stringify(next) },
      update: { value: JSON.stringify(next) },
    });
    return next;
  }

  public static async addSessionReward(amount: number): Promise<RuntimeMetrics> {
    if (!Number.isFinite(amount) || amount <= 0) {
      return this.getRuntimeMetrics();
    }
    const current = await this.getRuntimeMetrics();
    const next: RuntimeMetrics = {
      earnedSession: Number((current.earnedSession + amount).toFixed(6)),
      sessionStartedAt: current.sessionStartedAt || new Date().toISOString(),
    };
    await prisma.systemSetting.upsert({
      where: { key: RUNTIME_METRICS_KEY },
      create: { key: RUNTIME_METRICS_KEY, value: JSON.stringify(next) },
      update: { value: JSON.stringify(next) },
    });
    return next;
  }
}
