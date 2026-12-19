import { NavLink, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useStatsStore } from '@/store/useStatsStore';
import { useWorkerStore } from '@/store/useWorkerStore';
import { useT } from '@/lib/i18n';
import { WorkerState } from '@pr-worker/shared';
import { RhythmLogoMark } from '@/components/brand/RhythmLogo';

interface SidebarProps {
  mobileOpen?: boolean;
  onClose?: () => void;
}

function WorkerStatusText({ state }: { state: WorkerState }) {
  const t = useT();
  const colorMap: Record<WorkerState, string> = {
    [WorkerState.RUNNING]: 'text-emerald-text',
    [WorkerState.PAUSED]: 'text-status-warn',
    [WorkerState.STOPPING]: 'text-status-warn',
    [WorkerState.ERROR]: 'text-status-danger',
    [WorkerState.IDLE]: 'text-muted',
    [WorkerState.STOPPED]: 'text-muted',
  };
  const labelMap: Record<WorkerState, string> = {
    [WorkerState.RUNNING]: t.nav.running,
    [WorkerState.PAUSED]: t.nav.paused,
    [WorkerState.STOPPING]: t.nav.stopping,
    [WorkerState.ERROR]: t.nav.error,
    [WorkerState.IDLE]: t.nav.idle,
    [WorkerState.STOPPED]: t.nav.stopped,
  };

  return <span className={cn('font-medium', colorMap[state])}>{labelMap[state]}</span>;
}

export function Sidebar({ mobileOpen = false, onClose }: SidebarProps) {
  const location = useLocation();
  const { connected, stats } = useStatsStore();
  const { state: workerState } = useWorkerStore();
  const t = useT();

  const navItems = [
    { to: '/', label: t.nav.dashboard },
    { to: '/accounts', label: t.nav.accounts },
    { to: '/services', label: t.nav.services },
    { to: '/orders', label: t.nav.orders },
    { to: '/worker', label: t.nav.worker },
    { to: '/api-manager', label: t.nav.apiManager },
    { to: '/logs', label: t.nav.logs },
    { to: '/settings', label: t.nav.settings },
  ];

  const navContent = (
    <div className="flex flex-col h-full p-4 bg-bg">
      <div className="flex items-center justify-between gap-2 px-1 pb-6 pt-1">
        <div className="flex items-center gap-3">
          <RhythmLogoMark />
          <div>
            <div className="font-display text-[17px] font-bold text-ink leading-tight">Auto Task</div>
            <div className="text-[11px] text-muted">Multi-Acc · PR.Social</div>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup menu"
            className="lg:hidden inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-[10px] text-muted hover:text-ink hover:bg-surface"
          >
            <X size={18} />
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto space-y-1" aria-label="Menu utama">
        {navItems.map(({ to, label }) => {
          const isActive = to === '/' ? location.pathname === '/' : location.pathname.startsWith(to);
          return (
            <NavLink
              key={to}
              to={to}
              onClick={onClose}
              className={cn(
                'flex items-center gap-3 min-h-[42px] px-3.5 rounded-[8px] text-sm font-medium transition-colors',
                isActive
                  ? 'bg-forest text-forest-ink'
                  : 'text-ink hover:bg-surface-hover'
              )}
            >
              <span
                className={cn(
                  'w-2 h-2 rounded-[2px] shrink-0',
                  isActive ? 'bg-lime' : 'bg-[var(--dot-muted)]'
                )}
                aria-hidden="true"
              />
              <span className="truncate">{label}</span>
              {to === '/orders' && stats.pendingTasks > 0 && (
                <span
                  className={cn(
                    'ml-auto px-2 py-0.5 rounded-full text-[11px] font-mono',
                    isActive ? 'bg-lime text-lime-ink' : 'bg-status-warn-bg text-status-warn'
                  )}
                >
                  {stats.pendingTasks}
                </span>
              )}
              {to === '/accounts' && (stats.linkedAccounts ?? 0) > 0 && (
                <span
                  className={cn(
                    'ml-auto px-2 py-0.5 rounded-full text-[11px] font-mono',
                    isActive ? 'bg-forest-border text-forest-ink' : 'bg-surface-subtle text-ink'
                  )}
                >
                  {stats.linkedAccounts}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="mt-4 bg-surface border border-border rounded-[12px] p-3.5 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted">{t.nav.workerStatus}</span>
          <WorkerStatusText state={workerState} />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted">{t.nav.backendStatus}</span>
          <span className={cn('font-medium', connected ? 'text-emerald-text' : 'text-muted')}>
            {connected ? t.nav.connected : t.nav.offline}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[228px] shrink-0 h-screen">{navContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/45"
            onClick={onClose}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[260px] max-w-[85vw] h-full bg-bg border-r border-border">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
