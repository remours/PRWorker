import { useState, useEffect, useRef } from 'react';
import { Topbar } from '@/components/layout/Topbar';
import { PulseWaveGraphic } from '@/components/brand/RhythmLogo';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { useWorkerStore } from '@/store/useWorkerStore';
import { useStatsStore } from '@/store/useStatsStore';
import { useT } from '@/lib/i18n';
import { ExecutionMode, WorkerOperationalSettings, WorkerState } from '@pr-worker/shared';
import api from '@/lib/api';
import { cn } from '@/lib/utils';
import { Loader2, Save, RotateCcw } from 'lucide-react';

export function Worker() {
  const t = useT();
  const { state, tasksPending, tasksRunning, setWorkerStatus } = useWorkerStore();
  const { stats, setStats } = useStatsStore();

  const [concurrency, setConcurrency] = useState(2);
  const [settings, setSettings] = useState<WorkerOperationalSettings | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const concurrencyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    loadStatus();
    return () => {
      if (concurrencyTimerRef.current) clearTimeout(concurrencyTimerRef.current);
    };
  }, []);

  async function loadStatus() {
    try {
      const res = await api.get('/worker/status');
      if (res.data?.data) {
        const d = res.data.data;
        setWorkerStatus(d.state, d.pendingCount ?? 0, d.processingCount ?? 0);
        setConcurrency(d.concurrency ?? 2);
        if (d.settings) {
          setSettings(d.settings);
          setDirty(false);
        }
      }
    } catch {}
  }

  function showNotice(text: string, error = false) {
    setNotice({ text, error });
    setTimeout(() => setNotice(null), 4000);
  }

  async function refreshStats() {
    const r = await api.get('/stats').catch(() => null);
    if (r?.data?.data) setStats(r.data.data);
    await loadStatus();
  }

  async function handleStart() {
    try {
      await api.post('/worker/start');
      await refreshStats();
      showNotice('Worker dan loop otomatis PR.Social dijalankan.');
    } catch (err: unknown) {
      showNotice(err instanceof Error ? err.message : 'Gagal menjalankan worker', true);
    }
  }

  async function handleStop() {
    try {
      await api.post('/worker/stop');
      await refreshStats();
      showNotice('Worker dihentikan.');
    } catch (err: unknown) {
      showNotice(err instanceof Error ? err.message : 'Gagal menghentikan worker', true);
    }
  }

  async function handlePauseToggle() {
    try {
      if (state === WorkerState.PAUSED) {
        await api.post('/worker/resume');
        showNotice('Worker dilanjutkan.');
      } else {
        await api.post('/worker/pause');
        showNotice('Worker dijeda sementara.');
      }
      await refreshStats();
    } catch (err: unknown) {
      showNotice(err instanceof Error ? err.message : 'Gagal mengubah jeda worker', true);
    }
  }

  function handleConcurrencyChange(val: number) {
    setConcurrency(val);
    if (concurrencyTimerRef.current) clearTimeout(concurrencyTimerRef.current);
    concurrencyTimerRef.current = setTimeout(async () => {
      try {
        await api.post('/worker/concurrency', { concurrency: val });
        showNotice(`Konkurensi diperbarui ke ${val} slot akun paralel.`);
      } catch (err: unknown) {
        showNotice(err instanceof Error ? err.message : 'Gagal memperbarui konkurensi', true);
      }
    }, 250);
  }

  async function handleRecover() {
    try {
      setRecovering(true);
      const res = await api.post('/worker/recover');
      showNotice(`Pemulihan selesai: ${res.data?.recoveredCount ?? 0} task dipulihkan.`);
      await refreshStats();
    } catch {
      showNotice('Pemulihan task gagal', true);
    } finally {
      setRecovering(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    try {
      setSaving(true);
      const res = await api.put('/worker/settings', settings);
      setSettings(res.data.data);
      setDirty(false);
      showNotice('Pengaturan kuota, jeda, dan mode eksekusi tersimpan.');
      await refreshStats();
    } catch (err: unknown) {
      showNotice(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan', true);
    } finally {
      setSaving(false);
    }
  }

  const updateField = <K extends keyof WorkerOperationalSettings>(
    key: K,
    val: WorkerOperationalSettings[K]
  ) => {
    setDirty(true);
    setSettings((prev) => (prev ? { ...prev, [key]: val } : prev));
  };

  const isRunning = state === WorkerState.RUNNING;

  return (
    <>
      <Topbar title={t.worker.title} subtitle={t.worker.subtitle} />

      <main className="flex-1 overflow-y-auto px-5 lg:px-8 pb-8 pt-2 space-y-5">
        {notice && (
          <div
            role="status"
            className={cn(
              'rounded-[16px] px-4 py-3 text-xs sm:text-sm font-medium',
              notice.error
                ? 'bg-status-danger-bg text-status-danger'
                : 'bg-status-success-bg text-status-success'
            )}
          >
            {notice.text}
          </div>
        )}

        {state === WorkerState.RUNNING &&
          ((stats.linkedAccounts ?? 0) === 0 || (stats.loggedInAccounts ?? 0) === 0) && (
            <div className="rounded-[18px] bg-status-warn-bg text-status-warn px-4 py-3 text-xs sm:text-sm font-medium">
              {t.worker.noReadyAccountWarn} (tertaut: {stats.linkedAccounts ?? 0}, siap login:{' '}
              {stats.loggedInAccounts ?? 0})
            </div>
          )}

        {/* Engine Hero Card */}
        <section className="rhythm-card-hero p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0 flex-1">
            <div className="w-40 shrink-0">
              <PulseWaveGraphic active={isRunning} />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-lg font-bold text-forest-ink">
                  PR.Social API Engine
                </h2>
                <span
                  className={cn(
                    'pill-badge font-mono',
                    isRunning
                      ? 'bg-lime text-lime-ink'
                      : state === WorkerState.PAUSED
                      ? 'bg-status-warn-bg text-status-warn'
                      : 'bg-white/15 text-forest-ink'
                  )}
                >
                  {state}
                </span>
              </div>
              <p className="text-xs sm:text-sm font-mono text-forest-muted">
                Running: {tasksRunning} · Pending: {tasksPending} · Slots: {concurrency}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {state !== WorkerState.RUNNING && (
              <button
                type="button"
                onClick={handleStart}
                className="btn-lime text-xs sm:text-sm font-semibold"
              >
                {t.worker.startBtn}
              </button>
            )}

            {(state === WorkerState.RUNNING || state === WorkerState.PAUSED) && (
              <button
                type="button"
                onClick={handlePauseToggle}
                className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-[10px] border border-forest-border bg-white/10 text-forest-ink text-xs sm:text-sm font-medium hover:bg-white/15"
              >
                {state === WorkerState.PAUSED ? t.worker.resumeBtn : t.worker.pauseBtn}
              </button>
            )}

            {state !== WorkerState.STOPPED && state !== WorkerState.IDLE && (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-[10px] bg-status-danger-bg text-status-danger text-xs sm:text-sm font-medium"
              >
                {t.worker.stopBtn}
              </button>
            )}

            <button
              type="button"
              onClick={handleRecover}
              disabled={recovering}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-[10px] border border-forest-border bg-white/10 text-forest-ink text-xs sm:text-sm font-medium hover:bg-white/15 disabled:opacity-50"
            >
              <RotateCcw size={14} className={recovering ? 'animate-spin' : ''} />
              {t.worker.recoverBtn}
            </button>
          </div>
        </section>

        {/* Concurrency (Lime Highlight) + Execution Mode (White Card) */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rhythm-card-lime p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold">{t.worker.concurrencyTitle}</h3>
              <span className="font-mono text-2xl font-bold">{concurrency}</span>
            </div>
            <p className="text-xs opacity-80">{t.worker.concurrencyDesc}</p>
            <div className="pt-2">
              <input
                type="range"
                min={1}
                max={20}
                value={concurrency}
                onChange={(e) => handleConcurrencyChange(Number(e.target.value))}
                className="w-full h-2 accent-forest cursor-pointer"
                aria-label={t.worker.concurrencyTitle}
              />
              <div className="flex justify-between font-mono text-[11px] opacity-70 mt-1">
                <span>1</span>
                <span>10</span>
                <span>20</span>
              </div>
            </div>
          </div>

          {settings && (
            <div className="rhythm-card p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-ink">
                  {t.worker.execModeTitle}
                </h3>
                {dirty && <span className="badge-warn">{t.worker.unsavedNotice}</span>}
              </div>
              <div className="grid grid-cols-3 gap-2.5 pt-1">
                {(['hybrid', 'playwright', 'extension'] as ExecutionMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => updateField('executionMode', mode)}
                    className={cn(
                      'min-h-[44px] px-3 rounded-[10px] text-xs sm:text-sm font-medium capitalize transition-colors border',
                      settings.executionMode === mode
                        ? 'bg-forest border-forest text-forest-ink'
                        : 'bg-surface border-border text-ink hover:bg-surface-hover'
                    )}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Quotas & Pacing Form */}
        {settings && (
          <form onSubmit={handleSaveSettings} className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Follow IG */}
              <div className="rhythm-card p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-border pb-3">
                  <h3 className="font-display text-base font-bold text-ink">
                    {t.worker.followSafetyTitle}
                  </h3>
                  <ToggleSwitch
                    checked={settings.followEnabled}
                    onCheckedChange={(checked) => updateField('followEnabled', checked)}
                    aria-label={t.worker.followSafetyTitle}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3.5 text-xs">
                  <div>
                    <label className="block text-muted mb-1.5">{t.worker.maxPerHour}</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      title="0 = tanpa batas per jam"
                      value={settings.followMaxPerHour}
                      onChange={(e) => updateField('followMaxPerHour', Number(e.target.value))}
                      className="rhythm-input font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-muted mb-1.5">{t.worker.maxPerDay}</label>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      title="0 = tanpa batas harian (ikut limit per jam)"
                      value={settings.followMaxPerDay}
                      onChange={(e) => updateField('followMaxPerDay', Number(e.target.value))}
                      className="rhythm-input font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-muted mb-1.5">{t.worker.delayMin}</label>
                    <input
                      type="number"
                      min={2}
                      max={300}
                      value={settings.followDelayMinSec}
                      onChange={(e) => updateField('followDelayMinSec', Number(e.target.value))}
                      className="rhythm-input font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-muted mb-1.5">{t.worker.delayMax}</label>
                    <input
                      type="number"
                      min={2}
                      max={600}
                      value={settings.followDelayMaxSec}
                      onChange={(e) => updateField('followDelayMaxSec', Number(e.target.value))}
                      className="rhythm-input font-mono text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Like IG */}
              <div className="rhythm-card p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-border pb-3">
                  <h3 className="font-display text-base font-bold text-ink">
                    {t.worker.likeSafetyTitle}
                  </h3>
                  <ToggleSwitch
                    checked={settings.likeEnabled}
                    onCheckedChange={(checked) => updateField('likeEnabled', checked)}
                    aria-label={t.worker.likeSafetyTitle}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3.5 text-xs">
                  <div>
                    <label className="block text-muted mb-1.5">{t.worker.maxPerHour}</label>
                    <input
                      type="number"
                      min={0}
                      max={150}
                      title="0 = tanpa batas per jam"
                      value={settings.likeMaxPerHour}
                      onChange={(e) => updateField('likeMaxPerHour', Number(e.target.value))}
                      className="rhythm-input font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-muted mb-1.5">{t.worker.maxPerDay}</label>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      title="0 = tanpa batas harian (ikut limit per jam)"
                      value={settings.likeMaxPerDay}
                      onChange={(e) => updateField('likeMaxPerDay', Number(e.target.value))}
                      className="rhythm-input font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-muted mb-1.5">{t.worker.delayMin}</label>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={settings.likeDelayMinSec}
                      onChange={(e) => updateField('likeDelayMinSec', Number(e.target.value))}
                      className="rhythm-input font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-muted mb-1.5">{t.worker.delayMax}</label>
                    <input
                      type="number"
                      min={1}
                      max={300}
                      value={settings.likeDelayMaxSec}
                      onChange={(e) => updateField('likeDelayMaxSec', Number(e.target.value))}
                      className="rhythm-input font-mono text-sm"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Batch & Cooldown */}
            <div className="rhythm-card p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-ink">
                  {t.worker.advancedTitle}
                </h3>
                {dirty && <span className="badge-warn">{t.worker.unsavedNotice}</span>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block text-muted mb-1.5">{t.worker.igCooldownMin}</label>
                  <input
                    type="number"
                    min={1}
                    max={360}
                    value={settings.igCooldownMinutes}
                    onChange={(e) => updateField('igCooldownMinutes', Number(e.target.value))}
                    className="rhythm-input font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-muted mb-1.5">{t.worker.batchPullCount}</label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={settings.batchPullCount}
                    onChange={(e) => updateField('batchPullCount', Number(e.target.value))}
                    className="rhythm-input font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-muted mb-1.5">{t.worker.ttlMarginSec}</label>
                  <input
                    type="number"
                    min={15}
                    max={300}
                    value={settings.ttlSafetyMarginSec}
                    onChange={(e) => updateField('ttlSafetyMarginSec', Number(e.target.value))}
                    className="rhythm-input font-mono text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-border">
                <label className="flex items-center gap-3 text-xs sm:text-sm text-ink cursor-pointer">
                  <ToggleSwitch
                    checked={settings.useSingleModeFallback}
                    onCheckedChange={(checked) => updateField('useSingleModeFallback', checked)}
                    aria-label={t.worker.singleFallbackLabel}
                  />
                  <span>{t.worker.singleFallbackLabel}</span>
                </label>

                <button
                  type="submit"
                  disabled={saving}
                  className="btn-lime text-xs sm:text-sm font-semibold shrink-0"
                >
                  {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                  {t.worker.saveSettingsBtn}
                </button>
              </div>
            </div>
          </form>
        )}
      </main>
    </>
  );
}
