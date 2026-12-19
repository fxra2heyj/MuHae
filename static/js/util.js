/* util.js - namespace, helpers, settings, toast, event bus. */
(function () {
  'use strict';
  const MH = window.MH = { lists: new Map(), acts: {} };

  MH.$ = (s, r = document) => r.querySelector(s);
  MH.$$ = (s, r = document) => [...r.querySelectorAll(s)];
  MH.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  MH.ic = (n, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  MH.setIcon = (btn, name) => { const u = btn && btn.querySelector('use'); if (u) u.setAttribute('href', '#i-' + name); };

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
    `<img class="cv ${cls}" src="${MH.esc(MH.thumb(url, size))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;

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

  const DEFAULTS = { quality: 'high', fx: true, vol: 0.9, lyFs: 30, lyMode: 'orig' };
  MH.settings = Object.assign({}, DEFAULTS, MH.store.get('settings', {}));
  MH.saveSettings = () => MH.store.set('settings', MH.settings);
  MH.applyFx = () => { document.documentElement.dataset.fx = MH.settings.fx ? 'full' : 'lite'; };
  MH.applyFx();
  MH.lite = () => !MH.settings.fx || matchMedia('(prefers-reduced-motion: reduce)').matches;

  MH.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
})();
