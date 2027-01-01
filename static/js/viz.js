(function () {
  'use strict';
  // Audio visualizer. One renderer (Viz) is used twice: around the full-screen cover and in the live preview on the settings page.
  // Audio comes from an analyser on the master bus (audiofx.js); the preview falls back to a synthetic spectrum when nothing plays.
  // All options come from MH.VIZ (viz_spec.js). Runs on the shared MH.frame loop, only while visible, and stops completely once it has decayed to idle.
  const MH = window.MH, S = MH.settings, P = MH.player, V = MH.VIZ, fs = MH.$('#fs'), wrap = MH.$('#fsCoverWrap'), fsBg = MH.$('#fsBg');
  const TAU = Math.PI * 2, NB = 48, MAXN = 96, LN = MAXN * 2 + 4, PAD = 0.3, HALF = Math.PI;
  const cl = (v, a, b) => (v < a ? a : v > b ? b : v);
  const fold = (x) => { x -= 2 * Math.floor(x / 2); return x > 1 ? 2 - x : x; };
  const wrapA = (a) => { a %= TAU; return a < 0 ? a + TAU : a; };

  const tier = () => { const p = MH.perf && MH.perf.tier; return typeof p === 'function' ? p.call(MH.perf) : typeof p === 'string' ? p : document.documentElement.dataset.fx === 'lite' ? 'lite' : 'full'; };
  const localFrame = (cb, o) => {
    let raf = 0, last = 0; const iv = o && o.maxFps ? 1000 / o.maxFps : 0;
    const f = (t) => { raf = requestAnimationFrame(f); if (t - last < iv - 1) return; const d = last ? t - last : 16; last = t; cb(d, t); };
    return { start() { if (!raf) { last = 0; raf = requestAnimationFrame(f); } }, stop() { cancelAnimationFrame(raf); raf = 0; }, off() { this.stop(); } };
  };
  const register = (n, cb, o) => (MH.frame && MH.frame.on ? MH.frame.on(n, cb, o) : localFrame(cb, o));
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const enabled = () => S.viz !== false && !reducedMotion() && !document.documentElement.dataset.safe && !(tier() === 'lite' && S.vizReduce !== false);

  // ---- settings, read once per change ----
  // off = distance from the cover edge, amp = how far it can bulge (both in cover half-widths), ka/kr = attack/release speed, sw/al = stroke width / alpha.
  const LP = {
    aura: { off: 0.14, amp: 0.26, ka: 7, kr: 2, sw: 2.4, al: 0.6, wob: 0.055 }, wave: { off: 0.08, amp: 0.22, ka: 16, kr: 5, sw: 2, al: 0.7 },
    pulse: { off: 0.14, amp: 0.16, ka: 8, kr: 2.5, sw: 1.6, al: 0.4, uni: 1 }, flame: { off: 0.05, amp: 0.55, ka: 14, kr: 3.5, sw: 1.6, al: 0.8 },
    bars: { off: 0.07, amp: 0.24, ka: 18, kr: 5, trail: 1 }, halo: { off: 0.06, amp: 0.42, ka: 18, kr: 5.5, trail: 1 }, mirror: { off: 0.07, amp: 0.3, ka: 18, kr: 5, trail: 1 },
    ripple: { off: 0.05, amp: 0.2, ka: 14, kr: 4, sw: 2, al: 0.9 }, orbit: { off: 0.12, amp: 0.35, ka: 12, kr: 4 },
  };
  const DEFN = { aura: [28, 22, 16], bars: [72, 48, 48], wave: [36, 24, 24], pulse: [16, 16, 16], halo: [72, 48, 36], ripple: [56, 40, 32], orbit: [48, 32, 20], flame: [20, 14, 10], mirror: [48, 32, 24] };
  const SC = { aura: 0.4, bars: 1, wave: 0.5, pulse: 0.3, halo: 1, ripple: 0.6, orbit: 1, flame: 0.3, mirror: 1 };
  const W = new Float32Array(NB), CF = { colA: [255, 77, 141], colB: [77, 195, 255] };
  const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
  function readCfg() {
    const n = V.get, t = tier(), lite = t === 'lite', full = t === 'full', s = n('vizStyle'), ti = full ? 0 : t === 'balanced' ? 1 : 2, d = DEFN[s];
    CF.style = s; CF.A = n('vizImpact') / 100; CF.sensK = Math.max(0.2, n('vizSens') / 70); CF.floor = n('vizFloor') / 100;
    CF.kaM = 0.25 + n('vizAttack') / 50 * 0.75; CF.krM = 0.25 + n('vizRelease') / 50 * 0.75; CF.punch = n('vizPunch') / 100;
    CF.offK = n('vizSize') / 50; CF.thick = 0.3 + n('vizThick') / 100 * 1.4; CF.layers = lite ? 1 : n('vizLayers');
    CF.spin = n('vizSpinSpeed') / 100; CF.sym = n('vizSym'); CF.nexp = 2 + 14 * n('vizRound') / 100; CF.gap = n('vizGap') / 100;
    CF.color = n('vizColor'); CF.colA = hex(n('vizColA')); CF.colB = hex(n('vizColB')); CF.op = n('vizOpacity') / 100; CF.sat = n('vizSat') / 100;
    CF.glow = lite ? 0 : n('vizGlow') / 100; CF.soft = full ? n('vizSoft') / 100 : 0; CF.blend = n('vizBlend'); CF.fill = n('vizFill');
    CF.idle = n('vizIdle'); CF.cover = n('vizCoverReact') / 100; CF.bg = n('vizBgReact') / 100; CF.res = n('vizRes'); CF.reduce = S.vizReduce !== false;
    const b = S.vizBars; let c = b === 'auto' ? d[ti] : Math.round(+b * SC[s]);
    if (b !== 'auto' && ti) c = Math.min(c, d[1] * 2);
    c = cl(c, 8, MAXN); c = s === 'mirror' ? (c >> 2) << 2 : c + (c & 1); CF.N = Math.max(8, c);
    for (let j = 0; j < NB; j++) { const x = j / (NB - 1); W[j] = Math.max(0, (0.85 + 0.75 * x) * (1 + (n('vizBass') / 100 - 1) * (1 - x) * (1 - x) + (n('vizTreble') / 100 - 1) * x * x)); }
  }
  const fpsOpt = () => { let m = S.vizFps === 'auto' ? 0 : +S.vizFps || 0; const t = tier(); if (t === 'lite' || (CF.reduce && t === 'balanced')) m = m ? Math.min(m, 30) : 30; return m ? { maxFps: m } : {}; };

  // ---- audio: tap reference counting, shared spectrum (log-spaced bands), kick detection ----
  let an = null, tapped = false, bytes = null, bKey = '';
  const owners = new Set();
  function tapReq(who, on) {
    on ? owners.add(who) : owners.delete(who);
    const want = owners.size > 0;
    if (want !== tapped || (want && !an)) { tapped = want; if (want) { an = MH.fx && MH.fx.tap(true) || null; } else { if (MH.fx && MH.fx.tap) MH.fx.tap(false); } }
    return an;
  }
  const bLo = new Float32Array(NB), bHi = new Float32Array(NB);
  const F = { B: new Float32Array(NB), bass: 0, kick: 0, en: 0, avg: 0, kickAt: 0, hit: false, stamp: -1 };
  const wave = new Float32Array(1024), K = { peak: 0, avg: 0, prev: 0, at: 0 };
  // level is relative to the recent peak, so quiet and loud masters (and volume) react alike
  // RMS of the waveform's slope: favours the kick's pitch sweep over a sustained sub, so ducked (sidechained) bass still hits
  function kickLevel(x, sr) {
    let sq = 0; for (let i = 1; i < x.length; i++) { const d = x[i] - x[i - 1]; sq += d * d; }
    return Math.sqrt(sq / (x.length - 1)) * sr / (2 * Math.PI * 80);   // 1:1 with plain RMS at 80 Hz
  }
  function kickStep(s, rms, dt, now) {
    s.peak = Math.max(rms, s.peak * Math.exp(-dt * 0.6), 0.04);
    const lvl = rms / s.peak, hit = lvl > 0.55 && lvl - s.prev > 0.12 && lvl > s.avg * 1.2 && now - s.at > 140;
    s.avg += (lvl - s.avg) * (1 - Math.exp(-dt * 3)); s.prev = lvl; if (hit) s.at = now;
    return { lvl, hit };
  }
  function bandsFor() {
    const sr = an.context.sampleRate, nb = an.frequencyBinCount, key = sr + '|' + nb; if (key === bKey) return; bKey = key;
    if (!bytes || bytes.length !== nb) bytes = new Uint8Array(nb);
    const bw = sr / 2 / nb, f0 = 40, f1 = Math.min(15000, sr * 0.45);
    for (let b = 0; b < NB; b++) { bLo[b] = f0 * Math.pow(f1 / f0, b / NB) / bw; bHi[b] = f0 * Math.pow(f1 / f0, (b + 1) / NB) / bw; }
  }
  function feed(now, dt, mode) {   // mode: 0 silent, 1 analyser, 2 synthetic (preview)
    if (F.stamp === now) return; F.stamp = now; F.hit = false;
    const B = F.B, k = CF.sensK, fl = CF.floor;
    if (mode === 1) {
      bandsFor(); const by = bytes, len = by.length; an.getByteFrequencyData(by);
      for (let b = 0; b < NB; b++) {
        const lo = bLo[b], hi = bHi[b]; let v;
        if (hi - lo < 1.5) { const c = (lo + hi) / 2, i = c | 0, f = c - i; v = by[i] * (1 - f) + by[Math.min(i + 1, len - 1)] * f; }
        else { let sum = 0, mx = 0, c = 0; for (let i = Math.floor(lo); i < Math.min(len, Math.ceil(hi)); i++) { sum += by[i]; if (by[i] > mx) mx = by[i]; c++; } v = c ? sum / c * 0.6 + mx * 0.4 : 0; }
        B[b] = cl((v / 255 - fl) * 1.25 * W[b] * k, 0, 1);
      }
    } else if (mode === 2) {
      const tt = now / 1000, ke = Math.exp(-((tt * 1.9) % 1) * 6);
      for (let b = 0; b < NB; b++) {
        const x = b / NB, v = 0.34 * Math.pow(1 - x, 0.6) * (0.6 + 0.4 * Math.sin(tt * 2.3 + b * 0.45)) + 0.24 * Math.abs(Math.sin(tt * 3.7 + b * 0.9 + Math.sin(tt * 0.7) * 2)) * (0.5 + x * 0.5) + ke * 0.62 * Math.max(0, 1 - x * 3.2);
        B[b] = cl((v * 0.9 + 0.1 + 0.06 * Math.abs(Math.sin(tt * 5 + b * 1.7)) - fl) * 1.25 * W[b] * k, 0, 1);
      }
    } else B.fill(0);
    let bs = 0, en = 0; for (let b = 0; b < 8; b++) bs += B[b]; for (let b = 0; b < NB; b++) en += B[b];
    F.bass = bs / 8; F.en = en / NB;
    if (mode === 1 && an.bass) {
      an.bass.getFloatTimeDomainData(wave);
      const r = kickStep(K, kickLevel(wave, an.context.sampleRate), dt, now);
      F.bass = r.lvl * r.lvl;   // squared: more contrast between the hit and the gap
      for (let b = 0; b < 8; b++) B[b] = cl(B[b] * (0.45 + 0.8 * F.bass), 0, 1);
      if (r.hit) { F.kick = 0.6 + 0.4 * r.lvl; F.hit = true; }
    } else if (mode) {
      F.avg += (F.bass - F.avg) * (1 - Math.exp(-dt * 1.4));
      if (F.bass > F.avg * 1.2 + 0.05 && F.bass > 0.22 && now - F.kickAt > 160) { F.kickAt = now; F.kick = Math.max(F.kick, Math.min(1, 0.55 + F.bass * 0.6)); F.hit = true; }
    }
    F.kick *= Math.exp(-dt * 7);
  }

  // ---- colours ----
  const rgbOf = (s, d) => { const a = (s || d).split(',').map((x) => +x || 0); return a.length === 3 ? a : d.split(',').map(Number); };
  const lift = (c) => { const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], k = l < 130 ? (130 - l) / (255 - l) : 0; return c.map((v) => Math.round(v + (255 - v) * k)); };
  function hsl2(h, s, l) { const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return [f(0), f(8), f(4)]; }
  function boost(c, k) {
    if (Math.abs(k - 1) < 0.01) return c;
    const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; if (!d) return c;
    const s = d / (1 - Math.abs(2 * l - 1)); let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360;
    return hsl2(h, cl(s * k, 0, 1), l);
  }
  const SAMPLE = { rgb: '236,72,153', deep: '48,12,64', accent: '255,120,190' };
  const accentRgb = () => { const v = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(); return /^#[0-9a-f]{6}$/i.test(v) ? hex(v) : (v.match(/\d+/g) || []).slice(0, 3).map(Number).length === 3 ? v.match(/\d+/g).slice(0, 3).map(Number) : [250, 88, 106]; };

  // ---- one renderer ----
  function Viz(host, wrapEl, palFn) {
    const cf = document.createElement('canvas'), cs = document.createElement('canvas'); host.append(cf, cs);
    const gf = cf.getContext('2d'), g = cs.getContext('2d');
    const X = new Float32Array(LN), Y = new Float32Array(LN), BX = new Float32Array(LN), BY = new Float32Array(LN), DX = new Float32Array(LN), DY = new Float32Array(LN), RB = new Float32Array(LN), TH = new Float32Array(LN), JT = new Float32Array(LN);
    const tgt = new Float32Array(NB), cur = [0, 1, 2, 3, 4].map(() => new Float32Array(NB)), mlo = new Int16Array(NB), mhi = new Int16Array(NB), TX = new Float32Array(LN), TY = new Float32Array(LN);
    const rAge = new Float32Array(8), rStr = new Float32Array(8), pT = new Float32Array(MAXN), pS = new Float32Array(MAXN), pZ = new Float32Array(MAXN);
    let N = 0, M = 0, cnt = 0, sig = '', css = 0, h = 0, dpr = 1, fsK = 0.32, t = 0, rot = 0, grad = null, ck = '', stk = '#fff', fillIn = '', fillMid = '', fillOut = '', spawnAt = 0, ripples = 0;
    let doFill = true, doLine = true, lite = false, full = true, glowA = 0, lw = 2, hue = 0;

    function colors(force) {
      const pal = palFn(), rb = CF.color === 'rainbow'; if (rb) hue = Math.floor(t * 30 / 10) * 10 % 360;
      const key = CF.color + '|' + CF.colA + '|' + CF.colB + '|' + CF.sat + '|' + (pal ? pal.rgb + pal.deep + pal.accent : '') + '|' + (rb ? hue : '') + (CF.color === 'accent' ? document.documentElement.dataset.theme : '');
      if (key === ck && !force) return; ck = key; grad = null;
      let acc, rgb, deep;
      if (CF.color === 'cover') { acc = lift(rgbOf(pal && (pal.accent || pal.rgb), '214,214,220')); rgb = lift(rgbOf(pal && pal.rgb, '170,170,180')); deep = rgbOf(pal && pal.deep, '16,16,18'); }
      else if (CF.color === 'accent') { acc = rgb = accentRgb(); deep = acc.map((v) => v * 0.2); }
      else if (rb) { acc = rgb = hsl2(hue, 0.9, 0.62); deep = hsl2(hue, 0.6, 0.12); }
      else if (CF.color === 'white') { acc = rgb = [255, 255, 255]; deep = [40, 40, 46]; }
      else { acc = rgb = CF.colA; deep = CF.colA.map((v) => v * 0.2); }
      acc = boost(acc, CF.sat); rgb = boost(rgb, CF.sat);
      fillIn = `rgba(${deep.map((v) => Math.round(v * 0.55))},.62)`; fillMid = `rgba(${rgb},.34)`; fillOut = `rgba(${rgb},0)`;
      stk = `rgb(${acc})`;
    }
    function conic() {   // gradient / rainbow stroke style; rainbow turns with time (one small object per frame, only in that mode)
      if (CF.color !== 'gradient' && CF.color !== 'rainbow') return;
      const c = css / 2, q = g.createConicGradient(CF.color === 'rainbow' ? t * 0.5 : -HALF / 2, c, c);
      if (CF.color === 'gradient') { const A = boost(CF.colA, CF.sat), B = boost(CF.colB, CF.sat); q.addColorStop(0, `rgb(${A})`); q.addColorStop(0.5, `rgb(${B})`); q.addColorStop(1, `rgb(${A})`); }
      else for (let i = 0; i <= 6; i++) q.addColorStop(i / 6, `rgb(${boost(hsl2(i * 60, 0.9, 0.62), CF.sat)})`);
      stk = q;
    }

    function geom() {
      cnt = CF.style === 'flame' ? N * 2 : N; const off = CF.style === 'bars' || CF.style === 'halo' ? 0.5 : 0, ne = CF.nexp;
      for (let i = 0; i < cnt; i++) {
        const th = (i + off) * TAU / cnt, dx = Math.sin(th), dy = -Math.cos(th), ax = Math.abs(dx), ay = Math.abs(dy);
        TH[i] = th; DX[i] = dx; DY[i] = dy; RB[i] = h / Math.pow(Math.pow(ax, ne) + Math.pow(ay, ne), 1 / ne);
        JT[i] = 0.78 + 0.44 * (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1;
      }
    }
    function size() {
      const w = wrapEl.clientWidth; if (!w) return false;
      const tr = tier(); full = tr === 'full'; lite = tr === 'lite';
      h = w / 2; css = Math.round(w * (1 + 2 * PAD));
      const cap = CF.res === 'low' ? 0.75 : CF.res === 'high' ? 1.5 : 1; dpr = Math.min(window.devicePixelRatio || 1, full ? cap : Math.min(1, cap));
      fsK = CF.res === 'low' ? 0.24 : CF.res === 'high' ? 0.42 : 0.32;
      const px = Math.round(css * dpr); if (cs.width !== px) { cs.width = px; cs.height = px; }
      const pf = Math.round(css * fsK); if (cf.width !== pf) { cf.width = pf; cf.height = pf; }
      geom(); return true;
    }
    function bands() {
      const s = CF.style; M = s === 'aura' || s === 'pulse' || s === 'ripple' ? 14 : s === 'wave' ? 20 : s === 'flame' ? 22 : s === 'orbit' ? 28 : s === 'halo' ? 36 : s === 'mirror' ? Math.min(NB, N / 8 + 2 | 0) : Math.min(NB, (N >> 1) + 1);
      for (let j = 0; j < M; j++) { mlo[j] = Math.floor(j * NB / M); mhi[j] = Math.max(mlo[j] + 1, Math.floor((j + 1) * NB / M)); }
      for (let k = 0; k < MAXN; k++) { const r = Math.abs(Math.sin(k * 78.233 + 1.7) * 43758.5453) % 1; pT[k] = (k + 0.5) / Math.max(1, N) * TAU; pS[k] = 0.25 + 0.75 * r; pZ[k] = 0.6 + 0.9 * (Math.abs(Math.sin(k * 39.346 + 4.1) * 24634.6345) % 1); }
    }
    function layout() {
      const s = CF.style + '|' + CF.N + '|' + tier() + '|' + CF.res + '|' + CF.nexp.toFixed(2) + '|' + wrapEl.clientWidth;
      if (s === sig && css) return true;
      sig = s; N = CF.N; if (!size()) { css = 0; return false; } bands(); colors(true); return true;
    }

    const pos = (a) => {
      if (CF.sym === 'mirror') return (a > HALF ? TAU - a : a) / HALF;
      if (CF.sym === 'quad') return fold(a * 2 / HALF);
      const m = (a > HALF ? TAU - a : a) / HALF, u = a / TAU, w = Math.min(u, 1 - u) / 0.12; return w >= 1 ? u : u * w + m * (1 - w);
    };
    const smp = (v, p) => { const x = p * (M - 1), i0 = x | 0, fr = x - i0; return v[i0] * (1 - fr) + v[i0 + 1 < M ? i0 + 1 : M - 1] * fr; };

    // ---- per frame: smoothing, rotation, particles, ripples ----
    function step(dt, live, hit) {
      t += dt; const L = LP[CF.style], B = F.B, nl = Math.min(CF.layers, 5);
      rot = wrapA(rot + dt * CF.spin * 0.9);
      for (let j = 0; j < M; j++) {
        let sum = 0, mx = 0; const lo = mlo[j], hi = mhi[j]; for (let b = lo; b < hi; b++) { sum += B[b]; if (B[b] > mx) mx = B[b]; }
        let v = (sum / (hi - lo)) * 0.6 + mx * 0.4;
        if (CF.idle && live) { const iv = (0.05 + 0.04 * Math.sin(t * 1.25 + j * 0.7)) * (0.6 + 0.4 * CF.A); if (iv > v) v = iv; }
        tgt[j] = v;
      }
      let peak = 0;
      for (let l = 0; l < nl; l++) {
        const c = cur[l], ka = L.ka * (L.trail ? 1 : 1 + 0.6 * l) * CF.kaM, kr = L.kr * (L.trail ? Math.pow(0.5, l) : 1 + 0.6 * l) * CF.krM * (live ? 1 : 2.5);
        const ea = 1 - Math.exp(-ka * dt), er = 1 - Math.exp(-kr * dt);
        for (let b = 0; b < M; b++) { const d = tgt[b] - c[b]; c[b] += d * (d > 0 ? ea : er); if (c[b] > peak) peak = c[b]; }
      }
      if (CF.style === 'orbit' && live) {
        const sf = (0.25 + Math.abs(CF.spin) * 1.6) * (CF.spin < 0 ? -1 : 1) * (0.6 + F.en * 1.8 * CF.A);
        for (let k = 0; k < N; k++) pT[k] = wrapA(pT[k] + pS[k] * sf * dt);
      }
      if (CF.style === 'ripple') {
        const maxR = 2 + nl; ripples = 0;
        for (let k = 0; k < 8; k++) if (rStr[k] > 0) { rAge[k] += dt / 1.5; if (rAge[k] >= 1 || k >= maxR) rStr[k] = 0; else ripples++; }
        const idleHit = CF.idle && live && F.stamp - spawnAt > 2400;
        if ((hit || idleHit) && live) {
          let k = 0, old = -1; for (let q = 0; q < maxR; q++) { if (rStr[q] <= 0) { k = q; old = 2; break; } if (rAge[q] > old) { old = rAge[q]; k = q; } }
          rStr[k] = hit ? Math.min(1, 0.45 + F.kick * 0.7 * (0.4 + CF.punch)) : 0.35; rAge[k] = 0; spawnAt = F.stamp; ripples++;
        }
      }
      return peak + (ripples ? 1 : 0);
    }

    // ---- drawing ----
    function curve(ctx, n, ax, ay) {   // closed Catmull-Rom as cubic beziers
      ctx.beginPath(); ctx.moveTo(ax[0], ay[0]);
      for (let i = 0; i < n; i++) {
        const a = (i + n - 1) % n, c = (i + 1) % n, d = (i + 2) % n;
        ctx.bezierCurveTo(ax[i] + (ax[c] - ax[a]) / 6, ay[i] + (ay[c] - ay[a]) / 6, ax[c] - (ax[d] - ax[i]) / 6, ay[c] - (ay[d] - ay[i]) / 6, ax[c], ay[c]);
      }
      ctx.closePath();
    }
    const glowStroke = (width, alpha, path) => {   // soft light on the small canvas
      if (CF.glow <= 0 || lite) return; path(gf); gf.lineWidth = width + 6 + 16 * CF.glow; gf.globalAlpha = Math.min(0.9, alpha * glowA); gf.strokeStyle = stk; gf.lineJoin = 'round'; gf.lineCap = 'round'; gf.stroke(); gf.globalAlpha = 1;
    };
    const lim = (i) => (css / 2 * 0.96) / Math.max(Math.abs(DX[i]), Math.abs(DY[i]));
    const bumped = () => CF.A * (1 + F.kick * CF.punch * 0.4);
    function mkGrad(c) { if (!grad && !lite) { grad = gf.createRadialGradient(c, c, h * 0.9, c, c, h * 1.6); grad.addColorStop(0, fillIn); grad.addColorStop(0.35, fillMid); grad.addColorStop(1, fillOut); } }

    function layered(nl, c) {   // aura, wave, pulse
      const L = LP[CF.style], bs = bumped();
      for (let l = 0; l < nl; l++) {
        const v = cur[l], sh = 0.2 * l, off = L.off * CF.offK * (1 - 0.3 * l) + l * CF.gap * 0.05, amp = L.amp * bs / (1 + 0.7 * l), ph = l * 1.9, sw = Math.max(0.6, L.sw * (1 - 0.2 * l) * CF.thick), al = L.al * (1 - 0.28 * l);
        const bass = L.uni ? (v[0] + v[1] + v[2]) / 3 : 0;
        for (let i = 0; i < N; i++) {
          let e = bass;
          if (!L.uni) e = smp(v, fold(pos(wrapA(TH[i] + rot)) + sh));
          const th = TH[i], w = L.wob ? 0.5 * Math.sin(2 * th + t * 0.31 + ph) + 0.3 * Math.sin(3 * th - t * 0.23 + ph * 1.7) + 0.2 * Math.sin(5 * th + t * 0.47 - ph) : 0;
          const dn = DY[i] > 0 ? 1 - 0.28 * DY[i] : 1;
          let r = RB[i] * (1 + off) + h * (amp * e * dn + (L.wob || 0) * w * (1 + l * 0.35) * (0.6 + 0.4 * CF.A)), m = lim(i); if (r > m) r = m;
          X[i] = c + DX[i] * r; Y[i] = c + DY[i] * r;
        }
        shape(N, X, Y, sw, al, l);
      }
    }
    function shape(n, ax, ay, sw, al, l) {   // fill on the soft canvas + outline and glow
      if (doFill && !lite) { curve(gf, n, ax, ay); gf.fillStyle = grad; gf.globalAlpha = Math.min(1, (1 - l * 0.12) * (0.7 + CF.glow * 0.5)); gf.fill(); gf.globalAlpha = 1; }
      if (doLine && sw) {
        glowStroke(sw, al * 0.5, (ctx) => curve(ctx, n, ax, ay));
        curve(g, n, ax, ay); g.lineWidth = sw; g.strokeStyle = stk; g.lineJoin = 'round'; g.globalAlpha = al; g.stroke(); g.globalAlpha = 1;
      }
    }
    function flame(nl, c) {
      const L = LP.flame, bs = bumped(), dth = TAU / N;
      for (let l = 0; l < nl; l++) {
        const v = cur[l], off = L.off * CF.offK * (1 - 0.3 * l) + l * CF.gap * 0.03, amp = L.amp * bs * (1 - 0.2 * l), sw = Math.max(0.6, L.sw * CF.thick * (1 - 0.15 * l)), al = L.al * (1 - 0.18 * l);
        let first = true; g.beginPath(); gf.beginPath();
        for (let k = 0; k < N; k++) {
          const vi = 2 * k, ti = vi + 1, ni = (vi + 2) % cnt, e = smp(v, fold(pos(wrapA(TH[ti] + rot)) + 0.15 * l));
          const rv = RB[vi] * (1 + off * 0.5) + h * 0.02, nv = RB[ni] * (1 + off * 0.5) + h * 0.02;
          let rt = RB[ti] * (1 + off) + h * amp * (0.1 + Math.pow(e, 1.25) * 1.2) * (1 + 0.2 * Math.sin(t * 7 + k * 1.9 + l) * (0.3 + e)) * (1 - CF.gap * 0.25 * (k & 1)); rt = Math.min(rt, lim(ti));
          const cu = 0.22 * Math.sin(t * 2.6 + k * 1.3) * (0.3 + e), tx = DX[ti] + DY[ti] * cu, ty = DY[ti] - DX[ti] * cu;
          const vx = c + DX[vi] * rv, vy = c + DY[vi] * rv, q1 = rv + (rt - rv) * 0.72, q2 = rv + (rt - rv) * 0.5;
          const c1x = c + (DX[vi] * 0.8 + DX[ti] * 0.2) * q1, c1y = c + (DY[vi] * 0.8 + DY[ti] * 0.2) * q1, c2x = c + (DX[ti] * 0.3 + DX[ni] * 0.7) * q2, c2y = c + (DY[ti] * 0.3 + DY[ni] * 0.7) * q2;
          if (first) { g.moveTo(vx, vy); gf.moveTo(vx, vy); first = false; }
          const px = c + tx * rt, py = c + ty * rt, nx = c + DX[ni] * nv, ny = c + DY[ni] * nv;
          g.quadraticCurveTo(c1x, c1y, px, py); g.quadraticCurveTo(c2x, c2y, nx, ny); gf.quadraticCurveTo(c1x, c1y, px, py); gf.quadraticCurveTo(c2x, c2y, nx, ny);
        }
        g.closePath(); gf.closePath();
        if (doFill && !lite) { gf.fillStyle = grad; gf.globalAlpha = Math.min(1, (0.95 - l * 0.1) * (0.7 + CF.glow * 0.5)); gf.fill(); gf.globalAlpha = 1; }
        if (doLine) {
          if (CF.glow > 0 && !lite) { gf.lineWidth = sw + 6 + 16 * CF.glow; gf.globalAlpha = Math.min(0.9, al * 0.5 * glowA); gf.strokeStyle = stk; gf.lineJoin = 'round'; gf.stroke(); gf.globalAlpha = 1; }
          g.lineWidth = sw; g.strokeStyle = stk; g.lineJoin = 'round'; g.globalAlpha = al; g.stroke(); g.globalAlpha = 1;
        }
      }
    }
    function paintSegs(n, nl, trail) {   // bars / halo / mirror: segments (X,Y)->(BX,BY), trail dots (TX,TY) per extra layer
      const seg = (ctx) => { ctx.beginPath(); for (let i = 0; i < n; i++) { ctx.moveTo(X[i], Y[i]); ctx.lineTo(BX[i], BY[i]); } };
      glowStroke(lw, 0.9, seg);
      seg(g); g.lineCap = 'round'; g.lineWidth = lw; g.strokeStyle = stk;
      if (doFill) {   // solid (+ a bright core when combined with the outline)
        g.stroke();
        if (doLine) { g.strokeStyle = 'rgba(255,255,255,.38)'; g.lineWidth = Math.max(1, lw * 0.34); g.stroke(); }
      } else { g.stroke(); seg(g); g.globalCompositeOperation = 'destination-out'; g.lineWidth = Math.max(0, lw - 2.6); g.stroke(); g.globalCompositeOperation = 'source-over'; }
      if (trail) { g.strokeStyle = stk; g.lineWidth = Math.max(1.5, lw * 0.8); g.globalAlpha = 0.6; g.beginPath(); for (let i = 0; i < trail; i++) { g.moveTo(TX[i], TY[i]); g.lineTo(TX[i] + 0.01, TY[i]); } g.stroke(); g.globalAlpha = 1; }
    }
    function radialSegs(c, nl) {   // bars (thick) and halo (thin spikes + envelope)
      const halo = CF.style === 'halo', L = LP[CF.style], bs = bumped(), v0 = cur[0], off = L.off * CF.offK;
      const fatLw = TAU * h * 1.15 / N * (1 - CF.gap * 0.55) * 0.46;
      lw = halo ? cl(fatLw * 0.42 * CF.thick, 1, 5) : cl(fatLw * CF.thick, 1.5, 10);
      let nt = 0;
      for (let i = 0; i < N; i++) {
        const p = pos(wrapA(TH[i] + rot)), e = smp(v0, p), r0 = RB[i] * (1 + off), mx = lim(i) - lw;
        const r1 = Math.min(r0 + h * (0.03 + L.amp * bs * e * (halo ? JT[i] * 1.25 : 1)), mx);
        X[i] = c + DX[i] * r0; Y[i] = c + DY[i] * r0; BX[i] = c + DX[i] * r1; BY[i] = c + DY[i] * r1;
        for (let l = 1; l < nl; l++) { const rt = Math.min(r0 + h * (0.03 + L.amp * bs * smp(cur[l], p) * (halo ? JT[i] * 1.25 : 1)) + lw * 1.2 * l, mx); TX[nt] = c + DX[i] * rt; TY[nt] = c + DY[i] * rt; nt++; }
      }
      if (halo && doFill && !lite) { curve(gf, N, BX, BY); gf.fillStyle = grad; gf.globalAlpha = Math.min(1, 0.7 + CF.glow * 0.5); gf.fill(); gf.globalAlpha = 1; }
      if (halo && doLine) { glowStroke(1.4, 0.4, (ctx) => curve(ctx, N, BX, BY)); curve(g, N, BX, BY); g.lineWidth = 1.4; g.strokeStyle = stk; g.globalAlpha = 0.55; g.stroke(); g.globalAlpha = 1; }
      paintSegs(N, nl, nt);
    }
    function mirrorBars(c, nl) {
      const L = LP.mirror, bs = bumped(), K = N >> 2, v0 = cur[0], off = L.off * CF.offK, span = h * 0.94, edge = h * (1 + off) + 2;
      lw = cl(2 * span / K * (1 - CF.gap * 0.6) * 0.7 * CF.thick, 1.5, 12);
      const rf = rot / TAU * 2; let n = 0, nt = 0, mx = css / 2 * 0.96 - lw;
      for (let s = 0; s < 4; s++) {
        const nx = s === 1 ? 1 : s === 3 ? -1 : 0, ny = s === 0 ? -1 : s === 2 ? 1 : 0, tx = -ny, ty = nx;
        for (let k = 0; k < K; k++) {
          const u = (k + 0.5) / K * 2 - 1, p = fold((CF.sym === 'none' ? (u + 1) / 2 : CF.sym === 'quad' ? 1 - Math.abs(u) : Math.abs(u)) + rf), a = u * span;
          const len = h * (0.03 + L.amp * bs * smp(v0, p)), x0 = c + nx * edge + tx * a, y0 = c + ny * edge + ty * a;
          const l1 = Math.min(len, mx - Math.max(Math.abs(x0 - c) , Math.abs(y0 - c)) * 0 - Math.abs(nx * edge));
          X[n] = x0; Y[n] = y0; BX[n] = x0 + nx * l1; BY[n] = y0 + ny * l1; n++;
          for (let l = 1; l < nl; l++) { const lt = Math.min(h * (0.03 + L.amp * bs * smp(cur[l], p)) + lw * 1.2 * l, l1 + h); TX[nt] = x0 + nx * lt; TY[nt] = y0 + ny * lt; nt++; }
        }
      }
      paintSegs(n, nl, nt);
    }
    function ripple(c, nl) {
      const L = LP.ripple, bs = bumped(), v0 = cur[0], sw = Math.max(0.8, L.sw * CF.thick), dist = h * (0.25 + 0.55 * CF.gap + 0.2 * CF.offK), baseOff = L.off * CF.offK;
      const ring = (rad, wob, wid, al, fillA) => {
        for (let i = 0; i < N; i++) {
          const e = smp(v0, pos(wrapA(TH[i] + rot))); let r = RB[i] * (1 + baseOff) + rad + h * wob * bs * e, m = lim(i); if (r > m) r = m;
          X[i] = c + DX[i] * r; Y[i] = c + DY[i] * r;
        }
        if (fillA > 0 && doFill && !lite) { curve(gf, N, X, Y); gf.fillStyle = grad; gf.globalAlpha = fillA; gf.fill(); gf.globalAlpha = 1; }
        if (doLine) { glowStroke(wid, al * 0.6, (ctx) => curve(ctx, N, X, Y)); curve(g, N, X, Y); g.lineWidth = wid; g.strokeStyle = stk; g.lineJoin = 'round'; g.globalAlpha = al; g.stroke(); g.globalAlpha = 1; }
      };
      ring(0, L.amp * 0.9, sw * 1.4, 0.75, 0.55 * (0.7 + CF.glow * 0.5));
      for (let k = 0; k < 8; k++) {
        if (rStr[k] <= 0) continue;
        const a = rAge[k], ez = 1 - Math.pow(1 - a, 2.2), f = Math.pow(1 - a, 1.5) * Math.min(1, rStr[k] * 1.2);
        ring(dist * ez, 0.06 * (1 - a), sw * (1 + (1 - a) * 1.4), f * 0.95, f * 0.4);
      }
    }
    function orbit(c, nl) {
      const L = LP.orbit, bs = bumped(), v0 = cur[0], ne = CF.nexp, base = (1.3 + 2.4 * CF.thick) * (h / 200 + 0.5) * 0.6, spread = 0.05 + CF.gap * 0.2, off = L.off * CF.offK;
      const sol = doFill || !doLine;
      g.beginPath(); gf.beginPath(); const ph = glowA > 0 && !lite;
      for (let k = 0; k < N; k++) {
        const th = pT[k], sn = Math.sin(th), cs_ = Math.cos(th), rb = h / Math.pow(Math.pow(Math.abs(sn), ne) + Math.pow(Math.abs(cs_), ne), 1 / ne);
        const e = smp(v0, pos(wrapA(th + rot))), lane = k % nl;
        let r = rb * (1 + off) + h * (lane * spread + L.amp * bs * e * (0.5 + pZ[k] * 0.6)); const m = css / 2 * 0.96 / Math.max(Math.abs(sn), Math.abs(cs_)); if (r > m - 8) r = m - 8;
        const sz = base * pZ[k] * (0.55 + e * 2.2) * (1 + F.kick * CF.punch * 0.5), x = c + sn * r, y = c - cs_ * r;
        g.moveTo(x + sz, y); g.arc(x, y, sz, 0, TAU);
        if (ph) { gf.moveTo(x + sz * 3, y); gf.arc(x, y, sz * 3, 0, TAU); }
      }
      if (ph) { gf.fillStyle = stk; gf.globalAlpha = Math.min(0.6, 0.5 * glowA); gf.fill(); gf.globalAlpha = 1; }
      if (sol) { g.fillStyle = stk; g.globalAlpha = doLine ? 0.75 : 0.95; g.fill(); g.globalAlpha = 1; }
      if (doLine) { g.strokeStyle = stk; g.lineWidth = Math.max(1, base * 0.35); g.stroke(); }
    }

    function draw() {
      if (!css) return;
      const s = CF.style, c = css / 2, nl = Math.min(CF.layers, 5);
      doFill = CF.fill !== 'outline'; doLine = CF.fill !== 'fill'; glowA = CF.glow * 0.34 * (1 + F.kick * CF.punch * 1.5);
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, css, css);
      if (!lite) { gf.setTransform(fsK, 0, 0, fsK, 0, 0); gf.clearRect(0, 0, css, css); }
      colors(); conic(); mkGrad(c);
      if (s === 'bars' || s === 'halo') radialSegs(c, nl);
      else if (s === 'mirror') mirrorBars(c, nl);
      else if (s === 'ripple') ripple(c, nl);
      else if (s === 'orbit') orbit(c, nl);
      else if (s === 'flame') flame(nl, c);
      else layered(lite ? 1 : nl, c);
    }
    function style(ms) {   // CSS-only options, applied when settings change
      cs.style.opacity = cf.style.opacity = CF.op; host.style.mixBlendMode = CF.blend === 'normal' ? '' : CF.blend;
      cf.style.filter = CF.soft > 0 ? `blur(${(CF.soft * 0.05 * Math.max(60, css || 300)).toFixed(1)}px)` : '';
    }
    function rest() { tgt.fill(0); cur.forEach((a) => a.fill(0)); rAge.fill(0); rStr.fill(0); ripples = 0; draw(); }
    return { step, draw, layout, rest, style, invalidate() { sig = ''; ck = ''; grad = null; }, clear() { if (css) { g.clearRect(0, 0, cs.width, cs.height); gf.clearRect(0, 0, cf.width, cf.height); } }, get css() { return css; }, get dpr() { return dpr; }, get N() { return N; }, get M() { return M; }, cur };
  }

  // ---- full-screen instance ----
  const cv = document.createElement('div'); cv.className = 'fs-viz vz'; cv.setAttribute('aria-hidden', 'true'); wrap.insertBefore(cv, wrap.firstChild);
  const vbg = document.createElement('div'); vbg.className = 'vz-bg'; vbg.setAttribute('aria-hidden', 'true'); if (fsBg) fsBg.appendChild(vbg);
  readCfg();
  const fsV = Viz(cv, wrap, () => MH.palette);
  let h$ = null, settled = false, rested = false, lastS = 1, lastBg = 0;
  const loop = { get on() { return !!h$; } };
  function react(on) {
    const s = on ? 1 + CF.cover * 0.07 * (F.kick * 0.65 + F.bass * 0.35) : 1, o = on ? Math.min(0.9, CF.bg * (0.08 + 0.92 * (0.55 * F.kick + 0.45 * F.bass))) : 0;
    if (Math.abs(s - lastS) > 0.0006) { lastS = s; wrap.style.setProperty('--vz-s', s.toFixed(4)); }
    if (Math.abs(o - lastBg) > 0.004) { lastBg = o; vbg.style.opacity = o.toFixed(3); }
  }
  function frame(now, dt) {
    const playing = P.playing && !document.hidden && !MH.calm;      // power saver: settles like a paused song
    feed(now, dt, playing && an ? 1 : 0);
    const pk = fsV.step(dt, playing, F.hit); fsV.draw(); react(playing);
    if (!playing && pk < 0.012) { stop(); settled = true; react(false); }
  }
  function start() {
    if (loop.on) return;
    if (!tapReq('fs', true)) { cv.classList.remove('on'); return; }
    settled = false; rested = false;
    h$ = register('viz', (ms, now) => frame(now, Math.min(0.1, ms / 1000)), fpsOpt()); h$.start();
  }
  function stop() { if (h$) { h$.stop(); h$.off && h$.off(); h$ = null; } tapReq('fs', false); }
  const visible = () => enabled() && !S.nation && !fs.hidden && !document.hidden && MH.isFS && MH.isFS() && wrap.offsetWidth > 0 && !document.body.classList.contains('fs-morph');
  function sync() {
    fs.classList.toggle('viz-on', enabled() && !S.nation);
    if (!visible()) { stop(); cv.classList.remove('on'); react(false); return; }
    readCfgIfStale(); fsV.layout();
    cv.classList.add('on');
    if (P.playing && !MH.calm) start();
    else if (!loop.on) { if (!settled) start(); else if (!rested) { rested = true; fsV.rest(); } }
  }
  let cfgKey = '';
  function readCfgIfStale() { const k = tier() + JSON.stringify([S.vizBars]); if (k !== cfgKey) { cfgKey = k; readCfg(); } }
  const resync = () => {
    readCfg(); cfgKey = tier() + JSON.stringify([S.vizBars]); fsV.invalidate(); fsV.style(); rested = false;
    if (loop.on) stop(); sync(); if (!loop.on && fsV.css && visible()) fsV.rest();
    prevRestart();
  };
  MH.on('state', sync); MH.on('track', sync); MH.on('calm', sync); MH.on('palette', () => { fsV.invalidate(); if (!loop.on && fsV.css && visible()) fsV.rest(); });
  MH.on('settings', resync); if (MH.perf && MH.perf.on) MH.perf.on('change', resync); MH.on('perf', resync);
  document.addEventListener('visibilitychange', sync);
  new MutationObserver(sync).observe(fs, { attributes: true, attributeFilter: ['hidden', 'data-side'] });
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  if (window.ResizeObserver) { let q = 0; new ResizeObserver(() => { if (q) return; q = requestAnimationFrame(() => { q = 0; fsV.invalidate(); sync(); if (!loop.on && fsV.css && visible()) fsV.rest(); }); }).observe(wrap); }
  fsV.style(); sync();

  // ---- live preview on the settings page ----
  let prev = null;
  function prevFrame(ms, now) {
    if (!prev) return;
    if (!prev.stage.isConnected) return prevUnmount();
    if (document.hidden || (MH.isFS && MH.isFS())) return;
    const dt = Math.min(0.1, ms / 1000), playing = !!P.playing;
    if (playing !== prev.tap) { prev.tap = playing; tapReq('prev', playing); }
    feed(now, dt, playing && an ? 1 : 2);
    if (!prev.v.layout()) return;
    prev.v.step(dt, true, F.hit); prev.v.draw();
  }
  function prevRestart() {
    if (!prev) return;
    prev.h.stop(); prev.h.off && prev.h.off(); prev.v.invalidate(); prev.v.style();
    prev.h = register('vizprev', prevFrame, fpsOpt()); prev.h.start();
  }
  function prevUnmount() {
    if (!prev) return; const p = prev; prev = null;
    p.h.stop(); p.h.off && p.h.off(); p.ro && p.ro.disconnect(); p.host.remove(); tapReq('prev', false);
  }
  function prevMount(stage) {
    prevUnmount(); readCfg();
    const host = document.createElement('div'); host.className = 'vz'; host.setAttribute('aria-hidden', 'true'); stage.insertBefore(host, stage.firstChild);
    const v = Viz(host, stage, () => MH.palette || SAMPLE);
    prev = { stage, host, v, tap: false, h: register('vizprev', prevFrame, fpsOpt()), ro: null };
    if (window.ResizeObserver) { prev.ro = new ResizeObserver(() => v.invalidate()); prev.ro.observe(stage); }
    v.style(); prev.h.start();
  }

  MH.vizPreview = { mount: prevMount, unmount: prevUnmount };
  MH.viz = { wants: enabled, tap: tapReq, debug: () => ({ on: loop.on, css: fsV.css, dpr: fsV.dpr, N: fsV.N, M: fsV.M, style: CF.style, settled, kick: +F.kick.toFixed(2), bass: +F.bass.toFixed(2), cur0: Array.from(fsV.cur[0].slice(0, fsV.M)).map((v) => +v.toFixed(2)), prev: !!prev }) };
})();
