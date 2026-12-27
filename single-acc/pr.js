// Semua aksi DOM di halaman PR.Social digabung dalam satu fungsi self-contained
// agar chrome.scripting.executeScript({ func: prPage, args: [op, ...args] })
// tetap stateless dan tidak mengulang helper di 14 fungsi terpisah.
export async function prPage(op, ...args) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const txt = el => (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
  const all = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const rect = el => el.getBoundingClientRect();
  const enabled = el => !el.disabled && el.getAttribute('aria-disabled') !== 'true';
  const bodyTxt = () => document.body?.innerText || '';
  const BTN = 'button, [role="button"], a';

  const click = el => {
    if (!el) return;
    try { el.scrollIntoView({ block: 'center' }); } catch {}
    const r = rect(el);
    const o = {
      bubbles: true, cancelable: true, view: window, button: 0, pointerType: 'mouse',
      clientX: Math.round(r.left + r.width / 2), clientY: Math.round(r.top + r.height / 2)
    };
    try { ['pointerover', 'pointerdown', 'pointerup'].forEach(ev => el.dispatchEvent(new PointerEvent(ev, o))); } catch {}
    ['mouseover', 'mousedown', 'mouseup'].forEach(ev => el.dispatchEvent(new MouseEvent(ev, o)));
    if (typeof el.click === 'function') el.click();
    else el.dispatchEvent(new MouseEvent('click', o));
  };

  const panels = () => all('div, section, aside').filter(el => {
    const r = rect(el);
    return r.left >= innerWidth * 0.40 && r.width > 200 && r.height > 200;
  });
  const rightPanel = rx => {
    const ps = panels();
    return (rx && ps.find(el => rx.test(el.innerText || ''))) || ps[0] || null;
  };
  const largestPanel = rx => {
    const ps = panels();
    const matched = rx ? ps.filter(el => rx.test(el.innerText || '')) : ps;
    return matched.sort((a, b) => (b.innerText || '').length - (a.innerText || '').length)[0] || ps[0] || document.body;
  };
  const rightBtns = () => all(BTN).filter(b => {
    const r = rect(b);
    return r.left >= innerWidth * 0.40 && r.width > 40 && r.height > 20;
  });
  const byText = (root, rx, deep = false) =>
    all(BTN, root).find(b => rx.test(txt(b)))
    || (deep ? all('span, div', root).reverse().find(b => rx.test(txt(b))) : null)
    || null;
  const waitUntil = async (fn, ms, step = 250) => {
    for (const end = Date.now() + ms; Date.now() < end;) {
      await sleep(step);
      if (fn()) return true;
    }
    return false;
  };
  const waitGone = (rx, ms) => waitUntil(() => !panels().some(el => rx.test(el.innerText || '')), ms);

  const NET_RX = { all: /\ball\s*networks?\b|\bsemua\s*jaringan\b/i, ig: /\binstagram\b/i, tt: /\btiktok\b/i, x: /\b(?:twitter|x)\b/i, sc: /\bsoundcloud\b/i, li: /\blinkedin\b/i };
  const TYPE_RX = {
    follow: /\b(?:follows?|ikuti|mengikuti)\b/i,
    like: /\b(?:likes?|suka|menyukai)\b/i,
    comment: /\b(?:comments?|repl(?:y|ies)|reposts?|retweets?|komentar|balas)\b/i,
    share: /\b(?:shares?|bagikan)\b/i
  };
  const netOf = s => /\binstagram\b/i.test(s) ? 'ig' : /\btiktok\b/i.test(s) ? 'tt' : /\bsoundcloud\b/i.test(s) ? 'sc' : /\blinkedin\b/i.test(s) ? 'li' : /\b(?:twitter|x)\b/i.test(s) ? 'x' : null;
  const typeOf = s =>
    /\b(?:comments?|repl(?:y|ies)|balas|repost|retweet|komentar)\b/i.test(s) ? 'comment'
    : /\b(?:shares?|bagikan)\b/i.test(s) && !/\b(?:follow|ikuti|like|suka)\b/i.test(s) ? 'share'
    : /\b(?:likes?|suka|menyukai)\b/i.test(s) && !/\b(?:follow|ikuti)\b/i.test(s) ? 'like'
    : /\b(?:follows?|ikuti|mengikuti)\b/i.test(s) ? 'follow' : null;
  const parseUsd = s => { const m = s.match(/\$\s*([0-9]+(?:\.[0-9]+)?)/); return m ? parseFloat(m[1]) : 0; };

  const CANCEL_RX = /cancel\s*(?:this\s*)?task|batal(?:kan)?\s*tugas/i;
  const ACTIVE_RX = /cancel\s*(?:this\s*)?task|keep\s+the\s+task|check\s+my\b|batal(?:kan)?\s*tugas/i;
  const SCOPE_RX = /cancel\s*(?:this\s*)?task|keep\s+the\s+task|check\s+my\b|in\s+progress|batal(?:kan)?\s*tugas/i;
  const IN_PROG_RX = /task\s+in\s+progress|tugas\s+(?:sedang\s+berlangsung|dalam\s+proses)/i;
  const ANOTHER_RX = /you\s+have\s+another\s+task\s+in\s+progress|tugas\s+lain\s+(?:sedang\s+berlangsung|dalam\s+proses)/i;
  const OPEN_TASK_RX = /\bopen\s+that\s+task\b|\bbuka\s+tugas\b/i;
  const TAKEN_RX = /all\s+places\s+are\s+taken|someone\s+took\s+the\s+last\s+place|no\s+places\s+left|semua\s+(?:slot|tempat)\s+(?:sudah\s+)?(?:diambil|terisi|penuh)/i;
  const CHECK_RX = /(?:check|confirm|periksa|cek|konfirmasi).*(?:follow|like|comment|reply|repost|retweet|share|ikuti|suka|balas|bagikan)|^(?:check\s+again|cek\s+lagi|periksa\s+lagi|send(?:\s+for\s+review|\s+(?:screenshot|proof))?|submit(?:\s*proof)?|confirm|check|periksa|kirim(?:\s*bukti)?|konfirmasi|verifikasi)$/i;
  const SUBMIT_EXACT = /^(?:send\s+for\s+review|send(?:\s+(?:screenshot|proof))?|submit(?:\s*proof)?|confirm|kirim(?:\s*bukti)?|periksa|konfirmasi)$/i;
  const SUBMIT_LOOSE = /\bsend\s+for\s+review\b|\bsend\b|submit\s*proof|check\s*my|confirm|kirim\s*bukti|periksa|konfirmasi/i;
  const BAD_BTN = /cancel|batal|keep|link does not work|change|ubah/i;
  const hasStart = b => /\b(?:start|mulai)\b/i.test(txt(b)) && /\$/.test(txt(b));
  const hasAnother = () => {
    const low = bodyTxt().toLowerCase();
    return low.includes('you have another task in progress') || OPEN_TASK_RX.test(low);
  };

  const ops = {
    selectNetwork(netKey) {
      const rx = netKey === 'x' ? /\b(?:x\s*\(twitter\)|twitter|^x$)\b/i : NET_RX[netKey];
      const match = sel => all(sel).filter(e => {
        const r = rect(e);
        if (r.left > innerWidth * 0.35 || r.right > innerWidth * 0.45 || r.width < 50 || r.height < 24 || r.height > 90) return false;
        return rx.test((e.innerText || '').trim().split('\n')[0].trim());
      }).sort((a, b) => (a.innerText || '').length - (b.innerText || '').length)[0];
      const el = match('button, a, [role="button"]') || match('li, div');
      if (!el) return 'not_found';
      click(el.closest('button, a, [role="button"]') || el);
      return 'clicked';
    },

    async applyTypeFilter(allowed, cycle = 0, forceRotate = false) {
      const keys = ['share', 'like', 'comment', 'follow'].filter(k => allowed[k]);
      if (!keys.length) return 'no_allowed';
      const start = cycle % keys.length;
      const ordered = [...keys.slice(start), ...keys.slice(0, start)];
      const keyOf = s => keys.find(k => TYPE_RX[k].test(s)) || null;
      const shouldSkip = (k, cur) => forceRotate && k === cur && keys.length > 1;

      const selects = all('select');
      const sel = selects.find(s => Array.from(s.options).some(o => /\b(?:follows?|likes?|comments?|shares?|ikuti|suka|komentar|bagikan)\b/i.test(o.text || ''))) || selects[0];
      if (sel) {
        const curKey = keyOf((sel.options[sel.selectedIndex]?.text || '').toLowerCase());
        if (curKey && !forceRotate) return 'ok';
        for (const k of ordered) {
          if (shouldSkip(k, curKey)) continue;
          const opt = Array.from(sel.options).find(o => TYPE_RX[k].test((o.text || '').toLowerCase()));
          if (!opt) continue;
          const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
          if (setter) setter.call(sel, opt.value); else sel.value = opt.value;
          sel.dispatchEvent(new Event('input', { bubbles: true }));
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          return 'changed';
        }
        return 'ok';
      }

      const w = innerWidth;
      const triggerRx = /^(?:type\s*:?\s*)?(?:all(?:\s+types?)?|follows?|likes?|(?:custom\s+)?comments?|replies|reposts?|retweets?|shares?|semua(?:\s+tipe)?|ikuti|suka|komentar|bagikan)(?:\s*\(?\s*[\d.,]+\s*\)?)?$/i;
      const triggers = all('button, [role="button"], [role="combobox"], div').filter(el => {
        const r = rect(el);
        if (r.left < w * 0.18 || r.right > w * 0.72 || r.top < 80 || r.top > 450) return false;
        if (r.width < 65 || r.width > 340 || r.height < 26 || r.height > 76) return false;
        const t = txt(el);
        return t && t.length <= 45 && !/\$|left|tersisa|sort|top reward|newest|oldest/i.test(t) && triggerRx.test(t);
      }).sort((a, b) => rect(a).left - rect(b).left);
      const rawTrigger = triggers.find(el => /^type\b/i.test(txt(el))) || triggers[0];
      if (!rawTrigger) return 'no_dropdown';
      const trigger = rawTrigger.tagName === 'DIV'
        ? (rawTrigger.querySelector('button, [role="button"], [role="combobox"]') || rawTrigger)
        : rawTrigger;
      const shown = () => txt(rawTrigger).replace(/^type\s*:?\s*/i, '').trim();
      const curKey = keyOf(shown());
      if (curKey && !forceRotate) return 'ok';

      const trigRect = rect(trigger);
      click(trigger);
      await sleep(450);

      const OPT_WORDS = { follow: 'follows?|ikuti|mengikuti', like: 'likes?|suka|menyukai', comment: '(?:custom\\s+)?comments?|repl(?:y|ies)|reposts?|retweets?|komentar|balas', share: 'shares?|bagikan' };
      const countSuffix = '(?:\\s*\\(?\\s*[\\d.,]+\\s*[kKmM]?\\s*\\)?)?(?:\\s*\\u2713)?';
      const optRx = k => new RegExp('^(?:' + OPT_WORDS[k] + ')' + countSuffix + '$', 'i');

      const findOption = k => {
        const rx = optRx(k);
        const notTrig = el => el !== trigger && !trigger.contains(el) && !rawTrigger.contains(el);
        const sem = all('[role="option"], [role="menuitem"], [role="menuitemradio"], [data-radix-collection-item]').filter(el => {
          const r = rect(el);
          return notTrig(el) && r.width > 30 && r.height > 14 && rx.test(txt(el));
        });
        if (sem.length) return sem.sort((a, b) => txt(a).length - txt(b).length)[0];
        const near = all('li, button, [role="button"], a, label, div, span, p').filter(el => {
          const r = rect(el);
          if (!notTrig(el) || r.width < 20 || r.height < 14 || r.height > 64) return false;
          if (r.top < trigRect.bottom - 6 || r.top > trigRect.bottom + 420) return false;
          if (r.left < trigRect.left - 60 || r.left > trigRect.right + 20) return false;
          return rx.test(txt(el));
        });
        if (!near.length) return null;
        const rows = near.filter(el => rect(el).width >= 100);
        return (rows.length ? rows : near).sort((a, b) => {
          const ra = rect(a), rb = rect(b);
          return ra.width * ra.height - rb.width * rb.height;
        })[0];
      };

      for (const k of ordered) {
        if (shouldSkip(k, curKey)) continue;
        let opt = null;
        for (const end = Date.now() + 1500; !opt && Date.now() < end;) {
          opt = findOption(k);
          if (!opt) await sleep(150);
        }
        if (!opt) continue;
        click(opt.closest('[role="option"], [role="menuitem"], [role="menuitemradio"], li, button, [role="button"], a, label') || opt);
        await sleep(700);
        if (TYPE_RX[k].test(shown())) return 'changed';
        const again = findOption(k);
        if (again) {
          click(all('span, div, p', again).find(el => optRx(k).test(txt(el)) || TYPE_RX[k].test(txt(el))) || again);
          await sleep(700);
        }
        return TYPE_RX[k].test(shown()) ? 'changed' : 'changed_unverified';
      }

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      return 'not_found';
    },

    async applyAllTypeFilter() {
      const ALL_RX = /^(?:all(?:\s+types?)?|semua(?:\s+tipe)?)$/i;
      const selects = all('select');
      const sel = selects.find(s => Array.from(s.options).some(o => /\b(?:follows?|likes?|comments?|shares?|ikuti|suka|komentar|bagikan)\b/i.test(o.text || ''))) || selects[0];
      if (sel) {
        if (ALL_RX.test((sel.options[sel.selectedIndex]?.text || '').trim())) return 'ok';
        const opt = Array.from(sel.options).find(o => ALL_RX.test((o.text || '').trim()));
        if (!opt) return 'ok';
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
        if (setter) setter.call(sel, opt.value); else sel.value = opt.value;
        sel.dispatchEvent(new Event('input', { bubbles: true }));
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return 'changed';
      }

      const w = innerWidth;
      const triggerRx = /^(?:type\s*:?\s*)?(?:all(?:\s+types?)?|follows?|likes?|(?:custom\s+)?comments?|replies|reposts?|retweets?|shares?|semua(?:\s+tipe)?|ikuti|suka|komentar|bagikan)(?:\s*\(?\s*[\d.,]+\s*\)?)?$/i;
      const triggers = all('button, [role="button"], [role="combobox"], div').filter(el => {
        const r = rect(el);
        if (r.left < w * 0.18 || r.right > w * 0.72 || r.top < 80 || r.top > 450) return false;
        if (r.width < 65 || r.width > 340 || r.height < 26 || r.height > 76) return false;
        const t = txt(el);
        return t && t.length <= 45 && !/\$|left|tersisa|sort|top reward|newest|oldest/i.test(t) && triggerRx.test(t);
      }).sort((a, b) => rect(a).left - rect(b).left);
      const rawTrigger = triggers.find(el => /^type\b/i.test(txt(el))) || triggers[0];
      if (!rawTrigger) return 'no_dropdown';
      const trigger = rawTrigger.tagName === 'DIV'
        ? (rawTrigger.querySelector('button, [role="button"], [role="combobox"]') || rawTrigger)
        : rawTrigger;
      const shown = () => txt(rawTrigger).replace(/^type\s*:?\s*/i, '').trim();
      if (ALL_RX.test(shown())) return 'ok';

      const trigRect = rect(trigger);
      click(trigger);
      await sleep(350);

      const optRx = /^(?:all(?:\s+types?)?|semua(?:\s+tipe)?)(?:\s*\(?\s*[\d.,]+\s*[kKmM]?\s*\)?)?(?:\s*\u2713)?$/i;
      const notTrig = el => el !== trigger && !trigger.contains(el) && !rawTrigger.contains(el);
      const findAllOpt = () => {
        const sem = all('[role="option"], [role="menuitem"], [role="menuitemradio"], [data-radix-collection-item]').filter(el => {
          const r = rect(el);
          return notTrig(el) && r.width > 30 && r.height > 14 && optRx.test(txt(el));
        });
        if (sem.length) return sem.sort((a, b) => txt(a).length - txt(b).length)[0];
        const near = all('li, button, [role="button"], a, label, div, span, p').filter(el => {
          const r = rect(el);
          if (!notTrig(el) || r.width < 20 || r.height < 14 || r.height > 64) return false;
          if (r.top < trigRect.bottom - 6 || r.top > trigRect.bottom + 420) return false;
          if (r.left < trigRect.left - 60 || r.left > trigRect.right + 20) return false;
          return optRx.test(txt(el));
        });
        if (!near.length) return null;
        const rows = near.filter(el => rect(el).width >= 100);
        return (rows.length ? rows : near).sort((a, b) => rect(a).width * rect(a).height - rect(b).width * rect(b).height)[0];
      };

      let opt = null;
      for (const end = Date.now() + 1200; !opt && Date.now() < end;) {
        opt = findAllOpt();
        if (!opt) await sleep(120);
      }
      if (opt) {
        click(opt.closest('[role="option"], [role="menuitem"], [role="menuitemradio"], li, button, [role="button"], a, label') || opt);
        await sleep(500);
        return ALL_RX.test(shown()) ? 'changed' : 'changed_unverified';
      }
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      return 'not_found';
    },

    inspectPanel() {
      const p = rightPanel(/cancel\s*(?:this\s*)?task|keep\s+the\s+task|check\s+my\b|batal(?:kan)?\s*tugas|start|mulai/i);
      if (!p) return { hasActive: false, hasKeepPrompt: false, net: null, taskType: 'follow', isRepost: false, needsProof: false, rewardUsd: 0 };
      const raw = p.innerText || '';
      const lower = raw.toLowerCase();
      const btns = all(BTN, p);
      const texts = btns.map(txt);
      const hasCancel = texts.some(t => /cancel\s*(?:this\s*)?task|yes,?\s*cancel\s*it|batal(?:kan)?\s*tugas/i.test(t));
      const hasKeepPrompt = texts.some(t => /^keep\s+the\s+task$/i.test(t));
      const hasCheck = texts.some(t => CHECK_RX.test(t));
      const hasActive = (hasCancel || hasKeepPrompt || (/\bin\s+progress\b|\bsedang\s+berlangsung\b/i.test(lower) && hasCheck)) && !btns.some(hasStart);
      const isRepost = /\b(?:repost|retweet|bagikan ulang)\b/i.test(lower) && !/\b(?:reply|balas|comment|komentar)\b/i.test(lower);
      const sanitized = lower.replace(/no screenshot is needed|tidak perlu tangkapan layar|tanpa tangkapan layar/gi, '');
      const needsProof = !!p.querySelector('input[type="file"]')
        || /(submit proof|upload proof|upload screenshot|add a? ?screenshot|drop the screenshot|kirim bukti|unggah|tambahkan?\s*tangkapan\s*layar|jatuhkan\s*tangkapan\s*layar)/i.test(sanitized);
      return { hasActive, hasKeepPrompt, net: netOf(lower), taskType: typeOf(lower) || 'follow', isRepost, needsProof, rewardUsd: parseUsd(raw) };
    },

    keepTask() {
      const b = byText(document, /^keep\s+the\s+task$/i);
      if (!b) return false;
      b.click();
      return true;
    },

    async resumeInProgress() {
      const panelOpen = () => panels().some(el => {
        const bs = all(BTN, el);
        return !bs.some(hasStart) && bs.some(b => ACTIVE_RX.test(txt(b)));
      });
      const openAndWait = async el => { click(el); await waitUntil(panelOpen, 2500); };

      const body = bodyTxt();
      const hasBanner = IN_PROG_RX.test(body) || ANOTHER_RX.test(body);
      const bannerNet = netOf((body.match(/task\s+in\s+progress[\s\S]{0,140}/i) || [''])[0]);
      const btns = all(BTN).filter(el => { const r = rect(el); return r.width > 30 && r.height > 16; });
      const any = all('button, [role="button"], a, div, span').filter(el => { const r = rect(el); return r.width > 30 && r.height > 16 && r.height < 80; });
      const OPEN_EXACT = /^(?:open\s+that\s+task|buka\s+tugas(?:\s+itu|\s+tersebut)?)$/i;

      const openBtn = btns.find(b => OPEN_EXACT.test(txt(b))) || btns.find(b => OPEN_TASK_RX.test(txt(b))) || any.find(b => OPEN_EXACT.test(txt(b)));
      if (openBtn) { await openAndWait(openBtn); return { clicked: 'Open that task', net: bannerNet, hasBanner: true }; }

      if (hasBanner) {
        const cont = btns.find(b => /^(?:continue|lanjutkan)(?:\s+task|\s+tugas)?$/i.test(txt(b)) && rect(b).top < 420)
          || btns.find(b => IN_PROG_RX.test(b.closest('div, section, header')?.innerText || '') && /\b(?:continue|lanjutkan)\b/i.test(txt(b)))
          || any.find(b => /^(?:continue|lanjutkan)$/i.test(txt(b)) && rect(b).top < 420);
        if (cont) { await openAndWait(cont); return { clicked: 'Continue', net: bannerNet, hasBanner: true }; }
      }

      const w = innerWidth;
      const card = all('button, a, [role="button"], li, div').filter(el => {
        const r = rect(el);
        if (r.left < w * 0.15 || r.right > w * 0.75 || r.height < 40 || r.height > 170 || r.width < 180) return false;
        const t = el.innerText || '';
        return /\bin\s+progress\b|sedang\s+berlangsung/i.test(t) && /\$\s*[0-9]/.test(t);
      }).sort((a, b) => (a.innerText || '').length - (b.innerText || '').length)[0];
      if (card) {
        await openAndWait(card);
        return { clicked: 'In progress card', net: netOf((card.innerText || '').toLowerCase()) || bannerNet, hasBanner: true };
      }
      return { clicked: null, hasBanner, net: bannerNet };
    },

    pickCard(netKey, minEnabled, minValue, allowed, skipMap) {
      const ip = bodyTxt().toLowerCase().match(/you have another task in progress|\bopen that task\b|buka tugas (?:itu|tersebut)|\btask\s+in\s+progress\b|tugas\s+(?:sedang\s+berlangsung|dalam\s+proses)/i);
      if (ip) return { status: 'has_in_progress', reason: ip[0] };

      const w = innerWidth;
      const els = all('button, a, div, li').filter(el => {
        if (!enabled(el)) return false;
        const r = rect(el);
        if (r.left < w * 0.20 || r.right > w * 0.72 || r.height < 40 || r.height > 155 || r.width < 180) return false;
        return ((el.innerText || '').match(/\$\s*[0-9]+(?:\.[0-9]+)?/g) || []).length === 1;
      });
      const unique = [];
      for (const el of els) if (!unique.some(u => u.contains(el))) unique.push(el);

      let skipped = 0;
      const cards = [];
      for (const el of unique) {
        const t = (el.innerText || '').trim();
        if (!NET_RX[netKey].test(t)) continue;
        if (/\b0\s*(?:places?|slot|kuota)\s*(?:left|tersisa)\b|\bno\s*places?\s*left\b/i.test(t)) continue;
        const type = typeOf(t);
        if (!type || !allowed[type]) continue;
        const reward = parseUsd(t);
        if (!(reward > 0)) continue;
        const sig = `${netKey}:${type}:${reward.toFixed(4)}:${t.replace(/\s+/g, ' ').slice(0, 80)}`;
        if ((skipMap[sig] || 0) >= 2) { skipped++; continue; }
        const leftM = t.match(/\b(\d[\d,.]*)\s*(?:places?\s*)?(?:left|tersisa)\b/i);
        const left = leftM ? (parseInt(leftM[1].replace(/[,.]/g, ''), 10) || 0) : 0;
        cards.push({ el, type, reward, left, sig });
      }
      if (!cards.length) return { status: skipped ? 'skipped_all' : 'empty' };
      const score = c => c.reward - (c.left > 0 && c.left <= 2 ? 0.00015 : 0);
      const best = cards.sort((a, b) => (score(b) - score(a)) || (b.left - a.left))[0];
      if (minEnabled && best.reward < minValue) return { status: 'below_min', highest: best.reward };
      click(best.el);
      return { status: 'selected', net: netKey, taskType: best.type, reward: best.reward, left: best.left, sig: best.sig };
    },

    pickCardAll(allowedByNet, minEnabled, minValue, skipMap) {
      const ip = bodyTxt().toLowerCase().match(/you have another task in progress|\bopen that task\b|buka tugas (?:itu|tersebut)|\btask\s+in\s+progress\b|tugas\s+(?:sedang\s+berlangsung|dalam\s+proses)/i);
      if (ip) return { status: 'has_in_progress', reason: ip[0] };

      const w = innerWidth;
      const els = all('button, a, div, li').filter(el => {
        if (!enabled(el)) return false;
        const r = rect(el);
        if (r.left < w * 0.20 || r.right > w * 0.72 || r.height < 40 || r.height > 155 || r.width < 180) return false;
        return ((el.innerText || '').match(/\$\s*[0-9]+(?:\.[0-9]+)?/g) || []).length === 1;
      });
      const unique = [];
      for (const el of els) if (!unique.some(u => u.contains(el))) unique.push(el);

      let skipped = 0;
      const cards = [];
      for (const el of unique) {
        const t = (el.innerText || '').trim();
        const net = netOf(t);
        if (!net || !allowedByNet?.[net]) continue;
        if (/\b0\s*(?:places?|slot|kuota)\s*(?:left|tersisa)\b|\bno\s*places?\s*left\b/i.test(t)) continue;
        const type = typeOf(t);
        if (!type || !allowedByNet[net][type]) continue;
        const reward = parseUsd(t);
        if (!(reward > 0)) continue;
        const sig = `${net}:${type}:${reward.toFixed(4)}:${t.replace(/\s+/g, ' ').slice(0, 80)}`;
        if ((skipMap[sig] || 0) >= 2) { skipped++; continue; }
        const leftM = t.match(/\b(\d[\d,.]*)\s*(?:places?\s*)?(?:left|tersisa)\b/i);
        const left = leftM ? (parseInt(leftM[1].replace(/[,.]/g, ''), 10) || 0) : 0;
        cards.push({ el, net, type, reward, left, sig });
      }
      if (!cards.length) return { status: skipped ? 'skipped_all' : 'empty' };
      const score = c => c.reward - (c.left > 0 && c.left <= 2 ? 0.00015 : 0);
      const best = cards.sort((a, b) => (score(b) - score(a)) || (b.left - a.left))[0];
      if (minEnabled && best.reward < minValue) return { status: 'below_min', highest: best.reward };
      click(best.el);
      return { status: 'selected', net: best.net, taskType: best.type, reward: best.reward, left: best.left, sig: best.sig };
    },

    async clickStart(minEnabled, minValue) {
      const getP = () => rightPanel(/cancel\s*task|batal(?:kan)?\s*tugas|start|mulai|open\s+that\s+task|buka\s+tugas/i);
      const findStart = () => {
        const bs = all(BTN, getP() || document).filter(b => { const r = rect(b); return r.width > 40 && r.height > 20 && r.left >= innerWidth * 0.40; });
        return bs.find(hasStart) || bs.find(b => /^(?:start|mulai)(?:\s+task|\s+tugas)?$/i.test(txt(b)));
      };

      let btn = null;
      for (const end = Date.now() + 3000; Date.now() < end;) {
        if (hasAnother()) return { status: 'has_in_progress' };
        if (/no comment texts?\s*left|every comment for this task is already taken|stok komentar habis/i.test((getP()?.innerText || '').toLowerCase())) {
          return { status: 'no_slots_trap' };
        }
        btn = findStart();
        if (btn) break;
        await sleep(80);
      }
      if (!btn) return { status: 'no_start_btn' };
      if (!enabled(btn)) return { status: 'start_disabled' };
      const reward = parseUsd(txt(btn));
      if (minEnabled && reward > 0 && reward < minValue) return { status: 'below_min' };

      click(btn);
      for (const end = Date.now() + 4000; Date.now() < end;) {
        await sleep(120);
        if (hasAnother()) return { status: 'has_in_progress' };
        const p = getP();
        if (TAKEN_RX.test(p?.innerText || '')) return { status: 'taken', reward };
        if (p && all(BTN, p).some(b => CANCEL_RX.test(txt(b)))) return { status: 'started', reward };
      }
      return { status: TAKEN_RX.test(getP()?.innerText || '') ? 'taken' : 'started', reward };
    },

    async handleTaken() {
      const getRightTxt = () => all('div, section, aside').filter(el => {
        const r = rect(el);
        return r.left >= innerWidth * 0.40 && r.width > 200 && r.height > 120;
      }).map(el => el.innerText || '').join(' ');
      if (!TAKEN_RX.test(getRightTxt())) return 'no';
      const next = rightBtns().find(b => /^(?:next\s+task|tugas\s+berikutnya)\b/i.test(txt(b)));
      if (!next) return 'taken';
      next.click();
      await waitUntil(() => !TAKEN_RX.test(getRightTxt()), 700, 100);
      return 'next_clicked';
    },

    extractLink(netKey) {
      const ps = panels();
      const scope = ps.find(el => SCOPE_RX.test(el.innerText || '') && el.querySelector('a[href]'))
        || ps.find(el => SCOPE_RX.test(el.innerText || ''))
        || ps.sort((a, b) => (b.innerText || '').length - (a.innerText || '').length)[0]
        || document.body;
      const HOST_RX = { ig: /(?:^|\.)instagram\.com$/i, tt: /(?:^|\.)tiktok\.com$/i, x: /(?:^|\.)(?:x|twitter)\.com$/i, sc: /(?:^|\.)soundcloud\.com$/i, li: /(?:^|\.)linkedin\.com$/i };
      const URL_RX = {
        ig: /https?:\/\/(?:www\.)?instagram\.com\/[^\s"'<>]+/i,
        tt: /https?:\/\/(?:www\.|vt\.|vm\.|m\.)?tiktok\.com\/[^\s"'<>]+/i,
        x: /https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/[^\s"'<>]+/i,
        sc: /https?:\/\/(?:www\.|m\.|on\.)?soundcloud\.com\/[^\s"'<>]+/i,
        li: /https?:\/\/(?:www\.)?linkedin\.com\/[^\s"'<>]+/i
      };
      const BAD_SEG = new Set(['explore', 'live', 'login', 'signup', 'legal', 'about', 'privacy', 'terms', 'i', 'home', 'direct', 'accounts', 'discover', 'feed', 'upload', 'signin', 'pages']);
      const isValid = href => {
        if (!href || /\.{3}|\u2026/.test(href)) return false;
        try {
          const u = new URL(/^https?:\/\//i.test(href) ? href : 'https://' + href);
          if (!HOST_RX[netKey].test(u.hostname)) return false;
          const seg = u.pathname.split('/').filter(Boolean)[0];
          return !!seg && !BAD_SEG.has(seg.toLowerCase());
        } catch { return false; }
      };

      const attrs = [
        ...all('a[href]', scope).map(a => a.href),
        ...all('[data-href], [data-url], [data-link]', scope).map(el => el.getAttribute('data-href') || el.getAttribute('data-url') || el.getAttribute('data-link'))
      ].filter(Boolean);
      let url = attrs.find(isValid) || null;
      if (!url) {
        const m = (scope.innerText || '').match(URL_RX[netKey]);
        if (m && isValid(m[0])) url = m[0];
      }

      // Teks komentar (task "Custom Comment"): ambil isi kartu "Copy the comment" selain judul & tombolnya
      const stripped = el => {
        const c = el.cloneNode(true);
        all('img[alt]', c).forEach(img => img.replaceWith(document.createTextNode(img.getAttribute('alt') || '')));
        all('button, svg, [role="button"], style, script', c).forEach(n => n.remove());
        return (c.textContent || '').replace(/\s+/g, ' ').trim();
      };
      const isUrlish = t => /https?:\/\//i.test(t) || /(?:instagram|tiktok|twitter|x|soundcloud|linkedin)\.com\//i.test(t);
      const HELP_RX = /you get the text after you start\.?|post it exactly as written\.?|it will be checked\.?|posting persis seperti yang tertulis\.?|tap to copy|click to copy|copied!?/gi;
      const STEP_RX = /open the post|open the profile|paste the comment|add a screenshot|drop the screenshot/i;
      let commentText = '';
      const heads = all('span, p, div, h1, h2, h3, h4, label', scope).filter(el => /^(?:copy the comment|copy comment|salin komentar)$/i.test(txt(el)));
      for (const head of heads.reverse()) {   // yang paling dalam dulu
        const title = txt(head);
        for (let card = head.parentElement, i = 0; card && card !== scope && i < 4; card = card.parentElement, i++) {
          for (const btn of all('button, [role="button"]', card)) {
            const box = btn.closest('div, p');
            if (!box || box === card) continue;
            const t = stripped(box).replace(HELP_RX, '').trim();
            if (t.length >= 1 && t.length <= 400 && !isUrlish(t) && !STEP_RX.test(t) && t.toLowerCase() !== title.toLowerCase()) {
              commentText = t; break;
            }
          }
          if (commentText) break;
          const rest = stripped(card).replace(title, '').replace(HELP_RX, '').trim();
          if (STEP_RX.test(rest)) break;   // kartu sudah memuat langkah lain -> terlalu besar
          if (rest.length >= 1 && rest.length <= 400 && !isUrlish(rest)) { commentText = rest; break; }
        }
        if (commentText) break;
      }
      if (!commentText) {   // cadangan: tombol "copy" -> ambil teks di sampingnya
        for (const btn of all('button, [role="button"]', scope).filter(b => /copy|salin/i.test(b.getAttribute('aria-label') || b.title || b.innerText || ''))) {
          const box = btn.closest('div, p');
          if (!box) continue;
          const t = stripped(box);
          if (t.length >= 1 && t.length <= 400 && !isUrlish(t) && !STEP_RX.test(t) && !/copy the comment/i.test(t)) { commentText = t; break; }
        }
      }
      return { url, commentText, hasCommentBox: heads.length > 0 };
    },

    clickTarget(netKey) {
      const scope = rightPanel(SCOPE_RX) || document.body;
      const DOM_RX = { ig: /instagram\.com\//i, tt: /(?:vt\.|vm\.|m\.|www\.)?tiktok\.com\//i, x: /(?:x|twitter)\.com\//i, sc: /(?:on\.|m\.|www\.)?soundcloud\.(?:com\/|c)/i, li: /linkedin\.com\//i };
      const anchor = all('a[href]', scope).find(a => DOM_RX[netKey].test(a.href || ''));
      if (anchor) { click(anchor); return 'anchor'; }

      const box = all('a, button, [role="button"], div, span', scope).filter(el => {
        const r = rect(el);
        if (r.width < 60 || r.height < 20 || r.height > 90) return false;
        const t = txt(el);
        if (!DOM_RX[netKey].test(t) || t.length > 140) return false;
        if (/check\s+my|cancel|keep\s+the\s+task|start|copy|salin/i.test(t)) return false;
        return !(el.tagName === 'BUTTON' && /copy|salin/i.test(el.getAttribute('aria-label') || el.title || ''));
      }).sort((a, b) => txt(a).length - txt(b).length)[0];
      if (!box) return 'not_found';
      click(box.closest('a, button, [role="button"]') || box);
      return 'clicked_box';
    },

    async uploadProof(dataUrl) {
      const blob = await (await fetch(dataUrl)).blob();
      const file = new File([blob], `proof_${Date.now()}.jpg`, { type: 'image/jpeg' });
      const scope = largestPanel(/cancel\s*(?:this\s*)?task|keep\s+the\s+task|check\s+my\b|add\s+a?\s*screenshot|drop\s+the\s+screenshot|send\s+for\s+review|in\s+progress/i);
      const getBtns = () => {
        const modal = all('[role="dialog"], [aria-modal="true"]').find(d => rect(d).width > 120 && rect(d).height > 80);
        return Array.from(new Set([...(modal ? all(BTN, modal) : []), ...rightBtns()]));
      };
      const attached = () => {
        const t = scope.innerText || '';
        return !!scope.querySelector('img[src^="blob:"], img[src^="data:"]')
          || /proof_\d+/i.test(t)
          || !/drop the screenshot|jatuhkan\s*tangkapan\s*layar/i.test(t)
          || getBtns().some(b => /^(?:change|ubah)$/i.test(txt(b)) || (SUBMIT_LOOSE.test(txt(b)) && !BAD_BTN.test(txt(b))));
      };
      const settle = async () => { for (let i = 0; i < 6 && !attached(); i++) await sleep(250); };

      let used = false;
      const input = scope.querySelector('input[type="file"]') || document.querySelector('input[type="file"]');
      if (input) {
        const dt = new DataTransfer();
        dt.items.add(file);
        input.files = dt.files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        used = true;
        await settle();
      }
      if (!used || !attached()) {
        const zone = all('div, section, label', scope).find(el => /drop the screenshot|click to choose|paste it|jatuhkan\s*tangkapan\s*layar|klik untuk memilih|tempel di sini/i.test(el.innerText || ''));
        if (zone) {
          const dt = new DataTransfer();
          dt.items.add(file);
          zone.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
          zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
          used = true;
          await settle();
        }
      }
      if (!used) return 'no_dropzone';

      const findSubmit = () => {
        const bs = getBtns().filter(b => { const t = txt(b); return t && !BAD_BTN.test(t) && enabled(b); });
        return bs.find(b => SUBMIT_EXACT.test(txt(b)))
          || bs.find(b => SUBMIT_LOOSE.test(txt(b)))
          || (attached() ? bs.find(b => /add\s*screenshot|tambahkan?\s*tangkapan\s*layar/i.test(txt(b))) : null);
      };
      for (let i = 0; i < 20; i++) {
        await sleep(250);
        const btn = findSubmit();
        if (!btn) continue;
        click(btn);
        for (let n = 0; n < 10; n++) {
          await sleep(250);
          const still = findSubmit();
          if (!still) return 'submitted';
          if (n === 4) click(still);
        }
        return 'submitted';
      }
      return attached() ? 'uploaded' : 'upload_unconfirmed';
    },

    clickCheck() {
      const b = rightBtns().find(el => { const t = txt(el); return t && !BAD_BTN.test(t) && !el.disabled && CHECK_RX.test(t); });
      if (!b) return 'not_found';
      b.click();
      return 'clicked';
    },

    checkStatus() {
      const scope = largestPanel(/confirmed|balance|review|find tasks|still\s+checking|check\s+again|in\s+progress|cancel\s*task/i);
      const t = (scope.innerText || '').toLowerCase();
      if (/confirmed automatically|reward is on your balance|find tasks like this|sent for review|task sent|proof sent|on review|in review|under review|being reviewed|waiting for review|awaiting review|dikirim untuk ditinjau|bukti terkirim|dikonfirmasi.*otomatis|sedang ditinjau|menunggu tinjauan|paid|dibayar/.test(t)) {
        return 'confirmed';
      }
      const m = t.match(/check\s+again\s+in\s+(\d+)\s*s|periksa\s+lagi\s+dalam\s+(\d+)\s*d/);
      const hasStill = /still\s+checking|masih\s+memeriksa|this\s+can\s+take\s+a\s+minute/.test(t);
      if (hasStill || m) {
        const waitSec = m ? Math.min(60, Math.max(3, parseInt(m[1] || m[2], 10) || 25)) : 15;
        return { checking: true, waitSec };
      }
      return { pending: true };
    },

    async cancelTask() {
      const onRight = el => rect(el).left >= innerWidth * 0.40;
      const findYes = () => {
        const dialogs = all('[role="dialog"], [aria-modal="true"]').filter(d => /yes|cancel|confirm|ya|batal|konfirmasi/i.test(d.innerText || ''));
        const ok = el => { const r = rect(el); return r.width > 20 && r.height > 14 && r.height < 70 && (onRight(el) || dialogs.some(d => d.contains(el))); };
        const els = [...all(BTN).filter(ok), ...all('span, div').filter(ok).reverse()];
        return els.find(b => /^(?:yes,?\s*cancel(?:\s*it)?|ya,?\s*batalkan?)$/i.test(txt(b)))
          || els.find(b => /^(?:yes|confirm|ya|konfirmasi|batalkan)$/i.test(txt(b))) || null;
      };

      let yes = findYes();
      if (!yes) {
        const rx = /^(?:cancel\s*task|batal(?:kan)?\s*tugas)$/i;
        const cancel = all(BTN).find(b => onRight(b) && rx.test(txt(b)))
          || all('span, div').reverse().find(b => onRight(b) && rx.test(txt(b)));
        if (!cancel) return false;
        click(cancel);
        for (const end = Date.now() + 2500; !yes && Date.now() < end;) { await sleep(200); yes = findYes(); }
      }
      if (!yes) return false;
      click(yes);
      return waitGone(/\bin\s+progress\b|cancel\s*(?:this\s*)?task|yes,?\s*cancel\s*it|keep\s+the\s+task/i, 3500);
    },

    async reportBroken() {
      const reportRx = /^(?:link\s+(?:does\s+not|doesn['\u2019]?t)\s+work|tautan\s+tidak\s+(?:berfungsi|bekerja)|link\s+(?:rusak|tidak\s+berfungsi))$/i;
      const confirmRx = /^(?:yes|confirm|report|submit|send|yes,?\s*report(?:\s*it)?|report\s*(?:the\s+|broken\s+)?link|ya|konfirmasi|laporkan)$/i;
      // Popup "Does the link not work?" muncul di sisi kiri layar (bukan di panel kanan) dengan tombol "Report the link"
      const reportLinkRx = /^(?:report\s+(?:the\s+|this\s+|broken\s+)?link|laporkan\s+(?:tautan|link)(?:\s+ini)?|yes,?\s*report(?:\s*it)?)$/i;
      const getScope = () => rightPanel(/link\s+(?:does\s+not|doesn['\u2019]?t)\s+work|cancel\s*(?:this\s*)?task|in\s+progress|tautan\s+tidak/i) || document;
      const btn = byText(getScope(), reportRx, true);
      if (!btn) return 'not_found';

      click(btn);
      let confirmed = false;
      for (const end = Date.now() + 3500; Date.now() < end;) {
        await sleep(250);
        if (!confirmed) {
          const visible = b => { const r = rect(b); return r.width > 20 && r.height > 14; };
          let yes = all(BTN).find(b => visible(b) && reportLinkRx.test(txt(b)));
          if (!yes) {
            const dlg = all('[role="dialog"], [aria-modal="true"]').filter(d => /yes|confirm|report|submit|send|ya|konfirmasi|laporkan/i.test(d.innerText || '')).pop();
            yes = all(BTN, dlg || getScope()).find(b => confirmRx.test(txt(b)) && !/cancel|keep|no|close|back|link\s+(?:does\s+not|doesn['\u2019]?t)\s+work/i.test(txt(b)));
          }
          if (yes) { click(yes); confirmed = true; await sleep(400); }
        }
        if (!panels().some(el => /\bin\s+progress\b|cancel\s*(?:this\s*)?task|link\s+(?:does\s+not|doesn['\u2019]?t)\s+work/i.test(el.innerText || ''))) return 'reported';
      }
      return 'unconfirmed';
    }
  };

  try { return await ops[op](...args); }
  catch (e) { return 'error:' + (e?.message || e); }
}
