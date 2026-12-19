import { useState, useEffect } from 'react';
import { Topbar } from '@/components/layout/Topbar';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { useI18nStore, useT } from '@/lib/i18n';
import { RhythmTheme, useThemeStore } from '@/store/useThemeStore';
import api from '@/lib/api';
import { cn } from '@/lib/utils';
import { BrowserChannel, DashboardLocale, WorkerOperationalSettings } from '@pr-worker/shared';
import { Save, Loader2, Sun, Moon, Contrast } from 'lucide-react';

export function Settings() {
  const t = useT();
  const { setLocale } = useI18nStore();
  const { theme, setTheme } = useThemeStore();

  const [browserChannel, setBrowserChannel] = useState<BrowserChannel>('chrome');
  const [headless, setHeadless] = useState(true);
  const [extensionUsername, setExtensionUsername] = useState('');
  const [uiLocale, setUiLocale] = useState<DashboardLocale>('id');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    api
      .get('/worker/settings')
      .then((res) => {
        const s: WorkerOperationalSettings | undefined = res.data?.data;
        if (s) {
          setBrowserChannel(s.browserChannel);
          setHeadless(s.headless);
          setExtensionUsername(s.extensionUsername || '');
          setUiLocale(s.locale);
          setLocale(s.locale);
        }
      })
      .finally(() => setLoading(false));
  }, [setLocale]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      setSaving(true);
      await api.put('/worker/settings', {
        browserChannel,
        headless,
        extensionUsername,
        locale: uiLocale,
      });
      setLocale(uiLocale);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Topbar title={t.settings.title} subtitle={t.settings.subtitle} />

      <main className="flex-1 overflow-y-auto px-5 lg:px-8 pb-8 pt-2 space-y-5 max-w-3xl">
        {savedNotice && (
          <div
            role="status"
            className="rounded-[16px] bg-status-success-bg text-status-success px-4 py-3 text-xs sm:text-sm font-medium"
          >
            {t.settings.savedSuccess}
          </div>
        )}

        {/* Theme Switcher Card (persisted in localStorage rhythm_theme) */}
        <section className="rhythm-card-hero p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-base font-bold text-forest-ink">
              {t.settings.themeTitle}
            </h2>
            <p className="text-xs text-forest-muted">{t.settings.themeDesc}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(
              [
                { key: 'auto', label: 'Auto (Sistem)', Icon: Contrast },
                { key: 'light', label: t.settings.themeLight, Icon: Sun },
                { key: 'dark', label: t.settings.themeDark, Icon: Moon },
              ] as Array<{ key: RhythmTheme; label: string; Icon: typeof Sun }>
            ).map(({ key, label, Icon }) => {
              const active = theme === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTheme(key)}
                  aria-pressed={active}
                  className={cn(
                    'flex items-center justify-center gap-2.5 min-h-[44px] px-4 py-2.5 rounded-[10px] text-xs sm:text-sm font-medium transition-colors border',
                    active
                      ? 'bg-lime border-lime text-lime-ink font-semibold'
                      : 'border-forest-border bg-white/10 text-forest-ink hover:bg-white/15'
                  )}
                >
                  <Icon size={15} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </section>

        <form onSubmit={handleSave} className="space-y-5">
          {/* Browser Engine Card */}
          <div className="rhythm-card p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-ink">
              {t.settings.browserSectionTitle}
            </h3>

            {loading ? (
              <div className="py-4">
                <Loader2 size={20} className="animate-spin text-muted" />
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-medium text-ink mb-1.5">
                    {t.settings.browserChannelLabel}
                  </label>
                  <select
                    value={browserChannel}
                    onChange={(e) => setBrowserChannel(e.target.value as BrowserChannel)}
                    className="rhythm-input text-xs sm:text-sm"
                  >
                    <option value="chrome">{t.settings.chromeOption}</option>
                    <option value="msedge">{t.settings.edgeOption}</option>
                    <option value="chromium">{t.settings.chromiumOption}</option>
                  </select>
                </div>

                <div className="flex items-center justify-between gap-4 p-4 rounded-[18px] bg-surface-subtle">
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-medium text-ink">
                      {t.settings.headlessLabel}
                    </div>
                    <div className="text-xs text-muted mt-0.5 leading-relaxed">
                      {t.settings.headlessDesc}
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={headless}
                    onCheckedChange={setHeadless}
                    aria-label={t.settings.headlessLabel}
                  />
                </div>
              </>
            )}
          </div>

          {/* Extension Companion + Language */}
          <div className="rhythm-card p-6 space-y-5">
            <div className="space-y-2">
              <h3 className="font-display text-base font-bold text-ink">
                {t.settings.extSectionTitle}
              </h3>
              <label className="block text-xs font-medium text-ink">
                {t.settings.extUsernameLabel}
              </label>
              <input
                type="text"
                value={extensionUsername}
                onChange={(e) => setExtensionUsername(e.target.value)}
                placeholder="@username_ig_aktif"
                className="rhythm-input font-mono text-xs sm:text-sm"
              />
              <p className="text-xs text-muted leading-relaxed">{t.settings.extDesc}</p>
            </div>

            <div className="pt-4 border-t border-border space-y-2.5">
              <div className="text-xs font-medium text-ink">{t.settings.languageLabel}</div>
              <div className="flex flex-wrap gap-2.5">
                {(['id', 'en'] as DashboardLocale[]).map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => setUiLocale(loc)}
                    className={cn(
                      'min-h-[44px] px-4 rounded-[10px] text-xs sm:text-sm font-medium border transition-colors',
                      uiLocale === loc
                        ? 'bg-forest border-forest text-forest-ink'
                        : 'bg-surface border-border text-ink hover:bg-surface-hover'
                    )}
                  >
                    {loc === 'id' ? 'ID · Bahasa Indonesia' : 'EN · English'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Isolation Notice + Save Button */}
          <div className="rhythm-card-lime p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="font-display text-sm font-bold">{t.settings.safetyNoteTitle}</div>
              <p className="text-xs opacity-85 leading-relaxed">{t.settings.safetyNoteDesc}</p>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="btn-forest text-xs sm:text-sm shrink-0"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {t.settings.saveBtn}
            </button>
          </div>
        </form>
      </main>
    </>
  );
}
