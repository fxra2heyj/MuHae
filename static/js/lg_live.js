/* lg_live.js - live liquid glass: real refraction + chromatic aberration through an SVG filter used as backdrop-filter.
   h = LGLive.attach(el, cfg); h.update({ ... }); h.destroy();
   The result is written to --lg-f, so the stylesheet decides where and when it is used (.lg in glass.css). Surfaces of the same size share one filter. */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg', KEEP = 24, MAX = 70;
  const DEF = { blur: 6, refraction: 0.4, bevel: 20, chroma: 0.2, saturation: 1.4, brightness: 1, radius: 0, lens: true };
  const supported = typeof CSS !== 'undefined' && ['backdrop-filter', '-webkit-backdrop-filter'].some((p) => { try { return CSS.supports(p, 'url(#x)'); } catch (_) { return false; } });
  const maps = new Map(), filters = new Map();
  let defs = null, seq = 0;

  // How far a ray is pushed sideways at depth t (0 = rim, 1 = where the bevel ends) by a convex edge of glass (n = 1.5), normalised to 0..1.
  const CURVE = (() => {
    const N = 256, out = new Float32Array(N + 1), h = (t) => (1 - (1 - t) ** 4) ** 0.25;
    let top = 0;
    for (let i = 0; i <= N; i++) {
      const t = Math.max(0.004, i / N), slope = (h(Math.min(1, t + 0.002)) - h(t - 0.002)) / 0.004;
      const a = Math.atan(slope), b = Math.asin(Math.sin(a) / 1.5);
      out[i] = h(t) * Math.tan(a - b); top = Math.max(top, out[i]);
    }
    return out.map((v) => v / top);
  })();
  const curve = (t) => CURVE[Math.round(Math.min(1, Math.max(0, t)) * 256)];

  // Pure: push direction and strength at a point of a w x h rounded box. Returns [x, y], each -1..1, pointing out of the glass.
  function push(px, py, w, h, r, bevel) {
    const hw = w / 2, hh = h / 2, x = px - hw, y = py - hh, qx = Math.abs(x) - (hw - r), qy = Math.abs(y) - (hh - r);
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), out = Math.hypot(ox, oy), depth = r - out - Math.min(Math.max(qx, qy), 0);
    if (depth >= bevel) return [0, 0];
    const m = depth <= 0 ? 1 : curve(depth / bevel);
    if (out > 0) return [Math.sign(x) * ox / out * m, Math.sign(y) * oy / out * m];
    return qx > qy ? [Math.sign(x) * m, 0] : [0, Math.sign(y) * m];
  }
  function lensMap(w, h, r, bevel) {
    const key = [w, h, r, bevel].join();
    if (maps.has(key)) { const m = maps.get(key); maps.delete(key); maps.set(key, m); return m; }
    const s = w * h > 60000 ? 0.5 : 1, W = Math.max(2, Math.round(w * s)), H = Math.max(2, Math.round(h * s));
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), img = g.createImageData(W, H), d = new Uint32Array(img.data.buffer), flat = 0xff808080;
    d.fill(flat);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const px = (x + 0.5) * w / W, py = (y + 0.5) * h / H;
      if (px > bevel + 1 && px < w - bevel - 1 && py > bevel + 1 && py < h - bevel - 1 && px > r && px < w - r) { x = Math.max(x, Math.floor((w - Math.max(bevel + 1, r)) * W / w) - 1); continue; }
      const p = push(px, py, w, h, r, bevel);
      d[y * W + x] = 0xff800000 | (Math.round(128 - p[1] * 127) << 8) | Math.round(128 - p[0] * 127);
    }
    g.putImageData(img, 0, 0);
    const uri = c.toDataURL('image/png'), im = new Image(); im.src = uri;
    const m = { uri, ok: false, ready: null }; m.ready = im.decode().catch(() => {}).then(() => { m.ok = true; });
    maps.set(key, m); if (maps.size > KEEP) maps.delete(maps.keys().next().value);
    return m;
  }

  const mk = (tag, at) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
  function host() {
    if (defs) return defs;
    const svg = mk('svg', { width: 0, height: 0, 'aria-hidden': 'true' }); svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    defs = svg.appendChild(mk('defs', {})); document.body.appendChild(svg); return defs;
  }
  function build(id, uri, w, h, s, chroma) {
    const f = mk('filter', { id, x: 0, y: 0, width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB' });
    const bend = (scale, result) => f.appendChild(mk('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: scale.toFixed(2), xChannelSelector: 'R', yChannelSelector: 'G', result }));
    f.appendChild(mk('feImage', { href: uri, x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' }));
    if (chroma < 0.01) { bend(s, 'd'); return f; }                       // no colour split: one pass instead of three
    [['r', 1 + chroma, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0'], ['g', 1, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0'], ['b', 1 - chroma, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0']]
      .forEach(([n, k, values]) => { bend(s * k, 'd' + n); f.appendChild(mk('feColorMatrix', { in: 'd' + n, type: 'matrix', values, result: 'c' + n })); });
    f.appendChild(mk('feBlend', { in: 'cr', in2: 'cg', mode: 'screen', result: 'rg' }));
    f.appendChild(mk('feBlend', { in: 'rg', in2: 'cb', mode: 'screen' }));
    return f;
  }
  function take(w, h, r, c) {
    const s = Math.min(c.refraction * MAX, Math.min(w, h) * 0.9), key = [w, h, r, c.bevel, s.toFixed(1), c.chroma].join();
    let f = filters.get(key);
    if (!f) {
      const map = lensMap(w, h, r, c.bevel); f = { key, id: 'lgl-' + (++seq), refs: 0, map };
      f.node = host().appendChild(build(f.id, map.uri, w, h, s, c.chroma)); filters.set(key, f);
    }
    f.refs++; return f;
  }
  function drop(f) {
    if (!f || --f.refs > 0) return;
    filters.delete(f.key); filters.set(f.key, f);                         // unused ones stay a while: a menu opened again is instant
    if (filters.size <= KEEP) return;
    for (const [k, x] of filters) if (!x.refs) { x.node.remove(); filters.delete(k); if (filters.size <= KEEP) break; }
  }

  function attach(el, opts) {
    if (!supported) return { update() {}, destroy() {}, supported: false };
    let cfg = { ...DEF, ...(opts || {}) }, cur = null, raf = 0, dead = false, last = '';
    const set = (v) => { if (v !== last) el.style.setProperty('--lg-f', last = v); };
    const plain = () => set(`blur(${cfg.blur}px) saturate(${cfg.saturation}) brightness(${cfg.brightness})`);
    const apply = () => {
      raf = 0; if (dead) return;
      const w = el.offsetWidth, h = el.offsetHeight;                     // layout size: open/close animations scale the element
      if (!cfg.lens || w < 8 || h < 8) { plain(); drop(cur); cur = null; return; }
      const r = Math.round(Math.min(cfg.radius || parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, w / 2, h / 2)), bevel = Math.max(2, Math.min(cfg.bevel, w / 2, h / 2));
      const next = take(w, h, Math.max(1, r), { ...cfg, bevel }), show = () => { if (!dead && cur === next) set(`blur(${cfg.blur}px) url(#${next.id}) saturate(${cfg.saturation}) brightness(${cfg.brightness})`); };
      drop(cur); cur = next;
      if (next.map.ok) show(); else { if (!last) plain(); next.map.ready.then(show); }   // never show a filter whose map is not decoded yet
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(apply); };
    const ro = new ResizeObserver(schedule); ro.observe(el);
    apply();
    return {
      supported: true, el,
      update(o) { cfg = { ...cfg, ...o }; schedule(); },
      destroy() { dead = true; ro.disconnect(); cancelAnimationFrame(raf); el.style.removeProperty('--lg-f'); drop(cur); cur = null; },
    };
  }
  window.LGLive = { attach, supported, DEFAULTS: DEF, push, stats: () => ({ filters: filters.size, used: [...filters.values()].filter((f) => f.refs).length, maps: maps.size }) };
})();
