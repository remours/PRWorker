import { useState, useEffect, useMemo } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Topbar } from '@/components/layout/Topbar';
import { useStatsStore } from '@/store/useStatsStore';
import { useT } from '@/lib/i18n';
import api from '@/lib/api';
import { cn } from '@/lib/utils';
import { Account, AccountStatus, SAFETY_DEFAULTS } from '@pr-worker/shared';
import {
  Search,
  Loader2,
  X,
  ExternalLink,
  MoreHorizontal,
} from 'lucide-react';

function QuotaProgressRow({
  label,
  used,
  cap,
  accentDot = false,
}: {
  label: string;
  used: number;
  cap: number;
  accentDot?: boolean;
}) {
  const safeCap = Math.max(1, cap);
  const pct = Math.min(100, Math.round((used / safeCap) * 100));

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted">{label}</span>
        <span className="font-mono font-medium text-ink">
          {used} / {safeCap}
        </span>
      </div>
      <div className="w-full h-1.5 rounded-full bg-surface-subtle overflow-hidden">
        <div
          className={cn(
            'h-full rounded-full transition-all',
            accentDot ? 'bg-emerald' : 'bg-forest'
          )}
          style={{ width: `${used > 0 ? Math.max(4, pct) : 0}%` }}
        />
      </div>
    </div>
  );
}

export function Accounts() {
  const t = useT();
  const { lastAccountUpdateAt } = useStatsStore();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Bulk Link Modal
  const [isBulkOpen, setIsBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkCountry, setBulkCountry] = useState('');
  const [linking, setLinking] = useState(false);
  const [bulkFeedback, setBulkFeedback] = useState<string | null>(null);

  // Import Cookies Modal
  const [cookieTarget, setCookieTarget] = useState<Account | null>(null);
  const [cookiesText, setCookiesText] = useState('');
  const [importingCookies, setImportingCookies] = useState(false);

  // Unlink Confirmation Dialog (replaces native window.confirm)
  const [unlinkTarget, setUnlinkTarget] = useState<Account | null>(null);
  const [unlinking, setUnlinking] = useState(false);

  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    fetchAccounts();
  }, [search, statusFilter, lastAccountUpdateAt]);

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (accounts.length === 0) {
      setSelectedId(null);
    } else if (!selectedId || !accounts.some((a) => a.id === selectedId)) {
      setSelectedId(accounts[0].id);
    }
  }, [accounts, selectedId]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === selectedId) || accounts[0] || null,
    [accounts, selectedId]
  );

  const countsByStatus = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let banned = 0;
    for (const acc of accounts) {
      if (acc.status === AccountStatus.ACTIVE) active++;
      else if (acc.status === AccountStatus.BANNED) banned++;
      else inactive++;
    }
    return { all: accounts.length, active, inactive, banned };
  }, [accounts]);

  function showToast(text: string, error = false) {
    setToast({ text, error });
    setTimeout(() => setToast(null), 4500);
  }

  async function fetchAccounts() {
    try {
      setLoading(true);
      const params: Record<string, string> = { page: '1', pageSize: '500' };
      if (search) params.search = search;
      if (statusFilter) params.status = statusFilter;

      const res = await api.get('/accounts', { params });
      setAccounts(res.data.data || []);
      setTotal(res.data.total || 0);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }

  async function handleSync() {
    try {
      setSyncing(true);
      const res = await api.post('/accounts/sync');
      showToast(res.data.message || 'Sinkronisasi akun selesai');
      await fetchAccounts();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Sync failed', true);
    } finally {
      setSyncing(false);
    }
  }

  async function handleBulkLink(e: React.FormEvent) {
    e.preventDefault();
    setBulkFeedback(null);
    try {
      setLinking(true);
      const res = await api.post('/accounts/bulk-link', {
        platform: 'instagram',
        usernames: bulkText,
        syncToPrSocial: true,
        ...(bulkCountry.trim().length === 2 ? { country: bulkCountry.trim().toUpperCase() } : {}),
      });
      const remote = res.data?.data?.remoteResult;
      const addedCount = (remote?.added_count ?? 0) + (remote?.reactivated_count ?? 0);
      const alreadyCount = remote?.already_yours_count ?? 0;
      const takenCount = remote?.taken?.length ?? 0;
      const msg = `Diproses: ditambahkan=${addedCount}, sudah tertaut=${alreadyCount}, dipakai pihak lain=${takenCount}${takenCount ? ` (${remote.taken.join(', ')})` : ''
        }${remote?.invalid?.length ? `, tidak valid=${remote.invalid.join(', ')}` : ''}${remote?.limit_reached?.length ? ', batas akun tercapai' : ''
        }`;
      showToast(msg);
      setBulkText('');
      setIsBulkOpen(false);
      await fetchAccounts();
    } catch (err: unknown) {
      setBulkFeedback(err instanceof Error ? err.message : 'Gagal menautkan akun');
    } finally {
      setLinking(false);
    }
  }

  async function handleLoginBrowser(acc: Account) {
    try {
      await api.post(`/accounts/${acc.id}/login-browser`);
      showToast(`Jendela browser dibuka untuk @${acc.username}. Silakan login di browser.`);
      await fetchAccounts();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Gagal membuka browser login', true);
    }
  }

  async function handleImportCookies(e: React.FormEvent) {
    e.preventDefault();
    if (!cookieTarget) return;
    try {
      setImportingCookies(true);
      await api.post(`/accounts/${cookieTarget.id}/import-cookies`, {
        cookies: cookiesText,
      });
      showToast(`Cookie sesi @${cookieTarget.username} berhasil disimpan.`);
      setCookieTarget(null);
      setCookiesText('');
      await fetchAccounts();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Cookie tidak valid', true);
    } finally {
      setImportingCookies(false);
    }
  }

  async function handleCheckConfirm(acc: Account) {
    try {
      const res = await api.post(`/accounts/${acc.id}/verify`);
      const queued = res.data?.confirmQueued ?? 0;
      if (queued > 0) {
        showToast(`Tugas Like post konfirmasi ditambahkan ke antrean untuk @${acc.username}.`);
      } else if (res.data?.confirmUnavailable) {
        showToast(
          `Post konfirmasi server sedang kosong. Bot otomatis menunggu order Like untuk mengonfirmasi @${acc.username}.`
        );
      } else {
        showToast(`Status konfirmasi @${acc.username}: ${res.data?.data?.confirmState || 'diperbarui'}`);
      }
      await fetchAccounts();
    } catch {
      showToast('Gagal cek konfirmasi', true);
    }
  }

  async function handleResetCooldown(acc: Account) {
    try {
      await api.post(`/accounts/${acc.id}/reset-cooldown`);
      showToast(`Masa tunggu @${acc.username} direset.`);
      await fetchAccounts();
    } catch {
      showToast('Gagal mereset masa tunggu', true);
    }
  }

  async function handleConfirmUnlink() {
    if (!unlinkTarget) return;
    try {
      setUnlinking(true);
      await api.delete(`/accounts/${unlinkTarget.id}`);
      showToast(`Tautan @${unlinkTarget.username} dilepas.`);
      setUnlinkTarget(null);
      await fetchAccounts();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Gagal melepas tautan akun', true);
    } finally {
      setUnlinking(false);
    }
  }

  function renderSessionBadge(status?: string) {
    switch (status) {
      case 'logged_in':
        return <span className="badge-success">{t.accounts.loggedIn}</span>;
      case 'login_in_progress':
        return <span className="badge-info">{t.accounts.loginProgress}</span>;
      case 'expired':
        return <span className="badge-warn">{t.accounts.expired}</span>;
      case 'checkpoint':
        return <span className="badge-danger">{t.accounts.checkpoint}</span>;
      default:
        return <span className="badge-muted">{t.accounts.notLoggedIn}</span>;
    }
  }

  function renderConfirmBadge(acc: Account) {
    const st = acc.confirmState || 'none';
    if (st === 'confirmed') return <span className="badge-success">{t.accounts.confirmed}</span>;
    if (st === 'checking') return <span className="badge-info">{t.accounts.checking}</span>;
    if (st === 'failed') return <span className="badge-danger">{t.accounts.failed}</span>;
    if (st === 'waiting' || (acc.remoteStatus === 'active' && st === 'none')) {
      return <span className="badge-warn">{t.accounts.waiting}</span>;
    }
    return <span className="badge-muted">-</span>;
  }

  function renderRemoteStatusBadge(acc: Account) {
    if (acc.remoteStatus === 'active') {
      return <span className="badge-success">{t.accounts.activeStatus}</span>;
    }
    if (acc.remoteStatus === 'banned') {
      return <span className="badge-danger">{t.accounts.bannedStatus}</span>;
    }
    return <span className="badge-muted">{acc.remoteStatus || 'unlinked'}</span>;
  }

  const filterChips = [
    { val: '', label: t.accounts.allStatus, showCount: countsByStatus.all },
    { val: AccountStatus.ACTIVE, label: t.accounts.activeStatus, showCount: countsByStatus.active },
    { val: AccountStatus.INACTIVE, label: t.accounts.inactiveStatus, showCount: countsByStatus.inactive },
    { val: AccountStatus.BANNED, label: t.accounts.bannedStatus, showCount: countsByStatus.banned },
  ];

  const selectedCooldownActive =
    selectedAccount?.cooldownUntil &&
    new Date(selectedAccount.cooldownUntil).getTime() > nowTick;
  const selectedCooldownMin = selectedCooldownActive
    ? Math.ceil((new Date(selectedAccount!.cooldownUntil!).getTime() - nowTick) / 60000)
    : 0;

  return (
    <>
      <Topbar
        title={t.accounts.title}
        subtitle={t.accounts.subtitle}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSync}
              disabled={syncing}
              className="btn-surface text-xs sm:text-sm"
            >
              {syncing && <Loader2 size={14} className="animate-spin" />}
              {t.accounts.syncBtn}
            </button>

            <button
              type="button"
              onClick={() => setIsBulkOpen(true)}
              className="btn-lime text-xs sm:text-sm font-semibold"
            >
              {t.accounts.bulkLinkBtn}
            </button>
          </div>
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

        {/* Filter Bar + Capacity Meter */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            <div className="relative w-full sm:w-64">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.accounts.searchPlaceholder}
                className="rhythm-input pl-10 text-xs sm:text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {filterChips.map((chip) => {
                const isSelected = statusFilter === chip.val;
                return (
                  <button
                    key={chip.val || 'all'}
                    type="button"
                    onClick={() => setStatusFilter(chip.val)}
                    className={cn(
                      'inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-full text-xs font-medium transition-colors',
                      isSelected
                        ? 'bg-forest text-forest-ink'
                        : 'bg-surface border border-border text-ink hover:bg-surface-hover'
                    )}
                  >
                    <span>{chip.label}</span>
                    {!statusFilter && (
                      <span className="font-mono opacity-80">{chip.showCount}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="w-full sm:w-52 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted">{t.accounts.capacityLabel}</span>
              <span className="font-mono font-semibold text-ink">{total} / 500</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-border overflow-hidden">
              <div
                className="h-full rounded-full bg-forest transition-all"
                style={{ width: `${Math.min(100, total > 0 ? Math.max(3, (total / 500) * 100) : 0)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Master-Detail Split */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left Account Table */}
          <div className="rhythm-card xl:col-span-8 p-4 sm:p-5 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-separate border-spacing-y-2">
                <thead>
                  <tr className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                    <th className="pb-2 px-3">{t.accounts.thAccount}</th>
                    <th className="pb-2 px-3">{t.accounts.thRemoteStatus}</th>
                    <th className="pb-2 px-3">{t.accounts.thConfirm}</th>
                    <th className="pb-2 px-3">{t.accounts.thSession}</th>
                    <th className="pb-2 px-3 text-right" aria-label={t.accounts.thActions} />
                  </tr>
                </thead>
                <tbody className="text-xs sm:text-sm">
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-muted">
                        <Loader2 size={20} className="animate-spin mx-auto" />
                      </td>
                    </tr>
                  ) : accounts.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-muted text-sm">
                        {t.accounts.noAccounts}
                      </td>
                    </tr>
                  ) : (
                    accounts.map((acc) => {
                      const isRowSelected = selectedAccount?.id === acc.id;
                      const rowCooldown =
                        acc.cooldownUntil && new Date(acc.cooldownUntil).getTime() > nowTick;

                      return (
                        <tr
                          key={acc.id}
                          onClick={() => setSelectedId(acc.id)}
                          className={cn(
                            'cursor-pointer transition-colors group',
                            isRowSelected ? 'text-ink' : 'text-ink'
                          )}
                        >
                          <td
                            className={cn(
                              'py-3.5 px-3 rounded-l-[16px] transition-colors',
                              isRowSelected ? 'bg-[var(--row-selected)]' : 'group-hover:bg-surface-hover'
                            )}
                          >
                            <div className="font-mono font-semibold text-ink">@{acc.username}</div>
                            <div className="text-[11px] text-muted mt-0.5">
                              {acc.platform} · {acc.tasksCompleted ?? 0} task
                              {rowCooldown ? ' · cooldown' : ''}
                            </div>
                          </td>

                          <td
                            className={cn(
                              'py-3.5 px-3 transition-colors',
                              isRowSelected ? 'bg-[var(--row-selected)]' : 'group-hover:bg-surface-hover'
                            )}
                          >
                            {renderRemoteStatusBadge(acc)}
                          </td>
                          <td
                            className={cn(
                              'py-3.5 px-3 transition-colors',
                              isRowSelected ? 'bg-[var(--row-selected)]' : 'group-hover:bg-surface-hover'
                            )}
                          >
                            {renderConfirmBadge(acc)}
                          </td>
                          <td
                            className={cn(
                              'py-3.5 px-3 transition-colors',
                              isRowSelected ? 'bg-[var(--row-selected)]' : 'group-hover:bg-surface-hover'
                            )}
                          >
                            {renderSessionBadge(acc.sessionStatus)}
                          </td>

                          <td
                            className={cn(
                              'py-3.5 px-3 rounded-r-[16px] text-right transition-colors',
                              isRowSelected ? 'bg-[var(--row-selected)]' : 'group-hover:bg-surface-hover'
                            )}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedId(acc.id);
                              }}
                              aria-label={`Pilih @${acc.username}`}
                              className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-[10px] text-muted hover:text-ink"
                            >
                              <MoreHorizontal size={16} />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right Selected Account Detail Card (Asymmetric Top-Right Corner) */}
          <div className="bg-surface border border-border rounded-[26px] rounded-tr-[10px] p-6 xl:col-span-4 space-y-5">
            {!selectedAccount ? (
              <p className="text-sm text-muted py-8 text-center">{t.accounts.noSelection}</p>
            ) : (
              <>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display font-mono text-lg font-bold text-ink truncate">
                      @{selectedAccount.username}
                    </h2>
                    {renderRemoteStatusBadge(selectedAccount)}
                  </div>
                  <p className="text-xs text-muted">{t.accounts.selectedDetailSub}</p>

                  {selectedCooldownActive && (
                    <div className="pt-2">
                      <span className="badge-warn">
                        Cooldown {selectedCooldownMin}m ({selectedAccount.cooldownReason || 'limit'})
                      </span>
                    </div>
                  )}

                  {selectedAccount.confirmPostUrl && (
                    <a
                      href={selectedAccount.confirmPostUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-text underline underline-offset-4 pt-1"
                    >
                      Buka post konfirmasi <ExternalLink size={12} />
                    </a>
                  )}
                </div>

                <div className="space-y-3.5 pt-1">
                  <QuotaProgressRow
                    label={t.accounts.followHourLabel}
                    used={
                      selectedAccount.serverLimits?.follow?.hour?.used ??
                      selectedAccount.localCounts?.followHour ??
                      0
                    }
                    cap={
                      selectedAccount.serverLimits?.follow?.hour?.cap ??
                      SAFETY_DEFAULTS.FOLLOW_MAX_PER_HOUR
                    }
                  />
                  <QuotaProgressRow
                    label={t.accounts.likeHourLabel}
                    used={
                      selectedAccount.serverLimits?.like?.hour?.used ??
                      selectedAccount.localCounts?.likeHour ??
                      0
                    }
                    cap={
                      selectedAccount.serverLimits?.like?.hour?.cap ??
                      SAFETY_DEFAULTS.LIKE_MAX_PER_HOUR
                    }
                  />
                  <QuotaProgressRow
                    label={t.accounts.likeDayLabel}
                    used={
                      selectedAccount.serverLimits?.like?.day?.used ??
                      selectedAccount.localCounts?.likeDay ??
                      0
                    }
                    cap={
                      selectedAccount.serverLimits?.like?.day?.cap ??
                      SAFETY_DEFAULTS.LIKE_MAX_PER_DAY
                    }
                    accentDot
                  />
                  <QuotaProgressRow
                    label={t.accounts.followDayLabel}
                    used={
                      selectedAccount.serverLimits?.follow?.day?.used ??
                      selectedAccount.localCounts?.followDay ??
                      0
                    }
                    cap={
                      selectedAccount.serverLimits?.follow?.day?.cap ??
                      SAFETY_DEFAULTS.FOLLOW_MAX_PER_DAY
                    }
                  />
                </div>

                <div className="space-y-2.5 pt-2">
                  {selectedAccount.remoteStatus === 'active' &&
                    selectedAccount.confirmState !== 'confirmed' && (
                      <button
                        type="button"
                        onClick={() => handleCheckConfirm(selectedAccount)}
                        className="btn-forest w-full text-xs sm:text-sm"
                      >
                        {t.accounts.checkConfirmBtn}
                      </button>
                    )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleLoginBrowser(selectedAccount)}
                      className="btn-surface w-full px-3 text-xs sm:text-sm"
                    >
                      {t.accounts.loginBrowserBtn}
                    </button>

                    <button
                      type="button"
                      onClick={() => setCookieTarget(selectedAccount)}
                      className="btn-surface w-full px-3 text-xs sm:text-sm"
                    >
                      {t.accounts.importCookiesBtn}
                    </button>
                  </div>

                  {selectedCooldownActive && (
                    <button
                      type="button"
                      onClick={() => handleResetCooldown(selectedAccount)}
                      className="btn-surface w-full text-xs sm:text-sm text-status-warn"
                    >
                      {t.accounts.resetCooldownBtn}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setUnlinkTarget(selectedAccount)}
                    className="btn-danger-outline w-full text-xs sm:text-sm"
                  >
                    {t.accounts.unlinkBtn}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Bulk Link Modal */}
        <Dialog.Root open={isBulkOpen} onOpenChange={setIsBulkOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
            <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-[26px] bg-surface border border-border p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <Dialog.Title className="font-display text-base font-bold text-ink">
                  {t.accounts.bulkModalTitle}
                </Dialog.Title>
                <Dialog.Close asChild>
                  <button
                    type="button"
                    aria-label="Tutup"
                    className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-[10px] text-muted hover:text-ink hover:bg-surface-hover"
                  >
                    <X size={18} />
                  </button>
                </Dialog.Close>
              </div>

              <Dialog.Description className="text-xs sm:text-sm text-muted leading-relaxed">
                {t.accounts.bulkModalDesc}
              </Dialog.Description>

              <form onSubmit={handleBulkLink} className="space-y-4">
                <textarea
                  rows={6}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  required
                  placeholder={'@akun_ig_1\n@akun_ig_2\n@akun_ig_3'}
                  className="rhythm-input font-mono text-xs min-h-[132px]"
                />

                <div>
                  <label className="block text-xs font-medium text-muted mb-1.5">
                    {t.accounts.bulkCountryLabel}
                  </label>
                  <input
                    type="text"
                    maxLength={2}
                    value={bulkCountry}
                    onChange={(e) => setBulkCountry(e.target.value.toUpperCase())}
                    placeholder="ID"
                    className="rhythm-input w-28 font-mono uppercase text-xs"
                  />
                </div>

                {bulkFeedback && (
                  <p className="text-xs font-medium text-status-danger">{bulkFeedback}</p>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsBulkOpen(false)}
                    className="btn-surface text-xs sm:text-sm"
                  >
                    {t.accounts.cancelBtn}
                  </button>
                  <button
                    type="submit"
                    disabled={linking}
                    className="btn-lime text-xs sm:text-sm font-semibold"
                  >
                    {linking && <Loader2 size={14} className="animate-spin" />}
                    {t.accounts.bulkSubmitBtn}
                  </button>
                </div>
              </form>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

        {/* Import Cookies Modal */}
        <Dialog.Root
          open={!!cookieTarget}
          onOpenChange={(open) => !open && setCookieTarget(null)}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
            <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-[26px] bg-surface border border-border p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <Dialog.Title className="font-display text-base font-bold text-ink">
                  {t.accounts.cookieModalTitle} (@{cookieTarget?.username})
                </Dialog.Title>
                <Dialog.Close asChild>
                  <button
                    type="button"
                    aria-label="Tutup"
                    className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-[10px] text-muted hover:text-ink hover:bg-surface-hover"
                  >
                    <X size={18} />
                  </button>
                </Dialog.Close>
              </div>

              <Dialog.Description className="text-xs sm:text-sm text-muted leading-relaxed">
                {t.accounts.cookieModalDesc}
              </Dialog.Description>

              <form onSubmit={handleImportCookies} className="space-y-4">
                <textarea
                  rows={7}
                  value={cookiesText}
                  onChange={(e) => setCookiesText(e.target.value)}
                  required
                  placeholder='[{"name":"sessionid","value":"...","domain":".instagram.com"}]'
                  className="rhythm-input font-mono text-xs min-h-[152px]"
                />

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setCookieTarget(null)}
                    className="btn-surface text-xs sm:text-sm"
                  >
                    {t.accounts.cancelBtn}
                  </button>
                  <button
                    type="submit"
                    disabled={importingCookies}
                    className="btn-forest text-xs sm:text-sm"
                  >
                    {importingCookies && <Loader2 size={14} className="animate-spin" />}
                    {t.accounts.cookieSubmitBtn}
                  </button>
                </div>
              </form>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

        {/* Confirm Unlink Dialog */}
        <Dialog.Root
          open={!!unlinkTarget}
          onOpenChange={(open) => !open && setUnlinkTarget(null)}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
            <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-[26px] bg-surface border border-border p-6 space-y-4">
              <Dialog.Title className="font-display text-base font-bold text-ink">
                {t.accounts.confirmUnlinkTitle}
              </Dialog.Title>
              <Dialog.Description className="text-xs sm:text-sm text-muted leading-relaxed">
                <span className="font-mono font-semibold text-ink">@{unlinkTarget?.username}</span> —{' '}
                {t.accounts.confirmUnlinkDesc}
              </Dialog.Description>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUnlinkTarget(null)}
                  className="btn-surface text-xs sm:text-sm"
                >
                  {t.accounts.cancelBtn}
                </button>
                <button
                  type="button"
                  disabled={unlinking}
                  onClick={handleConfirmUnlink}
                  className="btn-danger-outline bg-status-danger-bg text-xs sm:text-sm"
                >
                  {unlinking && <Loader2 size={14} className="animate-spin" />}
                  {t.accounts.confirmRemoveBtn}
                </button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </main>
    </>
  );
}
