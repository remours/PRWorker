import { useState, useEffect, useMemo } from 'react';
import { Topbar } from '@/components/layout/Topbar';
import { useActivityStore } from '@/store/useActivityStore';
import { useT } from '@/lib/i18n';
import api from '@/lib/api';
import { cn, formatNumber } from '@/lib/utils';
import { ActivityLog, AnalyticsOverview } from '@pr-worker/shared';
import {
  Search,
  Download,
  RefreshCw,
  Trash2,
  ChevronDown,
  ChevronRight,
  Loader2,
} from 'lucide-react';
import { format } from 'date-fns';

export function Logs() {
  const t = useT();
  const { logs: liveLogs, setLogs: setLiveLogs } = useActivityStore();
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 50;
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);

  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    fetchLogs();
    fetchOverview();
  }, [page, levelFilter, sourceFilter, search]);

  async function fetchOverview() {
    try {
      const res = await api.get('/analytics/overview');
      setOverview(res.data.data);
    } catch { }
  }

  async function fetchLogs() {
    try {
      setLoading(true);
      const params: Record<string, string | number> = { page, pageSize };
      if (levelFilter !== 'ALL') params.level = levelFilter;
      if (sourceFilter !== 'ALL') params.source = sourceFilter;
      if (search) params.search = search;

      const res = await api.get('/analytics/logs', { params });
      setLogs(res.data.data || []);
      setTotal(res.data.total || 0);
    } finally {
      setLoading(false);
    }
  }

  const displayedLogs = useMemo(() => {
    if (page !== 1 || search || levelFilter !== 'ALL' || sourceFilter !== 'ALL') {
      return logs;
    }
    const existingIds = new Set(logs.map((l) => l.id));
    const incoming = liveLogs.filter((l) => !existingIds.has(l.id));
    return [...incoming, ...logs].slice(0, pageSize);
  }, [logs, liveLogs, page, search, levelFilter, sourceFilter]);

  function handleExportCsv() {
    const params = new URLSearchParams();
    if (levelFilter !== 'ALL') params.set('level', levelFilter);
    if (sourceFilter !== 'ALL') params.set('source', sourceFilter);
    if (search) params.set('search', search);
    window.open(`/api/v1/analytics/logs/export?${params.toString()}`, '_blank');
  }

  async function handleClearLogs() {
    if (clearing || !window.confirm(t.logs.clearConfirm)) return;
    try {
      setClearing(true);
      await api.delete('/analytics/logs');
      setLogs([]);
      setLiveLogs([]);
      setTotal(0);
      setPage(1);
      setExpandedId(null);
      await fetchOverview();
    } finally {
      setClearing(false);
    }
  }

  function renderLevelBadge(level: string) {
    if (level === 'ERROR') return <span className="badge-danger font-mono">ERROR</span>;
    if (level === 'WARN') return <span className="badge-warn font-mono">WARN</span>;
    if (level === 'DEBUG') return <span className="badge-muted font-mono">DEBUG</span>;
    return <span className="badge-success font-mono">INFO</span>;
  }

  const levelChips = [
    { val: 'ALL', label: t.logs.allLevels },
    { val: 'INFO', label: 'INFO' },
    { val: 'WARN', label: 'WARN' },
    { val: 'ERROR', label: 'ERROR' },
  ];

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <>
      <Topbar
        title={t.logs.title}
        subtitle={t.logs.subtitle}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                fetchLogs();
                fetchOverview();
              }}
              className="btn-surface text-xs sm:text-sm"
            >
              <RefreshCw size={14} /> {t.logs.refresh}
            </button>
            <button
              type="button"
              onClick={handleClearLogs}
              disabled={clearing}
              className="btn-danger-outline text-xs sm:text-sm"
            >
              {clearing ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} {t.logs.clearLogs}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="btn-forest text-xs sm:text-sm"
            >
              <Download size={14} /> {t.logs.exportCsv}
            </button>
          </div>
        }
      />

      <main className="flex-1 overflow-y-auto px-5 lg:px-8 pb-8 pt-2 space-y-5">
        {overview && (
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rhythm-card-hero flex flex-col justify-between gap-2">
              <div className="text-xs text-forest-muted">{t.logs.successRateLabel}</div>
              <div className="font-mono text-3xl font-bold text-lime">
                {overview.successRate}%
              </div>
            </div>
            <div className="rhythm-card-lime flex flex-col justify-between gap-2">
              <div className="text-xs opacity-80">{t.logs.completedLabel}</div>
              <div className="font-mono text-3xl font-bold">
                {formatNumber(overview.completedTasks)}
              </div>
            </div>
            <div className="rhythm-card flex flex-col justify-between gap-2">
              <div className="text-xs text-muted">{t.logs.avgDurationLabel}</div>
              <div className="font-mono text-3xl font-bold text-ink">
                {overview.avgDurationMs}ms
              </div>
            </div>
            <div className="rhythm-card flex flex-col justify-between gap-2">
              <div className="text-xs text-muted">{t.logs.errors24hLabel}</div>
              <div className="font-mono text-3xl font-bold text-status-warn">
                {formatNumber(overview.errorCount24h)}
              </div>
            </div>
          </section>
        )}

        {/* Filter Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setPage(1);
                  setSearch(e.target.value);
                }}
                placeholder={t.logs.searchPlaceholder}
                className="rhythm-input pl-10 text-xs sm:text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {levelChips.map((chip) => (
                <button
                  key={chip.val}
                  type="button"
                  onClick={() => {
                    setPage(1);
                    setLevelFilter(chip.val);
                  }}
                  className={cn(
                    'inline-flex items-center min-h-[44px] px-4 rounded-full text-xs font-medium transition-colors',
                    levelFilter === chip.val
                      ? 'bg-forest text-forest-ink'
                      : 'bg-surface border border-border text-ink hover:bg-surface-hover'
                  )}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <select
              value={sourceFilter}
              onChange={(e) => {
                setPage(1);
                setSourceFilter(e.target.value);
              }}
              aria-label="Filter sumber log"
              className="rhythm-input w-auto min-w-[140px] text-xs sm:text-sm"
            >
              <option value="ALL">{t.logs.allSources}</option>
              <option value="worker">worker</option>
              <option value="api">api</option>
              <option value="browser">browser</option>
              <option value="extension">extension</option>
              <option value="scheduler">scheduler</option>
              <option value="system">system</option>
            </select>
          </div>

          <span className="text-xs font-mono text-muted">
            {total} {t.logs.entriesLabel}
          </span>
        </div>

        {/* Log Entries */}
        <div className="rhythm-card p-3 sm:p-5 overflow-hidden">
          <div className="divide-y divide-border/70 text-xs sm:text-sm">
            {loading ? (
              <div className="py-12 text-center">
                <Loader2 size={20} className="animate-spin mx-auto text-muted" />
              </div>
            ) : displayedLogs.length === 0 ? (
              <div className="py-12 text-center text-muted text-sm">{t.logs.noLogs}</div>
            ) : (
              displayedLogs.map((entry) => {
                const isExpanded = expandedId === entry.id;
                const hasMeta = entry.metadata && Object.keys(entry.metadata).length > 0;
                return (
                  <div key={entry.id} className="px-2 sm:px-3 py-3 hover:bg-surface-hover rounded-[12px]">
                    <div
                      onClick={() => hasMeta && setExpandedId(isExpanded ? null : entry.id)}
                      className={cn(
                        'flex flex-wrap sm:flex-nowrap items-center gap-2.5 min-h-[36px]',
                        hasMeta && 'cursor-pointer'
                      )}
                    >
                      <span className="text-xs font-mono text-muted shrink-0">
                        {format(new Date(entry.createdAt), 'HH:mm:ss')}
                      </span>
                      {renderLevelBadge(entry.level)}
                      <span className="badge-muted font-mono">{entry.source}</span>
                      <span className="text-ink flex-1 min-w-[200px] leading-relaxed break-words">
                        {entry.message}
                      </span>
                      {hasMeta && (
                        <span className="text-muted shrink-0">
                          {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </span>
                      )}
                    </div>
                    {isExpanded && hasMeta && (
                      <pre className="mt-2.5 p-3 rounded-[12px] bg-surface-subtle text-[11px] font-mono text-ink overflow-x-auto">
                        {JSON.stringify(entry.metadata, null, 2)}
                      </pre>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-4 mt-4 border-t border-border text-xs">
              <span className="font-mono text-muted">
                {page} / {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="btn-surface px-3 text-xs"
                >
                  {t.orders.prevPage}
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="btn-surface px-3 text-xs"
                >
                  {t.orders.nextPage}
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
    </>
  );
}
