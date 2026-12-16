import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '@/components/layout/Topbar';
import { PulseWaveGraphic } from '@/components/brand/RhythmLogo';
import { useStatsStore } from '@/store/useStatsStore';
import { useWorkerStore } from '@/store/useWorkerStore';
import { useActivityStore } from '@/store/useActivityStore';
import { useI18nStore, useT } from '@/lib/i18n';
import api from '@/lib/api';
import { cn, formatNumber } from '@/lib/utils';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { TimeSeriesPoint, WorkerState } from '@pr-worker/shared';
import { format } from 'date-fns';

function formatCompactDuration(seconds: number, locale: 'id' | 'en'): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const hUnit = locale === 'id' ? 'j' : 'h';
  if (h > 0) return `${h}${hUnit} ${m}m`;
  if (m > 0) return `${m}m ${s}d`;
  return `${s}${locale === 'id' ? 'd' : 's'}`;
}

export function Dashboard() {
  const { stats, setStats, lastOrderUpdateAt } = useStatsStore();
  const { state: workerState, setWorkerStatus } = useWorkerStore();
  const { logs, setLogs } = useActivityStore();
  const { locale } = useI18nStore();
  const t = useT();

  const [chartData, setChartData] = useState<TimeSeriesPoint[]>([]);
  const [successRate, setSuccessRate] = useState<number>(100);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [workerError, setWorkerError] = useState<string | null>(null);

  async function loadAll() {
    api.get('/stats').then((r) => setStats(r.data.data)).catch(() => { });
    api.get('/activity?pageSize=20').then((r) => setLogs(r.data.data || [])).catch(() => { });
    api
      .get('/analytics/overview')
      .then((r) => {
        if (r.data.data) {
          setChartData(r.data.data.timeSeries || []);
          setSuccessRate(r.data.data.successRate ?? 100);
        }
      })
      .catch(() => { });
    api
      .get('/worker/status')
      .then((r) => {
        if (r.data?.data) {
          const d = r.data.data;
          setWorkerStatus(d.state, d.pendingCount ?? 0, d.processingCount ?? 0);
        }
      })
      .catch(() => { });
  }

  useEffect(() => {
    loadAll();
  }, [lastOrderUpdateAt]);

  async function handleQuickSyncServices() {
    setActionBusy('sync');
    await api.post('/services/sync').catch(() => { });
    await loadAll();
    setActionBusy(null);
  }

  async function handleQuickPullOrders() {
    setActionBusy('pull');
    await api.post('/tasks/pull', { count: 25 }).catch(() => { });
    await loadAll();
    setActionBusy(null);
  }

  async function handleWorkerPrimary() {
    try {
      setWorkerError(null);
      setActionBusy('worker');
      if (workerState === WorkerState.RUNNING) {
        await api.post('/worker/pause');
      } else if (workerState === WorkerState.PAUSED) {
        await api.post('/worker/resume');
      } else {
        await api.post('/worker/start');
      }
      await loadAll();
    } catch (err: unknown) {
      setWorkerError(err instanceof Error ? err.message : 'Gagal mengubah status worker');
    } finally {
      setActionBusy(null);
    }
  }

  async function handleWorkerStop() {
    try {
      setWorkerError(null);
      setActionBusy('stop');
      await api.post('/worker/stop');
      await loadAll();
    } catch (err: unknown) {
      setWorkerError(err instanceof Error ? err.message : 'Gagal menghentikan worker');
    } finally {
      setActionBusy(null);
    }
  }

  const readyAccounts = stats.loggedInAccounts ?? 0;
  const linkedAccounts = stats.linkedAccounts ?? stats.totalAccounts;
  const settledToday = stats.settledOrdersToday ?? stats.completedTasks;
  const totalOrdersPool = Math.max(settledToday + (stats.onCheckOrders ?? 0), stats.completedTasks);
  const readyPct = Math.min(100, Math.max(2, Math.round((readyAccounts / 500) * 100)));
  const isRunning = workerState === WorkerState.RUNNING;
  const canStop = workerState !== WorkerState.IDLE && workerState !== WorkerState.STOPPED;

  const workerStatusText =
    workerState === WorkerState.RUNNING
      ? `${t.nav.running} · ${formatCompactDuration(stats.uptime || 0, locale)}`
      : workerState === WorkerState.PAUSED
        ? t.nav.paused
        : workerState === WorkerState.ERROR
          ? t.nav.error
          : workerState === WorkerState.STOPPED
            ? t.nav.stopped
            : t.nav.idle;

  const heroTitle =
    (stats.cooldownAccountsCount ?? 0) > 0
      ? t.dashboard.titleCooldown
      : t.dashboard.title;

  const heroSubtitle =
    locale === 'id'
      ? `${t.dashboard.subtitle} ${readyAccounts} akun siap, ${stats.pendingTasks} order menunggu.`
      : `${t.dashboard.subtitle} ${readyAccounts} ready accounts, ${stats.pendingTasks} orders waiting.`;

  const primaryWorkerLabel = isRunning
    ? t.dashboard.pauseWorker
    : workerState === WorkerState.PAUSED
      ? t.dashboard.resumeWorker
      : t.dashboard.startWorker;

  return (
    <>
      <Topbar title={heroTitle} subtitle={heroSubtitle} showStatusPills />

      <main className="flex-1 overflow-y-auto px-5 lg:px-8 pb-8 pt-2 space-y-5">
        {(stats.cooldownAccountsCount ?? 0) > 0 && (
          <div className="rounded-[18px] bg-status-warn-bg text-status-warn px-4 py-3 text-xs sm:text-sm font-medium">
            {stats.cooldownAccountsCount} {t.dashboard.cooldownWarning}.
          </div>
        )}

        {workerError && (
          <div className="rounded-[18px] bg-status-danger-bg text-status-danger px-4 py-3 text-xs sm:text-sm font-medium">
            {workerError}
          </div>
        )}

        {/* Asymmetric Top 4-Card Row */}
        <section
          aria-label="Ringkasan utama"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-[1.35fr_1fr_1fr_1fr] gap-4"
        >
          {/* 1. Forest Hero Worker Card */}
          <div className="rhythm-card-hero flex flex-col justify-between gap-4 min-h-[172px]">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-forest-muted font-medium">{t.nav.workerStatus}</span>
              <span
                className={cn(
                  'font-mono font-medium',
                  isRunning ? 'text-lime' : 'text-forest-muted'
                )}
              >
                {workerStatusText}
              </span>
            </div>

            <PulseWaveGraphic active={isRunning} className="my-1" />

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleWorkerPrimary}
                disabled={actionBusy !== null}
                className="btn-lime w-full px-2 text-xs sm:text-sm font-semibold"
              >
                {primaryWorkerLabel}
              </button>

              <button
                type="button"
                onClick={handleWorkerStop}
                disabled={!canStop || actionBusy !== null}
                className="inline-flex items-center justify-center min-h-[44px] px-2 rounded-[10px] border border-forest-border bg-white/10 text-forest-ink text-xs sm:text-sm font-medium hover:bg-white/15 transition-colors disabled:opacity-40"
              >
                {t.dashboard.stopWorker}
              </button>

              <Link
                to="/worker"
                className="inline-flex items-center justify-center min-h-[44px] px-2 rounded-[10px] border border-forest-border bg-white/10 text-forest-ink text-xs sm:text-sm font-medium hover:bg-white/15 transition-colors"
              >
                {t.dashboard.openWorker}
              </Link>
            </div>
          </div>

          {/* 2. Lime Highlight Card — Akun Siap */}
          <div className="rhythm-card-lime flex flex-col justify-between gap-4 min-h-[172px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium opacity-80">
                {t.dashboard.activeIgAccounts}
              </span>
              {linkedAccounts > readyAccounts && (
                <span className="text-[11px] font-mono opacity-75">
                  {linkedAccounts} {t.dashboard.linkedSub}
                </span>
              )}
            </div>

            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-4xl font-bold tracking-tight">
                {formatNumber(readyAccounts)}
              </span>
              <span className="font-mono text-base opacity-65">/ 500</span>
            </div>

            <div className="w-full h-1.5 rounded-full bg-[var(--lime-track)] relative overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--lime-card-ink)] transition-all"
                style={{ width: `${readyAccounts === 0 ? 3 : readyPct}%` }}
              />
            </div>
          </div>

          {/* 3. White Surface Card — Order Selesai */}
          <div className="rhythm-card flex flex-col justify-between gap-4 min-h-[172px]">
            <span className="text-xs font-medium text-muted">{t.dashboard.settledOrders}</span>

            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-4xl font-bold text-ink tracking-tight">
                {formatNumber(settledToday)}
              </span>
              <span className="font-mono text-base text-muted">
                / {formatNumber(totalOrdersPool)}
              </span>
            </div>

            <p className="text-xs font-medium text-emerald-text">
              {t.dashboard.successRate} {successRate}% · {formatNumber(stats.pendingTasks)}{' '}
              {t.dashboard.pendingSub}
            </p>
          </div>

          {/* 4. White Surface Card — Estimasi Hari Ini */}
          <div className="rhythm-card flex flex-col justify-between gap-4 min-h-[172px]">
            <span className="text-xs font-medium text-muted">{t.dashboard.todayEarnings}</span>

            <div className="font-mono text-3xl sm:text-[34px] font-bold text-emerald-text tracking-tight">
              ${(stats.earnedToday ?? 0).toFixed(4)}
            </div>

            <p className="text-xs text-muted font-mono">
              {t.dashboard.followLabel} {stats.followThisHour ?? 0} · {t.dashboard.likeLabel}{' '}
              {stats.likeThisHour ?? 0}{' '}
              {locale === 'id' ? 'jam ini' : 'this hr'}
            </p>
          </div>
        </section>

        {/* Bottom 2-Column Row: Throughput Chart + Activity Feed */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
          {/* 24h Throughput Chart */}
          <div className="rhythm-card xl:col-span-8 flex flex-col justify-between p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
              <div>
                <h2 className="font-display text-base font-bold text-ink">
                  {t.dashboard.throughputTitle}
                </h2>
                <p className="text-xs text-muted mt-0.5">
                  {t.dashboard.sessionSub}: ${(stats.earnedSession ?? 0).toFixed(4)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleQuickSyncServices}
                  disabled={actionBusy !== null}
                  className="btn-surface text-xs sm:text-sm"
                >
                  {t.dashboard.syncServices}
                </button>
                <button
                  type="button"
                  onClick={handleQuickPullOrders}
                  disabled={actionBusy !== null}
                  className="btn-forest text-xs sm:text-sm"
                >
                  {t.dashboard.pullOrders}
                </button>
              </div>
            </div>

            <div className="h-[270px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} barGap={6}>
                  <CartesianGrid strokeDasharray="0" vertical={false} stroke="var(--border)" />
                  <XAxis
                    dataKey="time"
                    stroke="var(--muted)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    fontFamily="JetBrains Mono"
                  />
                  <YAxis
                    stroke="var(--muted)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    allowDecimals={false}
                    fontFamily="JetBrains Mono"
                  />
                  <Tooltip
                    cursor={{ fill: 'var(--surface-hover)' }}
                    contentStyle={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                      borderRadius: '14px',
                      color: 'var(--ink)',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="completed"
                    name={t.dashboard.completedLegend}
                    fill="var(--green)"
                    radius={[8, 8, 8, 8]}
                    maxBarSize={16}
                  />
                  <Bar
                    dataKey="failed"
                    name={t.dashboard.failedLegend}
                    fill="var(--danger)"
                    radius={[8, 8, 8, 8]}
                    maxBarSize={16}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Recent Activity Feed */}
          <div className="rhythm-card xl:col-span-4 flex flex-col p-6">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="font-display text-base font-bold text-ink">
                {t.dashboard.recentActivity}
              </h2>
              <Link
                to="/logs"
                className="inline-flex items-center min-h-[44px] px-2 text-xs font-medium text-emerald-text underline underline-offset-4 hover:opacity-80"
              >
                {t.dashboard.viewAllLogs}
              </Link>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 max-h-[300px] pr-1">
              {logs.length === 0 ? (
                <p className="text-xs text-muted py-12 text-center">{t.dashboard.noLogs}</p>
              ) : (
                logs.map((entry) => {
                  const hasMeta = entry.metadata && Object.keys(entry.metadata).length > 0;
                  const isExpanded = expandedLogId === entry.id;
                  const cardTone =
                    entry.level === 'WARN'
                      ? 'bg-status-warn-bg text-status-warn'
                      : entry.level === 'ERROR'
                        ? 'bg-status-danger-bg text-status-danger'
                        : 'bg-surface-subtle text-ink';
                  const levelTone =
                    entry.level === 'WARN'
                      ? 'text-status-warn'
                      : entry.level === 'ERROR'
                        ? 'text-status-danger'
                        : 'text-emerald-text';

                  return (
                    <div key={entry.id} className={cn('rounded-[16px] p-3.5 text-xs space-y-1.5', cardTone)}>
                      <div className="flex items-center justify-between gap-2">
                        <span className={cn('font-mono font-semibold tracking-wide', levelTone)}>
                          {entry.level}
                        </span>
                        <span className="font-mono text-[11px] text-muted">
                          {format(new Date(entry.createdAt), 'HH:mm')}
                        </span>
                      </div>

                      <p className="leading-relaxed break-words">{entry.message}</p>

                      {hasMeta && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setExpandedLogId(isExpanded ? null : entry.id)}
                            className="text-[11px] font-semibold underline underline-offset-4 hover:opacity-80 min-h-[28px]"
                          >
                            {isExpanded ? t.dashboard.hideTechDetail : t.dashboard.viewTechDetail}
                          </button>
                          {isExpanded && (
                            <pre className="mt-2 p-2.5 rounded-[10px] bg-surface border border-border text-[11px] font-mono text-ink overflow-x-auto">
                              {JSON.stringify(entry.metadata, null, 2)}
                            </pre>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>
      </main>
    </>
  );
}
