import { useState, useEffect } from 'react';
import { Topbar } from '@/components/layout/Topbar';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { useT } from '@/lib/i18n';
import api from '@/lib/api';
import { cn, formatNumber } from '@/lib/utils';
import { Service } from '@pr-worker/shared';
import { RefreshCw, Loader2 } from 'lucide-react';

export function Services() {
  const t = useT();
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    loadServices();
  }, []);

  async function loadServices() {
    try {
      setLoading(true);
      const res = await api.get('/services');
      setServices(res.data.data || []);
    } catch {
      showToast('Gagal memuat layanan', true);
    } finally {
      setLoading(false);
    }
  }

  function showToast(text: string, error = false) {
    setToast({ text, error });
    setTimeout(() => setToast(null), 4000);
  }

  async function handleSync() {
    try {
      setSyncing(true);
      const res = await api.post('/services/sync');
      setServices(res.data.data || []);
      showToast(`${res.data.data?.length ?? 0} layanan disinkronkan dari PR.Social.`);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Sinkronisasi gagal', true);
    } finally {
      setSyncing(false);
    }
  }

  async function handleToggle(srv: Service) {
    try {
      setTogglingId(srv.id);
      const nextEnabled = !srv.enabled;
      await api.patch(`/services/${srv.id}`, { enabled: nextEnabled });
      setServices((prev) =>
        prev.map((s) => (s.id === srv.id ? { ...s, enabled: nextEnabled } : s))
      );
    } catch {
      showToast('Gagal mengubah status layanan', true);
    } finally {
      setTogglingId(null);
    }
  }

  const activeCount = services.filter((s) => s.enabled).length;
  const totalPool = services
    .filter((s) => s.enabled)
    .reduce((acc, s) => acc + (s.available ?? 0), 0);

  return (
    <>
      <Topbar
        title={t.services.title}
        subtitle={t.services.subtitle}
        actions={
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="btn-lime text-xs sm:text-sm font-semibold"
          >
            <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
            {t.services.syncBtn}
          </button>
        }
      />

      <main className="flex-1 overflow-y-auto px-5 lg:px-8 pb-8 pt-2 space-y-5">
        {toast && (
          <div
            role="status"
            className={cn(
              'rounded-[16px] px-4 py-3 text-xs sm:text-sm font-medium',
              toast.error
                ? 'bg-status-danger-bg text-status-danger'
                : 'bg-status-success-bg text-status-success'
            )}
          >
            {toast.text}
          </div>
        )}

        {/* Asymmetric Summary Row */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="rhythm-card-hero lg:col-span-5 flex flex-col justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-4xl font-bold text-lime">{activeCount}</span>
              <span className="text-sm text-forest-muted">
                / {services.length} {t.services.summaryActive}
              </span>
            </div>
            <p className="text-xs text-forest-muted leading-relaxed">
              {t.services.nonSoftwareNotice}
            </p>
          </div>

          <div className="rhythm-card-lime lg:col-span-3 flex flex-col justify-between gap-2">
            <span className="text-xs font-medium opacity-80">{t.services.summaryPool}</span>
            <span className="font-mono text-4xl font-bold">{formatNumber(totalPool)}</span>
          </div>

          <div className="rhythm-card lg:col-span-4 flex flex-col justify-between gap-2">
            <span className="text-xs font-medium text-muted">Endpoint sinkronisasi</span>
            <span className="font-mono text-sm font-semibold text-ink">GET /services</span>
            <p className="text-xs text-muted">
              Tarif dan antrean diperbarui setiap sinkron atau saat worker mulai.
            </p>
          </div>
        </section>

        {loading ? (
          <div className="py-16 flex justify-center">
            <Loader2 size={24} className="animate-spin text-muted" />
          </div>
        ) : services.length === 0 ? (
          <div className="rhythm-card py-14 text-center text-sm text-muted">
            {t.services.noServices}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {services.map((srv) => (
              <div
                key={srv.id}
                className={cn(
                  'rhythm-card flex flex-col justify-between gap-5 transition-colors',
                  !srv.enabled && 'opacity-75'
                )}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <h2 className="font-display text-base font-bold text-ink">{srv.name}</h2>
                        {srv.remoteServiceId && (
                          <span className="text-xs font-mono text-muted">
                            #{srv.remoteServiceId}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        <span className="badge-info capitalize">{srv.platform || 'instagram'}</span>
                        <span className="badge-muted capitalize">{srv.action || 'follow'}</span>
                        <span className={srv.enabled ? 'badge-success' : 'badge-muted'}>
                          {srv.enabled ? t.services.activeLabel : t.services.pausedLabel}
                        </span>
                      </div>
                    </div>

                    <ToggleSwitch
                      checked={srv.enabled}
                      disabled={togglingId === srv.id}
                      onCheckedChange={() => handleToggle(srv)}
                      aria-label={`Aktifkan ${srv.name}`}
                    />
                  </div>

                  {srv.description && (
                    <p className="text-xs text-muted leading-relaxed">{srv.description}</p>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-3 pt-4 border-t border-border text-xs">
                  <div>
                    <div className="text-[11px] text-muted">{t.services.rewardLabel}</div>
                    <div className="font-mono text-sm font-semibold text-emerald-text mt-0.5">
                      ${(srv.reward ?? 0).toFixed(4)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted">{t.services.availableLabel}</div>
                    <div className="font-mono text-sm font-semibold text-ink mt-0.5">
                      {formatNumber(srv.available ?? 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted">{t.services.delayLabel}</div>
                    <div className="font-mono text-sm font-semibold text-ink mt-0.5">
                      {srv.delaySeconds ?? 5} {t.services.seconds}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
