(function () {
  'use strict';
  // Audio visualizer around the full-screen cover. One canvas behind #fsCover; fed by an analyser tapped on the master bus
  // (audiofx.js, post-EQ, so crossfade decks are covered). Runs on the shared MH.frame loop, and only while it is visible AND audible.
  const MH = window.MH, S = MH.settings, P = MH.player, fs = MH.$('#fs'), wrap = MH.$('#fsCoverWrap');
  // Two canvases: soft gradient fills on a small one (the upscale is itself smooth and 10x cheaper to paint), crisp outlines on a full-size one.
  const cv = document.createElement('div'); cv.className = 'fs-viz'; cv.setAttribute('aria-hidden', 'true');
  const cf = document.createElement('canvas'), cs = document.createElement('canvas'); cv.append(cf, cs);
  wrap.insertBefore(cv, wrap.firstChild);
  const gf = cf.getContext('2d'), g = cs.getContext('2d'), FS = 0.32;
  const PAD = 0.19, MAXN = 96, MAXM = 52, TAU = Math.PI * 2, SQ_N = 10;   // PAD: canvas overhang per side, as a fraction of the cover width
  // Layers: off = distance from the cover edge, amp = how far lobes can bulge (both in cover half-widths), ka/kr = attack / release speed
  // (outer layers lag more so the layers separate and breathe), sh = lobe offset so layers do not move in lockstep, sw/al = stroke width / alpha.
  const CFG = {
    aura: { wob: 0.055, L: [{ off: 0.14, amp: 0.26, ka: 7, kr: 2.0, sw: 2.4, al: 0.6, sh: 0 }, { off: 0.09, amp: 0.15, ka: 11, kr: 3.2, sw: 1.5, al: 0.42, sh: 0.2 }, { off: 0.045, amp: 0.09, ka: 18, kr: 5, sw: 1.2, al: 0.32, sh: 0.4 }] },
    wave: { wob: 0, L: [{ off: 0.08, amp: 0.22, ka: 16, kr: 5, sw: 2, al: 0.7, sh: 0 }] },
    pulse: { wob: 0, uni: true, L: [{ off: 0.14, amp: 0.16, ka: 8, kr: 2.5, sw: 0, al: 0, sh: 0 }, { off: 0.07, amp: 0.1, ka: 14, kr: 4, sw: 0, al: 0, sh: 0 }] },
    bars: { wob: 0, L: [{ off: 0.07, amp: 0.24, ka: 18, kr: 5, sw: 0, al: 0.85, sh: 0 }] },
  };
  // Shared services (MH.perf tiers, MH.frame scheduler) are used when present; otherwise a local tier guess and rAF loop keep this working on its own.
  const tier = () => { const p = MH.perf && MH.perf.tier; return typeof p === 'function' ? p.call(MH.perf) : typeof p === 'string' ? p : document.documentElement.dataset.fx === 'lite' ? 'lite' : 'full'; };
  const localFrame = (cb, o) => {
    let raf = 0, last = 0; const iv = o && o.maxFps ? 1000 / o.maxFps : 0;
    const f = (t) => { raf = requestAnimationFrame(f); if (t - last < iv - 1) return; const d = last ? t - last : 16; last = t; cb(d, t); };
    return { start() { if (!raf) { last = 0; raf = requestAnimationFrame(f); } }, stop() { cancelAnimationFrame(raf); raf = 0; }, off() { this.stop(); } };
  };
  const register = (cb, o) => (MH.frame && MH.frame.on ? MH.frame.on('viz', cb, o) : localFrame(cb, o));
  const style = () => (CFG[S.vizStyle] ? S.vizStyle : 'aura');
  const enabled = () => S.viz !== false && !(tier() === 'lite' && S.vizReduce !== false);
  const barsN = () => { const n = [24, 48, 72].includes(+S.vizBars) ? +S.vizBars : (tier() === 'full' ? 72 : 48); return tier() === 'full' ? n : Math.min(n, 48); };
  const countN = () => { const s = style(); return s === 'aura' ? (tier() === 'full' ? 28 : tier() === 'balanced' ? 22 : 16) : s === 'bars' ? barsN() : s === 'wave' ? barsN() >> 1 : 16; };

  const X = new Float32Array(MAXN), Y = new Float32Array(MAXN), DX = new Float32Array(MAXN), DY = new Float32Array(MAXN), RB = new Float32Array(MAXN), TH = new Float32Array(MAXN);
  const bytes0 = { b: null };
  const tgt = new Float32Array(MAXM), cur = [new Float32Array(MAXM), new Float32Array(MAXM), new Float32Array(MAXM)];
  const bLo = new Float32Array(MAXM), bHi = new Float32Array(MAXM), wt = new Float32Array(MAXM), ex = new Float32Array(6);
  let an = null, N = 0, M = 0, sig = '', css = 0, h = 0, dpr = 1, t = 0, rot = 0, lastRead = 0, settled = false, grad = null, rest = false;
  let pal = '', stroke = [], glow = [], barCol = '', fillIn = '', fillMid = '', fillOut = '';

  // ---- colours: cover palette, lifted so the outline stays readable on a dark background ----
  const rgbOf = (s, d) => { const a = (s || d).split(',').map((x) => +x || 0); return a.length === 3 ? a : d.split(',').map(Number); };
  const lift = (c) => { const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], k = l < 130 ? (130 - l) / (255 - l) : 0; return c.map((v) => Math.round(v + (255 - v) * k)); };
  function colors() {
    const p = MH.palette, key = p ? p.rgb + '|' + p.deep + '|' + p.accent : '';
    if (key === pal && stroke.length) return; pal = key;
    const acc = lift(rgbOf(p && (p.accent || p.rgb), '214,214,220')), rgb = lift(rgbOf(p && p.rgb, '170,170,180')), deep = rgbOf(p && p.deep, '16,16,18');
    const L = CFG[style()].L;
    stroke = L.map((l) => `rgba(${acc},${l.al})`); glow = L.map((l) => `rgba(${acc},${l.al * 0.16})`);
    barCol = `rgba(${acc},.85)`;
    fillIn = `rgba(${deep.map((v) => Math.round(v * 0.55))},.62)`; fillMid = `rgba(${rgb},.34)`; fillOut = `rgba(${rgb},0)`; grad = null;
  }

  // ---- geometry: the rounded-square outline of the cover, sampled once per size/count ----
  function geom() {
    for (let i = 0; i < N; i++) {
      const th = (i + (style() === 'bars' ? 0.5 : 0)) * TAU / N, dx = Math.sin(th), dy = -Math.cos(th), ax = Math.abs(dx), ay = Math.abs(dy);
      TH[i] = th; DX[i] = dx; DY[i] = dy;
      RB[i] = h / Math.pow(Math.pow(ax, SQ_N) + Math.pow(ay, SQ_N), 1 / SQ_N);   // superellipse hugging the square cover (corners included)
    }
  }
  function size() {
    const w = wrap.clientWidth; if (!w) return false;
    h = w / 2; css = Math.round(w * (1 + 2 * PAD)); dpr = Math.min(window.devicePixelRatio || 1, tier() === 'full' ? 1.5 : 1);
    const px = Math.round(css * dpr); if (cs.width !== px) { cs.width = px; cs.height = px; }
    const pf = Math.round(css * FS); if (cf.width !== pf) { cf.width = pf; cf.height = pf; }
    grad = null; geom(); return true;
  }
  function bands() {
    const sr = an ? an.context.sampleRate : 48000, nb = an ? an.frequencyBinCount : 256, bw = sr / 2 / nb, f0 = 40, f1 = Math.min(15000, sr * 0.45);
    M = style() === 'aura' ? 14 : (N >> 1) + 1;
    for (let b = 0; b < M; b++) {
      bLo[b] = f0 * Math.pow(f1 / f0, b / M) / bw; bHi[b] = f0 * Math.pow(f1 / f0, (b + 1) / M) / bw;
      wt[b] = 0.85 + 0.75 * b / Math.max(1, M - 1);      // highs carry less energy: lift them a little so the whole ring moves
    }
  }
  function layout() {
    const s = style() + '|' + countN() + '|' + tier();
    if (s === sig && css) return;
    sig = s; N = countN(); colors(); if (size()) bands();
  }

  // ---- audio ----
  function read() {
    const by = bytes0.b, len = by.length, k = Math.max(0.2, (+S.vizSens || 70) / 70);
    an.getByteFrequencyData(by);
    for (let b = 0; b < M; b++) {
      const lo = bLo[b], hi = bHi[b]; let v;
      if (hi - lo < 1.5) { const c = (lo + hi) / 2, i = c | 0, f = c - i; v = by[i] * (1 - f) + by[Math.min(i + 1, len - 1)] * f; }
      else { let sum = 0, mx = 0, n = 0; for (let i = Math.floor(lo); i < Math.min(len, Math.ceil(hi)); i++) { sum += by[i]; if (by[i] > mx) mx = by[i]; n++; } v = n ? sum / n * 0.6 + mx * 0.4 : 0; }
      v = (v / 255 - 0.12) * 1.25 * wt[b] * k; tgt[b] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  }
  const fold = (x) => { x -= 2 * Math.floor(x / 2); return x > 1 ? 2 - x : x; };

  // ---- drawing ----
  function curve(g, n) {   // closed Catmull-Rom through X/Y as cubic beziers
    g.beginPath(); g.moveTo(X[0], Y[0]);
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, c = (i + 1) % n, d = (i + 2) % n;
      g.bezierCurveTo(X[i] + (X[c] - X[a]) / 6, Y[i] + (Y[c] - Y[a]) / 6, X[c] - (X[d] - X[i]) / 6, Y[c] - (Y[d] - Y[i]) / 6, X[c], Y[c]);
    }
    g.closePath();
  }
  function draw() {
    const s = style(), cfg = CFG[s], c = css / 2, full = tier() === 'full', lite = tier() === 'lite';
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, css, css);
    if (!lite) { gf.setTransform(FS, 0, 0, FS, 0, 0); gf.clearRect(0, 0, css, css); }
    if (s === 'bars') {
      const v = cur[0], lw = Math.max(2, Math.min(7, TAU * h * 1.15 / N * 0.46));
      g.lineWidth = lw; g.lineCap = 'round'; g.strokeStyle = barCol; g.beginPath();
      for (let i = 0; i < N; i++) {
        let a = (TH[i] + rot) % TAU; if (a > Math.PI) a = TAU - a;
        const pos = (a / Math.PI) * (M - 1), i0 = pos | 0, fr = pos - i0;
        const e = v[i0] * (1 - fr) + v[Math.min(M - 1, i0 + 1)] * fr, r0 = RB[i] * (1 + cfg.L[0].off), r1 = Math.min(r0 + h * (0.03 + cfg.L[0].amp * e), h * 1.37 / Math.max(Math.abs(DX[i]), Math.abs(DY[i])) - lw);
        g.moveTo(c + DX[i] * r0, c + DY[i] * r0); g.lineTo(c + DX[i] * r1, c + DY[i] * r1);
      }
      g.stroke(); return;
    }
    if (!grad && !lite) {
      grad = gf.createRadialGradient(c, c, h * 0.9, c, c, h * 1.38);
      grad.addColorStop(0, fillIn); grad.addColorStop(0.4, fillMid); grad.addColorStop(1, fillOut);
    }
    const nl = lite ? 1 : cfg.L.length;
    for (let l = 0; l < nl; l++) {
      const L = cfg.L[l], v = cur[l], sh = L.sh, ph = l * 1.9;
      const bass = cfg.uni ? (v[0] + v[1] + v[2]) / 3 : 0;
      for (let i = 0; i < N; i++) {
        let e = bass;
        if (!cfg.uni) {
          let a = (TH[i] + rot) % TAU; if (a > Math.PI) a = TAU - a;
          const pos = fold(a / Math.PI + sh) * (M - 1), i0 = pos | 0, fr = pos - i0;
          e = v[i0] * (1 - fr) + v[Math.min(M - 1, i0 + 1)] * fr;
        }
        const th = TH[i], w = cfg.wob ? 0.5 * Math.sin(2 * th + t * 0.31 + ph) + 0.3 * Math.sin(3 * th - t * 0.23 + ph * 1.7) + 0.2 * Math.sin(5 * th + t * 0.47 - ph) : 0;
        const dn = DY[i] > 0 ? 1 - 0.28 * DY[i] : 1, ax = Math.abs(DX[i]), ay = Math.abs(DY[i]);
        let r = RB[i] * (1 + L.off) + h * (L.amp * e * dn + cfg.wob * w * (1 + l * 0.35));
        const lim = h * 1.37 / (ax > ay ? ax : ay); if (r > lim) r = lim;
        X[i] = c + DX[i] * r; Y[i] = c + DY[i] * r;
      }
      if (!lite) { curve(gf, N); gf.fillStyle = grad; gf.globalAlpha = 1 - l * 0.12; gf.fill(); gf.globalAlpha = 1; }
      if (L.sw) {
        curve(g, N);
        if (full && l === 0) { g.lineWidth = L.sw + 7; g.strokeStyle = glow[0]; g.stroke(); }
        g.lineWidth = L.sw; g.strokeStyle = stroke[l]; g.lineJoin = 'round'; g.stroke();
      }
    }
  }

  // ---- loop ----
  let h$ = null;   // handle on the shared frame loop; exists only while the visualizer runs
  const loop = { get on() { return !!h$; } };
  function frame(now, dt) {
    t += dt; if (S.vizSpin) rot = (rot + dt * 0.14) % TAU;
    const playing = P.playing && !document.hidden;
    if (playing) { if (now - lastRead >= 16) { read(); lastRead = now; } } else tgt.fill(0, 0, M);
    const L = CFG[style()].L; let peak = 0;
    for (let l = 0; l < L.length; l++) { ex[l * 2] = 1 - Math.exp(-L[l].ka * dt); ex[l * 2 + 1] = 1 - Math.exp(-L[l].kr * (playing ? 1 : 2.5) * dt); }
    for (let l = 0; l < L.length; l++) {
      const c = cur[l], ea = ex[l * 2], er = ex[l * 2 + 1];
      for (let b = 0; b < M; b++) { const d = tgt[b] - c[b]; c[b] += d * (d > 0 ? ea : er); if (c[b] > peak) peak = c[b]; }
    }
    draw();
    if (!playing && peak < 0.012) { stop(); settled = true; }   // decayed to idle: the loop (and the analyser tap) stop completely
  }
  function start() {
    if (loop.on) return;
    an = MH.fx && MH.fx.tap(true);
    if (!an) { cv.classList.remove('on'); return; }
    if (!bytes0.b || bytes0.b.length !== an.frequencyBinCount) bytes0.b = new Uint8Array(an.frequencyBinCount);
    bands(); settled = false; rest = false;
    h$ = register((ms, now) => frame(now, Math.min(0.1, ms / 1000)), tier() === 'full' ? {} : { maxFps: 30 }); h$.start();
  }
  function stop() { if (h$) { h$.stop(); h$.off && h$.off(); h$ = null; } if (MH.fx && MH.fx.tap) MH.fx.tap(false); }
  function drawRest() { if (!css) return; rest = true; tgt.fill(0, 0, M); for (let l = 0; l < 3; l++) cur[l].fill(0); draw(); }

  const visible = () => enabled() && !fs.hidden && !document.hidden && MH.isFS && MH.isFS() && wrap.offsetWidth > 0 && !document.body.classList.contains('fs-morph');
  function sync() {
    fs.classList.toggle('viz-on', enabled());
    if (!visible()) { stop(); cv.classList.remove('on'); return; }
    layout(); colors();
    cv.classList.add('on');
    if (P.playing) start();
    else if (!loop.on) { if (!settled) start(); else if (!rest) { drawRest(); } }
  }
  const resync = () => { sig = ''; rest = false; if (loop.on) stop(); sync(); if (!loop.on && css) drawRest(); };
  MH.on('state', sync); MH.on('track', sync); MH.on('palette', () => { pal = ''; colors(); if (!loop.on && css) drawRest(); });
  MH.on('settings', resync); if (MH.perf && MH.perf.on) MH.perf.on('change', resync); MH.on('perf', resync);
  document.addEventListener('visibilitychange', sync);
  new MutationObserver(sync).observe(fs, { attributes: true, attributeFilter: ['hidden', 'data-side'] });
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  if (window.ResizeObserver) { let q = 0; new ResizeObserver(() => { if (q) return; q = requestAnimationFrame(() => { q = 0; sig = ''; sync(); if (!loop.on && css) drawRest(); }); }).observe(wrap); }
  sync();

  MH.viz = { wants: enabled, debug: () => ({ on: loop.on, css, dpr, px: cs.width, N, M, tgt: Array.from(tgt.slice(0, M)).map((v) => +v.toFixed(2)), cur0: Array.from(cur[0].slice(0, M)).map((v) => +v.toFixed(2)), style: style(), settled }) };
})();
