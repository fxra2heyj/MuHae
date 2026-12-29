/* Robustness, onboarding, diagnostics, accessibility helpers and storage/settings tools. */
(function () {
  'use strict';
  const MH = window.MH, S = MH.settings, esc = MH.esc, ic = MH.ic, $ = MH.$;
  const REPO = 'https://github.com/fxra2heyj/MuHae';
  const care = MH.care = {};
  const tile = (n, c = 'gray') => `<span class="tile t-${c}">${ic(n)}</span>`;
  const row = (icon, tint, t, sum, ctl, id = '') => `<div class="srow" ${id ? `id="${id}"` : ''}>${tile(icon, tint)}<div class="srow-t"><b>${esc(t)}</b><span>${sum}</span></div><div class="srow-c">${ctl}</div></div>`;
  const bytes = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : (n / 1048576).toFixed(1) + ' MB');

  // ---------- offline banner ----------
  let bar = null;
  const syncBar = () => {
    const off = MH.net.offline;
    if (off && !bar) {
      bar = document.createElement('div'); bar.className = 'netbar'; bar.setAttribute('role', 'status');
      bar.innerHTML = `${ic('info')}<span>You're offline - Downloads still work</span><button class="btn" id="netRetry">Retry</button>`;
      document.body.appendChild(bar);
      const c = 'translateX(-50%)';   // the banner is centred with a transform, so the slide keeps it
      bar.animate(MH.lite() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: c + ' translateY(-10px)' }, { opacity: 1, transform: c }], { duration: MH.lite() ? 150 : 460, easing: MH.lite() ? 'ease-out' : MH.EASE.spring });
      $('#netRetry', bar).addEventListener('click', retry);
    } else if (!off && bar) {
      const b = bar; bar = null; b.style.pointerEvents = 'none';
      b.animate([{ opacity: 1 }, { opacity: 0, transform: MH.lite() ? 'translateX(-50%)' : 'translateX(-50%) translateY(-8px)' }], { duration: 180, easing: 'ease-out', fill: 'forwards' }).finished.then(() => b.remove(), () => b.remove());
    }
  };
  async function retry() {
    const b = $('#netRetry'); if (b) b.disabled = true;
    try { await MH.api('/api/health', undefined, { retries: 1, timeout: 6000 }); MH.net.fails = 0; MH.emit('net'); if (navigator.onLine && MH.refreshRoute) MH.refreshRoute(); }
    catch (_) { MH.toast("Still can't connect", 'err'); }
    if (b) b.disabled = false;
  }
  MH.on('net', syncBar);
  window.addEventListener('online', () => { MH.net.fails = 0; syncBar(); if (MH.refreshRoute && !location.hash.startsWith('#/settings')) MH.refreshRoute(); });
  window.addEventListener('offline', syncBar);
  syncBar();

  // ---------- pause background animation while the window is hidden ----------
  document.addEventListener('visibilitychange', () => document.documentElement.classList.toggle('paused', document.hidden));

  // ---------- focus: trap inside dialogs, return from menus ----------
  let outside = null;
  document.addEventListener('focusin', (e) => { if (!e.target.closest('.menu')) outside = e.target; });
  const FOCUSABLE = 'button:not([disabled]),a[href],input:not([disabled]):not([type=hidden]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';
  document.addEventListener('keydown', (e) => {
    const modal = document.querySelector('.modal:not(.out) .modal-card');
    if (e.key === 'Tab' && modal) {
      const f = [...modal.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!f.length) { e.preventDefault(); return; }
      const first = f[0], last = f[f.length - 1];
      if (!modal.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    } else if ((e.key === 'Escape' || e.key === 'Tab') && document.querySelector('.menu:not(.out)')) {
      const back = outside; if (e.key === 'Tab') MH.closeMenu();
      setTimeout(() => { if (back && back.isConnected) back.focus({ preventScroll: true }); }, 0);
    }
  });

  // ---------- accessible names for icon-only controls, slider text ----------
  const NAMES = { more: 'More options', play: 'Play', pause: 'Pause', prev: 'Previous', next: 'Next', shuffle: 'Shuffle', repeat: 'Repeat', repeat1: 'Repeat one', star: 'Like', heart: 'Like', plus: 'Add', trash: 'Remove', close: 'Close', down: 'Collapse', left: 'Back', right: 'Next', download: 'Download', check: 'Done', queue: 'Queue', lyrics: 'Lyrics', mic: 'Artist', gear: 'Settings', refresh: 'Refresh', search: 'Search', menu: 'Menu', vol: 'Volume', mute: 'Mute', moon: 'Sleep timer', eq: 'Equalizer' };
  const hasName = (el) => (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title') || el.textContent.trim());
  let nameQ = 0;
  const namePass = () => {
    nameQ = 0;
    document.querySelectorAll('button:not([aria-label]),[role=button]:not([aria-label]),a[href]:not([aria-label]),[role=slider]:not([aria-label]),[role=switch]:not([aria-label])').forEach((el) => {
      if (hasName(el)) return;
      const u = el.querySelector('use'), n = u && (u.getAttribute('href') || '').replace('#i-', '');
      if (n && NAMES[n]) el.setAttribute('aria-label', NAMES[n]);
    });
    document.querySelectorAll('input:not([aria-label]):not([type=hidden]):not([type=file])').forEach((el) => {
      const t = el.placeholder || el.title || el.closest('label')?.textContent.trim(); if (t && !el.id) el.setAttribute('aria-label', t.slice(0, 60));
    });
    document.querySelectorAll('.srow.range input[type=range],.srow.slider input[type=range]').forEach((el) => { const o = el.nextElementSibling; if (o && o.tagName === 'OUTPUT') el.setAttribute('aria-valuetext', o.textContent); });
  };
  new MutationObserver(() => { if (!nameQ) nameQ = requestAnimationFrame(namePass); }).observe(document.body, { childList: true, subtree: true });
  namePass();
  // Player sliders read "1:23 of 3:45" / "60 percent" to screen readers (updated when the shown second changes).
  const A = MH.audio;
  if (A) {
    let ls = -1;
    A.addEventListener('timeupdate', () => {
      const s = Math.floor(A.currentTime || 0); if (s === ls) return; ls = s;
      const t = MH.fmt(A.currentTime) + ' of ' + MH.fmt(A.duration);
      ['fsScrub', 'miniScrub'].forEach((id) => { const e = document.getElementById(id); if (e) e.setAttribute('aria-valuetext', t); });
    });
    const vol = () => { const e = document.getElementById('fVol'); if (e) e.setAttribute('aria-valuetext', Math.round((A.muted ? 0 : A.volume) * 100) + ' percent'); };
    A.addEventListener('volumechange', vol); vol();
  }

  // ---------- diagnostics ----------
  const SECRET_KEY = /token|cookie|secret|auth|password|key|sid/i;
  const settingsSummary = () => Object.entries(S).filter(([k, v]) => !SECRET_KEY.test(k) && k !== 'appLogo' && k !== 'appName' && (v === null || ['string', 'number', 'boolean'].includes(typeof v)))
    .map(([k, v]) => k + '=' + v).join(', ');
  care.diagnostics = async () => {
    const j = await MH.api('/api/muhae/diagnostics', undefined, { retries: 1, timeout: 8000 }).catch(() => ({}));
    const health = await MH.api('/api/health', undefined, { retries: 1, timeout: 4000 }).then((h) => (h && h.ok ? 'ok' : 'unexpected reply')).catch(() => 'unreachable');
    const out = [
      `MuHae v${MH.VERSION} (settings v${S._v || '?'})`,
      `Client: ${navigator.userAgent}`, `Online: ${navigator.onLine}, backend health: ${health}, api failures: ${MH.net.fails}`,
      `OS: ${j.os || '?'}`, `Python: ${j.python || '?'} | yt-dlp: ${j.yt_dlp || '?'} | ytmusicapi: ${j.ytmusicapi || '?'} | frozen: ${j.frozen}`,
      `Google signed in: ${j.google_signed_in ? 'yes' : 'no'} | data dir: ${j.data_dir || '?'}`,
      `Settings: ${settingsSummary()}`,
      '', '--- Client log (last 50) ---', ...MH.logs.slice(-50), '', '--- Server log (last 50) ---', ...(j.log_tail || ['(unavailable)']),
    ].join('\n');
    return MH.redact(out);
  };
  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) {
      const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (_e) { /* blocked */ } t.remove(); return ok;
    }
  };
  care.copyDiagnostics = async () => { const ok = await copy(await care.diagnostics()); MH.toast(ok ? 'Diagnostics copied' : 'Could not copy', ok ? '' : 'err'); };
  care.openLogs = async () => {
    const api = window.pywebview && window.pywebview.api;
    if (api && api.open_logs) { try { await api.open_logs(); return; } catch (_) { /* fall through */ } }
    const j = await MH.api('/api/muhae/open-logs', {}).catch(() => ({}));
    if (j.success) return;
    if (j.path) { await copy(j.path); MH.toast('Logs folder path copied'); } else MH.toast('Could not open the logs folder', 'err');
  };
  care.report = async () => {
    const full = await care.diagnostics(); copy(full);
    const head = 'Describe what happened:\n\n\n---\nDiagnostics (full copy is on your clipboard):\n```\n';
    let body = full;
    const mk = () => `${REPO}/issues/new?title=${encodeURIComponent('Problem report: v' + MH.VERSION)}&body=${encodeURIComponent(head + body + '\n```')}`;
    while (mk().length > 7000 && body.length > 200) body = body.slice(0, Math.floor(body.length * 0.8)) + '\n[truncated]';
    window.open(mk(), '_blank', 'noopener');
    MH.toast('Diagnostics copied. Paste them into the issue if they got cut.');
  };

  // ---------- storage + settings tools ----------
  const exportable = () => Object.fromEntries(Object.entries(S).filter(([k]) => !SECRET_KEY.test(k) && k !== 'onboarded'));
  const offlineSize = async () => {
    if (!window.caches) return 0;
    try { const c = await caches.open('muhae-offline'); let n = 0; for (const rq of await c.keys()) { const r = await c.match(rq); n += r ? (await r.blob()).size : 0; } return n; } catch (_) { return 0; }
  };
  const cacheSize = async () => {
    const j = await MH.api('/api/muhae/cache', undefined, { retries: 1 }).catch(() => ({}));
    let n = j.bytes || 0;
    if (window.caches) for (const k of await caches.keys()) if (k !== 'muhae-offline') { const c = await caches.open(k); for (const rq of await c.keys()) { const r = await c.match(rq); n += r ? (await r.blob()).size : 0; } }
    return n;
  };
  care.html = (kind) => {
    if (kind === 'about') return row('layers', 'blue', 'Copy diagnostics', 'Version, system, settings summary and recent logs. Cookies, tokens and emails are removed.', '<button class="btn" data-care="diag">Copy</button>')
      + row('download', 'gray', 'Open logs folder', 'Where MuHae keeps its log files.', '<button class="btn" data-care="logs">Open</button>')
      + row('info', 'orange', 'Report a problem', 'Opens GitHub with your diagnostics filled in.', '<button class="btn" data-care="report">Report</button>')
      + row('spark', 'purple', 'Show welcome again', 'Replay the short first-run tour.', '<button class="btn" data-care="welcome">Show</button>');
    return '</div><div class="sgroup-l">Storage</div><div class="slist">'
      + row('trash', 'orange', 'Clear cache', '<span id="cSize">Calculating size...</span>. Lyrics and temporary data. Your offline downloads are not touched.', '<button class="btn" data-care="clear">Clear cache</button>')
      + row('download', 'green', 'Offline downloads', '<span id="oSize">Calculating size...</span>. Managed from the Downloads page.', '<a class="btn" href="#/downloads">Open</a>')
      + '</div><div class="sgroup-l">Backup</div><div class="slist">'
      + row('download', 'blue', 'Export settings', 'Save your settings as a JSON file (no accounts or secrets).', '<button class="btn" data-care="export">Export</button>')
      + row('plus', 'blue', 'Import settings', 'Load settings from an exported file. MuHae reloads afterwards.', '<button class="btn" data-care="import">Import</button><input type="file" id="impFile" accept="application/json,.json" hidden>')
      + '</div><div class="sgroup-l">Reset</div><div class="slist">'
      + row('refresh', 'red', 'Reset all settings', 'Back to defaults. Downloads, playlists and your account stay.', '<button class="btn danger" data-care="reset">Reset</button>');
  };
  care.bind = (kind, root) => {
    if (kind === 'storage') {
      cacheSize().then((n) => { const e = $('#cSize'); if (e) e.textContent = bytes(n); });
      offlineSize().then((n) => { const e = $('#oSize'); if (e) e.textContent = bytes(n); });
    }
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-care]'); if (!b) return;
      const a = b.dataset.care;
      if (a === 'diag') care.copyDiagnostics();
      else if (a === 'logs') care.openLogs();
      else if (a === 'report') care.report();
      else if (a === 'welcome') care.welcome(true);
      else if (a === 'clear') {
        if (!(await MH.confirm('Clear the cache? Offline downloads are kept.', 'Clear'))) return;
        const j = await MH.api('/api/muhae/cache/clear', {}).catch(() => ({}));
        if (window.caches) for (const k of await caches.keys()) if (k !== 'muhae-offline') await caches.delete(k);
        MH.toast(j.success ? 'Cache cleared' : 'Could not clear everything', j.success ? '' : 'err');
        const s = $('#cSize'); if (s) s.textContent = bytes(await cacheSize());
      } else if (a === 'export') {
        const json = JSON.stringify(exportable(), null, 2), url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const l = document.createElement('a'); l.href = url; l.download = 'muhae-settings.json'; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
        copy(json); MH.toast('Settings exported (also copied to clipboard)');
      } else if (a === 'import') $('#impFile').click();
      else if (a === 'reset') {
        if (!(await MH.confirm('Reset all settings to defaults?', 'Reset'))) return;
        MH.store.set('settings', { ...MH.DEFAULTS, _v: MH.SETTINGS_V, onboarded: true }); location.reload();
      }
    });
    $('#impFile', root)?.addEventListener('change', async (e) => {
      try {
        const f = e.target.files[0]; if (!f || f.size > 200000) throw new Error('size');
        const raw = JSON.parse(await f.text());
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('shape');
        const clean = {};
        Object.entries(raw).forEach(([k, v]) => { if (/^[A-Za-z][A-Za-z0-9]{0,31}$/.test(k) && !SECRET_KEY.test(k) && k !== 'onboarded' && JSON.stringify(v ?? null).length < 20000) clean[k] = v; });
        MH.store.set('settings', MH.migrateSettings({ ...S, ...clean, _v: 1 })); location.reload();
      } catch (_) { MH.toast('That file is not a valid MuHae settings export', 'err'); }
    });
  };

  // ---------- first-run welcome (non-blocking glass card) ----------
  let card = null;
  const STEPS = [
    { t: 'Welcome to MuHae', b: () => '<p><b>Your music, your experience.</b></p><p>YouTube Music on your desktop, with synced lyrics and a look you can make your own. Search a song and press play, no account needed.</p>' },
    { t: 'Sign in with Google (optional)', b: () => `<p>Sign in to see your playlists, likes and albums. You can skip this and do it later from Settings.</p><button class="btn primary" id="wGoogle">${ic('google')}Sign in with Google</button>` },
    { t: 'Pick your look', b: () => `<div class="wseg" role="group" aria-label="Theme"><button class="btn ${S.theme !== 'black' ? 'sel' : ''}" data-th="gray" aria-pressed="${S.theme !== 'black'}">Gray</button><button class="btn ${S.theme === 'black' ? 'sel' : ''}" data-th="black" aria-pressed="${S.theme === 'black'}">Black</button></div>
      <div class="wseg" role="group" aria-label="Glass"><button class="btn ${S.glassOn ? 'sel' : ''}" data-gl="1" aria-pressed="${!!S.glassOn}">Glass on</button><button class="btn ${!S.glassOn ? 'sel' : ''}" data-gl="0" aria-pressed="${!S.glassOn}">Glass off</button></div><p>Liquid glass bends the colours behind the player, menus, dialogs and buttons.</p>` },
  ];
  const closeWelcome = () => {
    if (!card) return; const c = card, back = c._back; card = null;
    S.onboarded = true; MH.saveSettings(); c.classList.add('out'); setTimeout(() => c.remove(), 200);
    if (back && back.isConnected) back.focus({ preventScroll: true });
  };
  care.welcome = (force) => {
    if (card) return; if (!force && S.onboarded) return;
    let i = 0; const c = card = document.createElement('div'); c._back = document.activeElement;
    c.className = 'welcome'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', 'Welcome to MuHae'); c.setAttribute('aria-modal', 'false');
    const draw = () => {
      const s = STEPS[i], last = i === STEPS.length - 1;
      c.innerHTML = `<div class="w-step">Step ${i + 1} of ${STEPS.length}</div><h3>${esc(s.t)}</h3><div class="w-body">${s.b()}</div>
        <div class="w-act"><button class="btn ghost" data-w="skip">Skip</button><span></span>${i ? '<button class="btn" data-w="back">Back</button>' : ''}<button class="btn primary" data-w="next">${last ? 'Done' : 'Next'}</button></div>`;
      MH.fadeIn($('.w-body', c)); $('[data-w=next]', c).focus({ preventScroll: true });
    };
    c.addEventListener('click', (e) => {
      const w = e.target.closest('[data-w]')?.dataset.w, th = e.target.closest('[data-th]'), gl = e.target.closest('[data-gl]');
      if (w === 'skip') closeWelcome();
      else if (w === 'next') { if (i === STEPS.length - 1) closeWelcome(); else { i++; draw(); } }
      else if (w === 'back') { i--; draw(); }
      else if (e.target.closest('#wGoogle')) { MH.googleSignIn && MH.googleSignIn(); }
      else if (th) { S.theme = th.dataset.th; MH.saveSettings(); MH.applyTheme(); MH.emit('settings'); draw(); }
      else if (gl) { S.glassOn = gl.dataset.gl === '1'; MH.saveSettings(); MH.emit('settings'); draw(); }
    });
    c.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeWelcome(); } });
    document.body.appendChild(c); draw(); MH.slideIn(c);
  };
  setTimeout(() => care.welcome(false), 900);
})();
