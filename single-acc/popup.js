const $ = id => document.getElementById(id);

const THEME_KEY = 'pr_aio_theme_v1';
const THEME_MODES = ['auto', 'light', 'dark'];
const THEME_META = {
  auto: {
    label: 'Auto',
    svg: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="5.5"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" stroke="none"/></svg>'
  },
  light: {
    label: 'Siang',
    svg: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"/></svg>'
  },
  dark: {
    label: 'Malam',
    svg: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M12.8 10.2A5.5 5.5 0 0 1 5.8 3.2a5.5 5.5 0 1 0 7 7z"/></svg>'
  }
};

const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');
let themeMode = 'auto';

function applyTheme(mode) {
  themeMode = THEME_MODES.includes(mode) ? mode : 'auto';
  const resolved = themeMode === 'auto' ? (darkMedia.matches ? 'dark' : 'light') : themeMode;
  document.documentElement.setAttribute('data-theme', resolved);
  $('brandLogo').src = resolved === 'dark' ? 'icons/logo-dark.svg' : 'icons/logo-light.svg';
  $('themeIco').innerHTML = THEME_META[themeMode].svg;
  $('themeBtn').title = `Tema: ${THEME_META[themeMode].label} (klik untuk ganti)`;
  $('themeBtn').setAttribute('aria-label', `Tema: ${THEME_META[themeMode].label}`);
  $('dotAuto').classList.toggle('on', themeMode === 'auto');
  $('dotLight').classList.toggle('on', themeMode === 'light');
  $('dotDark').classList.toggle('on', themeMode === 'dark');
}

async function initTheme() {
  try {
    const res = await chrome.storage.local.get(THEME_KEY);
    applyTheme(res?.[THEME_KEY] || 'auto');
  } catch {
    applyTheme('auto');
  }
}

darkMedia.addEventListener('change', () => {
  if (themeMode === 'auto') applyTheme('auto');
});

$('themeBtn').addEventListener('click', async () => {
  const next = THEME_MODES[(THEME_MODES.indexOf(themeMode) + 1) % THEME_MODES.length];
  applyTheme(next);
  try { await chrome.storage.local.set({ [THEME_KEY]: next }); } catch {}
});

$('brandLogo')?.addEventListener('error', e => { e.target.style.display = 'none'; });

const NET_ORDER = ['ig', 'tt', 'x', 'sc', 'li'];
const NET_LABELS = { ig: 'Instagram', tt: 'TikTok', x: 'X (Twitter)', sc: 'SoundCloud', li: 'LinkedIn' };
const SEL_KEY = 'pr_aio_selected_net_v1';
const DEFAULT_TYPES_BY_NET = {
  ig: { follow: true, like: true, comment: true, share: false },
  tt: { follow: true, like: true, comment: true, share: true },
  x:  { follow: true, like: true, comment: true, share: false },
  sc: { follow: true, like: true, comment: false, share: false },
  li: { follow: true, like: false, comment: false, share: false }
};

let selectedNet = 'ig';
let typesByNet = structuredClone(DEFAULT_TYPES_BY_NET);
let lastNets = { ig: true, tt: true, x: true, sc: true, li: true };

function renderSelectedNet() {
  for (const n of NET_ORDER) {
    const cap = n.charAt(0).toUpperCase() + n.slice(1);
    $(`row${cap}`)?.classList.toggle('is-selected', n === selectedNet);
  }
  const nt = typesByNet[selectedNet] || DEFAULT_TYPES_BY_NET[selectedNet];
  $('selNetTitle').textContent = `Task: ${NET_LABELS[selectedNet]}`;
  const isOn = !!lastNets[selectedNet];
  $('selNetState').textContent = isOn ? 'Aktif' : 'Nonaktif';
  $('selNetState').classList.toggle('is-off', !isOn);

  $('chkFollow').checked = !!nt.follow;
  $('chkLike').checked = selectedNet === 'li' ? false : !!nt.like;
  $('chkComment').checked = (selectedNet === 'sc' || selectedNet === 'li') ? false : !!nt.comment;
  $('chkShare').checked = selectedNet === 'tt' ? nt.share !== false : false;

  $('lblLike').classList.toggle('hidden', selectedNet === 'li');
  $('lblComment').classList.toggle('hidden', selectedNet === 'sc' || selectedNet === 'li');
  $('lblShare').classList.toggle('hidden', selectedNet !== 'tt');
}

function updateBar(netKey, counts, hourlyFollow, hourlyComment, maxVal, enabled) {
  const capKey = netKey.charAt(0).toUpperCase() + netKey.slice(1);
  const noComm = netKey === 'sc' || netKey === 'li';
  const usedF = Number(hourlyFollow || 0);
  const usedC = noComm ? 0 : Number(hourlyComment || 0);
  const limit = Math.max(0, Number(maxVal || 0));
  const commLimit = limit > 0 ? limit : 5;
  const usedEl = $(`used${capKey}`);
  usedEl.textContent = usedC > 0 ? `${usedF}\u2013${usedC}` : String(usedF);
  usedEl.title = noComm
    ? (limit > 0 ? `Follow jam ini: ${usedF}/${limit}` : 'Follow nonaktif (0)')
    : (limit > 0
        ? `Jam ini — Follow: ${usedF}/${limit} · Komen/Reply: ${usedC}/${limit}`
        : `Follow nonaktif (0) · Komen/Reply jam ini: ${usedC}/${commLimit}`);
  $(`sub${capKey}`).textContent = netKey === 'li'
    ? `F:${counts?.follow || 0}`
    : netKey === 'sc'
      ? `F:${counts?.follow || 0} · L:${counts?.like || 0}`
      : netKey === 'tt'
        ? `F:${counts?.follow || 0} · L:${counts?.like || 0} · C:${counts?.comment || 0} · S:${counts?.share || 0}`
        : `F:${counts?.follow || 0} · L:${counts?.like || 0} · C:${counts?.comment || 0}`;
  const pct = limit > 0
    ? Math.min(100, Math.round((Math.max(usedF, usedC) / limit) * 100))
    : (noComm ? 0 : Math.min(100, Math.round((usedC / commLimit) * 100)));
  const barEl = $(`bar${capKey}`);
  barEl.style.width = `${pct}%`;
  barEl.classList.toggle('warn', pct >= 80);
  $(`row${capKey}`)?.classList.toggle('is-off', !enabled);
}

function render(st) {
  if (!st?.ok) return;
  const badge = $('stateBadge');
  $('stateText').textContent = st.running ? `Jalan (${st.activeNet.toUpperCase()})` : 'Siap';
  badge.classList.toggle('run', !!st.running);
  $('startBtn').classList.toggle('hidden', !!st.running);
  $('stopBtn').classList.toggle('hidden', !st.running);

  lastNets = {
    ig: !!st.prefs.networks.ig,
    tt: !!st.prefs.networks.tt,
    x:  !!st.prefs.networks.x,
    sc: !!st.prefs.networks.sc,
    li: st.prefs.networks.li !== false
  };
  if (st.prefs.typesByNet) {
    for (const n of NET_ORDER) {
      typesByNet[n] = { ...DEFAULT_TYPES_BY_NET[n], ...(st.prefs.typesByNet[n] || {}) };
    }
  }

  $('netIg').checked = lastNets.ig;
  $('netTt').checked = lastNets.tt;
  $('netX').checked  = lastNets.x;
  $('netSc').checked = lastNets.sc;
  $('netLi').checked = lastNets.li;

  $('maxIg').value = st.prefs.followHourlyMax.ig;
  $('maxTt').value = st.prefs.followHourlyMax.tt;
  $('maxX').value  = st.prefs.followHourlyMax.x;
  $('maxSc').value = st.prefs.followHourlyMax.sc;
  $('maxLi').value = st.prefs.followHourlyMax.li ?? 10;

  renderSelectedNet();
  $('chkRest').checked    = st.prefs.smartRest !== false;
  $('chkMin').checked     = !!st.prefs.minEnabled;
  $('minVal').value       = st.prefs.minValue;
  $('minVal').classList.toggle('is-dim', !st.prefs.minEnabled);
  $('delayMin').value     = st.prefs.delayMinSec;
  $('delayMax').value     = st.prefs.delayMaxSec;

  const c = st.stats.counts;
  const hf = st.hourlyFollowUsed || { ig: 0, tt: 0, x: 0, sc: 0, li: 0 };
  const hc = st.hourlyCommentUsed || { ig: 0, tt: 0, x: 0, sc: 0, li: 0 };
  updateBar('ig', c.ig, hf.ig, hc.ig, st.prefs.followHourlyMax.ig, lastNets.ig);
  updateBar('tt', c.tt, hf.tt, hc.tt, st.prefs.followHourlyMax.tt, lastNets.tt);
  updateBar('x',  c.x,  hf.x,  hc.x,  st.prefs.followHourlyMax.x,  lastNets.x);
  updateBar('sc', c.sc, hf.sc, hc.sc, st.prefs.followHourlyMax.sc, lastNets.sc);
  updateBar('li', c.li, hf.li, hc.li, st.prefs.followHourlyMax.li ?? 10, lastNets.li);

  $('earnLine').textContent = `Tercatat hari ini: $${((st.stats.earnedMicro || 0) / 10000).toFixed(4)}`;
  $('statusLine').textContent = st.statusText || '';

  const ul = $('logList');
  const stickBottom = !ul.dataset.ready || (ul.scrollHeight - ul.scrollTop - ul.clientHeight < 28);
  ul.innerHTML = '';
  for (const l of [...(st.logs || [])].reverse()) {
    const li = document.createElement('li');
    if (l.level === 'warn') li.className = 'warn';
    li.textContent = `[${l.ts}] [${l.net}] ${l.msg}`;
    ul.appendChild(li);
  }
  ul.dataset.ready = '1';
  if (stickBottom) ul.scrollTop = ul.scrollHeight;
}

async function refresh() {
  const st = await chrome.runtime.sendMessage({ type: 'aio_get_state' }).catch(() => null);
  render(st);
}

async function savePrefs() {
  const delayMinSec = Math.max(3, parseInt($('delayMin').value || '7', 10));
  const delayMaxSec = Math.max(delayMinSec, Math.max(4, parseInt($('delayMax').value || '14', 10)));
  $('delayMin').value = delayMinSec;
  $('delayMax').value = delayMaxSec;

  typesByNet[selectedNet] = {
    follow: $('chkFollow').checked,
    like: selectedNet === 'li' ? false : $('chkLike').checked,
    comment: (selectedNet === 'sc' || selectedNet === 'li') ? false : $('chkComment').checked,
    share: selectedNet === 'tt' ? $('chkShare').checked : false
  };
  lastNets = {
    ig: $('netIg').checked,
    tt: $('netTt').checked,
    x:  $('netX').checked,
    sc: $('netSc').checked,
    li: $('netLi').checked
  };
  const prefs = {
    networks: { ...lastNets },
    types: { ...typesByNet[selectedNet] },
    typesByNet: structuredClone(typesByNet),
    followHourlyMax: {
      ig: Math.max(0, parseInt($('maxIg').value || '10', 10)),
      tt: Math.max(0, parseInt($('maxTt').value || '5', 10)),
      x:  Math.max(0, parseInt($('maxX').value  || '10', 10)),
      sc: Math.max(0, parseInt($('maxSc').value || '10', 10)),
      li: Math.max(0, parseInt($('maxLi').value || '10', 10))
    },
    minEnabled: $('chkMin').checked,
    smartRest: $('chkRest').checked,
    minValue: Math.max(0, parseFloat($('minVal').value || '0')),
    delayMinSec,
    delayMaxSec
  };
  await chrome.runtime.sendMessage({ type: 'aio_save_prefs', prefs });
  refresh();
}

document.querySelectorAll('.net-sel-btn').forEach(btn => {
  btn.addEventListener('click', async () => {
    const net = btn.dataset.net;
    if (!NET_ORDER.includes(net)) return;
    selectedNet = net;
    renderSelectedNet();
    try { await chrome.storage.local.set({ [SEL_KEY]: selectedNet }); } catch {}
  });
});

['netIg', 'netTt', 'netX', 'netSc', 'netLi', 'maxIg', 'maxTt', 'maxX', 'maxSc', 'maxLi', 'chkFollow', 'chkLike', 'chkComment', 'chkShare', 'chkRest', 'chkMin', 'minVal', 'delayMin', 'delayMax']
  .forEach(id => $(id).addEventListener('change', savePrefs));

$('startBtn').addEventListener('click', async () => {
  await savePrefs();
  await chrome.runtime.sendMessage({ type: 'aio_start' });
  refresh();
});

$('stopBtn').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'aio_stop' });
  refresh();
});

$('clearLogs').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'aio_clear_logs' });
  refresh();
});

chrome.runtime.onMessage.addListener(m => { if (m?.type === 'aio_state_updated') refresh(); });
setInterval(refresh, 15000);
chrome.storage.local.get(SEL_KEY).then(res => {
  if (NET_ORDER.includes(res?.[SEL_KEY])) selectedNet = res[SEL_KEY];
  renderSelectedNet();
}).catch(() => {});
initTheme();
refresh();
