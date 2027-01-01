(function () {
  'use strict';
  const MH = window.MH = { lists: new Map(), acts: {}, VERSION: '0.8.0' };

  MH.$ = (s, r = document) => r.querySelector(s);
  MH.$$ = (s, r = document) => [...r.querySelectorAll(s)];
  MH.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  MH.ic = (n, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  // Motion helpers (WAAPI; durations/eases mirror the CSS tokens). All are plain fades under data-fx=lite / reduced motion.
  const EMPH = 'linear(0, 0.028, 0.094, 0.179, 0.272, 0.365, 0.453, 0.534, 0.606, 0.669, 0.724, 0.771, 0.811, 0.844, 0.872, 0.895, 0.915, 0.931, 0.944, 0.954, 0.963, 0.97, 0.976, 0.981, 0.985, 0.988, 0.99, 0.992, 0.994, 0.995, 0.996, 0.997, 0.997, 0.998, 0.998, 0.999, 1)', SOFT = 'linear(0, 0.024, 0.084, 0.167, 0.261, 0.358, 0.454, 0.543, 0.625, 0.698, 0.761, 0.815, 0.86, 0.897, 0.927, 0.951, 0.969, 0.983, 0.993, 1, 1.005, 1.009, 1.01, 1.011, 1.011, 1.011, 1.01, 1.009, 1.008, 1.007, 1.006, 1.005, 1.004, 1.003, 1.002, 1.002, 1)', SPRING = 'linear(0, 0.042, 0.146, 0.284, 0.435, 0.582, 0.715, 0.828, 0.919, 0.987, 1.035, 1.064, 1.079, 1.084, 1.08, 1.071, 1.059, 1.047, 1.034, 1.023, 1.014, 1.006, 1.001, 0.997, 0.995, 0.993, 0.993, 0.993, 0.994, 0.995, 0.996, 0.997, 0.998, 0.999, 0.999, 1, 1)', POP = 'linear(0, 0.07, 0.239, 0.453, 0.671, 0.862, 1.011, 1.111, 1.164, 1.179, 1.166, 1.135, 1.097, 1.058, 1.024, 0.997, 0.98, 0.97, 0.968, 0.97, 0.976, 0.983, 0.99, 0.996, 1.001, 1.004, 1.005, 1.006, 1.005, 1.004, 1.003, 1.002, 1.001, 1, 0.999, 0.999, 1)';
  MH.EASE = { emph: EMPH, soft: SOFT, spring: SPRING, pop: POP };   // same curves as static/css/motion.css
  const lite = () => document.documentElement.dataset.fx === 'lite' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  MH.pop = (el) => { if (el && !lite()) el.animate([{ transform: 'scale(.78)' }, { transform: 'scale(1.12)', offset: .5 }, { transform: 'none' }], { duration: 340, easing: SPRING }); };
  // FLIP: run mutate() (a synchronous re-render of root's children) and glide the rows that survive from their old position to the new one.
  // Rows are matched by keyOf (+ occurrence, so duplicate tracks work). Only transform is animated; off-screen rows are skipped.
  MH.flip = (root, sel, mutate, keyOf = (el) => el.dataset.id) => {
    if (!root || lite()) return mutate();
    const read = (fn) => { const seen = {}; root.querySelectorAll(sel).forEach((el) => { const k0 = keyOf(el); if (k0 == null) return; fn(el, k0 + '#' + (seen[k0] = (seen[k0] || 0) + 1)); }); };
    const first = new Map(); read((el, k) => first.set(k, el.getBoundingClientRect().top));
    mutate();
    const vh = innerHeight, fresh = []; let kept = 0;
    read((el, k) => {
      const f = first.get(k); if (f == null) return fresh.push(el);
      kept++;
      const dy = f - el.getBoundingClientRect().top;
      if (Math.abs(dy) < 1 || (f < -60 && f - dy < -60) || (f > vh + 60 && f - dy > vh + 60)) return;
      el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 340, easing: EMPH });
    });
    if (kept && fresh.length <= 12) fresh.forEach((el) => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 60, easing: 'ease-out', fill: 'backwards' }));   // a re-added row (Undo) eases in
  };
  // Covers fade in once decoded instead of popping (CSS hides img.cv until .ld; see ANIM QoL v2).
  const ld = (img) => img.classList.add('ld');
  document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') ld(e.target); }, true);
  const sweep = () => document.querySelectorAll('img.cv').forEach((i) => { if (i.complete && i.naturalWidth) ld(i); });
  sweep(); document.addEventListener('DOMContentLoaded', sweep);
  MH.fadeIn = (el) => { if (el) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: lite() ? 150 : 320, easing: 'ease-out' }); };
  MH.slideIn = (el, delay = 0) => { if (el) el.animate(lite() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: lite() ? 150 : 360, delay: lite() ? 0 : delay, easing: EMPH, fill: 'backwards' }); };
  MH.setIcon = (btn, name) => {
    const u = btn && btn.querySelector('use'); if (!u) return;
    const h = '#i-' + name; if (u.getAttribute('href') === h) return;
    u.setAttribute('href', h);
    const svg = btn.querySelector('svg');
    if (svg && !lite()) svg.animate([{ transform: 'scale(.55) rotate(-18deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: SPRING });
  };

  MH.fmt = (s) => {
    s = Math.max(0, Math.floor(isFinite(s) ? s : 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  };
  MH.durSec = (d) => (typeof d === 'number' ? d : String(d || '').split(':').reduce((a, p) => a * 60 + (+p || 0), 0));
  MH.norm = (t) => ({
    id: t.id || t.videoId, title: t.title || '', artist: t.artist || '', album: t.album || '',
    thumbnail: t.thumbnail || '', duration: MH.durSec(t.duration),
    ...(t.artists && t.artists.length ? { artists: t.artists } : {}), ...(t.albumId ? { albumId: t.albumId } : {}),
  });
  // Ask the CDN for a smaller image when the URL carries a size token.
  MH.thumb = (url, size) => (url || '')
    .replace(/=w\d+-h\d+/, `=w${size}-h${size}`).replace(/=s\d+/, `=s${size}`);
  MH.img = (url, size, cls = '') =>
    `<img class="cv ${cls}" src="${MH.esc(MH.thumb(url, size))}"${(window.devicePixelRatio || 1) > 1 && MH.thumb(url, size * 2) !== MH.thumb(url, size) ? ` srcset="${MH.esc(MH.thumb(url, size * 2))} 2x"` : ''} alt="" loading="lazy" decoding="async"${/i\.ytimg\.com\/pl_c\//.test(url || '') ? '' : ' crossorigin="anonymous"'} referrerpolicy="no-referrer" onerror="if(!this.dataset.r){this.dataset.r=1;this.removeAttribute('srcset');this.src=this.src.replace(/=w\d+-h\d+/,'=w226-h226').replace(/=s\d+/,'=s226');}else if(!this.dataset.p){this.dataset.p=1;this.src='data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 64 64%27%3E%3Crect width=%2764%27 height=%2764%27 fill=%27%232c2c2e%27/%3E%3Cpath d=%27M40 16v22a6 6 0 1 1-4-5.6V22l-12 3v18a6 6 0 1 1-4-5.6V20z%27 fill=%27%238e8e93%27/%3E%3C/svg%3E';}">`;

  // Registry so rendered rows can find their track + list via data-list / data-i.
  let seq = 0;
  MH.regList = (tracks) => { const id = ++seq; MH.lists.set(id, tracks); if (MH.lists.size > 150) MH.lists.delete(MH.lists.keys().next().value); return id; };   // cap: oldest page lists are dropped
  MH.rowTrack = (el) => {
    const host = el.closest('[data-list]');
    const list = host && MH.lists.get(+host.dataset.list);
    return list ? { track: list[+host.dataset.i], list, i: +host.dataset.i } : null;
  };

  MH.store = {
    get(k, d) { try { const v = localStorage.getItem('muhae.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem('muhae.' + k, JSON.stringify(v)); } catch (_) { /* quota */ } },
  };

  // Ring buffer of recent client events (shown in diagnostics). Strict redaction: nothing that looks like a secret leaves the app.
  MH.redact = (s) => String(s == null ? '' : s)
    .replace(/\b(authorization|cookie|set-cookie)(\s*[:=]\s*)[^\n]*/gi, '$1$2[redacted]')
    .replace(/\b(x-goog-[\w-]*|sapisid\w*|__secure-[\w-]*|sid|hsid|ssid|apisid|token|access_token|refresh_token|client_secret|api[_-]?key|password)(\s*[:=]\s*)[^\s;,&"']+/gi, '$1$2[redacted]')
    .replace(/\bBearer\s+[\w.~+\/-]+=*/gi, 'Bearer [redacted]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\b(ya29\.[\w-]+|AIza[\w-]{20,}|SAPISIDHASH\s+\S+|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*)/g, '[redacted]')
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '[redacted]');
  MH.logs = [];
  MH.log = (level, ...a) => {
    MH.logs.push(new Date().toISOString().slice(11, 23) + ' ' + level + ' ' + MH.redact(a.map((x) => (x && x.message) || (typeof x === 'object' ? JSON.stringify(x) : x)).join(' ')).slice(0, 400));
    if (MH.logs.length > 200) MH.logs.splice(0, MH.logs.length - 200);
  };
  // Calm, rate-limited error surface: never an unhandled rejection in the console, at most one toast per 8s.
  let lastErrToast = 0;
  const oops = (what) => {
    MH.log('error', what);
    if (Date.now() - lastErrToast < 8000 || !MH.toast || !document.getElementById('toasts')) return;
    lastErrToast = Date.now(); MH.toast('Something went wrong. Details are in Settings > About > Copy diagnostics.', 'err');
  };
  window.addEventListener('error', (e) => { if (!/ResizeObserver loop/.test(e.message || '')) oops((e.message || 'error') + (e.filename ? ' @' + e.filename.split('/').pop() + ':' + e.lineno : '')); });
  window.addEventListener('unhandledrejection', (e) => { e.preventDefault(); const r = e.reason; if (r && (r.name === 'AbortError' || r.name === 'NotAllowedError')) return MH.log('warn', 'rejected: ' + r.name); oops('unhandled: ' + ((r && r.message) || r)); });

  // Network health: the offline banner (care.js) listens to 'net'.
  MH.net = { fails: 0, ok() { if (this.fails) { this.fails = 0; MH.emit('net'); } }, fail() { this.fails++; MH.emit('net'); }, get offline() { return !navigator.onLine || this.fails >= 2; } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // JSON fetch. HTTP errors resolve with {success:false,error} (callers read .success / .error).
  // Network failures/timeouts reject with a friendly Error {offline, timeout}; GETs retry with backoff first.
  MH.api = async (path, body, o = {}) => {
    const post = body !== undefined, tries = o.retries ?? (post ? 1 : 3), ms = o.timeout || (post ? 60000 : 30000);
    const opt = post ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {};
    let last;
    for (let n = 0; n < tries; n++) {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
      try {
        const r = await fetch(path, { ...opt, signal: ac.signal });
        const j = await r.json().catch(() => ({ error: 'HTTP ' + r.status }));
        if (!j || typeof j !== 'object') { MH.net.ok(); return { success: r.ok, error: r.ok ? undefined : 'HTTP ' + r.status }; }
        if (!r.ok && j.success === undefined) j.success = false;
        if (!post && r.status >= 502 && r.status <= 504 && n < tries - 1) { last = new Error('HTTP ' + r.status); await sleep(400 * 2 ** n); continue; }
        MH.net.ok(); return j;
      } catch (e) { last = e; if (n < tries - 1) await sleep(400 * 2 ** n); } finally { clearTimeout(t); }
    }
    const timeout = !!last && last.name === 'AbortError', off = !navigator.onLine;
    const err = new Error(off ? "You're offline. Check your connection and try again." : timeout ? 'This is taking too long. Please try again.' : "Couldn't reach MuHae. Please try again.");
    err.offline = off; err.timeout = timeout; err.path = path;
    MH.log('warn', 'api fail ' + path.split('?')[0] + ' ' + (last && last.name));
    MH.net.fail(); throw err;
  };

  const bus = new EventTarget();
  MH.on = (n, fn) => bus.addEventListener(n, (e) => fn(e.detail));
  MH.emit = (n, d) => bus.dispatchEvent(new CustomEvent(n, { detail: d }));

  let toastSeq = 0;
  // opts: { action: { label, fn }, ms } adds a button (Undo, Skip) and keeps the toast a little longer; swap: a toast this one takes the place of. Returns the toast.
  MH.toast = (msg, kind = '', opts = {}) => {
    const box = MH.$('#toasts'), t = document.createElement('div'), old = opts.swap;
    const glide = (fn) => MH.flip(box, '.toast', fn, (el) => el.dataset.k);   // the rest of the stack slides instead of jumping
    t.dataset.k = old ? old.dataset.k : ++toastSeq;
    t.className = 'toast ' + kind + (old ? ' in' : ''); t.textContent = msg; t.setAttribute('role', kind === 'err' ? 'alert' : 'status'); glide(() => (old ? old.replaceWith(t) : box.appendChild(t)));
    const hide = () => { t.classList.remove('in'); setTimeout(() => { if (t.isConnected) glide(() => t.remove()); }, 300); };
    if (opts.action) {
      const b = document.createElement('button'); b.className = 'toast-act'; b.textContent = opts.action.label;
      b.addEventListener('click', () => { hide(); opts.action.fn(); }); t.appendChild(b);
    }
    requestAnimationFrame(() => t.classList.add('in'));
    setTimeout(hide, opts.ms || (opts.action ? 6000 : 3200));
    return t;
  };

  const DEFAULTS = { miniSee: true, miniWin: {}, spatialAudio: false, spatialWidth: 45, miniStyle: 'float', miniCompact: false, miniRadius: 24, miniTime: true, miniPulse: false, miniTint: false, miniVol: 'pop', miniIdle: true, miniShuffle: true, miniRepeat: true, miniLike: true, miniLyrics: true, miniQueue: true, quality: 'high', aiSongs: 'standard', fx: true, eco: true, saver: true, vol: 0.9, lyFs: 30, lyMode: 'orig', lyPrefer: true, lyPreload: true, lyTr: false, autoplay: true, resume: true, loudNorm: true, coloredBg: true, romanDefault: false, dlLyrics: true, dlArt: false, theme: 'gray', appName: 'MuHae', appLogo: '', glassOn: true, lpRemember: true, motion: true, motionMini: false, glass: {}, lyx: {}, onboarded: false,
    perfMode: 'full', fps: 'auto', viz: false, vizStyle: 'aura', vizSens: 70, vizBars: 'auto', vizSpin: false, vizReduce: true };
  // Saved settings carry a version (_v). Migrations only add/repair; unknown keys survive so older/newer builds never lose data.
  MH.SETTINGS_V = 5;
  MH.DEFAULTS = DEFAULTS;
  MH.migrateSettings = (raw) => {
    const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
    const had = Object.keys(s).length > 0, v = +s._v || 1;
    if (v < 2 && had && s.onboarded === undefined) s.onboarded = true;      // existing installs skip the first-run welcome
    if (v < 3) { delete s.miniPulse; delete s.miniTint; delete s.miniCompact; }   // new defaults (off) also reach existing installs, once
    if (v < 4) delete s.viz;                                                // visualizer is now off by default
    if (v < 5) { delete s.perfMode; delete s.fx; delete s.glassOn; }       // full visuals + liquid glass are now the default
    for (const k of Object.keys(DEFAULTS)) {                                // wrong-typed values fall back to the default
      const d = DEFAULTS[k], x = s[k];
      if (x !== undefined && (typeof x !== typeof d || (d && typeof d === 'object' && (!x || Array.isArray(x))))) delete s[k];
    }
    s._v = MH.SETTINGS_V; return s;
  };
  MH.settings = Object.assign({}, DEFAULTS, MH.migrateSettings(MH.store.get('settings', {})));
  MH.saveSettings = () => MH.store.set('settings', MH.settings);
  if (window.MHRecovery && MHRecovery.safe) MHRecovery.applySafe(MH);   // safe mode: heavy features off in memory only
  let onBattery = false;   // Efficiency mode: lighter visuals while unplugged (no-op where the Battery API is missing)
  MH.applyFx = () => { document.documentElement.dataset.fx = MH.settings.fx && !(MH.settings.eco && !MH.settings.saver && onBattery) && !(MH.perf && MH.perf.tier() === 'lite') ? 'full' : 'lite'; };
  MH.applyFx();
  MH.onBattery = () => onBattery;
  if (navigator.getBattery) navigator.getBattery().then((b) => {
    const sync = () => { const v = !b.charging; if (v === onBattery) return; onBattery = v; MH.applyFx(); MH.emit && MH.emit('settings'); };
    sync(); b.addEventListener('chargingchange', sync);
  }).catch(() => {});
  MH.applyTheme = () => { const t = MH.settings.theme === 'black' ? 'black' : 'gray'; document.documentElement.dataset.theme = t; const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'black' ? '#000000' : '#1c1c1e'; };
  MH.applyTheme();
  // Custom app name/logo: sidebar, full-screen header, favicon, idle title.
  MH.DEFAULT_ICON = '/static/icons/icon-192.png';
  MH.brandName = () => (MH.settings.appName || '').trim() || 'MuHae';
  MH.applyBrand = () => {
    const n = MH.brandName(), logo = MH.settings.appLogo || MH.DEFAULT_ICON;
    MH.$('#brandName').textContent = n; MH.$('#brandImg').src = logo; MH.$('#favicon').href = logo;
    MH.$('#fsBrand').innerHTML = `<img src="${MH.esc(logo)}" alt=""><span>${MH.esc(n)}</span>`;
    MH.titleNow();
  };
  MH.titleNow = () => {
    const p = MH.player, n = MH.brandName();
    document.title = p && p.cur ? `${p.cur.title} - ${p.cur.artist}` : n;
  };
  MH.lite = () => document.documentElement.dataset.fx === 'lite' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Toggle squash: the knob stretches along its path, then settles. `scale` leaves the CSS slide (transform) alone. Covers every .switch.
  document.addEventListener('click', (e) => {
    const k = e.target.closest && e.target.closest('.switch:not([disabled]) > i, .switch:not([disabled])'), i = k && (k.matches('i') ? k : k.querySelector('i'));
    if (!i || MH.lite()) return;
    i.animate({ scale: ['1 1', '1.45 .7', '.88 1.1', '1.04 .97', '1 1'], offset: [0, 0.3, 0.62, 0.82, 1] }, { duration: 420, easing: 'ease-out' });
  }, true);

  MH.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
})();
