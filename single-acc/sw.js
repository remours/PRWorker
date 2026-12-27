import { prPage } from './pr.js';
import { PLATFORM_ACTIONS } from './platforms.js';

const STORAGE_KEY = 'pr_aio_state_v1';
const PR_URL = 'https://pr.social/tasks';
const NET_ORDER = ['ig', 'tt', 'x', 'sc', 'li'];
const NET_LABELS = { ig: 'Instagram', tt: 'TikTok', x: 'X', sc: 'SoundCloud', li: 'LinkedIn' };
const HOUR_MS = 60 * 60 * 1000;

const DEFAULT_TYPES_BY_NET = {
  ig: { follow: true, like: true, comment: true, share: false },
  tt: { follow: true, like: true, comment: true, share: true },
  x:  { follow: true, like: true, comment: true, share: false },
  sc: { follow: true, like: true, comment: false, share: false },
  li: { follow: true, like: false, comment: false, share: false }
};

const DEFAULT_PREFS = {
  networks: { ig: true, tt: true, x: true, sc: true, li: true },
  types: { follow: true, like: true, comment: true, share: true },
  typesByNet: DEFAULT_TYPES_BY_NET,
  followHourlyMax: { ig: 10, tt: 5, x: 10, sc: 10, li: 10 },
  minEnabled: false,
  minValue: 0.001,
  delayMinSec: 7,
  delayMaxSec: 14,
  smartRest: true
};

const netTypes = (prefs, n) => prefs?.typesByNet?.[n] || prefs?.types || DEFAULT_PREFS.types;

const REST_CFG = {
  longActiveMin: [90, 120],
  longRestSec: [120, 180],
  shortRestSec: [60, 180],
  streakRange: [4, 8]
};

let running = false;
let loopActive = false;
let runId = 0;
let prTabId = null;
let workerTabId = null;   // tab pekerja tetap (dipakai ulang antar task)
let extraTabId = null;    // tab tambahan yang dibuka halaman PR.Social (cadangan), ditutup setelah task
let activeNet = 'ig';
let statusText = 'Siap';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const randDelay = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const todayKey = () => new Date().toISOString().slice(0, 10);
const freshStats = () => ({
  dateKey: todayKey(),
  counts: Object.fromEntries(NET_ORDER.map(k => [k, { follow: 0, like: 0, comment: 0, share: 0 }])),
  earnedMicro: 0
});

function pruneTs(rawTs) {
  const cutoff = Date.now() - HOUR_MS;
  const out = {};
  for (const k of NET_ORDER) out[k] = (Array.isArray(rawTs?.[k]) ? rawTs[k] : []).filter(t => typeof t === 'number' && t > cutoff);
  return out;
}

async function getStore() {
  const raw = (await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY] || {};
  const p = raw.prefs || {};
  const legacyTypes = { ...DEFAULT_PREFS.types, ...p.types };
  const typesByNet = {};
  for (const k of NET_ORDER) {
    const base = { ...DEFAULT_TYPES_BY_NET[k], ...legacyTypes, ...(p.typesByNet?.[k] || {}) };
    if (k === 'sc') base.comment = false;
    if (k !== 'tt') base.share = false;
    if (k === 'li') { base.like = false; base.comment = false; base.share = false; }
    typesByNet[k] = base;
  }
  const prefs = {
    ...DEFAULT_PREFS, ...p,
    networks: { ...DEFAULT_PREFS.networks, ...p.networks },
    types: legacyTypes,
    typesByNet,
    followHourlyMax: { ...DEFAULT_PREFS.followHourlyMax, ...(p.followHourlyMax || p.followDailyMax) }
  };
  const followTs = pruneTs(raw.followTs);
  const commentTs = pruneTs(raw.commentTs);
  const baseStats = freshStats();
  const stats = raw.stats?.dateKey === todayKey()
    ? { ...baseStats, ...raw.stats, counts: { ...baseStats.counts, ...raw.stats.counts } }
    : baseStats;
  const zeroMap = () => Object.fromEntries(NET_ORDER.map(k => [k, 0]));
  return {
    prefs,
    stats,
    followTs,
    commentTs,
    hourlyFollowUsed: Object.fromEntries(NET_ORDER.map(k => [k, followTs[k].length])),
    hourlyCommentUsed: Object.fromEntries(NET_ORDER.map(k => [k, commentTs[k].length])),
    cooldowns: { ...zeroMap(), ...raw.cooldowns },
    platformCooldowns: { ...zeroMap(), ...raw.platformCooldowns },
    running: !!raw.running,
    activeNet: NET_ORDER.includes(raw.activeNet) ? raw.activeNet : 'ig',
    restUntil: Number(raw.restUntil || 0),
    logs: Array.isArray(raw.logs) ? raw.logs.slice(0, 80) : []
  };
}

let storeQueue = Promise.resolve();
function saveStore(patch) {
  const job = storeQueue.then(async () => {
    const { hourlyFollowUsed, hourlyCommentUsed, ...cur } = await getStore();
    const next = { ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) };
    await chrome.storage.local.set({ [STORAGE_KEY]: next });
    chrome.runtime.sendMessage({ type: 'aio_state_updated' }).catch(() => {});
    return next;
  });
  storeQueue = job.catch(() => {});
  return job;
}

function addLog(net, msg, level = 'info') {
  statusText = msg;
  const d = new Date();
  const ts = [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
  return saveStore(cur => ({ logs: [{ ts, net: net ? net.toUpperCase() : 'SYS', msg, level }, ...cur.logs].slice(0, 80) }));
}

const setCooldown = (kind, net, ms) => saveStore(cur => ({ [kind]: { ...cur[kind], [net]: Date.now() + ms } }));

async function clearBadge() {
  try { await chrome.action.setBadgeText({ text: '' }); } catch {}
}

function waitTabLoad(tabId, timeout = 18000) {
  return new Promise(resolve => {
    let done = false;
    const finish = res => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpd);
      resolve(res);
    };
    const onUpd = (id, info) => { if (id === tabId && info.status === 'complete') finish('complete'); };
    const timer = setTimeout(() => finish('timeout'), timeout);
    chrome.tabs.onUpdated.addListener(onUpd);
    chrome.tabs.get(tabId).then(t => { if (t?.status === 'complete') finish('complete'); }).catch(() => finish('gone'));
  });
}

async function reloadTab(tabId, timeout = 15000) {
  try { await chrome.tabs.reload(tabId); await waitTabLoad(tabId, timeout); } catch {}
}

async function runInTab(tabId, func, args = []) {
  try {
    const res = await chrome.scripting.executeScript({ target: { tabId }, func, args });
    return res?.[0]?.result ?? null;
  } catch (e) {
    const url = await chrome.tabs.get(tabId).then(t => t?.url).catch(() => null);
    return `exec_err:${e?.message || e}${url ? ` (${url})` : ''}`;
  }
}

const runPr = (tabId, op, args = []) => runInTab(tabId, prPage, [op, ...args]);
const runNet = (tabId, net, op, args = []) => runInTab(tabId, PLATFORM_ACTIONS[net], [op, ...args]);

async function ensurePrTab() {
  if (prTabId) {
    try {
      const t = await chrome.tabs.get(prTabId);
      if (t && /^https:\/\/pr\.social/i.test(t.url || '')) {
        await chrome.tabs.update(prTabId, { active: true });
        return prTabId;
      }
    } catch { prTabId = null; }
  }
  const existing = await chrome.tabs.query({ url: 'https://pr.social/*' }).catch(() => []);
  if (existing.length) {
    prTabId = existing[0].id;
    await chrome.tabs.update(prTabId, { active: true });
    return prTabId;
  }
  prTabId = (await chrome.tabs.create({ url: PR_URL, active: true })).id;
  await waitTabLoad(prTabId);
  return prTabId;
}

async function ensureWorkerTab(pTab) {
  if (!workerTabId) workerTabId = (await chrome.storage.session.get('wtab')).wtab ?? null;
  if (workerTabId) {
    if (await chrome.tabs.get(workerTabId).then(() => true).catch(() => false)) return workerTabId;
    workerTabId = null;
  }
  const windowId = await chrome.tabs.get(pTab).then(t => t.windowId).catch(() => undefined);
  workerTabId = (await chrome.tabs.create({ url: 'about:blank', active: false, windowId })).id;
  await chrome.storage.session.set({ wtab: workerTabId });
  return workerTabId;
}

// Tunggu sampai tab benar-benar sudah pindah dari about:blank dan selesai dimuat
async function waitNavigated(tabId, timeout = 18000) {
  await sleep(150);
  for (const end = Date.now() + timeout; Date.now() < end;) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) return;
    if (t.status === 'complete' && t.url && !t.url.startsWith('about:')) return;
    await sleep(250);
  }
}

// Pakai ulang 1 tab pekerja lewat tabs.update. tabs.create(active) menaikkan jendela browser ke depan,
// jadi hanya dipakai sekali saat bot dimulai (ensureWorkerTab) supaya tidak mengganggu aplikasi lain.
async function openWorkerTab(url, pTab) {
  const id = await ensureWorkerTab(pTab);
  await chrome.tabs.update(id, { url, active: true });
  await waitNavigated(id);
  return id;
}

// Kosongkan tab pekerja (tidak ditutup) agar video/audio berhenti; final=true menutupnya sekalian
async function closeWorkerTab(final = false) {
  if (extraTabId) { await chrome.tabs.remove(extraTabId).catch(() => {}); extraTabId = null; }
  if (!workerTabId) return;
  if (final) {
    await chrome.tabs.remove(workerTabId).catch(() => {});
    workerTabId = null;
    await chrome.storage.session.remove('wtab');
  } else {
    await chrome.tabs.update(workerTabId, { url: 'about:blank' }).catch(() => { workerTabId = null; });
  }
}

async function backToPr(pTab) {
  await closeWorkerTab();
  await chrome.tabs.update(pTab, { active: true }).catch(() => {});
}

async function openTabViaPanelClick(pTabId, netKey) {
  let created = null;
  const onCreated = tab => { if (!created && tab?.id && tab.id !== pTabId && tab.id !== workerTabId) created = tab.id; };
  chrome.tabs.onCreated.addListener(onCreated);
  try {
    const res = await runPr(pTabId, 'clickTarget', [netKey]);
    if (!res || res === 'not_found') return null;
    for (const end = Date.now() + 5000; !created && Date.now() < end;) await sleep(150);
    if (!created) return null;
    if (extraTabId && extraTabId !== created) await chrome.tabs.remove(extraTabId).catch(() => {});
    extraTabId = created;
    await waitTabLoad(created);
    return created;
  } finally {
    chrome.tabs.onCreated.removeListener(onCreated);
  }
}

async function mainLoop(myRunId) {
  if (loopActive) return;
  loopActive = true;

  const alive = () => running && myRunId === runId;
  const skipMap = {};
  const badUrls = new Set();
  const failUrlCounts = new Map();
  let activeFailCount = 0;
  let resumeAttempts = 0;
  let stuckInProgress = 0;
  let netIdx = 0;
  let fallbackSweepLeft = 0;
  let cycle = 0;
  let emptySweeps = 0;
  let nonFollowStreak = 0;
  let streakTarget = randDelay(...REST_CFG.streakRange);
  let longBreakAt = Date.now() + randDelay(...REST_CFG.longActiveMin) * 60000;

  const waitRest = async until => {
    while (alive() && Date.now() < until) await sleep(Math.min(20000, Math.max(0, until - Date.now())));
    if (alive()) await saveStore({ restUntil: 0 });
  };
  const restFor = async (ms, reason) => {
    const until = Date.now() + ms;
    await saveStore({ restUntil: until });
    const d = new Date(until);
    const hhmm = [d.getHours(), d.getMinutes()].map(n => String(n).padStart(2, '0')).join(':');
    await addLog('SYS', `${reason} -> istirahat ${Math.max(1, Math.round(ms / 60000))} mnt (lanjut \u00b1${hhmm})`);
    await waitRest(until);
    if (alive()) await addLog('SYS', 'Istirahat selesai, lanjut kerja.');
  };

  try {
    while (alive()) {
      const store = await getStore();
      const { prefs, followTs, commentTs, hourlyFollowUsed, hourlyCommentUsed, cooldowns, platformCooldowns } = store;
      const enabledNets = NET_ORDER.filter(n => prefs.networks[n]);

      if (!enabledNets.length) {
        await addLog('SYS', 'Semua platform dimatikan. Bot berhenti.', 'warn');
        running = false;
        await saveStore({ running: false });
        break;
      }

      if (store.restUntil > Date.now()) {
        if (prefs.smartRest === false) {
          await saveStore({ restUntil: 0 });
        } else {
          await addLog('SYS', `Melanjutkan istirahat (\u00b1${Math.ceil((store.restUntil - Date.now()) / 60000)} mnt lagi)...`);
          await waitRest(store.restUntil);
          continue;
        }
      }

      const pTab = await ensurePrTab();
      if (!alive()) break;
      let panel = await runPr(pTab, 'inspectPanel');
      let targetNet = null;
      let currentSig = null;

      // 1. Lanjutkan task aktif, atau pilih & mulai task baru
      if (panel?.hasActive && panel.net) {
        resumeAttempts = 0;
        if (panel.hasKeepPrompt) { await runPr(pTab, 'keepTask'); await sleep(400); }
        if (activeFailCount >= 2) {
          await addLog(panel.net, 'Task aktif gagal 2x -> paksa batal & muat ulang PR.Social...', 'warn');
          await runPr(pTab, 'cancelTask');
          await reloadTab(pTab);
          activeFailCount = 0;
          continue;
        }
        targetNet = panel.net;
        activeNet = targetNet;
        const idx = enabledNets.indexOf(targetNet);
        if (idx >= 0) netIdx = idx;
        stuckInProgress = 0;
        await saveStore({ activeNet });
        await addLog(targetNet, `Melanjutkan task ${panel.taskType.toUpperCase()} yang sedang aktif...`);
      } else {
        const resume = await runPr(pTab, 'resumeInProgress');
        if (resume?.clicked || resume?.hasBanner) {
          resumeAttempts++;
          const logNet = resume.net || activeNet || 'SYS';
          if (resumeAttempts >= 3) {
            await addLog(logNet, `Task in progress belum terbuka setelah ${resumeAttempts}x -> reload halaman...`, 'warn');
            await reloadTab(pTab);
            resumeAttempts = 0;
          } else if (resume.clicked) {
            await addLog(logNet, `Task in progress terdeteksi -> klik "${resume.clicked}" untuk melanjutkan...`);
          } else {
            await addLog(logNet, 'Banner task in progress terdeteksi, menunggu panel terbuka...');
            await sleep(1200);
          }
          continue;
        }

        resumeAttempts = 0;
        activeFailCount = 0;

        // Hitung hak aksi per platform untuk cek cepat di All networks
        const allowedByNet = {};
        let anyAllowed = false;
        let allOnCooldown = true;
        for (const n of enabledNets) {
          if (Date.now() < (platformCooldowns[n] || 0)) {
            allowedByNet[n] = { follow: false, like: false, comment: false, share: false };
            continue;
          }
          allOnCooldown = false;
          const uF = hourlyFollowUsed[n] || 0;
          const uC = hourlyCommentUsed[n] || 0;
          const m = prefs.followHourlyMax[n] ?? 10;
          const commMax = m > 0 ? m : 5;
          const nt = netTypes(prefs, n);
          const allow = {
            follow: !!nt.follow && m > 0 && uF < m && Date.now() >= (cooldowns[n] || 0),
            like: n === 'li' ? false : !!nt.like,
            comment: (n === 'sc' || n === 'li') ? false : (!!nt.comment && uC < commMax),
            share: n === 'tt' && nt.share !== false
          };
          allowedByNet[n] = allow;
          if (allow.follow || allow.like || allow.comment || allow.share) anyAllowed = true;
        }

        if (!anyAllowed) {
          if (allOnCooldown) {
            await addLog('SYS', 'Semua platform sedang dalam masa jeda limit/captcha, menunggu 45 detik...', 'warn');
          } else {
            const oldest = NET_ORDER.flatMap(k => [...(followTs[k] || []), ...(commentTs[k] || [])]).sort((a, b) => a - b)[0];
            const waitMin = oldest ? Math.max(1, Math.ceil((oldest + HOUR_MS - Date.now()) / 60000)) : 5;
            await addLog('SYS', `Kuota follow/komen per jam penuh di semua platform (slot baru \u00b1${waitMin} mnt lagi), jeda 45 detik...`, 'warn');
          }
          await sleep(45000);
          emptySweeps = 0;
          fallbackSweepLeft = 0;
          continue;
        }

        let pick = null;
        let pickedFromAll = false;
        let allowedTypes = null;

        // Prioritas 1: Cek "All networks" (urut reward terbesar) lebih dulu
        if (fallbackSweepLeft <= 0) {
          let selAll = await runPr(pTab, 'selectNetwork', ['all']);
          if (selAll !== 'clicked') { await sleep(250); selAll = await runPr(pTab, 'selectNetwork', ['all']); }
          if (selAll === 'clicked') {
            await sleep(400);
            const fAll = await runPr(pTab, 'applyAllTypeFilter');
            await sleep(String(fAll).startsWith('changed') ? 550 : 150);
            pick = await runPr(pTab, 'pickCardAll', [allowedByNet, prefs.minEnabled, prefs.minValue, skipMap]);
            if (pick?.status === 'selected' && pick.net) {
              pickedFromAll = true;
              targetNet = pick.net;
              activeNet = targetNet;
              await saveStore({ activeNet });
            } else if (pick?.status !== 'has_in_progress') {
              await addLog('SYS', 'All networks belum ada kartu cocok -> cek tiap platform (IG -> SC)...');
              fallbackSweepLeft = enabledNets.length;
              pick = null;
            }
          } else {
            fallbackSweepLeft = enabledNets.length;
          }
        }

        // Prioritas 2 (Fallback): Cek per platform satu per satu (IG -> TT -> X -> SC)
        if (!pickedFromAll && pick?.status !== 'has_in_progress') {
          targetNet = enabledNets[netIdx % enabledNets.length];
          activeNet = targetNet;
          await saveStore({ activeNet });

          if (Date.now() < (platformCooldowns[targetNet] || 0)) {
            const leftMin = Math.max(1, Math.ceil((platformCooldowns[targetNet] - Date.now()) / 60000));
            await addLog(targetNet, `Melewati ${NET_LABELS[targetNet]} (jeda limit \u00b1${leftMin} mnt lagi), geser...`);
            netIdx++; emptySweeps++;
            if (fallbackSweepLeft > 0) fallbackSweepLeft--;
            if (emptySweeps >= enabledNets.length) {
              const sec = randDelay(15, 20);
              await addLog('SYS', `Antrean semua platform kosong, tunggu ${sec} detik lalu refresh...`);
              await sleep(sec * 1000);
              if (alive()) await reloadTab(pTab);
              emptySweeps = 0; fallbackSweepLeft = 0;
            }
            continue;
          }

          const hrUsed = hourlyFollowUsed[targetNet] || 0;
          const hrCommUsed = hourlyCommentUsed[targetNet] || 0;
          const hrMax = prefs.followHourlyMax[targetNet] ?? 10;
          const hrCommMax = hrMax > 0 ? hrMax : 5;
          const tNt = netTypes(prefs, targetNet);
          const followAllowed = !!tNt.follow && hrMax > 0 && hrUsed < hrMax && Date.now() >= (cooldowns[targetNet] || 0);
          allowedTypes = allowedByNet[targetNet];

          if (!allowedTypes.follow && !allowedTypes.like && !allowedTypes.comment && !allowedTypes.share) {
            await addLog(targetNet, `Melewati ${NET_LABELS[targetNet]} (kuota follow/komen penuh / tipe task nonaktif), geser...`);
            netIdx++; emptySweeps++;
            if (fallbackSweepLeft > 0) fallbackSweepLeft--;
            if (emptySweeps >= enabledNets.length) {
              const sec = randDelay(15, 20);
              await addLog('SYS', `Antrean semua platform kosong, tunggu ${sec} detik lalu refresh...`);
              await sleep(sec * 1000);
              if (alive()) await reloadTab(pTab);
              emptySweeps = 0; fallbackSweepLeft = 0;
            }
            continue;
          }

          let selRes = await runPr(pTab, 'selectNetwork', [targetNet]);
          if (selRes !== 'clicked') { await sleep(300); selRes = await runPr(pTab, 'selectNetwork', [targetNet]); }
          await sleep(450);
          const fRes = await runPr(pTab, 'applyTypeFilter', [allowedTypes, cycle, false]);
          await sleep(String(fRes).startsWith('changed') ? 650 : 200);

          const allowedCount = ['share', 'like', 'comment', 'follow'].filter(k => allowedTypes[k]).length;
          pick = await runPr(pTab, 'pickCard', [targetNet, prefs.minEnabled, prefs.minValue, allowedTypes, skipMap]);
          for (let t = 1; t < allowedCount && (!pick || ['empty', 'below_min', 'skipped_all'].includes(pick.status)); t++) {
            const fRes2 = await runPr(pTab, 'applyTypeFilter', [allowedTypes, cycle + t, true]);
            await sleep(String(fRes2).startsWith('changed') ? 650 : 350);
            pick = await runPr(pTab, 'pickCard', [targetNet, prefs.minEnabled, prefs.minValue, allowedTypes, skipMap]);
          }

          if (!pick || (pick.status !== 'selected' && pick.status !== 'has_in_progress')) {
            const noComm = targetNet === 'sc' || targetNet === 'li';
            const note = pick?.status === 'skipped_all'
              ? ' (task tersisa sudah di-skip)'
              : ((!followAllowed && !!tNt.follow) || (!noComm && !!tNt.comment && hrCommUsed >= hrCommMax)
                  ? ` (jam ini F:${hrMax > 0 ? `${hrUsed}/${hrMax}` : 'OFF'}${noComm ? '' : ` C:${hrCommUsed}/${hrCommMax}`})`
                  : '');
            await addLog(targetNet, `Tidak ada task cocok di ${NET_LABELS[targetNet]}${note} [net: ${selRes}, filter: ${fRes}], geser...`);
            netIdx++; emptySweeps++;
            if (fallbackSweepLeft > 0) fallbackSweepLeft--;
            if (emptySweeps >= enabledNets.length) {
              const sec = randDelay(15, 20);
              await addLog('SYS', `Antrean semua platform kosong, tunggu ${sec} detik lalu refresh...`);
              await sleep(sec * 1000);
              if (alive()) await reloadTab(pTab);
              emptySweeps = 0; fallbackSweepLeft = 0;
            }
            continue;
          }
        }

        if (pick?.status === 'has_in_progress') {
          stuckInProgress++;
          const res = await runPr(pTab, 'resumeInProgress');
          const logNet = targetNet || activeNet || 'SYS';
          if (stuckInProgress >= 6) {
            await addLog(logNet, `Task menggantung tidak bisa dibuka ${stuckInProgress}x (${pick.reason || '-'}) -> reload & geser platform...`, 'warn');
            await reloadTab(pTab);
            stuckInProgress = 0; netIdx++; fallbackSweepLeft = 0;
            await sleep(1500);
          } else if (stuckInProgress % 3 === 0) {
            await addLog(logNet, `Task menggantung belum terbuka (${stuckInProgress}x) -> reload PR.Social...`, 'warn');
            await reloadTab(pTab);
          } else {
            await addLog(logNet, `Membuka task yang masih menggantung di PR.Social... (${res?.clicked || 'tombol tidak ditemukan'})`, 'warn');
            await sleep(1200);
          }
          continue;
        }
        stuckInProgress = 0;

        emptySweeps = 0;
        currentSig = pick.sig;
        await sleep(120);
        let started = await runPr(pTab, 'clickStart', [prefs.minEnabled, prefs.minValue]);
        for (let retry = 0; retry < 4 && started?.status === 'taken' && alive(); retry++) {
          if (currentSig) skipMap[currentSig] = (skipMap[currentSig] || 0) + 2;
          await runPr(pTab, 'handleTaken');
          await addLog(targetNet, 'Task sudah diambil orang lain -> langsung ambil kartu berikutnya...');
          const nextPick = pickedFromAll
            ? await runPr(pTab, 'pickCardAll', [allowedByNet, prefs.minEnabled, prefs.minValue, skipMap])
            : await runPr(pTab, 'pickCard', [targetNet, prefs.minEnabled, prefs.minValue, allowedTypes, skipMap]);
          if (!nextPick || nextPick.status !== 'selected') { started = { status: 'taken_exhausted' }; break; }
          if (pickedFromAll && nextPick.net) {
            targetNet = nextPick.net;
            activeNet = targetNet;
            await saveStore({ activeNet });
          }
          currentSig = nextPick.sig;
          await sleep(120);
          started = await runPr(pTab, 'clickStart', [prefs.minEnabled, prefs.minValue]);
        }
        if (!started || started.status !== 'started') {
          if (started?.status === 'has_in_progress') {
            await addLog(targetNet, 'Ada task lain menggantung -> membuka task tersebut...', 'warn');
            await runPr(pTab, 'resumeInProgress');
            await sleep(1200);
          } else if (started?.status === 'taken' || started?.status === 'taken_exhausted') {
            if (currentSig && started.status === 'taken') skipMap[currentSig] = (skipMap[currentSig] || 0) + 2;
            if (started.status === 'taken') await runPr(pTab, 'handleTaken');
            await addLog(targetNet, 'Task sudah diambil orang lain -> cari task berikutnya...');
            if (pickedFromAll && started.status === 'taken_exhausted') fallbackSweepLeft = enabledNets.length;
            await sleep(300);
          } else {
            if (currentSig) skipMap[currentSig] = (skipMap[currentSig] || 0) + (started?.status === 'no_start_btn' ? 1 : 2);
            await addLog(targetNet, `Gagal Start task (${started?.status || 'unknown'}), melewati kartu...`, 'warn');
            if (!pickedFromAll) netIdx++;
          }
          continue;
        }

        // Begitu task berhasil diambil, siklus berikutnya kembali prioritaskan All networks
        fallbackSweepLeft = 0;

        for (let i = 0; i < 3; i++) {
          panel = await runPr(pTab, 'inspectPanel');
          if (panel?.hasActive) break;
          await sleep(250);
        }
      }

      if (!alive()) break;

      // Helper lokal untuk skenario gagal/taken/invalid di task aktif
      const checkTaken = async () => {
        const res = await runPr(pTab, 'handleTaken');
        if (res !== 'next_clicked' && res !== 'taken') return false;
        if (currentSig) skipMap[currentSig] = (skipMap[currentSig] || 0) + 2;
        await addLog(targetNet, 'Task sudah diambil orang lain -> cari task berikutnya...');
        await sleep(800);
        return true;
      };
      const abortTask = async (msg, { countFail = false, penalty = 0, waitMs = 1500, retryCancel = false } = {}) => {
        if (countFail) activeFailCount++;
        if (penalty && currentSig) skipMap[currentSig] = (skipMap[currentSig] || 0) + penalty;
        await backToPr(pTab);
        let ok = await runPr(pTab, 'cancelTask');
        if (!ok && retryCancel) { await sleep(600); ok = await runPr(pTab, 'cancelTask'); }
        await addLog(targetNet, typeof msg === 'function' ? msg(ok) : msg, 'warn');
        if (waitMs) await sleep(waitMs);
      };

      if (await checkTaken()) continue;

      // 2. Ambil & buka link target
      const taskType = panel?.taskType || 'follow';
      const needsProof = !!panel?.needsProof;
      const isRepost = !!panel?.isRepost;
      const rewardUsd = panel?.rewardUsd || 0;
      let extracted = await runPr(pTab, 'extractLink', [targetNet]);
      if (!extracted?.url) { await sleep(900); extracted = await runPr(pTab, 'extractLink', [targetNet]); }

      let openedUrl = extracted?.url || null;
      const handleInvalid = async reasonMsg => {
        if (openedUrl) badUrls.add(openedUrl);
        if (currentSig) skipMap[currentSig] = (skipMap[currentSig] || 0) + 2;
        await backToPr(pTab);
        const rep = await runPr(pTab, 'reportBroken');
        if (rep === 'reported') {
          await addLog(targetNet, `${reasonMsg} -> Lapor "Link does not work".`, 'warn');
        } else {
          const cancelled = await runPr(pTab, 'cancelTask');
          if (!cancelled) activeFailCount++;
          await addLog(targetNet, `${reasonMsg} -> ${cancelled ? 'Cancel task.' : 'Gagal lapor/batal.'}`, 'warn');
        }
        await sleep(1200);
      };

      if (openedUrl && badUrls.has(openedUrl)) { await handleInvalid('Link sebelumnya tidak valid'); continue; }

      // Jeda acak 1-2 detik setelah Start sebelum link dibuka (supaya tidak terlalu cepat)
      await sleep(randDelay(1000, 2000));
      if (!alive()) break;

      const wTab = extracted?.url
        ? (await addLog(targetNet, `Membuka ${taskType.toUpperCase()}${needsProof ? ' + SS' : ''}: ${extracted.url}`), await openWorkerTab(extracted.url, pTab))
        : (await addLog(targetNet, `Membuka ${taskType.toUpperCase()}${needsProof ? ' + SS' : ''} langsung dari panel...`), await openTabViaPanelClick(pTab, targetNet));

      if (!wTab) {
        if (await checkTaken()) continue;
        await abortTask('Link target tidak ditemukan -> membatalkan task...', { countFail: true, penalty: 1 });
        continue;
      }

      if (!openedUrl) openedUrl = await chrome.tabs.get(wTab).then(t => t?.url || null).catch(() => null);
      if (openedUrl && badUrls.has(openedUrl)) { await handleInvalid('Link tidak valid terdeteksi ulang'); continue; }

      // Follow TikTok yang mengarah ke video -> pindah langsung ke halaman profilnya
      if (targetNet === 'tt' && taskType === 'follow') {
        try {
          let curUrl = (await chrome.tabs.get(wTab))?.url || '';
          if (/^https?:\/\/(?:vt|vm)\.tiktok\.com\//i.test(curUrl)) {
            await sleep(1500);
            curUrl = (await chrome.tabs.get(wTab))?.url || curUrl;
          }
          const vm = curUrl.match(/^https?:\/\/(?:www\.|m\.)?tiktok\.com\/(@[^/?#]+)\/(?:video|photo)\//i);
          if (vm) {
            await addLog('tt', `Link Follow mengarah ke video -> pindah ke profil ${vm[1]}...`);
            await chrome.tabs.update(wTab, { url: `https://www.tiktok.com/${vm[1]}` });
            await waitNavigated(wTab);
          }
        } catch {}
      }

      await sleep(randDelay(2000, 3500));
      if (!alive()) break;

      // 3. Cek kesiapan halaman & jalankan aksi di platform
      let readyState = null;
      for (const end = Date.now() + 10000; Date.now() < end && alive();) {
        readyState = await runNet(wTab, targetNet, 'ready');
        if (readyState && !(typeof readyState === 'string' && readyState.startsWith('exec_err:'))) break;
        await sleep(450);
      }

      if (typeof readyState === 'string' && readyState.startsWith('exec_err:')) {
        await abortTask(`Gagal akses tab (${readyState})`, { countFail: true });
        continue;
      }
      if (readyState === 'invalid' || !readyState) {
        const msg = readyState === 'invalid'
          ? `Link tidak valid / pembatasan di ${NET_LABELS[targetNet]}`
          : `Halaman kosong / tidak termuat di ${NET_LABELS[targetNet]}`;
        await handleInvalid(msg);
        continue;
      }
      if (readyState === 'limit') {
        await setCooldown('platformCooldowns', targetNet, 2 * HOUR_MS);
        await abortTask(`Limit/blokir terdeteksi di ${NET_LABELS[targetNet]}! Platform dijeda 2 jam.`, { waitMs: 0 });
        continue;
      }

      const actionArgs = taskType === 'comment' ? [extracted?.commentText || '', isRepost] : [];
      if (taskType === 'comment' && !isRepost) {
        const c = extracted?.commentText || '';
        if (extracted?.hasCommentBox && !c) {
          await abortTask('Teks komentar wajib tidak terbaca di panel -> batal agar tidak salah komen.', { countFail: true, penalty: 1 });
          continue;
        }
        await addLog(targetNet, c ? `Teks komentar: "${c.length > 60 ? c.slice(0, 60) + '...' : c}"` : 'Teks komentar tidak ditemukan di panel.', c ? 'info' : 'warn');
      }
      const actionRes = await runNet(wTab, targetNet, taskType, actionArgs);

      if (actionRes === 'invalid_link') {
        await handleInvalid(`Konten privat / tidak tersedia di ${NET_LABELS[targetNet]}`);
        continue;
      }
      if (typeof actionRes === 'string' && /^(?:button_not_found|comment_dialog_not_found|repost_button_not_found|share_button_not_found|textarea_not_found)/.test(actionRes)) {
        const recheck = await runNet(wTab, targetNet, 'ready');
        if (recheck === 'invalid' || !recheck || actionRes === 'button_not_found(art=false,grp=0)') {
          await handleInvalid(`Postingan / tombol tidak tersedia di ${NET_LABELS[targetNet]}`);
          continue;
        }
      }
      if (actionRes === 'rate_limited') {
        if (taskType === 'follow') {
          await setCooldown('cooldowns', targetNet, 2 * HOUR_MS);
          await abortTask(`Follow ${NET_LABELS[targetNet]} kena batas! Auto-fallback ke Like/Komen.`, { waitMs: 0 });
        } else {
          await setCooldown('platformCooldowns', targetNet, 2 * HOUR_MS);
          await abortTask(`Limit/blokir pada ${NET_LABELS[targetNet]}! Platform dijeda 2 jam.`, { waitMs: 0 });
        }
        continue;
      }

      const isSuccess = ['followed', 'liked', 'commented', 'shared'].includes(actionRes);
      if (!isSuccess && actionRes !== 'already') {
        if (openedUrl) {
          const fc = (failUrlCounts.get(openedUrl) || 0) + 1;
          failUrlCounts.set(openedUrl, fc);
          if (fc >= 2) badUrls.add(openedUrl);
        }
        await abortTask(
          ok => `Aksi gagal (${actionRes || 'timeout'}), ${ok ? 'task dibatalkan.' : 'gagal batal, cek ulang panel...'}`,
          { countFail: true, penalty: 1, waitMs: 1800, retryCancel: true }
        );
        continue;
      }

      activeFailCount = 0;

      // 4. Screenshot bukti (jika diminta), upload, lalu konfirmasi di PR.Social
      let ssDataUrl = null;
      if (needsProof) {
        if (!isSuccess) {
          await abortTask('Sudah pernah dilakukan sebelumnya (butuh SS baru) -> batal.', { waitMs: 0 });
          continue;
        }
        await chrome.tabs.update(wTab, { active: true }).catch(() => {});
        await sleep(900);
        try {
          const tabInfo = await chrome.tabs.get(wTab);
          ssDataUrl = await chrome.tabs.captureVisibleTab(tabInfo.windowId, { format: 'jpeg', quality: 82 });
        } catch {}
        if (!ssDataUrl) {
          await abortTask('Gagal menangkap screenshot bukti -> batal.', { waitMs: 0 });
          continue;
        }
      }

      await backToPr(pTab);
      await sleep(800);
      if (!alive()) break;

      let upRes = null;
      if (needsProof && ssDataUrl) {
        upRes = await runPr(pTab, 'uploadProof', [ssDataUrl]);
        if (upRes !== 'submitted' && upRes !== 'uploaded') {
          await abortTask(`Gagal upload bukti SS (${upRes}), task dibatalkan.`, { countFail: true, penalty: 1 });
          continue;
        }
        await addLog(targetNet, `Upload bukti SS: ${upRes}`);
        await sleep(1000);
      }

      let chkSt = await runPr(pTab, 'checkStatus');
      let confirmed = chkSt === 'confirmed';
      if (!confirmed) {
        let chkRes = await runPr(pTab, 'clickCheck');
        const pollConfirm = async ms => {
          for (const end = Date.now() + ms; Date.now() < end && alive();) {
            chkSt = await runPr(pTab, 'checkStatus');
            if (chkSt === 'confirmed') return true;
            await sleep(500);
          }
          return false;
        };
        if (chkRes === 'clicked' || upRes === 'submitted') {
          confirmed = await pollConfirm(9000);
        } else {
          chkSt = await runPr(pTab, 'checkStatus');
          confirmed = chkSt === 'confirmed';
        }
        // Jika PR.Social menampilkan "Still checking" + "Check again in Xs", tunggu countdown lalu klik Check again (maks 2x)
        for (let round = 1; !confirmed && chkSt?.checking && round <= 2 && alive(); round++) {
          const waitSec = Math.min(45, Math.max(5, Number(chkSt.waitSec) || 25));
          await addLog(targetNet, `PR.Social masih memeriksa (Still checking) -> tunggu ${waitSec} dtk lalu Check again (${round}/2)...`);
          for (const end = Date.now() + (waitSec + 2) * 1000; Date.now() < end && alive();) {
            await sleep(1500);
            chkSt = await runPr(pTab, 'checkStatus');
            if (chkSt === 'confirmed') { confirmed = true; break; }
            const tryAgain = await runPr(pTab, 'clickCheck');
            if (tryAgain === 'clicked') {
              chkRes = 'clicked';
              confirmed = await pollConfirm(8000);
              break;
            }
          }
        }
        if (!confirmed) {
          await abortTask(`Verifikasi task belum terkonfirmasi (check: ${chkRes}, upload: ${upRes || 'none'}), task dibatalkan & dilewati.`, { countFail: true, penalty: 2 });
          continue;
        }
      }

      // 5. Catat statistik, log, dan istirahat pintar
      if (isSuccess) {
        const latest = await saveStore(cur => {
          cur.stats.counts[targetNet][taskType] = (cur.stats.counts[targetNet][taskType] || 0) + 1;
          cur.stats.earnedMicro += Math.round(rewardUsd * 10000);
          const followTsNext = taskType === 'follow'
            ? pruneTs({ ...cur.followTs, [targetNet]: [...(cur.followTs[targetNet] || []), Date.now()] })
            : cur.followTs;
          const commentTsNext = taskType === 'comment'
            ? pruneTs({ ...cur.commentTs, [targetNet]: [...(cur.commentTs[targetNet] || []), Date.now()] })
            : cur.commentTs;
          return { stats: cur.stats, followTs: followTsNext, commentTs: commentTsNext };
        });
        const hrNow = (latest.followTs[targetNet] || []).length;
        const hrCommNow = (latest.commentTs[targetNet] || []).length;
        const hrCap = latest.prefs.followHourlyMax[targetNet];
        const hrCommCap = hrCap > 0 ? hrCap : 5;
        const noComm = targetNet === 'sc' || targetNet === 'li';
        await addLog(targetNet, `Sukses ${taskType.toUpperCase()} (+$${rewardUsd.toFixed(4)}) | Jam ini F:${hrCap > 0 ? `${hrNow}/${hrCap}` : 'OFF'}${noComm ? '' : ` C:${hrCommNow}/${hrCommCap}`}`);

        if (latest.prefs.smartRest !== false) {
          const followBlocked = !!netTypes(latest.prefs, targetNet).follow && hrCap > 0 && (hrNow >= hrCap || Date.now() < (latest.cooldowns[targetNet] || 0));
          if (taskType === 'follow') nonFollowStreak = 0;
          else if (followBlocked) nonFollowStreak++;

          if (Date.now() >= longBreakAt) {
            cycle++;
            await restFor(randDelay(...REST_CFG.longRestSec) * 1000, 'Sudah aktif cukup lama');
            longBreakAt = Date.now() + randDelay(...REST_CFG.longActiveMin) * 60000;
            nonFollowStreak = 0;
            continue;
          }
          if (nonFollowStreak >= streakTarget) {
            const oldest = (latest.followTs[targetNet] || [])[0];
            const slotMs = oldest ? oldest + HOUR_MS - Date.now() : 0;
            let restMs = randDelay(...REST_CFG.shortRestSec) * 1000;
            if (slotMs > 0) restMs = Math.max(REST_CFG.shortRestSec[0] * 1000, Math.min(restMs, slotMs + 30000));
            cycle++;
            await restFor(restMs, `Kuota follow ${NET_LABELS[targetNet]} penuh & sudah ${nonFollowStreak} task Like/Komen`);
            nonFollowStreak = 0;
            streakTarget = randDelay(...REST_CFG.streakRange);
            continue;
          }
        }
      } else {
        await addLog(targetNet, 'Sudah diikuti/disukai sebelumnya -> task aktif dikonfirmasi selesai.');
      }

      cycle++;
      await sleep(randDelay(prefs.delayMinSec, prefs.delayMaxSec) * 1000);
    }
  } finally {
    loopActive = false;
    await clearBadge();
    chrome.runtime.sendMessage({ type: 'aio_state_updated' }).catch(() => {});
  }
}

chrome.runtime.onInstalled.addListener(async details => {
  if (details.reason === 'install') {
    running = false;
    await chrome.alarms.clear('aio_keepalive');
    await saveStore({ running: false });
  }
});

chrome.alarms.onAlarm.addListener(async a => {
  if (a.name !== 'aio_keepalive') return;
  const store = await getStore();
  running = store.running;
  activeNet = store.activeNet;
  if (running && !loopActive) { runId++; mainLoop(runId); }
  else if (!running) await chrome.alarms.clear('aio_keepalive');
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (msg?.type === 'aio_get_state') {
      const store = await getStore();
      if (!loopActive) { running = store.running; activeNet = store.activeNet; }
      sendResponse({ ...store, ok: true, running, activeNet, statusText });
    } else if (msg?.type === 'aio_save_prefs') {
      const next = await saveStore({ prefs: msg.prefs });
      sendResponse({ ok: true, prefs: next.prefs });
    } else if (msg?.type === 'aio_start') {
      if (!running) {
        running = true; runId++;
        await saveStore({ running: true, restUntil: 0 });
        await chrome.alarms.create('aio_keepalive', { periodInMinutes: 1 });
        await addLog('SYS', 'Auto Task dimulai (limit Follow & Komen per jam aktif).');
        await clearBadge();
        // Siapkan tab pekerja sekarang (jendela browser sedang di depan karena popup baru diklik)
        await ensureWorkerTab(await ensurePrTab()).catch(() => {});
        mainLoop(runId);
      }
      sendResponse({ ok: true });
    } else if (msg?.type === 'aio_stop') {
      running = false; runId++;
      await saveStore({ running: false, restUntil: 0 });
      await chrome.alarms.clear('aio_keepalive');
      await addLog('SYS', 'Bot dihentikan manual.');
      await clearBadge();
      await closeWorkerTab(true);
      sendResponse({ ok: true });
    } else if (msg?.type === 'aio_clear_logs') {
      await saveStore({ logs: [] });
      sendResponse({ ok: true });
    }
  })();
  return true;
});
