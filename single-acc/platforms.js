// Aksi tiap platform (IG, TikTok, X) menggunakan 1 fungsi self-contained per platform
// agar chrome.scripting.executeScript({ func: PLATFORM_ACTIONS[net], args: [op, ...args] })
// tetap stateless tanpa menduplikasi helper di setiap aksi.

async function igPage(op, ...args) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const txt = el => (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
  const all = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const rect = el => el.getBoundingClientRect();
  const norm = s => String(s || '').normalize('NFC').replace(/\uFE0F/g, '').replace(/\s+/g, '');
  const body = () => document.body?.innerText || '';

  const LIMIT_RX = /try again later|we limit how often|action blocked|coba lagi nanti|tindakan diblokir|kami membatasi/i;
  const GONE_RX = /(sorry,\s*this\s*page\s*isn['\u2019]?t\s*available|the\s*link\s*you\s*followed\s*may\s*be\s*broken|page\s*may\s*have\s*been\s*removed|profile\s*isn['\u2019]?t\s*available|post\s*isn['\u2019]?t\s*available|content\s*isn['\u2019]?t\s*available|restricted\s*profile|age-?restricted|you\s*must\s*be\s*\d+\s*years\s*old|user\s*not\s*found|maaf,?\s*halaman\s*ini\s*tidak\s*tersedia|tautan\s*yang\s*anda\s*ikuti\s*mungkin\s*rusak|halaman\s*mungkin\s*telah\s*dihapus|konten\s*(?:ini\s*)?tidak\s*tersedia|pengguna\s*tidak\s*ditemukan|profil\s*dibatasi)/i;
  const PRIVATE_RX = /this\s*account\s*is\s*private|akun\s*ini\s*bersifat\s*pribadi|sorry,\s*this\s*page\s*isn['\u2019]?t\s*available|post\s*isn['\u2019]?t\s*available/i;
  const ANY_BTN = /^(follow|follow back|following|requested|ikuti|ikuti balik|mengikuti|diminta)$/i;
  const FOLLOW_RX = /^(follow|follow back|ikuti|ikuti balik)$/i;
  const DONE_RX = /^(following|requested|mengikuti|diminta)$/i;
  const LIKE_SEL = 'svg[aria-label="Like" i], svg[aria-label="Suka" i]';
  const UNLIKE_SEL = 'svg[aria-label="Unlike" i], svg[aria-label="Batal Suka" i]';
  const COMMENT_SEL = 'svg[aria-label="Comment" i], svg[aria-label="Komentar" i]';
  const INPUT_SEL = 'textarea[placeholder*="comment" i], textarea[placeholder*="komentar" i], textarea[aria-label*="comment" i], textarea[aria-label*="komentar" i], input[placeholder*="comment" i], input[placeholder*="komentar" i], input[aria-label*="comment" i], input[aria-label*="komentar" i]';
  const EDIT_SEL = `${INPUT_SEL}, div[role="textbox"][contenteditable="true"], [contenteditable="true"][aria-label*="comment" i], [contenteditable="true"][aria-label*="komentar" i]`;

  const isLimit = () => LIMIT_RX.test(all('[role="dialog"], [role="alertdialog"], [aria-modal="true"]').map(d => (d.innerText || '') + ' ' + (d.textContent || '')).join(' '));
  const outDlg = s => !s.closest('div[role="dialog"]');
  const findBtn = rx => all('button, [role="button"]', document.querySelector('main') || document.body)
    .filter(b => { const r = rect(b); return rx.test(txt(b)) && r.width > 0 && r.height > 0 && r.top >= 0 && r.top < 750; })
    .sort((a, b) => rect(a).top - rect(b).top)[0] || null;

  const ops = {
    ready() {
      if (isLimit()) return 'limit';
      if (findBtn(ANY_BTN) || document.querySelector(`${LIKE_SEL}, ${UNLIKE_SEL}, ${COMMENT_SEL}`)) return 'ready';
      return GONE_RX.test(body()) ? 'invalid' : null;
    },

    async follow() {
      if (isLimit()) return 'rate_limited';
      const btn = findBtn(FOLLOW_RX);
      if (!btn) return findBtn(DONE_RX) ? 'already' : 'button_not_found';
      btn.click();
      let okAt = 0;
      for (let i = 0; i < 35; i++) {
        await sleep(300);
        if (isLimit()) return 'rate_limited';
        if (findBtn(DONE_RX)) {
          if (!okAt) okAt = Date.now();
          else if (Date.now() - okAt >= 1200) return 'followed';
        } else okAt = 0;
      }
      return findBtn(DONE_RX) ? 'followed' : 'follow_unconfirmed';
    },

    async like() {
      if (isLimit()) return 'rate_limited';
      const getRow = () => {
        for (const s of all(COMMENT_SEL).filter(outDlg)) {
          let row = (s.closest('button, [role="button"]') || s.parentElement)?.parentElement;
          for (let i = 0; i < 3 && row; i++, row = row.parentElement) {
            if (row.querySelector(`${LIKE_SEL}, ${UNLIKE_SEL}`)) return row;
          }
        }
        return null;
      };
      const isLiked = () => {
        const row = getRow();
        if (row) return !!row.querySelector(UNLIKE_SEL);
        return all(UNLIKE_SEL).some(s => outDlg(s) && rect(s).width >= 20);
      };
      if (isLiked()) return 'already';

      let target = null;
      for (const end = Date.now() + 8000; !target && Date.now() < end;) {
        if (isLiked()) return 'already';
        const svg = getRow()?.querySelector(LIKE_SEL) || all(LIKE_SEL).find(s => outDlg(s) && rect(s).width >= 20);
        target = svg ? (svg.closest('button, [role="button"]') || svg.parentElement || svg) : null;
        if (!target) await sleep(350);
      }
      if (!target) return PRIVATE_RX.test(body()) ? 'invalid_link' : 'button_not_found';
      try { target.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {}
      await sleep(350);
      ['mouseover', 'mousedown', 'mouseup'].forEach(ev => target.dispatchEvent(new MouseEvent(ev, { bubbles: true, cancelable: true })));
      if (typeof target.click === 'function') target.click();
      else target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await sleep(1500);
      if (isLimit()) return 'rate_limited';
      return isLiked() ? 'liked' : 'liked_unconfirmed';
    },

    async comment(text) {
      if (isLimit()) return 'rate_limited';
      if (!text) return 'no_comment_text';
      const isVis = el => { if (!el || !el.isConnected) return false; const r = rect(el); return r.width > 0 && r.height > 0; };
      const isField = el => !!el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT');
      const PLACEHOLDER_RX = /^(?:add\s*a?\s*comment|tambahkan\s*komentar|tambah\s*komentar)[.\u2026]*$/i;
      const richTxt = (el, stripEditors = false) => {
        if (!el) return '';
        const c = el.cloneNode(true);
        if (stripEditors) all('textarea, input, [contenteditable="true"]', c).forEach(n => n.remove());
        all('img[alt]', c).forEach(img => img.replaceWith(document.createTextNode(img.getAttribute('alt') || '')));
        return (c.textContent || '').replace(/\u200B/g, '').trim();
      };
      const boxVal = el => {
        if (!el) return '';
        if (isField(el)) return (el.value || '').trim();
        const v = richTxt(el);
        return PLACEHOLDER_RX.test(v) ? '' : v;
      };
      const fireClick = el => {
        if (!el) return;
        const r = rect(el);
        const o = { bubbles: true, cancelable: true, view: window, button: 0, clientX: Math.round(r.left + r.width / 2), clientY: Math.round(r.top + r.height / 2) };
        try { ['pointerdown', 'pointerup'].forEach(ev => el.dispatchEvent(new PointerEvent(ev, o))); } catch {}
        ['mousedown', 'mouseup'].forEach(ev => el.dispatchEvent(new MouseEvent(ev, o)));
        if (typeof el.click === 'function') el.click();
        else el.dispatchEvent(new MouseEvent('click', o));
      };
      const placeCaret = el => {
        try {
          const sel = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(el);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
        } catch {}
      };
      const findDlg = () => all('div[role="dialog"]').find(d => isVis(d) && all(EDIT_SEL, d).some(isVis)) || null;
      const findInline = () => all(EDIT_SEL).find(el => isVis(el) && !el.closest('div[role="dialog"]')) || null;
      const wrap = el => el.closest('div[role="dialog"], article, main, section') || document.body;

      let dlg = findDlg();
      if (!dlg && findInline()) dlg = wrap(findInline());
      if (!dlg) {
        const cSvg = all(COMMENT_SEL).find(s => outDlg(s) && isVis(s));
        fireClick(cSvg?.closest('[role="button"], button') || cSvg?.parentElement);
        for (const end = Date.now() + 7000; !dlg && Date.now() < end;) {
          await sleep(300);
          dlg = findDlg() || (findInline() ? wrap(findInline()) : null);
        }
      }
      if (!dlg) return PRIVATE_RX.test(body()) ? 'invalid_link' : 'comment_dialog_not_found';

      const getLiveInp = () => {
        const ae = document.activeElement;
        if (isVis(ae) && (ae.matches?.(EDIT_SEL) || ae.isContentEditable)) return ae;
        return (dlg.isConnected ? all(EDIT_SEL, dlg).find(isVis) : null)
          || all(EDIT_SEL).find(isVis)
          || null;
      };
      const findPost = activeInp => {
        const curDlg = (activeInp?.isConnected && wrap(activeInp)) || (dlg.isConnected ? dlg : document.body);
        const scope = activeInp?.closest('form') || activeInp?.parentElement?.parentElement || curDlg;
        return [...all('[role="button"], button', scope), ...all('[role="button"], button', curDlg)]
          .find(b => isVis(b) && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !b.hasAttribute('aria-haspopup') && /^(?:post|kirim|posting)$/i.test(txt(b))) || null;
      };

      let inp = getLiveInp();
      if (!inp) return 'textarea_not_found';
      try { inp.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch {}
      await sleep(200);
      inp.focus();
      fireClick(inp);
      await sleep(350);

      // IG Web sering me-remount <textarea> / mengganti elemen saat kolom komentar pertama kali diklik
      const refreshed = getLiveInp();
      if (refreshed && refreshed !== inp) {
        inp = refreshed;
        inp.focus();
        await sleep(200);
      } else if (refreshed) {
        inp = refreshed;
      }

      const want = norm(text);
      const wantKey = want.slice(0, Math.min(want.length, 16));
      const hasText = el => !!wantKey && norm(boxVal(el)).includes(wantKey);
      const tryPaste = el => {
        try {
          el.focus();
          if (isField(el)) try { el.select(); } catch {} else placeCaret(el);
          const dt = new DataTransfer();
          dt.setData('text/plain', text);
          el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
        } catch {}
      };

      if (isField(inp)) {
        // Tier 1: execCommand insertText (memicu pipeline input native Chromium + state React)
        inp.focus();
        try { inp.select(); } catch {}
        document.execCommand('insertText', false, text);
        await sleep(350);
        inp = getLiveInp() || inp;

        // Tier 2: native value setter + reset React _valueTracker
        if (!hasText(inp) || !findPost(inp)) {
          inp.focus();
          const prev = inp.value;
          const proto = inp.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (setter) setter.call(inp, text); else inp.value = text;
          try { inp._valueTracker?.setValue(prev === text ? '' : prev); } catch {}
          inp.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
          inp.dispatchEvent(new Event('change', { bubbles: true }));
          await sleep(350);
          inp = getLiveInp() || inp;
        }

        // Tier 3: ClipboardEvent paste
        if (!hasText(inp) || !findPost(inp)) {
          tryPaste(inp);
          await sleep(350);
          inp = getLiveInp() || inp;
        }
      } else {
        // Contenteditable (Meta Lexical)
        inp.focus();
        placeCaret(inp);
        document.execCommand('selectAll', false, null);
        document.execCommand('insertText', false, text);
        inp.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
        await sleep(350);
        inp = getLiveInp() || inp;

        if (!hasText(inp) || !findPost(inp)) {
          inp.focus();
          placeCaret(inp);
          inp.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, data: text, inputType: 'insertText' }));
          await sleep(350);
          inp = getLiveInp() || inp;
        }

        if (!hasText(inp) || !findPost(inp)) {
          tryPaste(inp);
          await sleep(350);
          inp = getLiveInp() || inp;
        }
      }

      if (!hasText(inp)) return `comment_insert_failed(${inp.tagName},ce=${!!inp.isContentEditable})`;

      let postBtn = null;
      for (const end = Date.now() + 1800; !postBtn && Date.now() < end;) {
        postBtn = findPost(inp);
        if (!postBtn) await sleep(200);
      }
      if (postBtn) fireClick(postBtn);
      else inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));

      for (const end = Date.now() + 9000; Date.now() < end;) {
        await sleep(350);
        if (isLimit()) return 'rate_limited';
        const curInp = getLiveInp();
        const curDlg = (curInp?.isConnected && wrap(curInp)) || (dlg.isConnected ? dlg : document.body);
        if (norm(richTxt(curDlg, true)).includes(want)) { await sleep(700); return 'commented'; }
        if (curInp && !hasText(curInp) && norm(richTxt(document.body, true)).includes(want)) { await sleep(700); return 'commented'; }
      }
      return 'comment_unconfirmed';
    }
  };

  try { return await ops[op](...args); }
  catch (e) { return op === 'ready' ? null : 'error:' + (e?.message || e); }
}

async function ttPage(op, ...args) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const all = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const rect = el => el.getBoundingClientRect();
  const norm = s => String(s || '').normalize('NFC').replace(/[\s\uFE0F]/g, '');
  const body = () => document.body?.innerText || '';

  const CAPTCHA = '#captcha-verify-container-main-page, [id*="captcha_verify"], .secsdk-captcha-wrapper';
  const FOLLOW_SEL = '[data-e2e="follow-button"], [data-e2e="user-follow"], [data-e2e="browse-follow"]';
  const ANY_BTN = /^\+?\s*(follow|follow back|following|friends|requested|ikuti|ikuti balik|mengikuti|teman|diminta)$/i;
  const DONE_RX = /^(following|friends|requested|mengikuti|teman|diminta)$/i;
  const GONE_RX = /(video\s*isn['\u2019]?t\s*available|this\s*video\s*is\s*currently\s*unavailable|video\s*(?:is\s*)?unavailable|live\s*(?:has\s*)?ended|this\s*live\s*(?:has\s*)?ended|live\s*telah\s*berakhir|couldn['\u2019]?t\s*find\s*this\s*(?:account|video|page)|account\s*not\s*found|user\s*not\s*found|page\s*not\s*(?:available|found)|this\s*video\s*is\s*private|content\s*isn['\u2019]?t\s*available|not\s*available\s*in\s*your\s*country|age-?restricted|account\s*(?:was|has\s*been)\s*banned|video\s*tidak\s*tersedia|akun\s*tidak\s*ditemukan|tidak\s*dapat\s*menemukan\s*(?:akun|video|halaman)\s*ini|halaman\s*tidak\s*tersedia|video\s*ini\s*bersifat\s*pribadi|akun\s*(?:ini\s*)?diblokir)/i;
  const isBlocked = () => { const c = document.querySelector(CAPTCHA); return !!(c && c.offsetParent !== null); };
  const btnTxt = b => (b?.innerText || '').trim();

  const ops = {
    ready() {
      if (isBlocked()) return 'limit';
      if (document.querySelector(`${FOLLOW_SEL}, [data-e2e="like-icon"], [data-e2e="browse-like-icon"], [data-e2e="comment-icon"], [data-e2e="browse-comment-icon"], [data-e2e*="share" i]`)) return 'ready';
      if (/\/(?:live|video|photo)(?:\/|$)/i.test(location.pathname) && document.querySelector('video')) return 'ready';
      if (all('button').some(b => ANY_BTN.test(btnTxt(b)))) return 'ready';
      return GONE_RX.test(body()) ? 'invalid' : null;
    },

    async follow() {
      if (isBlocked()) return 'rate_limited';
      const getBtn = () => all(FOLLOW_SEL).find(b => { const r = rect(b); return r.width > 0 && r.height > 0; })
        || all('button').find(b => { const r = rect(b); return r.width > 0 && r.height > 0 && r.top >= 0 && r.top <= 700 && ANY_BTN.test(btnTxt(b)); });
      const btn = getBtn();
      if (!btn) return 'button_not_found';
      if (DONE_RX.test(btnTxt(btn))) return 'already';
      btn.click();
      let okAt = 0;
      for (let i = 0; i < 25; i++) {
        await sleep(300);
        if (isBlocked()) return 'rate_limited';
        if (DONE_RX.test(btnTxt(getBtn()))) {
          if (!okAt) okAt = Date.now();
          else if (Date.now() - okAt >= 1200) return 'followed';
        } else okAt = 0;
      }
      return 'follow_unconfirmed';
    },

    async like() {
      if (isBlocked()) return 'rate_limited';
      const findLikeTarget = () => all('[data-e2e="like-icon"], [data-e2e="browse-like-icon"], button[aria-label*="like" i], button[aria-label*="suka" i]')
        .find(el => !el.closest('[data-e2e="comment-list"]')) || null;
      let target = null;
      for (const end = Date.now() + 8000; !target && Date.now() < end;) {
        target = findLikeTarget();
        if (!target) await sleep(350);
      }
      if (!target) return GONE_RX.test(body()) ? 'invalid_link' : 'button_not_found';
      const btn = target.closest('button') || target;
      if (btn.getAttribute('aria-pressed') === 'true') return 'already';
      ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach(ev => target.dispatchEvent(new MouseEvent(ev, { bubbles: true, cancelable: true, view: window })));
      if (typeof target.click === 'function') target.click();
      for (let i = 0; i < 10; i++) {
        await sleep(300);
        if (isBlocked()) return 'rate_limited';
        const curBtn = findLikeTarget()?.closest('button') || btn;
        if (curBtn.getAttribute('aria-pressed') === 'true') return 'liked';
      }
      return 'liked_unconfirmed';
    },

    async comment(text) {
      if (!text) return 'no_comment_text';
      if (isBlocked()) return 'rate_limited';
      const isVis = el => { if (!el || !el.isConnected) return false; const r = rect(el); return r.width > 0 && r.height > 0; };
      const isField = el => !!el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT');
      const txtOf = el => (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
      const fireClick = el => {
        if (!el) return;
        const r = rect(el);
        const o = { bubbles: true, cancelable: true, view: window, button: 0, clientX: Math.round(r.left + r.width / 2), clientY: Math.round(r.top + r.height / 2) };
        try { ['pointerover', 'pointerdown', 'pointerup'].forEach(ev => el.dispatchEvent(new PointerEvent(ev, o))); } catch {}
        ['mouseover', 'mousedown', 'mouseup'].forEach(ev => el.dispatchEvent(new MouseEvent(ev, o)));
        if (typeof el.click === 'function') el.click();
        else el.dispatchEvent(new MouseEvent('click', o));
      };
      const placeCaret = el => {
        try {
          const sel = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(el);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
        } catch {}
      };
      const richTxt = (el, stripEditors = false) => {
        if (!el) return '';
        const c = el.cloneNode(true);
        if (stripEditors) all('textarea, input, [contenteditable="true"], [data-e2e="comment-input"]', c).forEach(n => n.remove());
        all('img[alt]', c).forEach(img => img.replaceWith(document.createTextNode(img.getAttribute('alt') || '')));
        return (c.textContent || '').replace(/\u200B/g, '').trim();
      };
      const INP_SEL = [
        '[data-e2e="comment-input"] div[contenteditable="true"]',
        '[data-e2e="comment-input"] [role="textbox"]',
        '[data-e2e="comment-input"] [contenteditable="true"]',
        '[data-e2e="comment-input"] textarea',
        '[data-e2e="comment-input"] input',
        'div[class*="DivCommentInput"] div[contenteditable="true"]',
        '[contenteditable="true"][aria-label*="comment" i]',
        '[contenteditable="true"][aria-label*="komentar" i]',
        'textarea[placeholder*="comment" i]',
        'textarea[placeholder*="komentar" i]',
        'input[placeholder*="comment" i]',
        'input[placeholder*="komentar" i]',
        'textarea[aria-label*="comment" i]',
        'textarea[aria-label*="komentar" i]'
      ].join(', ');
      const findInp = () => {
        const ae = document.activeElement;
        if (isVis(ae) && (ae.matches?.(INP_SEL) || (ae.isContentEditable && rect(ae).top > innerHeight * 0.45))) return ae;
        const direct = all(INP_SEL).find(isVis);
        if (direct) return direct;
        // Layout 2026: kotak komentar di kanan-bawah panel Comments
        return all('[contenteditable="true"], [role="textbox"], textarea, input[type="text"]').find(el => {
          if (!isVis(el)) return false;
          const r = rect(el);
          return r.left > innerWidth * 0.50 && r.top > innerHeight * 0.55 && r.width >= 80 && r.height >= 16 && r.height <= 120;
        }) || null;
      };
      const PLACEHOLDER_RX = /^(?:add\s*comment|tambahkan\s*komentar|tambah\s*komentar)[.\u2026]*$/i;
      const boxVal = el => {
        if (!el) return '';
        if (isField(el)) return (el.value || '').trim();
        const t = richTxt(el);
        return PLACEHOLDER_RX.test(t) ? '' : t;
      };

      const waitForInp = async ms => {
        for (const end = Date.now() + ms; Date.now() < end;) {
          const found = findInp();
          if (found) return found;
          await sleep(250);
        }
        return null;
      };

      // Step 1: Buka panel Comments bila kolom "Add comment..." belum tampil
      let box = findInp();
      if (!box) {
        // 1a. Tab "Comments" di kanan atas panel (layout TikTok 2026: "Comments | You may like")
        const tab = all('button, [role="tab"], [role="button"], div, span').filter(el => {
          if (!isVis(el)) return false;
          const r = rect(el);
          if (r.left < innerWidth * 0.50 || r.top > 180 || r.height > 64 || r.width > 220) return false;
          return /^(?:comments?|komentar)(?:\s*\(?[\d.,kKmM]+\)?)?$/i.test(txtOf(el));
        }).sort((a, b) => rect(a).width * rect(a).height - rect(b).width * rect(b).height)[0];
        if (tab) {
          fireClick(tab.closest('button, [role="tab"], [role="button"]') || tab);
          box = await waitForInp(3000);
        }
      }
      if (!box) {
        // 1b. Tombol ikon komentar di action bar video
        const icon = all('[data-e2e="comment-icon"], [data-e2e="browse-comment-icon"], [data-e2e="video-comment"], button[aria-label*="comment" i], [role="button"][aria-label*="comment" i], button[aria-label*="komentar" i], [role="button"][aria-label*="komentar" i]').find(isVis);
        if (icon) {
          fireClick(icon.closest('button, [role="button"]') || icon);
          box = await waitForInp(3500);
        }
      }
      if (!box) {
        // 1c. Cadangan geometris: tombol tepat di bawah ikon Like di action bar kanan video
        const likeEl = all('[data-e2e="like-icon"], [data-e2e="browse-like-icon"], button[aria-label*="like" i], button[aria-label*="suka" i]')
          .find(el => isVis(el) && !el.closest('[data-e2e="comment-list"]'));
        const likeBtn = likeEl?.closest('button, [role="button"]') || likeEl;
        if (likeBtn) {
          const lr = rect(likeBtn);
          const below = all('button, [role="button"]').filter(b => {
            if (!isVis(b) || b === likeBtn) return false;
            const r = rect(b);
            return Math.abs((r.left + r.width / 2) - (lr.left + lr.width / 2)) <= 36 && r.top >= lr.bottom - 6 && r.top <= lr.bottom + 95;
          }).sort((a, b) => rect(a).top - rect(b).top)[0];
          if (below) {
            fireClick(below);
            box = await waitForInp(3500);
          }
        }
      }
      if (!box) {
        // 1d. Jika panel sudah terbuka tapi placeholder "Add comment..." perlu diklik agar input muncul
        const ph = all('div, span, p, button').find(el => {
          if (!isVis(el)) return false;
          const r = rect(el);
          return r.left > innerWidth * 0.50 && r.top > innerHeight * 0.55 && PLACEHOLDER_RX.test(txtOf(el));
        });
        if (ph) {
          fireClick(ph);
          box = await waitForInp(2500);
        }
      }
      if (!box) return GONE_RX.test(body()) ? 'invalid_link' : 'textarea_not_found';

      // Step 2: Fokus, klik, re-query bila remount, lalu sisipkan teks terverifikasi
      box.focus();
      fireClick(box);
      await sleep(350);
      box = findInp() || box;

      const want = norm(text);
      const wantKey = want.slice(0, Math.min(want.length, 12));
      const hasText = el => !!wantKey && norm(boxVal(el)).includes(wantKey);
      const tryPaste = el => {
        try {
          el.focus();
          if (isField(el)) try { el.select(); } catch {} else placeCaret(el);
          const dt = new DataTransfer();
          dt.setData('text/plain', text);
          el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
        } catch {}
      };

      if (isField(box)) {
        box.focus();
        try { box.select(); } catch {}
        document.execCommand('insertText', false, text);
        await sleep(300);
        box = findInp() || box;
        if (!hasText(box)) {
          const prev = box.value;
          const proto = box.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (setter) setter.call(box, text); else box.value = text;
          try { box._valueTracker?.setValue(prev === text ? '' : prev); } catch {}
          box.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
          box.dispatchEvent(new Event('change', { bubbles: true }));
          await sleep(300);
        }
        if (!hasText(box)) { tryPaste(box); await sleep(300); }
      } else {
        box.focus();
        placeCaret(box);
        document.execCommand('selectAll', false, null);
        document.execCommand('insertText', false, text);
        box.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
        await sleep(300);
        box = findInp() || box;
        if (!hasText(box)) {
          box.focus();
          placeCaret(box);
          box.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, data: text, inputType: 'insertText' }));
          await sleep(300);
          box = findInp() || box;
        }
        if (!hasText(box)) { tryPaste(box); await sleep(350); box = findInp() || box; }
      }
      if (!hasText(box)) return `comment_insert_failed(${box.tagName},ce=${!!box.isContentEditable})`;
      await sleep(400);

      // Step 3: Klik tombol Post / ikon panah merah (↑) di kanan kolom komentar
      const findPost = activeBox => {
        const byE2e = all('[data-e2e="comment-post"]').find(el => isVis(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
        if (byE2e) return byE2e;
        const byTxt = all('button, div[role="button"], [role="button"]').find(el => {
          if (!isVis(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
          const a = (el.getAttribute('aria-label') || '').trim();
          return /^(?:post|kirim|posting|send)$/i.test(txtOf(el)) || /^(?:post|send|kirim|posting)\b/i.test(a);
        });
        if (byTxt) return byTxt;
        // Layout TikTok 2026: tombol bulat ikon panah ke atas (↑) paling kanan sejajar kotak komentar
        if (!activeBox || !activeBox.isConnected) return null;
        const br = rect(activeBox);
        const cy = br.top + br.height / 2;
        const pickRow = sel => all(sel).filter(el => {
          if (!isVis(el) || el === activeBox || activeBox.contains(el) || el.contains(activeBox)) return false;
          if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
          const meta = `${el.getAttribute('aria-label') || ''} ${el.getAttribute('data-e2e') || ''}`;
          if (/mention|emoji|smiley|emot|at\b/i.test(meta)) return false;
          const r = rect(el);
          return r.width >= 20 && r.width <= 72 && r.height >= 20 && r.height <= 64
            && Math.abs((r.top + r.height / 2) - cy) <= 34
            && r.left >= br.right - 8;
        }).sort((a, b) => rect(b).left - rect(a).left)[0] || null;
        return pickRow('button, [role="button"]')
          || all('div, span').filter(el => isVis(el) && el.querySelector('svg') && el !== activeBox && !activeBox.contains(el) && !el.contains(activeBox) && (() => { const r = rect(el); return r.width >= 24 && r.width <= 56 && r.height >= 24 && r.height <= 56 && Math.abs((r.top + r.height / 2) - cy) <= 30 && r.left >= br.right; })()).sort((a, b) => rect(b).left - rect(a).left)[0]
          || null;
      };

      let postBtn = null;
      for (const end = Date.now() + 1500; !postBtn && Date.now() < end;) {
        postBtn = findPost(box);
        if (!postBtn) await sleep(200);
      }
      if (postBtn) fireClick(postBtn);
      else box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));

      // Step 4: Konfirmasi komentar terbit di panel Comments lalu beri jeda sebelum SS
      const rightPanelHasComment = () => {
        const listEl = document.querySelector('[data-e2e="comment-list"]');
        if (listEl && norm(richTxt(listEl, true)).includes(want)) return true;
        return all('div, section, aside').some(el => {
          if (!isVis(el)) return false;
          const r = rect(el);
          if (r.left < innerWidth * 0.50 || r.width < 180 || r.height < 120) return false;
          return norm(richTxt(el, true)).includes(want);
        });
      };

      for (const end = Date.now() + 8000; Date.now() < end;) {
        await sleep(350);
        if (isBlocked()) return 'rate_limited';
        if (want && rightPanelHasComment()) { await sleep(1000); return 'commented'; }
        const cur = findInp();
        if (cur && norm(boxVal(cur)) === '') { await sleep(1200); return 'commented'; }
      }
      return 'comment_unconfirmed';
    },

    async share() {
      if (isBlocked()) return 'rate_limited';
      const isVis = el => { if (!el) return false; const r = rect(el); return r.width > 0 && r.height > 0; };
      const txt = el => (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
      const fireHover = el => {
        if (!el) return;
        const r = rect(el);
        const o = { bubbles: true, cancelable: true, view: window, clientX: Math.round(r.left + r.width / 2), clientY: Math.round(r.top + r.height / 2) };
        try { ['pointerover', 'pointerenter'].forEach(ev => el.dispatchEvent(new PointerEvent(ev, o))); } catch {}
        ['mouseover', 'mouseenter'].forEach(ev => el.dispatchEvent(new MouseEvent(ev, o)));
      };
      const fireClick = el => {
        if (!el) return;
        const r = rect(el);
        const o = { bubbles: true, cancelable: true, view: window, clientX: Math.round(r.left + r.width / 2), clientY: Math.round(r.top + r.height / 2) };
        try { ['pointerover', 'pointerdown', 'pointerup'].forEach(ev => el.dispatchEvent(new PointerEvent(ev, o))); } catch {}
        ['mouseover', 'mouseenter', 'mousedown', 'mouseup'].forEach(ev => el.dispatchEvent(new MouseEvent(ev, o)));
        if (typeof el.click === 'function') el.click();
        else el.dispatchEvent(new MouseEvent('click', o));
      };
      const findCopyBtn = () => all('[data-e2e="share-copy-link"], [data-e2e="video-share-copy"], [data-e2e="browse-copy"], [data-e2e*="copy-link" i], [data-e2e*="copy" i]').find(el => isVis(el) && /copy|salin/i.test((txt(el) + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('data-e2e') || ''))))
        || all('button, a, [role="menuitem"], [role="button"], span, div').find(el => {
          if (!isVis(el) || el.closest('[data-e2e="comment-list"]')) return false;
          const r = rect(el);
          if (r.width > 340 || r.height > 80) return false;
          return /^(?:copy\s*link|salin\s*tautan)$/i.test(txt(el)) || /^(?:copy\s*link|salin\s*tautan)$/i.test((el.getAttribute('aria-label') || '').trim());
        })
        || null;
      const hasShareMenu = () => all('[role="dialog"], [role="menu"], [data-e2e*="share" i], div[class*="Share" i], div[class*="Popover" i]').some(el => {
        if (!isVis(el) || el.closest('[data-e2e="comment-list"]')) return false;
        const r = rect(el);
        if (r.width < 110 || r.height < 55) return false;
        return /(?:copy\s*link|salin\s*tautan|send\s*to|kirim\s*ke|share\s*to|bagikan\s*ke|embed|sematkan|whatsapp|facebook|telegram|twitter|repost)/i.test(el.innerText || '');
      });
      const findLiveShareNearFollow = () => {
        const fBtn = all('button, [role="button"]').find(b => {
          if (!isVis(b)) return false;
          const r = rect(b);
          return r.top >= 0 && r.top <= 240 && ANY_BTN.test(btnTxt(b));
        });
        if (!fBtn) return null;
        const fr = rect(fBtn);
        const fy = fr.top + fr.height / 2;
        return all('button, [role="button"], a, div, span').filter(el => {
          if (!isVis(el) || el === fBtn || fBtn.contains(el) || el.contains(fBtn)) return false;
          const r = rect(el);
          if (r.width < 18 || r.width > 64 || r.height < 18 || r.height > 64) return false;
          if (r.left < fr.right - 4 || r.left > fr.right + 140) return false;
          if (Math.abs((r.top + r.height / 2) - fy) > 36) return false;
          return !!el.querySelector('svg') && !txt(el);
        }).sort((a, b) => rect(a).left - rect(b).left)[0] || null;
      };
      const findShareBtn = () => all('[data-e2e="share-btn"], [data-e2e="browse-share-btn"], [data-e2e="share-icon"], [data-e2e="browse-share-icon"], [data-e2e="video-share-btn"], [data-e2e*="live-share" i], [data-e2e*="share" i], button[aria-label*="share" i], [role="button"][aria-label*="share" i], button[aria-label*="bagikan" i], [role="button"][aria-label*="bagikan" i], [title*="share" i], [title*="bagikan" i]')
        .find(el => {
          if (!isVis(el) || el.closest('[data-e2e="comment-list"]')) return false;
          const r = rect(el);
          return r.width <= 180 && r.height <= 90;
        })
        || findLiveShareNearFollow()
        || null;

      let target = null;
      for (const end = Date.now() + 8000; !target && Date.now() < end;) {
        target = findShareBtn();
        if (!target) await sleep(350);
      }
      if (!target) {
        const directCopy = findCopyBtn();
        if (directCopy) {
          fireClick(directCopy.closest('button, a, [role="button"]') || directCopy);
          await sleep(250);
          return 'shared';
        }
        return GONE_RX.test(body()) ? 'invalid_link' : 'share_button_not_found';
      }

      const btn = target.closest('button, [role="button"]') || target;
      try { btn.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch {}
      await sleep(250);

      // Hover dulu (di TikTok web & LIVE, hover saja sering sudah membuka popover Share)
      fireHover(btn);
      await sleep(450);

      let copyBtn = findCopyBtn();
      let menuShown = hasShareMenu();
      if (!copyBtn && !menuShown) {
        fireClick(btn);
        for (const end = Date.now() + 2600; Date.now() < end;) {
          await sleep(220);
          if (isBlocked()) return 'rate_limited';
          copyBtn = findCopyBtn();
          if (copyBtn) break;
          if (hasShareMenu()) { menuShown = true; break; }
        }
      }

      if (copyBtn) {
        fireClick(copyBtn.closest('button, a, [role="menuitem"], [role="button"]') || copyBtn);
        await sleep(250);
        return 'shared';
      }
      if (menuShown || hasShareMenu()) {
        await sleep(250);
        return 'shared';
      }
      return 'share_menu_not_found';
    }
  };

  try { return await ops[op](...args); }
  catch (e) { return op === 'ready' ? null : 'error:' + (e?.message || e); }
}

async function xPage(op, ...args) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const txt = el => (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
  const all = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const rect = el => el.getBoundingClientRect();
  const norm = s => String(s || '').normalize('NFC').replace(/[\s\uFE0F]/g, '');

  const TOAST_RX = /rate limit|try again later|automated|coba lagi nanti|batas/i;
  const FOLLOW_TOAST_RX = /unable to follow|rate limit|try again later|automated|coba lagi nanti|tidak dapat mengikuti|batas/i;
  const SENSITIVE_RX = /content\s*warning|sensitive\s*content|adult\s*content|potentially\s*sensitive|peringatan\s*konten|konten\s*sensitif/i;
  const GONE_RX = /(this\s*post\s*is\s*from\s*a\s*suspended\s*account|this\s*tweet\s*is\s*from\s*a\s*suspended\s*account|this\s*account\s*doesn['\u2019]?t\s*exist|hmm\.{0,3}\s*this\s*page\s*doesn['\u2019]?t\s*exist|this\s*(?:post|tweet)\s*was\s*deleted|(?:post|tweet)\s*is\s*unavailable|account\s*(?:is\s*)?suspended|account\s*withheld|(?:post|tweet)\s*withheld|violated\s*the\s*x\s*rules|you['\u2019]?re\s*unable\s*to\s*view\s*this\s*post|something\s*went\s*wrong|akun\s*ini\s*tidak\s*ada|halaman\s*ini\s*tidak\s*ada|postingan\s*ini\s*telah\s*dihapus|akun\s*ditangguhkan|postingan\s*ini\s*berasal\s*dari\s*akun\s*yang\s*ditangguhkan)/i;
  const FOLLOW_SEL = '[data-testid="placementTracking"] button[data-testid$="-follow"], [data-testid="placementTracking"] button[data-testid$="-unfollow"], [data-testid="placementTracking"] [role="button"][data-testid$="-follow"], [data-testid="placementTracking"] [role="button"][data-testid$="-unfollow"]';
  const FOLLOW_STATE = /^(follow|follow back|following|requested|pending|ikuti|ikuti balik|mengikuti|diminta|tertunda)$/i;
  const FOLLOW_DONE = /^(following|requested|pending|mengikuti|diminta|tertunda)$/i;
  const COUNT = '(?:[\\d.,\\s]+[kmb]?\\s*(?:likes?|suka)\\.\\s*)?';
  const LIKED_ARIA = new RegExp(`^${COUNT}(?:liked|unlike|disukai|batal\\s*suka)$`, 'i');
  const LIKE_ARIA = new RegExp(`^${COUNT}(?:like|suka)$`, 'i');
  const REPOST_ARIA = /^(?:[\d.,\s]+[kmb]?\s*(?:reposts?|retweets?)\.\s*)?(?:repost|retweet|posting\s*ulang)$/i;
  const UNREPOST_ARIA = /^(?:[\d.,\s]+[kmb]?\s*(?:reposts?|retweets?)\.\s*)?(?:reposted|retweeted|undo\s*repost|unretweet|batal\s*posting\s*ulang)$/i;
  const REPLY_ICON_ARIA = /^(?:[\d.,\s]+[kmb]?\s*(?:replies|balasan)\.\s*)?(?:reply|balas)$/i;

  const col = () => document.querySelector('[data-testid="primaryColumn"]') || document.querySelector('main') || document.body;
  const allArticles = () => {
    const c = col();
    const t = all('article[data-testid="tweet"]', c);
    return t.length ? t : all('article', c);
  };
  const mainArticle = () => document.querySelector('article[data-testid="tweet"][tabindex="-1"]')
    || document.querySelector('article[data-testid="tweet"]')
    || col().querySelector('article')
    || document.querySelector('article');
  const SUSPENDED_SELF_RX = /your\s+account\s+is\s+suspended|permanently\s+in\s+read-only\s+mode|akun\s+anda\s+ditangguhkan/i;
  const accessWall = () => /\/account\/access|\/i\/flow\/login/i.test(location.pathname)
    || !!document.querySelector('iframe[src*="arkose"], iframe[src*="challenge"]')
    || SUSPENDED_SELF_RX.test(document.body?.innerText || '');
  const isBlocked = (toast = TOAST_RX) => accessWall()
    || all('[role="dialog"]').some(d => /sign in to x|log in to x|create your account/i.test(d.innerText || ''))
    || all('[data-testid="toast"], [role="alert"]').some(t => toast.test(t.innerText || ''));

  const humanClick = el => {
    if (!el) return;
    const r = rect(el);
    const o = { bubbles: true, cancelable: true, view: window, clientX: Math.round(r.left + r.width / 2), clientY: Math.round(r.top + r.height / 2) };
    try { ['pointerover', 'pointerdown', 'pointerup'].forEach(ev => el.dispatchEvent(new PointerEvent(ev, o))); } catch {}
    ['mouseover', 'mousedown', 'mouseup'].forEach(ev => el.dispatchEvent(new MouseEvent(ev, o)));
    if (typeof el.click === 'function') el.click();
    else el.dispatchEvent(new MouseEvent('click', o));
  };
  const isVis = el => { if (!el) return false; const r = rect(el); return r.width > 0 && r.height > 0; };
  const findProfileFollow = () => {
    const c = col();
    const notCell = b => isVis(b) && !b.closest('[data-testid="UserCell"], aside, article');
    return all(`${FOLLOW_SEL}, [data-testid$="-follow"], [data-testid$="-unfollow"], [data-testid$="-cancel"]`, c).find(notCell)
      || all('button[aria-label], [role="button"][aria-label]', c).find(b =>
        notCell(b) && /^(?:follow|following|unfollow|pending|requested|ikuti|mengikuti|berhenti\s+mengikuti)\s+@/i.test((b.getAttribute('aria-label') || '').trim())
      )
      || all('button, [role="button"]', c).find(b => {
        if (!notCell(b)) return false;
        const r = rect(b);
        return r.top >= 0 && r.top <= 750 && FOLLOW_STATE.test(txt(b));
      })
      || null;
  };
  const revealSensitive = async () => {
    const c = col();
    if (!SENSITIVE_RX.test(c.innerText || '')) return;
    const b = all('button, [role="button"]', c).find(el => /^(?:show|view|yes,?\s*view\s*profile|tampilkan|lihat|ya,?\s*lihat\s*profil)$/i.test(txt(el)));
    if (b) { humanClick(b); await sleep(650); }
  };

  const ops = {
    ready() {
      if (accessWall()) return 'limit';
      const c = col();
      const hasTweet = !!c.querySelector('article[data-testid="tweet"], article');
      const hasFollow = !!findProfileFollow();
      const hasAction = hasTweet || hasFollow
        || !!c.querySelector('button[data-testid="like"], button[data-testid="unlike"], button[data-testid="reply"], [data-testid="UserName"], [data-testid="UserProfileHeader_Items"], textarea[aria-label*="reply" i], textarea[placeholder*="reply" i]')
        || all('button[aria-label]', c).some(b => {
          const a = (b.getAttribute('aria-label') || '').trim();
          return LIKE_ARIA.test(a) || LIKED_ARIA.test(a) || REPLY_ICON_ARIA.test(a);
        });
      if (GONE_RX.test(c.innerText || '') && !hasTweet && !hasFollow) return 'invalid';
      if (hasAction || SENSITIVE_RX.test(c.innerText || '')) return 'ready';
      if (/these\s*posts\s*are\s*protected|this\s*account['\u2019]?s\s*posts\s*are\s*protected/i.test(c.innerText || '') && !hasTweet && !hasFollow) return 'invalid';
      return null;
    },

    async follow() {
      if (isBlocked(FOLLOW_TOAST_RX)) return 'rate_limited';
      await revealSensitive();
      const isDone = b => !!b && (
        /(?:-unfollow|-cancel)$/i.test(b.getAttribute('data-testid') || '')
        || FOLLOW_DONE.test(txt(b))
        || /^(?:following|unfollow|pending|requested|mengikuti|berhenti\s+mengikuti|diminta|tertunda)\s+@/i.test((b.getAttribute('aria-label') || '').trim())
      );

      let btn = null;
      for (const end = Date.now() + 8000; !btn && Date.now() < end;) {
        if (isBlocked(FOLLOW_TOAST_RX)) return 'rate_limited';
        btn = findProfileFollow();
        if (!btn) await sleep(350);
      }
      if (!btn) return GONE_RX.test(col().innerText || '') ? 'invalid_link' : 'button_not_found';
      if (isDone(btn)) return 'already';
      btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
      await sleep(300);
      humanClick(btn);
      let okAt = 0;
      for (let i = 0; i < 20; i++) {
        await sleep(300);
        if (isBlocked(FOLLOW_TOAST_RX)) return 'rate_limited';
        if (isDone(findProfileFollow())) {
          if (!okAt) okAt = Date.now();
          else if (Date.now() - okAt >= 1400) return 'followed';
        } else okAt = 0;
      }
      return 'follow_unconfirmed';
    },

    async like() {
      if (isBlocked()) return 'rate_limited';
      await revealSensitive();
      const art = mainArticle;
      const aria = el => (el?.getAttribute('aria-label') || '').trim();
      const byTid = id => {
        const s = `button[data-testid="${id}"], [role="button"][data-testid="${id}"], [data-testid="${id}"]`;
        return art()?.querySelector(s) || document.querySelector(s);
      };
      const ariaBtns = () => all('button[aria-label], [role="button"][aria-label]', art() || col());
      const getLike = () => {
        const found = byTid('like') || ariaBtns().find(el => LIKE_ARIA.test(aria(el)));
        if (found) return found;
        const grp = art()?.querySelector('[role="group"]');
        const g = grp ? all('button, [role="button"]', grp) : [];
        return g.length >= 4 && !LIKED_ARIA.test(aria(g[2])) && !/reply|repost|retweet|bookmark|share|balas|markah|bagikan/i.test(aria(g[2])) ? g[2] : null;
      };
      const getUnlike = () => byTid('unlike') || ariaBtns().find(el => LIKED_ARIA.test(aria(el))) || null;

      let btn = null;
      for (const end = Date.now() + 8000; !btn && Date.now() < end;) {
        if (isBlocked()) return 'rate_limited';
        if (!getLike() && getUnlike()) return 'already';
        btn = getLike();
        if (!btn) await sleep(350);
      }
      if (!btn) {
        if (getUnlike()) return 'already';
        const grp = art()?.querySelector('[role="group"]');
        return `button_not_found(art=${!!art()},grp=${grp ? all('button,[role="button"]', grp).length : 0})`;
      }
      btn.scrollIntoView({ behavior: 'instant', block: 'center' });
      await sleep(300);
      if (rect(btn).bottom > innerHeight - 20) { window.scrollBy(0, 260); await sleep(250); }
      humanClick(getLike() || btn);
      for (let i = 0; i < 16; i++) {
        await sleep(300);
        if (isBlocked()) return 'rate_limited';
        if (getUnlike()) return 'liked';
        if (i === 7) {
          const retry = getLike();
          if (retry) { retry.scrollIntoView({ behavior: 'instant', block: 'center' }); await sleep(150); humanClick(retry); }
        }
      }
      return 'liked_unconfirmed';
    },

    async comment(text, isRepost = false) {
      if (isBlocked()) return 'rate_limited';
      await revealSensitive();

      if (isRepost) {
        const art = mainArticle;
        const aria = el => (el?.getAttribute('aria-label') || '').trim();
        const byTid = id => {
          const s = `button[data-testid="${id}"], [role="button"][data-testid="${id}"], [data-testid="${id}"]`;
          return art()?.querySelector(s) || document.querySelector(s);
        };
        const getRt = () => byTid('retweet') || all('button[aria-label], [role="button"][aria-label]', art() || col()).find(el => REPOST_ARIA.test(aria(el))) || null;
        const getUnrt = () => byTid('unretweet') || all('button[aria-label], [role="button"][aria-label]', art() || col()).find(el => UNREPOST_ARIA.test(aria(el))) || null;
        let rt = null;
        for (const end = Date.now() + 7000; !rt && Date.now() < end;) {
          if (isBlocked()) return 'rate_limited';
          if (!getRt() && getUnrt()) return 'already';
          rt = getRt();
          if (!rt) await sleep(350);
        }
        if (!rt) return getUnrt() ? 'already' : 'repost_button_not_found';
        rt.scrollIntoView({ behavior: 'instant', block: 'center' });
        await sleep(300);
        if (rect(rt).bottom > innerHeight - 20) { window.scrollBy(0, 260); await sleep(250); }
        humanClick(getRt() || rt);
        let confirm = null;
        for (const end = Date.now() + 4000; !confirm && Date.now() < end;) {
          await sleep(250);
          confirm = document.querySelector('[data-testid="retweetConfirm"]')
            || all('[role="menuitem"], [role="menu"] button, [role="dialog"] button').find(el => isVis(el) && /^(?:repost|retweet|posting\s*ulang)$/i.test(txt(el)));
        }
        if (!confirm) return 'repost_confirm_not_found';
        humanClick(confirm);
        for (let i = 0; i < 15; i++) {
          await sleep(300);
          if (isBlocked()) return 'rate_limited';
          if (getUnrt()) return 'commented';
        }
        return 'repost_unconfirmed';
      }

      await revealSensitive();
      const reply = text || ['Great post! \uD83D\uDD25', 'Nice one! \uD83D\uDE4C', 'Totally agree! \uD83D\uDC4D', 'Awesome! \u2728'][Math.floor(Math.random() * 4)];
      const richTxt = el => {
        if (!el) return '';
        const c = el.cloneNode(true);
        all('img[alt]', c).forEach(img => img.replaceWith(document.createTextNode(img.getAttribute('alt') || '')));
        return (c.textContent || '').replace(/\u200B/g, '').trim();
      };
      const isTextInput = el => !!el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT');
      const PLACEHOLDER_RX = /^(?:post your reply|posting balasan anda|balas|add another post)\.?$/i;
      const boxVal = el => {
        if (!el) return '';
        if (isTextInput(el)) return (el.value || '').trim();
        const v = richTxt(el);
        return PLACEHOLDER_RX.test(v) ? '' : v;
      };
      const findBox = () => all('div[data-testid="tweetTextarea_0"][contenteditable="true"], div[data-testid="tweetTextarea_0"] [contenteditable="true"], div[role="textbox"][data-testid*="tweetTextarea"]').find(isVis)
        || all('textarea[aria-label*="reply" i], textarea[placeholder*="reply" i], textarea[aria-label*="balas" i], textarea[placeholder*="balas" i]', col()).find(isVis)
        || all('[role="dialog"] textarea, [role="dialog"] [role="textbox"][contenteditable="true"]').find(isVis)
        || all('textarea', mainArticle() || col()).find(isVis)
        || null;
      const findPost = activeBox => {
        const classic = all('button[data-testid="tweetButtonInline"], button[data-testid="tweetButton"]').find(b => isVis(b) && !b.disabled && b.getAttribute('aria-disabled') !== 'true');
        if (classic) return classic;
        const scope = activeBox?.closest('form, [role="dialog"], article') || mainArticle() || col();
        return all('button, [role="button"]', scope).find(b => {
          if (!isVis(b) || b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
          const a = (b.getAttribute('aria-label') || '').trim();
          if (/replies|balasan/i.test(a)) return false;
          return /^(?:reply|post|balas|posting)$/i.test(txt(b));
        }) || null;
      };

      let box = findBox();
      if (!box) {
        window.scrollBy(0, Math.max(420, Math.round(innerHeight * 0.65)));
        await sleep(450);
        box = findBox();
      }
      if (!box) {
        const inlineTrigger = all('[data-testid="tweetTextarea_0_label"], [data-testid="inline_reply_offscreen"]', col()).find(isVis)
          || all('div, span', col()).find(el => isVis(el) && /^(?:post your reply|posting balasan anda)$/i.test(txt(el)));
        if (inlineTrigger) {
          inlineTrigger.scrollIntoView({ behavior: 'instant', block: 'center' });
          await sleep(250);
          humanClick(inlineTrigger);
          for (const end = Date.now() + 2500; !box && Date.now() < end;) { await sleep(250); box = findBox(); }
        }
      }
      if (!box) {
        const icon = all('button[data-testid="reply"], [data-testid="reply"]', mainArticle() || col()).find(isVis)
          || all('button[aria-label], [role="button"][aria-label]', mainArticle() || col()).find(b => isVis(b) && REPLY_ICON_ARIA.test((b.getAttribute('aria-label') || '').trim()));
        if (icon) {
          icon.scrollIntoView({ behavior: 'instant', block: 'center' });
          await sleep(250);
          humanClick(icon);
        }
        for (const end = Date.now() + 6000; !box && Date.now() < end;) { await sleep(350); box = findBox(); }
      }
      if (!box) return (!mainArticle() && GONE_RX.test(col().innerText || '')) ? 'invalid_link' : 'textarea_not_found';

      box.scrollIntoView({ behavior: 'instant', block: 'center' });
      await sleep(300);
      box.focus();
      humanClick(box);
      await sleep(350);

      const want = norm(reply);
      if (isTextInput(box)) {
        const proto = box.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(box, reply); else box.value = reply;
        box.dispatchEvent(new InputEvent('input', { bubbles: true, data: reply, inputType: 'insertText' }));
        box.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(350);
        if (!norm(boxVal(box)).includes(want) || !findPost(box)) {
          box.focus();
          box.select?.();
          document.execCommand('insertText', false, reply);
          box.dispatchEvent(new Event('input', { bubbles: true }));
          await sleep(350);
        }
      } else {
        document.execCommand('selectAll', false, null);
        document.execCommand('insertText', false, reply);
        box.dispatchEvent(new InputEvent('input', { bubbles: true, data: reply, inputType: 'insertText' }));
        await sleep(400);

        // Cadangan paste ClipboardEvent bila Draft.js mengabaikan insertText (sering terjadi pada emoji)
        if (!norm(boxVal(box)).includes(want) || !findPost(box)) {
          try {
            box.focus();
            document.execCommand('selectAll', false, null);
            const dt = new DataTransfer();
            dt.setData('text/plain', reply);
            box.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
            await sleep(450);
          } catch {}
        }
      }

      let post = null;
      for (const end = Date.now() + 3000; !post && Date.now() < end;) {
        post = findPost(box);
        if (!post) await sleep(250);
      }
      if (!post) return 'post_button_not_found';

      const matchTweets = () => allArticles().filter(a => want && norm(richTxt(a)).includes(want));
      const beforeCount = matchTweets().length;

      post.scrollIntoView({ behavior: 'instant', block: 'center' });
      await sleep(150);
      humanClick(post);

      for (const end = Date.now() + 8000; Date.now() < end;) {
        await sleep(350);
        if (isBlocked()) return 'rate_limited';
        const nowMatches = matchTweets();
        if (nowMatches.length > beforeCount) {
          const newest = nowMatches[nowMatches.length - 1];
          const r = rect(newest);
          if (r.bottom > innerHeight - 20 || r.top < 0) newest.scrollIntoView({ behavior: 'instant', block: 'center' });
          await sleep(900);
          return 'commented';
        }
        const cur = findBox();
        if (!cur || (norm(boxVal(cur)) === '' && !findPost(cur))) {
          for (let j = 0; j < 5; j++) {
            await sleep(300);
            const m2 = matchTweets();
            if (m2.length > beforeCount) {
              const newest = m2[m2.length - 1];
              const r = rect(newest);
              if (r.bottom > innerHeight - 20 || r.top < 0) newest.scrollIntoView({ behavior: 'instant', block: 'center' });
              await sleep(700);
              return 'commented';
            }
          }
          // Jika balasan tidak otomatis tampil di daftar (misal thread ramai), klik "View" pada toast "Your post was sent."
          const toast = all('[data-testid="toast"], [role="alert"], [role="status"], div').find(el => {
            if (!isVis(el)) return false;
            const r = rect(el);
            return r.top > innerHeight * 0.65 && r.height < 120 && /your\s+(?:post|reply)\s+was\s+sent|postingan\s+anda\s+telah\s+dikirim|balasan\s+anda\s+telah\s+dikirim/i.test(el.innerText || '');
          });
          const viewBtn = toast && all('a, button, [role="button"]', toast).find(el => isVis(el) && /^(?:view|lihat)$/i.test(txt(el)));
          if (viewBtn) {
            humanClick(viewBtn);
            for (const end2 = Date.now() + 3500; Date.now() < end2;) {
              await sleep(300);
              if (matchTweets().length > 0) { await sleep(700); return 'commented'; }
            }
          }
          await sleep(600);
          return 'commented';
        }
      }
      return 'comment_unconfirmed';
    }
  };

  try { return await ops[op](...args); }
  catch (e) { return op === 'ready' ? null : 'error:' + (e?.message || e); }
}

async function scPage(op, ...args) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const txt = el => (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
  const labels = el => [el?.getAttribute?.('aria-label'), el?.getAttribute?.('title')].map(s => (s || '').trim()).filter(Boolean);
  const getDoc = () => {
    try {
      const f = Array.from(document.querySelectorAll('iframe')).find(x =>
        /soundcloud\.com\/n\//i.test(x.src || '') && x.getBoundingClientRect().width > 200 && x.contentDocument?.body
      );
      if (f?.contentDocument) return f.contentDocument;
    } catch {}
    return document;
  };
  const all = (sel, root = getDoc()) => Array.from(root.querySelectorAll(sel));
  const rect = el => el.getBoundingClientRect();
  const isVis = el => { if (!el) return false; const r = rect(el); return r.width > 0 && r.height > 0; };
  const body = () => ((document.body?.innerText || '') + '\n' + (getDoc() !== document ? (getDoc().body?.innerText || '') : ''));

  const GONE_RX = /(we can['\u2019]?t find that (?:user|track|sound|playlist|page)|this (?:track|sound|playlist) (?:was not found|is not available|has been removed)|maybe it has been removed|not available in your country|sorry!\s*something went wrong|page not found|akun tidak ditemukan|halaman tidak ditemukan)/i;
  const FOLLOW_TXT = /^(?:follow|following|ikuti|mengikuti)$/i;
  const FOLLOW_DONE = /^(?:following|mengikuti)$/i;
  const FOLLOW_ARIA = /^(?:follow|unfollow|following|ikuti|berhenti mengikuti)\b/i;
  const LIKE_ARIA = /^(?:like|unlike|liked|remove\s+from\s+likes|suka|batal\s*suka|disukai)\b/i;
  const EXCL_LIKE = '.playControls, [class*="playControls" i], .playbackSoundBadge, [class*="playbackSoundBadge" i], .commentsList, .commentItem, [class*="commentItem" i], [class*="commentsList" i], .sidebarModule, .relatedSounds, .relatedTracks, [class*="related" i], header, footer';
  const EXCL_FOLLOW = '.playControls, [class*="playControls" i], .playbackSoundBadge, [class*="playbackSoundBadge" i], .commentsList, .commentItem, .whoToFollowModule, .relatedArtists, header, footer';

  const isBlocked = () => {
    const docs = getDoc() !== document ? [document, getDoc()] : [document];
    for (const d of docs) {
      if (all('iframe[src*="captcha"], iframe[src*="arkose"], iframe[src*="datadome"], [id*="captcha"]', d).some(isVis)) return true;
      if (all('[role="dialog"], .modal, .modal__modal', d).some(el => isVis(el) && /sign in|create a? ?soundcloud account|log in/i.test(el.innerText || ''))) return true;
    }
    const hdr = document.querySelector('header');
    if (hdr && all('button, a', hdr).some(b => isVis(b) && /^sign\s*in$/i.test(txt(b)))) return true;
    if (!all('button.sc-button-follow, button.sc-button-like, button[aria-label="Like"], button[aria-label="Unlike"]').length && /verify you are human|too many requests|rate limit/i.test(body())) return true;
    return false;
  };

  const humanClick = el => {
    if (!el) return;
    const win = el.ownerDocument?.defaultView || window;
    const r = rect(el);
    if (r.top < 0 || r.bottom > win.innerHeight) {
      try { el.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch {}
    }
    const r2 = rect(el);
    const o = { bubbles: true, cancelable: true, view: win, clientX: Math.round(r2.left + r2.width / 2), clientY: Math.round(r2.top + r2.height / 2) };
    try { ['pointerover', 'pointerdown', 'pointerup'].forEach(ev => el.dispatchEvent(new win.PointerEvent(ev, o))); } catch {}
    ['mouseover', 'mousedown', 'mouseup'].forEach(ev => el.dispatchEvent(new win.MouseEvent(ev, o)));
    if (typeof el.click === 'function') el.click();
    else el.dispatchEvent(new win.MouseEvent('click', o));
  };

  const isBrightPill = btn => {
    if (!btn) return false;
    const win = btn.ownerDocument?.defaultView || window;
    const bg = win.getComputedStyle(btn).backgroundColor || '';
    const m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (!m) return false;
    const r = +m[1], g = +m[2], b = +m[3], a = m[4] === undefined ? 1 : parseFloat(m[4]);
    return r >= 220 && g >= 220 && b >= 220 && a >= 0.85;
  };

  const findFollowBtn = () => {
    const d = getDoc();
    const primary = all('.userInfoBar button.sc-button-follow, .profileHeaderInfo button.sc-button-follow, .userInfoBar__buttons button.sc-button-follow', d).find(isVis);
    if (primary) return primary;
    const scBtns = all('button.sc-button-follow, [role="button"].sc-button-follow', d)
      .filter(b => isVis(b) && !b.closest(EXCL_FOLLOW))
      .sort((a, b) => rect(a).top - rect(b).top);
    if (scBtns[0]) return scBtns[0];
    const fallback = all('button, [role="button"]', d)
      .filter(b => {
        if (!isVis(b) || b.closest(EXCL_FOLLOW)) return false;
        const r = rect(b);
        if (r.top < 20 || r.top > 780 || r.width < 55) return false;
        return FOLLOW_TXT.test(txt(b)) || labels(b).some(s => FOLLOW_ARIA.test(s));
      })
      .sort((a, b) => rect(a).top - rect(b).top);
    return fallback[0] || null;
  };

  const isFollowed = btn => {
    if (!btn) return false;
    if (btn.classList.contains('sc-button-selected') || btn.getAttribute('aria-pressed') === 'true') return true;
    if (FOLLOW_DONE.test(txt(btn))) return true;
    return labels(btn).some(s => /^(?:unfollow|following|berhenti mengikuti)\b/i.test(s));
  };

  const findLikeBtn = () => {
    const d = getDoc();
    const main = all('.listenEngagement button.sc-button-like, .listenEngagement__actions button.sc-button-like, .soundActions button.sc-button-like, [class*="playlist" i] button.sc-button-like, [class*="engagement" i] button.sc-button-like', d)
      .filter(b => isVis(b) && !b.closest(EXCL_LIKE))
      .sort((a, b) => rect(a).top - rect(b).top);
    if (main[0]) return main[0];
    const scBtns = all('button.sc-button-like, [role="button"].sc-button-like', d)
      .filter(b => isVis(b) && !b.closest(EXCL_LIKE))
      .sort((a, b) => rect(a).top - rect(b).top);
    if (scBtns[0]) return scBtns[0];
    // SoundCloud v2_layout (MUI inside /n/ iframe): tombol Like utama di bar atas (MuiIconButton-colorContrast)
    const v2 = all('button[aria-label], [role="button"][aria-label]', d)
      .filter(b => {
        if (!isVis(b) || b.closest(EXCL_LIKE)) return false;
        const r = rect(b);
        if (r.top < 20 || r.top > 650) return false;
        return labels(b).some(s => LIKE_ARIA.test(s) && !/comment|komentar/i.test(s));
      })
      .sort((a, b) => {
        const ac = /colorContrast/i.test(a.className || '') ? 0 : 1;
        const bc = /colorContrast/i.test(b.className || '') ? 0 : 1;
        return (ac - bc) || (rect(a).top - rect(b).top);
      });
    if (v2[0]) return v2[0];
    const fallback = all('button, [role="button"]', d)
      .filter(b => {
        if (!isVis(b) || b.closest(EXCL_LIKE)) return false;
        const r = rect(b);
        return r.top >= 20 && r.top <= 780 && labels(b).some(s => LIKE_ARIA.test(s) && !/comment|komentar/i.test(s));
      })
      .sort((a, b) => rect(a).top - rect(b).top);
    return fallback[0] || null;
  };

  const hasOrangeHeart = btn => {
    if (!btn) return false;
    const win = btn.ownerDocument?.defaultView || window;
    const isWarm = css => {
      if (!css) return false;
      if (/#(?:ff5500|f50|ff3300|e53935|ff4500|ff3b30|ff5200)/i.test(css)) return true;
      for (const m of css.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/gi)) {
        const r = +m[1], g = +m[2], b = +m[3], a = m[4] === undefined ? 1 : parseFloat(m[4]);
        if (a >= 0.7 && r >= 200 && g <= 130 && b <= 70 && r - b >= 140) return true;
      }
      return false;
    };
    const nodes = [btn, ...all('svg, path, use, i, span', btn)];
    return nodes.some(n => {
      const st = win.getComputedStyle(n);
      if (isWarm(`${st.fill} ${st.color} ${st.stroke}`)) return true;
      const before = win.getComputedStyle(n, '::before');
      return isWarm(`${before.color} ${before.backgroundColor}`);
    });
  };

  const isLiked = btn => {
    if (!btn) return false;
    if (btn.classList.contains('sc-button-selected') || btn.getAttribute('aria-pressed') === 'true' || btn.getAttribute('data-liked') === 'true') return true;
    if (labels(btn).some(s => /^(?:unlike|liked|remove\s+from\s+likes|batal\s*suka|disukai)\b/i.test(s))) return true;
    if (/MuiIconButton-colorContrast/i.test(btn.className || '') && isBrightPill(btn)) return true;
    if (hasOrangeHeart(btn)) return true;
    return false;
  };

  const parseCount = btn => {
    const t = txt(btn).replace(/,/g, '');
    return /^\d+$/.test(t) ? parseInt(t, 10) : null;
  };

  const ops = {
    ready() {
      if (isBlocked()) return 'limit';
      if (findFollowBtn() || findLikeBtn()) return 'ready';
      return GONE_RX.test(body()) ? 'invalid' : null;
    },

    async follow() {
      if (isBlocked()) return 'rate_limited';
      let btn = null;
      for (const end = Date.now() + 8000; !btn && Date.now() < end;) {
        btn = findFollowBtn();
        if (!btn) await sleep(350);
      }
      if (!btn) return GONE_RX.test(body()) ? 'invalid_link' : 'button_not_found';
      if (isFollowed(btn)) return 'already';
      humanClick(btn);
      let okAt = 0;
      for (let i = 0; i < 25; i++) {
        await sleep(300);
        if (isBlocked()) return 'rate_limited';
        const cur = findFollowBtn() || btn;
        if (isFollowed(cur)) {
          if (!okAt) okAt = Date.now();
          else if (Date.now() - okAt >= 900) return 'followed';
        } else okAt = 0;
      }
      return 'follow_unconfirmed';
    },

    async like() {
      if (isBlocked()) return 'rate_limited';
      let btn = null;
      for (const end = Date.now() + 8000; !btn && Date.now() < end;) {
        btn = findLikeBtn();
        if (!btn) await sleep(350);
      }
      if (!btn) return GONE_RX.test(body()) ? 'invalid_link' : 'button_not_found';
      if (isLiked(btn)) return 'already';
      const beforeCount = parseCount(btn);
      const beforeTxt = txt(btn);
      const beforeOrange = hasOrangeHeart(btn);
      const beforeBright = isBrightPill(btn);
      humanClick(btn);
      let okAt = 0;
      for (let i = 0; i < 20; i++) {
        await sleep(300);
        if (isBlocked()) return 'rate_limited';
        const cur = findLikeBtn() || btn;
        const countUp = beforeCount !== null && parseCount(cur) === beforeCount + 1;
        const turnedOrange = !beforeOrange && hasOrangeHeart(cur);
        const turnedBright = !beforeBright && isBrightPill(cur);
        const txtChanged = beforeTxt && txt(cur) && txt(cur) !== beforeTxt;
        if (isLiked(cur) || countUp || turnedOrange || turnedBright || txtChanged) {
          if (!okAt) okAt = Date.now();
          else if (Date.now() - okAt >= 900) return 'liked';
        } else okAt = 0;
      }
      return 'liked_unconfirmed';
    },

    async comment() { return 'unsupported'; }
  };

  try { return await ops[op](...args); }
  catch (e) { return op === 'ready' ? null : 'error:' + (e?.message || e); }
}

async function liPage(op, ...args) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const txt = el => (el?.innerText || el?.textContent || '').replace(/[\s\u00A0]+/g, ' ').trim();
  const cleanTxt = el => txt(el).replace(/^[+\u2713\u2714\u2611\s]+/, '').trim();
  const all = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const rect = el => el.getBoundingClientRect();
  const isVis = el => { if (!el || !el.isConnected) return false; const r = rect(el); return r.width > 0 && r.height > 0; };
  const body = () => document.body?.innerText || '';

  const GONE_RX = /(this page doesn['\u2019]?t exist|page not found|profile (?:is )?not available|sorry,?\s*this page isn['\u2019]?t available|halaman ini tidak ada|halaman tidak ditemukan)/i;
  const FOLLOW_RX = /^(?:follow|ikuti)$/i;
  const DONE_RX = /^(?:following|mengikuti)$/i;

  const isBlocked = () => {
    if (/\/(?:login|uas\/login|authwall|checkpoint\/challenge)/i.test(location.pathname)) return true;
    if (/security verification|let['\u2019]?s do a quick security check|sign in to linkedin|join linkedin/i.test(body()) && !document.querySelector('main')) return true;
    return false;
  };

  const humanClick = el => {
    if (!el) return;
    const r = rect(el);
    if (r.top < 0 || r.bottom > innerHeight) {
      try { el.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch {}
    }
    const r2 = rect(el);
    const o = { bubbles: true, cancelable: true, view: window, button: 0, clientX: Math.round(r2.left + r2.width / 2), clientY: Math.round(r2.top + r2.height / 2) };
    try { ['pointerover', 'pointerdown', 'pointerup'].forEach(ev => el.dispatchEvent(new PointerEvent(ev, o))); } catch {}
    ['mouseover', 'mousedown', 'mouseup'].forEach(ev => el.dispatchEvent(new MouseEvent(ev, o)));
    if (typeof el.click === 'function') el.click();
    else el.dispatchEvent(new MouseEvent('click', o));
  };

  // Hanya ambil tombol di kartu profil utama (<main>, kiri-atas), hindari "More profiles for you" di <aside> / kanan
  const inHeroArea = el => {
    if (!isVis(el) || el.closest('aside, header, footer, [class*="aside" i], [class*="sidebar" i], [class*="pymk" i], [class*="browsemap" i]')) return false;
    const r = rect(el);
    return r.top >= 40 && r.top <= 760 && r.left >= 0 && r.left <= innerWidth * 0.68 && r.width >= 50 && r.height >= 24 && r.height <= 64;
  };

  const isFollowedBtn = btn => {
    if (!btn) return false;
    if (DONE_RX.test(cleanTxt(btn))) return true;
    if (btn.getAttribute('aria-pressed') === 'true') return true;
    const aria = (btn.getAttribute('aria-label') || '').trim();
    return /\bunfollow\b|^following\b|\bberhenti\s+mengikuti\b/i.test(aria);
  };

  const isFollowBtn = btn => {
    if (!btn || isFollowedBtn(btn)) return false;
    if (FOLLOW_RX.test(cleanTxt(btn))) return true;
    const aria = (btn.getAttribute('aria-label') || '').trim();
    return /^(?:follow|ikuti)\s+\S/i.test(aria) && !/unfollow|following|people|profiles/i.test(aria);
  };

  const findHeroBtn = pred => {
    const root = document.querySelector('main') || document.body;
    const btns = all('button, [role="button"]', root).filter(b => inHeroArea(b) && pred(b));
    // Urutkan dari paling atas (hero utama selalu di atas rekomendasi "People who follow...")
    return btns.sort((a, b) => rect(a).top - rect(b).top)[0] || null;
  };

  const findMoreBtn = () => {
    const root = document.querySelector('main') || document.body;
    return all('button, [role="button"]', root)
      .filter(b => inHeroArea(b) && (/^(?:more|lainnya)$/i.test(cleanTxt(b)) || /^more\s+actions$/i.test((b.getAttribute('aria-label') || '').trim())))
      .sort((a, b) => rect(a).top - rect(b).top)[0] || null;
  };

  const ops = {
    ready() {
      if (isBlocked()) return 'limit';
      if (findHeroBtn(b => isFollowBtn(b) || isFollowedBtn(b)) || findMoreBtn()) return 'ready';
      return GONE_RX.test(body()) ? 'invalid' : null;
    },

    async follow() {
      if (isBlocked()) return 'rate_limited';
      let btn = null;
      for (const end = Date.now() + 7000; !btn && Date.now() < end;) {
        btn = findHeroBtn(b => isFollowBtn(b) || isFollowedBtn(b));
        if (!btn) await sleep(350);
      }

      // Fallback bila tombol Follow tersembunyi di dalam menu "More" (beberapa profil LinkedIn)
      if (!btn) {
        const more = findMoreBtn();
        if (more) {
          humanClick(more);
          await sleep(500);
          const item = all('[role="menu"] [role="menuitem"], [role="menu"] div[role="button"], .artdeco-dropdown__content [role="button"]')
            .find(el => isVis(el) && /^(?:follow|unfollow|following|ikuti|mengikuti)\b/i.test(cleanTxt(el)));
          if (item) {
            if (/^(?:unfollow|following|mengikuti)\b/i.test(cleanTxt(item))) return 'already';
            humanClick(item);
            await sleep(1200);
            if (isBlocked()) return 'rate_limited';
            if (findHeroBtn(isFollowedBtn)) return 'followed';
            return 'followed';
          }
        }
        return GONE_RX.test(body()) ? 'invalid_link' : 'button_not_found';
      }

      if (isFollowedBtn(btn)) return 'already';
      humanClick(btn);

      let okAt = 0;
      for (let i = 0; i < 25; i++) {
        await sleep(300);
        if (isBlocked()) return 'rate_limited';
        const cur = findHeroBtn(b => isFollowedBtn(b));
        if (cur) {
          if (!okAt) okAt = Date.now();
          else if (Date.now() - okAt >= 1000) return 'followed';
        } else okAt = 0;
      }
      return 'follow_unconfirmed';
    },

    async like() { return 'unsupported'; },
    async comment() { return 'unsupported'; }
  };

  try { return await ops[op](...args); }
  catch (e) { return op === 'ready' ? null : 'error:' + (e?.message || e); }
}

export const PLATFORM_ACTIONS = { ig: igPage, tt: ttPage, x: xPage, sc: scPage, li: liPage };
