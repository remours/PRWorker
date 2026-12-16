import { useState, useEffect } from 'react';
import { Topbar } from '@/components/layout/Topbar';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { useT } from '@/lib/i18n';
import api from '@/lib/api';
import { cn } from '@/lib/utils';
import { ApiConfigResponse, ApiTestResult } from '@pr-worker/shared';
import { Save, Loader2, ExternalLink } from 'lucide-react';

export function ApiManager() {
  const t = useT();
  const [config, setConfig] = useState<ApiConfigResponse | null>(null);
  const [baseUrl, setBaseUrl] = useState('https://api.pr.social/api/v1');
  const [token, setToken] = useState('');
  const [mockMode, setMockMode] = useState(false);
  const [enabled, setEnabled] = useState(true);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ApiTestResult | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    loadConfig();
  }, []);

  async function loadConfig() {
    try {
      setLoading(true);
      const res = await api.get('/api-config');
      if (res.data.data) {
        const d: ApiConfigResponse = res.data.data;
        setConfig(d);
        setBaseUrl(d.baseUrl || 'https://api.pr.social/api/v1');
        setMockMode(d.mockMode);
        setEnabled(d.enabled);
      }
    } catch {
      showToast('Gagal memuat konfigurasi API', true);
    } finally {
      setLoading(false);
    }
  }

  function showToast(text: string, error = false) {
    setToast({ text, error });
    setTimeout(() => setToast(null), 4000);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      setSaving(true);
      const payload: { baseUrl: string; token?: string; mockMode: boolean; enabled: boolean } = {
        baseUrl,
        mockMode,
        enabled,
      };
      if (token.trim()) {
        payload.token = token.trim();
      }

      const res = await api.post('/api-config', payload);
      setConfig(res.data.data);
      setToken('');
      showToast(t.apiManager.saveSuccess);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi', true);
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    try {
      setTesting(true);
      setTestResult(null);
      const payload: { baseUrl?: string; token?: string; mockMode?: boolean } = {
        baseUrl,
        mockMode,
      };
      if (token.trim()) {
        payload.token = token.trim();
      }

      const res = await api.post('/api-config/test', payload);
      setTestResult(res.data.data);
      showToast(
        res.data.success ? t.apiManager.testSuccess : res.data.data?.message || t.apiManager.testFail,
        !res.data.success
      );
    } catch {
      showToast(t.apiManager.testFail, true);
    } finally {
      setTesting(false);
    }
  }

  return (
    <>
      <Topbar title={t.apiManager.title} subtitle={t.apiManager.subtitle} />

      <main className="flex-1 overflow-y-auto px-5 lg:px-8 pb-8 pt-2 space-y-5 max-w-4xl">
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

        {/* Asymmetric Forest Banner */}
        <section className="rhythm-card-hero p-6 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-lime">
              {t.apiManager.newsBannerTitle}
            </h2>
            <a
              href="https://pr.social/developer"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-[10px] border border-forest-border bg-white/10 text-xs font-medium text-forest-ink hover:bg-white/15"
            >
              pr.social/developer <ExternalLink size={12} />
            </a>
          </div>
          <p className="text-xs sm:text-sm text-forest-muted leading-relaxed">
            {t.apiManager.newsBannerDesc}
          </p>
        </section>

        <form onSubmit={handleSave} className="rhythm-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
            <h3 className="font-display text-base font-bold text-ink">PR.Social Worker API v1</h3>
            <span className={config?.hasToken ? 'badge-success font-mono' : 'badge-warn'}>
              {config?.hasToken
                ? `${t.apiManager.configuredBadge}: ${config.maskedToken}`
                : t.apiManager.unconfiguredBadge}
            </span>
          </div>

          {loading ? (
            <div className="py-10 flex justify-center">
              <Loader2 size={22} className="animate-spin text-muted" />
            </div>
          ) : (
            <>
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-ink mb-1.5">
                    {t.apiManager.baseUrlLabel}
                  </label>
                  <input
                    type="url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    required
                    className="rhythm-input font-mono text-xs sm:text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-ink mb-1.5">
                    {t.apiManager.tokenLabel}
                  </label>
                  <input
                    type="password"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder={
                      config?.hasToken
                        ? t.apiManager.tokenSavedPlaceholder
                        : t.apiManager.tokenEmptyPlaceholder
                    }
                    className="rhythm-input font-mono text-xs sm:text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                <div className="flex items-center justify-between gap-3 p-4 rounded-[18px] bg-surface-subtle">
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-medium text-ink">
                      {t.apiManager.enabledLabel}
                    </div>
                    <div className="text-[11px] font-mono text-muted mt-0.5">
                      api_token query auth
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={enabled}
                    onCheckedChange={setEnabled}
                    aria-label={t.apiManager.enabledLabel}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 p-4 rounded-[18px] bg-surface-subtle">
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-medium text-ink">
                      {t.apiManager.mockModeLabel}
                    </div>
                    <div className="text-[11px] text-muted mt-0.5 leading-snug">
                      {t.apiManager.mockModeDesc}
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={mockMode}
                    onCheckedChange={setMockMode}
                    aria-label={t.apiManager.mockModeLabel}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-lime text-xs sm:text-sm font-semibold"
                >
                  {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                  {t.apiManager.saveBtn}
                </button>

                <button
                  type="button"
                  onClick={handleTest}
                  disabled={testing}
                  className="btn-forest text-xs sm:text-sm"
                >
                  {testing && <Loader2 size={14} className="animate-spin" />}
                  {t.apiManager.testBtn}
                </button>
              </div>
            </>
          )}
        </form>

        {testResult && (
          <div className="rhythm-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-medium">
              <span className={testResult.success ? 'badge-success' : 'badge-danger'}>
                {testResult.message}
              </span>
              {typeof testResult.latencyMs === 'number' && (
                <span className="font-mono text-xs text-muted">{testResult.latencyMs}ms</span>
              )}
            </div>
            {testResult.details && (
              <pre className="p-3.5 rounded-[14px] bg-surface-subtle text-[11px] font-mono overflow-x-auto text-ink">
                {JSON.stringify(testResult.details, null, 2)}
              </pre>
            )}
          </div>
        )}
      </main>
    </>
  );
}
