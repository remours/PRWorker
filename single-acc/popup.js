document.querySelector('.brand img')?.addEventListener('error', e => { e.target.style.display = 'none'; });
const $ = id => document.getElementById(id);

function updateBar(netKey, counts, hourlyFollow, hourlyComment, maxVal) {
  const capKey = netKey.charAt(0).toUpperCase() + netKey.slice(1);
  const usedF = Number(hourlyFollow || 0);
  const usedC = netKey === 'sc' ? 0 : Number(hourlyComment || 0);
  const limit = Math.max(0, Number(maxVal || 0));
  const usedEl = $(`used${capKey}`);
  usedEl.textContent = usedC > 0 ? `${usedF}·${usedC}` : String(usedF);
  usedEl.title = netKey === 'sc'
    ? `Follow jam ini: ${usedF}/${limit}`
    : `Jam ini — Follow: ${usedF}/${limit} · Komen/Reply: ${usedC}/${limit}`;
  $(`sub${capKey}`).textContent = netKey === 'sc'
    ? `F:${counts?.follow || 0} · L:${counts?.like || 0}`
    : netKey === 'tt'
      ? `F:${counts?.follow || 0} · L:${counts?.like || 0} · C:${counts?.comment || 0} · S:${counts?.share || 0}`
      : `F:${counts?.follow || 0} · L:${counts?.like || 0} · C:${counts?.comment || 0}`;
  const peak = Math.max(usedF, usedC);
  const pct = limit > 0 ? Math.min(100, Math.round((peak / limit) * 100)) : (peak > 0 ? 100 : 0);
  const barEl = $(`bar${capKey}`);
  barEl.style.width = `${pct}%`;
  barEl.classList.toggle('full', limit > 0 && peak >= limit);
}

function render(st) {
  if (!st?.ok) return;
  const badge = $('stateBadge');
  badge.textContent = st.running ? `Jalan (${st.activeNet.toUpperCase()})` : 'Siap';
  badge.classList.toggle('run', !!st.running);
  $('startBtn').classList.toggle('hidden', !!st.running);
  $('stopBtn').classList.toggle('hidden', !st.running);

  $('netIg').checked = !!st.prefs.networks.ig;
  $('netTt').checked = !!st.prefs.networks.tt;
  $('netX').checked  = !!st.prefs.networks.x;
  $('netSc').checked = !!st.prefs.networks.sc;

  $('maxIg').value = st.prefs.followHourlyMax.ig;
  $('maxTt').value = st.prefs.followHourlyMax.tt;
  $('maxX').value  = st.prefs.followHourlyMax.x;
  $('maxSc').value = st.prefs.followHourlyMax.sc;

  $('chkFollow').checked  = !!st.prefs.types.follow;
  $('chkLike').checked    = !!st.prefs.types.like;
  $('chkComment').checked = !!st.prefs.types.comment;
  $('chkShare').checked   = st.prefs.types.share !== false;
  $('chkRest').checked    = st.prefs.smartRest !== false;
  $('chkMin').checked     = !!st.prefs.minEnabled;
  $('minVal').value       = st.prefs.minValue;
  $('delayMin').value     = st.prefs.delayMinSec;
  $('delayMax').value     = st.prefs.delayMaxSec;

  const c = st.stats.counts;
  const hf = st.hourlyFollowUsed || { ig: 0, tt: 0, x: 0, sc: 0 };
  const hc = st.hourlyCommentUsed || { ig: 0, tt: 0, x: 0, sc: 0 };
  updateBar('ig', c.ig, hf.ig, hc.ig, st.prefs.followHourlyMax.ig);
  updateBar('tt', c.tt, hf.tt, hc.tt, st.prefs.followHourlyMax.tt);
  updateBar('x',  c.x,  hf.x,  hc.x,  st.prefs.followHourlyMax.x);
  updateBar('sc', c.sc, hf.sc, hc.sc, st.prefs.followHourlyMax.sc);

  $('earnLine').textContent = `Tercatat Hari Ini: $${((st.stats.earnedMicro || 0) / 10000).toFixed(4)}`;
  $('statusLine').textContent = st.statusText || '';

  const ul = $('logList');
  ul.innerHTML = '';
  for (const l of st.logs || []) {
    const li = document.createElement('li');
    if (l.level === 'warn') li.className = 'warn';
    li.textContent = `[${l.ts}] [${l.net}] ${l.msg}`;
    ul.appendChild(li);
  }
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
  const prefs = {
    networks: { ig: $('netIg').checked, tt: $('netTt').checked, x: $('netX').checked, sc: $('netSc').checked },
    types: { follow: $('chkFollow').checked, like: $('chkLike').checked, comment: $('chkComment').checked, share: $('chkShare').checked },
    followHourlyMax: {
      ig: Math.max(0, parseInt($('maxIg').value || '10', 10)),
      tt: Math.max(0, parseInt($('maxTt').value || '5', 10)),
      x:  Math.max(0, parseInt($('maxX').value  || '10', 10)),
      sc: Math.max(0, parseInt($('maxSc').value || '10', 10))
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

['netIg', 'netTt', 'netX', 'netSc', 'maxIg', 'maxTt', 'maxX', 'maxSc', 'chkFollow', 'chkLike', 'chkComment', 'chkShare', 'chkRest', 'chkMin', 'minVal', 'delayMin', 'delayMax']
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
refresh();