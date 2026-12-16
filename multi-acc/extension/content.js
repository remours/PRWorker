/**
 * PR Worker Desktop Companion — Content Script (Hybrid Playwright + Extension v2)
 *
 * 1. Safely inspects page load metrics & DOM readiness
 * 2. Executes Instagram Follow / Like automation when requested by local backend
 * 3. Detects rate-limit dialogs ("Try Again Later"), broken links, and checkpoints
 */

(() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function detectIgViewerUsername() {
    try {
      const links = Array.from(document.querySelectorAll('nav a[href^="/"], a[role="link"][href^="/"]'));
      for (const link of links) {
        const href = link.getAttribute('href') || '';
        const match = href.match(/^\/([a-zA-Z0-9._]{2,30})\/?$/);
        if (
          match &&
          ![
            'explore',
            'reels',
            'direct',
            'accounts',
            'create',
            'notifications',
            'home',
            'p',
            'reel',
          ].includes(match[1].toLowerCase())
        ) {
          const hasProfileImg = link.querySelector('img[alt*="profile picture" i], img[alt*="foto profil" i]');
          if (hasProfileImg) return match[1].toLowerCase();
        }
      }
    } catch {}
    return null;
  }

  function inspectIgPageState() {
    const url = window.location.href;
    if (url.includes('/accounts/login')) return 'login_required';
    if (url.includes('/challenge') || url.includes('/accounts/suspended')) return 'checkpoint_required';

    const dialogs = Array.from(
      document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')
    );
    const dialogText = dialogs.map((d) => `${d.textContent || ''}`).join(' ');
    if (
      /try again later|we limit how often|action blocked|coba lagi nanti|tindakan diblokir|kami membatasi seberapa sering|silakan coba beberapa saat lagi|kami membatasi aktivitas tertentu/i.test(
        dialogText
      )
    ) {
      return 'rate_limited';
    }

    if (document.querySelector('input[name="username"][type="text"]')) {
      return 'login_required';
    }

    const bodyTxt = (document.body?.innerText || '').toLowerCase();
    if (
      bodyTxt.includes("sorry, this page isn't available") ||
      bodyTxt.includes('the link you followed may be broken') ||
      bodyTxt.includes('halaman ini tidak tersedia') ||
      bodyTxt.includes('maaf, halaman ini tidak tersedia') ||
      bodyTxt.includes('tautan yang anda ikuti mungkin rusak')
    ) {
      return 'broken_link';
    }

    return 'ok';
  }

  async function executeFollow() {
    const pre = inspectIgPageState();
    if (pre !== 'ok') return pre;

    const getVisibleText = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const findProfileBtn = (regex) => {
      const scope = document.querySelector('main') || document.body;
      const matches = Array.from(scope.querySelectorAll('button, [role="button"]'))
        .filter((btn) => {
          const txt = getVisibleText(btn);
          if (!regex.test(txt)) return false;
          const rect = btn.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.top < 750;
        })
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
      return matches[0] || null;
    };

    const deadline = Date.now() + 8000;
    let followBtn = null;
    while (Date.now() < deadline) {
      const state = inspectIgPageState();
      if (state !== 'ok') return state;
      followBtn = findProfileBtn(/^(follow|follow back|ikuti|ikuti balik)$/i);
      if (followBtn) break;
      if (findProfileBtn(/^(following|requested|mengikuti|diminta)$/i)) return 'already';
      await sleep(400);
    }

    if (!followBtn) {
      if (findProfileBtn(/^(following|requested|mengikuti|diminta)$/i)) return 'already';
      return 'button_not_found';
    }

    followBtn.scrollIntoView({ block: 'center', behavior: 'instant' });
    followBtn.click();

    let confirmedAt = 0;
    for (let i = 0; i < 32; i++) {
      await sleep(300);
      const state = inspectIgPageState();
      if (state === 'rate_limited') return 'rate_limited';
      if (findProfileBtn(/^(following|requested|mengikuti|diminta)$/i)) {
        if (!confirmedAt) confirmedAt = Date.now();
        else if (Date.now() - confirmedAt >= 1200) return 'followed';
      }
    }

    return confirmedAt > 0 ? 'followed' : 'button_not_found';
  }

  async function executeLike() {
    const pre = inspectIgPageState();
    if (pre !== 'ok') return pre;

    const openCommentDialog = Array.from(document.querySelectorAll('div[role="dialog"]')).find(
      (d) =>
        /\b(comments|komentar)\b/i.test(d.innerText || '') ||
        d.querySelector('input[placeholder*="comment" i], input[placeholder*="komentar" i]')
    );
    if (openCommentDialog) {
      const closeSvg = openCommentDialog.querySelector('svg[aria-label="Close" i], svg[aria-label="Tutup" i]');
      const closeBtn = closeSvg?.closest('[role="button"], button');
      if (closeBtn) {
        closeBtn.click();
        await sleep(400);
      }
    }

    const getPostActionRow = () => {
      const commentSvgs = Array.from(
        document.querySelectorAll('svg[aria-label="Comment" i], svg[aria-label="Komentar" i]')
      ).filter((svg) => !svg.closest('div[role="dialog"]'));
      for (const commentSvg of commentSvgs) {
        const commentBtn = commentSvg.closest('button, [role="button"]') || commentSvg.parentElement;
        let row = commentBtn?.parentElement;
        for (let i = 0; i < 3 && row; i++) {
          if (
            row.querySelector(
              'svg[aria-label="Like" i], svg[aria-label="Suka" i], svg[aria-label="Unlike" i], svg[aria-label="Batal Suka" i]'
            )
          ) {
            return row;
          }
          row = row.parentElement;
        }
      }
      return null;
    };

    const isAlreadyLiked = () => {
      const row = getPostActionRow();
      if (row) {
        return Boolean(row.querySelector('svg[aria-label="Unlike" i], svg[aria-label="Batal Suka" i]'));
      }
      const unlikes = Array.from(
        document.querySelectorAll('svg[aria-label="Unlike" i], svg[aria-label="Batal Suka" i]')
      ).filter((svg) => !svg.closest('div[role="dialog"]'));
      return unlikes.some((svg) => {
        const r = svg.getBoundingClientRect();
        return r.width >= 20 || r.height >= 20;
      });
    };

    const findLikeTarget = () => {
      const row = getPostActionRow();
      if (row) {
        const likeSvg = row.querySelector('svg[aria-label="Like" i], svg[aria-label="Suka" i]');
        if (likeSvg) return likeSvg.closest('button, [role="button"]') || likeSvg.parentElement || likeSvg;
      }
      const bigLikeSvg = Array.from(
        document.querySelectorAll('svg[aria-label="Like" i], svg[aria-label="Suka" i]')
      )
        .filter((svg) => !svg.closest('div[role="dialog"]'))
        .find((svg) => {
          const r = svg.getBoundingClientRect();
          return r.width >= 20 || r.height >= 20;
        });
      return bigLikeSvg
        ? bigLikeSvg.closest('button, [role="button"]') || bigLikeSvg.parentElement || bigLikeSvg
        : null;
    };

    let likeTarget = null;
    const deadline = Date.now() + 8000;
    while (!likeTarget && Date.now() < deadline) {
      const state = inspectIgPageState();
      if (state !== 'ok') return state;
      if (isAlreadyLiked()) return 'already';
      likeTarget = findLikeTarget();
      if (!likeTarget) await sleep(400);
    }

    if (!likeTarget) return 'button_not_found';
    likeTarget.scrollIntoView({ block: 'center', behavior: 'instant' });
    likeTarget.click();

    let confirmedAt = 0;
    for (let i = 0; i < 25; i++) {
      await sleep(300);
      const state = inspectIgPageState();
      if (state === 'rate_limited') return 'rate_limited';
      if (isAlreadyLiked()) {
        if (!confirmedAt) confirmedAt = Date.now();
        else if (Date.now() - confirmedAt >= 1000) return 'liked';
      }
    }

    return confirmedAt > 0 ? 'liked' : 'button_not_found';
  }

  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request.action === 'GET_IG_VIEWER') {
      sendResponse({ username: detectIgViewerUsername() });
      return true;
    }

    if (request.action === 'EXECUTE_IG_ACTION') {
      (async () => {
        try {
          const igAction = String(request.igAction || 'follow').toLowerCase();
          const outcome =
            igAction === 'like' || igAction === 'confirm_post'
              ? await executeLike()
              : await executeFollow();
          sendResponse({
            outcome,
            verified: outcome === 'followed' || outcome === 'liked' || outcome === 'already',
            viewer: detectIgViewerUsername(),
          });
        } catch (err) {
          sendResponse({
            outcome: 'failed',
            verified: false,
            error: err?.message || 'Execution error',
          });
        }
      })();
      return true;
    }

    if (request.action === 'GET_METRICS') {
      try {
        const navEntries = performance.getEntriesByType('navigation');
        const nav = navEntries.length > 0 ? navEntries[0] : null;
        sendResponse({
          title: document.title || '',
          url: window.location.href,
          protocol: window.location.protocol,
          domElementsCount: document.getElementsByTagName('*').length,
          hasSsl: window.location.protocol === 'https:',
          viewer: detectIgViewerUsername(),
          performance: {
            domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd - nav.startTime) : 0,
            loadEventMs: nav ? Math.round(nav.loadEventEnd - nav.startTime) : 0,
            domInteractiveMs: nav ? Math.round(nav.domInteractive - nav.startTime) : 0,
          },
        });
      } catch (err) {
        sendResponse({ title: document.title || '', error: err.message, domElementsCount: 0 });
      }
      return true;
    }

    if (request.action === 'SHOW_HELPER_HUD') {
      showHelperHud(request.payload || {});
      sendResponse({ ok: true });
      return true;
    }
  });

  function showHelperHud(payload) {
    if (document.getElementById('pr-worker-hud')) return;
    const hud = document.createElement('div');
    hud.id = 'pr-worker-hud';
    hud.style.cssText = `
      position: fixed; top: 16px; right: 16px; z-index: 9999999;
      background: #18181b; color: #f4f4f5;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12px; padding: 12px 14px; border-radius: 8px;
      border: 1px solid #3f3f46; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.5);
      max-width: 320px; display: flex; flex-direction: column; gap: 8px;
    `;
    hud.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;font-weight:600;font-size:11px;color:#38bdf8;">
        <span>PR Worker Hybrid Companion</span>
        <button id="pr-worker-close-hud" style="background:none;border:none;color:#71717a;cursor:pointer;font-size:14px;">&times;</button>
      </div>
      <div style="font-size:11px;color:#a1a1aa;">${escapeHtml(payload.instruction || 'Menjalankan verifikasi & aksi halaman otomatis.')}</div>
    `;
    document.body.appendChild(hud);
    document.getElementById('pr-worker-close-hud')?.addEventListener('click', () => hud.remove());
  }

  function escapeHtml(str) {
    return (str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
})();
