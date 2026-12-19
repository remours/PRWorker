import { ReactNode } from 'react';
import { Menu, Sun, Moon, Contrast } from 'lucide-react';
import { useStatsStore } from '@/store/useStatsStore';
import { useI18nStore, useT } from '@/lib/i18n';
import { useThemeStore } from '@/store/useThemeStore';
import { useAppShell } from './AppShell';
import api from '@/lib/api';

interface TopbarProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  showStatusPills?: boolean;
}

export function Topbar({
  title,
  subtitle,
  actions,
  showStatusPills = false,
}: TopbarProps) {
  const { stats, connected } = useStatsStore();
  const { locale, toggleLocale } = useI18nStore();
  const { theme, cycleTheme } = useThemeStore();
  const { openMobileNav } = useAppShell();
  const t = useT();

  const themeLabel = theme === 'auto' ? 'Auto' : theme === 'light' ? 'Siang' : 'Malam';
  const ThemeIcon = theme === 'auto' ? Contrast : theme === 'light' ? Sun : Moon;

  async function handleToggleLang() {
    const next = locale === 'id' ? 'en' : 'id';
    toggleLocale();
    await api.put('/worker/settings', { locale: next }).catch(() => {});
  }

  return (
    <header className="px-5 lg:px-8 pt-6 pb-3 shrink-0 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <div className="flex items-start gap-3 min-w-0">
        <button
          type="button"
          onClick={openMobileNav}
          aria-label="Buka menu navigasi"
          className="lg:hidden inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-[10px] bg-surface border border-border text-ink shrink-0"
        >
          <Menu size={18} />
        </button>

        <div className="min-w-0">
          <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
            {title}
          </h1>
          {subtitle && (
            <p className="text-sm text-muted mt-1 leading-snug">{subtitle}</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {showStatusPills && (
          <>
            <span
              className={
                stats.apiConnected
                  ? stats.mockMode
                    ? 'badge-warn'
                    : 'badge-success'
                  : 'badge-danger'
              }
            >
              {stats.apiConnected
                ? stats.mockMode
                  ? t.topbar.mockApi
                  : t.topbar.apiOk
                : t.topbar.apiOffline}
            </span>

            <span className={stats.browserConnected ? 'badge-success' : 'badge-muted'}>
              {stats.browserConnected ? t.topbar.extActive : t.topbar.extStandby}
            </span>

            <span className="pill-badge bg-lime-card text-lime-card-ink">
              {t.topbar.modePrefix} {stats.executionMode || 'hybrid'}
            </span>

            {!connected && (
              <span className="badge-warn">{t.topbar.connecting}</span>
            )}
          </>
        )}

        {actions}

        <button
          type="button"
          onClick={cycleTheme}
          title={`Tema: ${themeLabel} (klik untuk ganti)`}
          aria-label={`Tema: ${themeLabel}`}
          className="inline-flex items-center justify-center gap-2 min-h-[42px] px-3 rounded-[8px] bg-surface border border-border text-ink hover:bg-surface-hover transition-colors"
        >
          <ThemeIcon size={15} />
          <span className="inline-flex items-center gap-1" aria-hidden="true">
            <i className={`block w-1.5 h-1.5 rounded-[1px] ${theme === 'auto' ? 'bg-emerald' : 'bg-border'}`} />
            <i className={`block w-1.5 h-1.5 rounded-[1px] ${theme === 'light' ? 'bg-emerald' : 'bg-border'}`} />
            <i className={`block w-1.5 h-1.5 rounded-[1px] ${theme === 'dark' ? 'bg-emerald' : 'bg-border'}`} />
          </span>
        </button>

        <button
          type="button"
          onClick={handleToggleLang}
          title="Switch Bahasa Indonesia / English"
          className="inline-flex items-center justify-center min-h-[42px] px-3.5 rounded-[8px] bg-surface border border-border text-xs font-medium text-ink hover:bg-surface-hover transition-colors"
        >
          <span className={locale === 'id' ? 'font-semibold text-ink' : 'text-muted'}>ID</span>
          <span className="mx-1 text-muted">/</span>
          <span className={locale === 'en' ? 'font-semibold text-ink' : 'text-muted'}>EN</span>
        </button>
      </div>
    </header>
  );
}
