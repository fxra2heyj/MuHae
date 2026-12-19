(function () {
  'use strict';
  const MH = window.MH = { lists: new Map(), acts: {}, VERSION: '0.1.3-alpha' };

  MH.$ = (s, r = document) => r.querySelector(s);
  MH.$$ = (s, r = document) => [...r.querySelectorAll(s)];
  MH.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  MH.ic = (n, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  // Motion helpers (WAAPI; durations/eases mirror the CSS tokens). All are plain fades under data-fx=lite / reduced motion.
  const EMPH = 'cubic-bezier(.22,1,.36,1)', SPRING = 'cubic-bezier(.34,1.4,.64,1)';
  const lite = () => !MH.settings.fx || matchMedia('(prefers-reduced-motion: reduce)').matches;
  MH.pop = (el) => { if (el && !lite()) el.animate([{ transform: 'scale(.7)' }, { transform: 'scale(1.18)', offset: .5 }, { transform: 'none' }], { duration: 420, easing: SPRING }); };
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
  });
  // Ask the CDN for a smaller image when the URL carries a size token.
  MH.thumb = (url, size) => (url || '')
    .replace(/=w\d+-h\d+/, `=w${size}-h${size}`).replace(/=s\d+/, `=s${size}`);
  MH.img = (url, size, cls = '') =>
    `<img class="cv ${cls}" src="${MH.esc(MH.thumb(url, size))}" alt="" loading="lazy" decoding="async" crossorigin="anonymous" referrerpolicy="no-referrer">`;

  // Registry so rendered rows can find their track + list via data-list / data-i.
  let seq = 0;
  MH.regList = (tracks) => { const id = ++seq; MH.lists.set(id, tracks); return id; };
  MH.rowTrack = (el) => {
    const host = el.closest('[data-list]');
    const list = host && MH.lists.get(+host.dataset.list);
    return list ? { track: list[+host.dataset.i], list, i: +host.dataset.i } : null;
  };

  MH.store = {
    get(k, d) { try { const v = localStorage.getItem('muhae.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem('muhae.' + k, JSON.stringify(v)); } catch (_) { /* quota */ } },
  };

  // JSON fetch that never throws on HTTP errors (callers read .success / .error).
  MH.api = async (path, body) => {
    const opt = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    const r = await fetch(path, opt);
    const j = await r.json().catch(() => ({ error: 'HTTP ' + r.status }));
    if (!r.ok && j.success === undefined) j.success = false;
    return j;
  };

  const bus = new EventTarget();
  MH.on = (n, fn) => bus.addEventListener(n, (e) => fn(e.detail));
  MH.emit = (n, d) => bus.dispatchEvent(new CustomEvent(n, { detail: d }));

  MH.toast = (msg, kind = '') => {
    const box = MH.$('#toasts'), t = document.createElement('div');
    t.className = 'toast ' + kind; t.textContent = msg; box.appendChild(t);
    requestAnimationFrame(() => t.classList.add('in'));
    setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 300); }, 3200);
  };

  const DEFAULTS = { quality: 'high', fx: true, vol: 0.9, lyFs: 30, lyMode: 'orig', lyPrefer: true, lyPreload: true, lyTr: false, autoplay: true, coloredBg: true, romanDefault: false, dlLyrics: true, dlArt: false, theme: 'gray', appName: 'MuHae', appLogo: '', glassOn: true, motion: true, motionMini: false, glass: {} };
  MH.settings = Object.assign({}, DEFAULTS, MH.store.get('settings', {}));
  MH.saveSettings = () => MH.store.set('settings', MH.settings);
  MH.applyFx = () => { document.documentElement.dataset.fx = MH.settings.fx ? 'full' : 'lite'; };
  MH.applyFx();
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
    document.title = p && p.cur && p.playing ? `${p.cur.title} \u2022 ${p.cur.artist} \u2014 ${n}` : n;
  };
  MH.lite = () => !MH.settings.fx || matchMedia('(prefers-reduced-motion: reduce)').matches;

  MH.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
})();
