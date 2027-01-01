(function () {
  'use strict';
  const MH = window.MH, P = MH.player, S = MH.settings, $ = MH.$, esc = MH.esc;
  const FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000], LABELS = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
  const PRESETS = {
    'Flat': [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 0],
    'Bass Boost': [[6, 5, 4, 2.5, 1, 0, 0, 0, 0, 0], -4],
    'Treble Boost': [[0, 0, 0, 0, 0, 1, 2.5, 4, 5, 6], -4],
    'Vocal': [[-2, -2, -1, 1, 3, 4, 3, 1, 0, -1], -3],
    'Rock': [[5, 4, 3, 1, -1, -1, 1, 3, 4, 5], -4],
    'Pop': [[-1, 1, 3, 4, 3, 0, -1, -1, 1, 2], -3],
    'Electronic': [[5, 4, 1, 0, -2, 2, 1, 2, 4, 5], -4],
    'Hip-Hop': [[5, 4, 2, 3, -1, -1, 2, 0, 2, 3], -3],
    'Acoustic': [[4, 4, 3, 1, 2, 2, 3, 3, 3, 2], -3],
    'Loudness': [[6, 4, 0, 0, -1, -1, 0, 3, 5, 2], -4],
  };
  const fx = MH.fx = {};
  const eq = () => {
    let e = S.eq;
    if (!e || !Array.isArray(e.gains) || e.gains.length !== 10) e = S.eq = { on: false, preset: 'Flat', gains: PRESETS.Flat[0].slice(), pre: 0 };
    return e;
  };
  const save = () => { MH.saveSettings(); MH.emit('eq'); };
  const ftype = (i) => (i === 0 ? 'lowshelf' : i === 9 ? 'highshelf' : 'peaking');
  const sgn = (v) => (v > 0 ? '+' : '') + (+v).toFixed(1).replace(/\.0$/, '');

  // ---- Web Audio graph: deck gain -> preamp -> 10 biquads -> speakers (created once, only when EQ or crossfade is used) ----
  let G = null;
  const needGraph = () => eq().on || (S.crossfade | 0) > 0 || !!S.loudNorm || !!S.spatialAudio || !!(MH.karaoke && MH.karaoke.on);
  function ensure() {
    if (G !== null) return G;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
      const pre = ctx.createGain(), f = FREQS.map((hz, i) => Object.assign(ctx.createBiquadFilter(), { type: ftype(i) }));
      f.forEach((n, i) => { n.frequency.value = FREQS[i]; n.Q.value = 1.1; n.gain.value = 0; });
      pre.connect(f[0]); f.reduce((x, y) => (x.connect(y), y));
      // Loudness normalization: a gentle compressor + small makeup gain, wired in only while the setting is on (off = straight to the speakers).
      const comp = ctx.createDynamicsCompressor(), mk = ctx.createGain();
      [['threshold', -24], ['knee', 30], ['ratio', 3], ['attack', 0.01], ['release', 0.25]].forEach(([k, v]) => { comp[k].value = v; });
      mk.gain.value = 1.2; comp.connect(mk);
      const g = new Map(), stems = new Map();
      MH.decks.forEach((el) => { const src = ctx.createMediaElementSource(el), n = ctx.createGain(); src.connect(n); n.connect(pre); g.set(el, n); stems.set(el, { src, n, on: false }); });
      G = { ctx, pre, f, g, stems, comp, mk, room: null, loud: null, spatial: null };
      applyEq(true); wireOut();
    } catch (err) { console.warn('[MuHae] Web Audio unavailable', err); G = false; }
    return G;
  }
  // Spatial Audio: left and right become two HRTF virtual speakers in front of the listener (headphones). Made only while the setting is on: the browser's HRTF data takes about 46 MB.
  function spatial(ctx) {
    const input = Object.assign(ctx.createGain(), { channelCount: 2, channelCountMode: 'explicit' }), split = ctx.createChannelSplitter(2);
    input.gain.value = 0.75;   // HRTF adds about 2 dB when both channels carry the same sound; keep loud songs from clipping
    input.connect(split);
    [-1, 1].forEach((side, ch) => {
      const p = new PannerNode(ctx, { panningModel: 'HRTF', positionX: side * Math.SQRT1_2, positionZ: -Math.SQRT1_2 });
      split.connect(p, ch); p.connect(ctx.destination); (input.speakers || (input.speakers = [])).push(p);
    });
    return input;
  }
  // Karaoke: a stem file has 4 channels (music L/R, vocals L/R). fx.stems(el, true) routes that deck through a splitter so the vocals get their own level.
  let vocal = 1;
  fx.stems = (el, on) => {
    if (on) ensure();
    const d = G && G.stems.get(el); if (!d || d.on === !!on) return !!d;
    d.src.disconnect(); d.on = !!on;
    if (!on) { d.src.connect(d.n); return true; }
    if (!d.split) {
      const c = G.ctx, mus = c.createChannelMerger(2), voc = c.createChannelMerger(2);
      d.split = Object.assign(c.createGain(), { channelCount: 4, channelCountMode: 'explicit', channelInterpretation: 'discrete' });
      const sp = c.createChannelSplitter(4); d.split.connect(sp); d.v = c.createGain(); d.v.gain.value = vocal;
      sp.connect(mus, 0, 0); sp.connect(mus, 1, 1); sp.connect(voc, 2, 0); sp.connect(voc, 3, 1);
      mus.connect(d.n); voc.connect(d.v); d.v.connect(d.n);
    }
    d.src.connect(d.split); return true;
  };
  fx.vocal = (v) => { vocal = Math.min(1, Math.max(0, +v || 0)); if (G) G.stems.forEach((d) => { if (d.v) d.v.gain.setTargetAtTime(vocal, G.ctx.currentTime, 0.03); }); };
  function wireOut() {
    if (!G) return;
    if (S.spatialAudio && !G.room) {
      G.room = spatial(G.ctx);
      if (G.spatial !== null) return void setTimeout(wireOut, 400);   // switched on during a song: the speakers are silent until their data is loaded, so change over after that
    }
    const a = Math.min(90, Math.max(15, +S.spatialWidth || 45)) * Math.PI / 180;   // angle of each virtual speaker
    if (G.room) G.room.speakers.forEach((p, i) => { p.positionX.value = (i ? 1 : -1) * Math.sin(a); p.positionZ.value = -Math.cos(a); });
    const on = !!S.loudNorm, sp = !!S.spatialAudio; if (G.loud === on && G.spatial === sp) return; G.loud = on; G.spatial = sp;
    const last = G.f[9], out = sp ? G.room : G.ctx.destination; last.disconnect(); G.mk.disconnect(); G.mk.connect(out); last.connect(on ? G.comp : out);
    if (!sp) G.room = null;
    if (AN && G.tap) { last.connect(AN); last.connect(LP); }   // disconnect() above dropped the visualizer tap
  }
  // Visualizer tap: an analyser hanging off the master (post-EQ, both crossfade decks). Connected only while the visualizer runs.
  let AN = null, LP = null;
  fx.tap = (on) => {
    if (on && !G && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) ensure();   // never route audio into a context that autoplay rules would keep silent
    if (!G) return null;
    if (!AN) { AN = G.ctx.createAnalyser(); AN.fftSize = 512; AN.smoothingTimeConstant = 0.6; AN.minDecibels = -85; AN.maxDecibels = -25;
      // kick/bass path: low-passed waveform, far sharper in time than the FFT bins
      LP = G.ctx.createBiquadFilter(); LP.type = 'lowpass'; LP.frequency.value = 110;
      AN.bass = G.ctx.createAnalyser(); AN.bass.fftSize = 1024; LP.connect(AN.bass);
    }
    if (on && !G.tap) { G.f[9].connect(AN); G.f[9].connect(LP); G.tap = true; resume(); }
    else if (!on && G.tap) { try { G.f[9].disconnect(AN); G.f[9].disconnect(LP); } catch (_) { /* already gone */ } G.tap = false; }
    return AN;
  };
  fx.loudness = () => !!S.loudNorm;
  fx.setLoudness = (v) => { S.loudNorm = !!v; MH.saveSettings(); if (v) { ensure(); resume(); } wireOut(); MH.emit('settings'); };
  const resume = () => { if (G && G.ctx.state === 'suspended') G.ctx.resume().catch(() => {}); };
  function applyEq(fast) {
    if (!G) return;
    const e = eq(), t = G.ctx.currentTime, tc = fast ? 0.005 : 0.04;
    G.f.forEach((n, i) => n.gain.setTargetAtTime(e.on ? e.gains[i] : 0, t, tc));
    G.pre.gain.setTargetAtTime(e.on ? Math.pow(10, e.pre / 20) : 1, t, tc);
  }
  MH.decks.forEach((el) => el.addEventListener('play', () => { if (needGraph()) ensure(); resume(); }));
  ['pointerdown', 'keydown'].forEach((n) => document.addEventListener(n, () => { if (needGraph()) ensure(); resume(); }, true));
  MH.on('settings', () => { if (needGraph()) ensure(); wireOut(); });

  // ---- crossfade helpers used by player.js ----
  const curve = (up) => Float32Array.from({ length: 64 }, (_, i) => { const x = i / 63 * Math.PI / 2; return up ? Math.sin(x) : Math.cos(x); });
  const UP = curve(true), DN = curve(false);   // equal power: sin^2 + cos^2 = 1
  const node = (el) => G && G.g.get(el).gain;
  fx.ready = () => !!G;
  fx.debug = () => G && { state: G.ctx.state, gains: G.f.map((n) => +n.gain.value.toFixed(2)), pre: +G.pre.gain.value.toFixed(3), decks: MH.decks.map((el) => +node(el).value.toFixed(3)), loud: G.loud };
  fx.gain = (el, v) => { const g = node(el); if (!g) return; const t = G.ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(v, t); };
  fx.fade = (out, inc, secs) => {
    const t = G.ctx.currentTime + 0.02;
    [[out, DN], [inc, UP]].forEach(([el, c]) => { const g = node(el); g.cancelScheduledValues(t - 0.02); g.setValueAtTime(c === DN ? 1 : 0, t - 0.02); g.setValueCurveAtTime(c, t, secs); });
  };
  fx.snap = (out, inc) => {
    if (!G) return; const t = G.ctx.currentTime;
    node(out).cancelScheduledValues(t); node(out).setValueAtTime(1, t);
    node(inc).cancelScheduledValues(t); node(inc).setValueAtTime(node(inc).value, t); node(inc).setTargetAtTime(1, t, 0.015);
  };

  // ---- response curve (math only: an offline context, no audio) ----
  let CF = null;
  const RF = Float32Array.from({ length: 140 }, (_, i) => 20 * Math.pow(1000, i / 139));
  function response(e) {
    if (!CF) { const oc = new OfflineAudioContext(1, 1, 48000); CF = FREQS.map((hz, i) => Object.assign(oc.createBiquadFilter(), { type: ftype(i) })); CF.forEach((n, i) => { n.frequency.value = FREQS[i]; n.Q.value = 1.1; }); }
    const db = new Float32Array(RF.length), m = new Float32Array(RF.length), ph = new Float32Array(RF.length);
    CF.forEach((n, i) => { n.gain.value = e.gains[i]; n.getFrequencyResponse(RF, m, ph); m.forEach((v, k) => { db[k] += 20 * Math.log10(v || 1e-6); }); });
    return db.map((v) => v + e.pre);
  }
  function drawCurve(cv, over) {
    const e = over || eq(), c = cv.getContext('2d'), W = cv.width, H = cv.height, y = (d) => H / 2 - (d / 15) * (H / 2);
    c.clearRect(0, 0, W, H);
    c.strokeStyle = 'rgba(255,255,255,.1)'; c.lineWidth = 1;
    [-12, -6, 0, 6, 12].forEach((d) => { c.beginPath(); c.moveTo(0, y(d) + .5); c.lineTo(W, y(d) + .5); c.stroke(); });
    const db = response(e), px = (i) => i / (RF.length - 1) * W;
    c.beginPath(); db.forEach((v, i) => (i ? c.lineTo(px(i), y(v)) : c.moveTo(px(i), y(v))));
    c.lineTo(W, y(0)); c.lineTo(0, y(0)); c.closePath();
    c.fillStyle = e.on ? 'rgba(250,45,72,.18)' : 'rgba(255,255,255,.06)'; c.fill();
    c.beginPath(); db.forEach((v, i) => (i ? c.lineTo(px(i), y(v)) : c.moveTo(px(i), y(v))));
    c.strokeStyle = e.on ? '#fa2d48' : 'rgba(255,255,255,.45)'; c.lineWidth = 2.5; c.lineJoin = 'round'; c.stroke();
  }

  // ---- equalizer UI (used by the settings page and the full-screen options panel) ----
  const sw = (on) => `<button class="switch ${on ? 'on' : ''}" data-eq-on role="switch" aria-checked="${!!on}" aria-label="Equalizer"><i></i></button>`;
  const eqHtml = (compact) => {
    const e = eq();
    return `<div class="eq ${compact ? 'compact' : ''} ${e.on ? '' : 'off'}">
      <div class="eq-bar"><select class="sel eq-preset" aria-label="Preset">${Object.keys(PRESETS).concat('Custom').map((n) => `<option ${n === e.preset ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <button class="btn ghost eq-reset">Reset</button>${sw(e.on)}</div>
      <canvas class="eq-curve" width="640" height="${compact ? 90 : 120}" aria-hidden="true"></canvas>
      <div class="eq-bands">${FREQS.map((_, i) => `<label class="eq-b"><output>${sgn(e.gains[i])}</output><input type="range" class="eq-r" data-b="${i}" min="-12" max="12" step="0.5" value="${e.gains[i]}" aria-label="${LABELS[i]} Hz"><span>${LABELS[i]}</span></label>`).join('')}</div>
      <label class="eq-pre"><span>Preamp</span><input type="range" data-pre min="-12" max="12" step="0.5" value="${e.pre}" aria-label="Preamp"><output>${sgn(e.pre)} dB</output></label>
    </div>`;
  };
  // glide: sliders + response curve ease to the new preset over ~260ms (display only; the audio is already set)
  function syncEq(root, glide) {
    const e = eq(), rs = MH.$$('.eq-r', root), p = $('[data-pre]', root), cv = $('.eq-curve', root);
    $('.eq', root).classList.toggle('off', !e.on);
    const s = $('[data-eq-on]', root); s.classList.toggle('on', e.on); s.setAttribute('aria-checked', e.on);
    $('.eq-preset', root).value = e.preset;
    const paint = (g, pre) => { rs.forEach((r) => { const v = g[+r.dataset.b]; r.value = v; r.previousElementSibling.textContent = sgn(Math.round(v * 2) / 2); }); p.value = pre; p.nextElementSibling.textContent = sgn(Math.round(pre * 2) / 2) + ' dB'; };
    cancelAnimationFrame(root._eqg);
    if (!glide || MH.lite()) { paint(e.gains, e.pre); return drawCurve(cv); }
    const g0 = e.gains.map((_, i) => { const r = rs.find((x) => +x.dataset.b === i); return r ? +r.value : e.gains[i]; }), pre0 = +p.value, t0 = performance.now(), g1 = e.gains.slice(), pre1 = e.pre;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / 260), m = 1 - Math.pow(1 - k, 3);
      const g = g1.map((v, i) => g0[i] + (v - g0[i]) * m), pre = pre0 + (pre1 - pre0) * m;
      paint(g, pre); drawCurve(cv, { on: e.on, gains: g, pre });
      if (k < 1) root._eqg = requestAnimationFrame(step); else { paint(g1, pre1); drawCurve(cv); }
    };
    root._eqg = requestAnimationFrame(step);
  }
  const eqToggle = () => { const e = eq(); e.on = !e.on; if (e.on) { ensure(); resume(); } applyEq(); save(); };
  function bindEq(root) {
    const e = eq(), change = (glide) => { applyEq(); save(); syncEq(root, glide === true); };
    const turnOn = () => { if (!e.on) { e.on = true; ensure(); resume(); } };
    $('.eq-preset', root).addEventListener('change', (ev) => {
      const n = ev.target.value; e.preset = n;
      if (PRESETS[n]) { e.gains = PRESETS[n][0].slice(); e.pre = PRESETS[n][1]; turnOn(); }
      change(true);
    });
    $('.eq-reset', root).addEventListener('click', () => { e.preset = 'Flat'; e.gains = PRESETS.Flat[0].slice(); e.pre = 0; change(true); });
    $('[data-eq-on]', root).addEventListener('click', () => { eqToggle(); syncEq(root); });
    root.addEventListener('input', (ev) => {
      const t = ev.target;
      if (t.matches('.eq-r')) e.gains[+t.dataset.b] = +t.value; else if (t.matches('[data-pre]')) e.pre = +t.value; else return;
      e.preset = 'Custom'; turnOn(); change();
    });
    drawCurve($('.eq-curve', root));
  }
  // ---- sleep timer (runs in memory: survives hiding to the tray, not a restart) ----
  const SL = { on: false, track: false, end: 0, total: 0 };
  let slTick = 0;
  const left = () => (SL.track ? (isFinite(P.deck().duration) ? (P.deck().duration - P.deck().currentTime) * 1000 : Infinity) : SL.end - Date.now());
  const label = () => (!SL.on ? '' : SL.track ? 'End of track' : MH.fmt(Math.ceil(left() / 1000)));
  function slStop(quiet) {
    clearInterval(slTick); slTick = 0; const was = SL.on; SL.on = false; P.setFade(1);
    if (was && !quiet) MH.toast('Sleep timer off');
    MH.emit('sleep');
  }
  function slFinish() { clearInterval(slTick); slTick = 0; SL.on = false; P.pause(); P.setFade(1); MH.toast('Sleep timer finished. Playback paused.'); MH.emit('sleep'); }
  function run() {
    clearInterval(slTick);
    slTick = setInterval(() => {
      const ms = left(), win = SL.track ? 8000 : Math.min(8000, SL.total / 2), k = isFinite(ms) ? Math.max(0, Math.min(1, ms / win)) : 1;
      if (!SL.track && ms <= 0) return slFinish();
      P.setFade(k * k); MH.emit('sleep');
    }, 100);
    MH.emit('sleep');
  }
  const sleepStart = (min) => {
    slStop(true); Object.assign(SL, { on: true, track: false, total: min * 60000, end: Date.now() + min * 60000 }); run();
    MH.toast(`Sleep timer set for ${min >= 1 ? Math.round(min) + ' min' : Math.round(min * 60) + ' s'}`);
  };
  const sleepTrack = () => { slStop(true); Object.assign(SL, { on: true, track: true, total: 0, end: 0 }); run(); MH.toast('Playback will pause after this song'); };
  fx.sleep = { start: sleepStart, track: sleepTrack, cancel: () => slStop(false), label, active: () => SL.on };
  fx.sleepTrack = () => SL.on && SL.track;
  fx.trackEnded = () => { if (SL.on && SL.track) { slFinish(); return true; } return false; };

  async function sleepCustom() {
    const done = MH.modal(`<h3>Sleep timer</h3><input type="number" class="field" min="1" max="720" step="1" placeholder="Minutes" aria-label="Minutes">
      <div class="modal-act"><button class="btn" data-v="">Cancel</button><button class="btn primary" data-v="ok">Start</button></div>`);
    const o = MH._modal, inp = $('input', o), fin = (ok) => o.done(ok ? +inp.value : null);
    o.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) fin(b.dataset.v === 'ok'); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') fin(true); });
    const m = await done; if (m >= 1 && m <= 720) sleepStart(m); else if (m != null) MH.toast('Enter 1 to 720 minutes', 'err');
  }
  function sleepMenu(anchor, x = 0, y = 0) {
    const items = [{ head: SL.on ? 'Sleep timer: ' + label() : 'Sleep timer' }]
      .concat([5, 10, 15, 30, 45, 60].map((m) => ({ label: m + ' minutes', icon: 'moon', fn: () => sleepStart(m) })),
        [{ label: 'End of this song', icon: 'moon', fn: sleepTrack }, { label: 'Custom...', icon: 'sliders', fn: sleepCustom }]);
    if (SL.on) items.push('sep', { label: 'Turn off timer', icon: 'close', danger: true, fn: () => slStop(false) });
    MH.menu(items, x, y, anchor);
  }

  // ---- settings pages (rendered by settings.js) ----
  const PRESET_MIN = [5, 10, 15, 30, 45, 60];
  fx.html = (page) => {
    if (page === 'eq') return `<div class="srow eq-card">${eqHtml(false)}</div>`;
    return `<div class="srow sl-card">${sleepHtml()}</div>`;
  };
  const sleepHtml = () => `<div class="sl-stat"></div>
      <div class="sl-grid">${PRESET_MIN.map((m) => `<button class="chip" data-sl="${m}">${m} min</button>`).join('')}<button class="chip" data-sl="track">End of this song</button></div>
      <div class="sl-custom"><input type="number" class="field sm" min="1" max="720" placeholder="Minutes" aria-label="Custom minutes"><button class="btn" data-sl="go">Start</button><button class="btn ghost" data-sl="off">Turn off</button></div>`;
  const sleepStat = () => MH.$$('.sl-stat').forEach((s) => { s.textContent = SL.on ? (SL.track ? 'Pausing at the end of this song' : 'Pausing in ' + label()) : 'Timer is off. Pick a time to pause playback.'; $('[data-sl=off]', s.parentNode).hidden = !SL.on; });
  function bindSleep(root, done = () => {}) {
    const inp = $('.sl-custom input', root), pick = (k) => {
      if (k === 'go') { const m = +inp.value; if (!(m >= 1 && m <= 720)) return MH.toast('Enter 1 to 720 minutes', 'err'); sleepStart(m); }
      else if (k === 'off') slStop(false); else if (k === 'track') sleepTrack(); else sleepStart(+k);
      done();
    };
    root.addEventListener('click', (e) => { const b = e.target.closest('[data-sl]'); if (b) pick(b.dataset.sl); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') pick('go'); });
    sleepStat();
  }
  MH.on('sleep', sleepStat);
  fx.bind = (page, root) => (page === 'eq' ? bindEq($('.eq-card', root)) : bindSleep($('.sl-card', root)));
  fx.eqSummary = () => (eq().on ? eq().preset : 'Off');
  fx.sleepMenu = sleepMenu;
  fx.sleepSummary = () => (!SL.on ? 'Off' : SL.track ? 'After this song' : label() + ' left');

  // ---- full-screen options button: visualizer, sleep timer and equalizer as pages of one panel ----
  const optBtn = $('#fOpts'), swt = (k, on, l) => `<button class="switch ${on ? 'on' : ''}" data-fo="${k}" role="switch" aria-checked="${!!on}" aria-label="${l}"><i></i></button>`;
  const optRow = (icon, l, sum, go, ctl) => `<div class="fo-r"><${go ? `button data-go="${go}"` : 'div'} class="fo-go">${MH.ic(icon)}<span><b>${l}</b><small data-sum="${icon}">${esc(sum)}</small></span>${go ? MH.ic('right', 'chev') : ''}</${go ? 'button' : 'div'}>${ctl}</div>`;
  const sums = () => ({ nation: S.nation ? 'Moving with the song' : 'Off', moon: fx.sleepSummary(), eq: fx.eqSummary() });
  function openOpts(first) {
    const NAME = { '': 'Player options', sleep: 'Sleep timer', eq: 'Equalizer' }, html = (k) => {
      const s = sums();
      return `<div class="fo-p">${k === 'eq' ? eqHtml(true) : k === 'sleep' ? sleepHtml()
        : optRow('nation', 'Visualizer', s.nation, '', swt('nation', S.nation, 'Visualizer')) + optRow('moon', 'Sleep timer', s.moon, 'sleep', '') + optRow('eq', 'Equalizer', s.eq, 'eq', swt('eq', eq().on, 'Equalizer'))}</div>`;
    };
    const mo = MH.popover(optBtn, 'fo', NAME[first], html(first)), focus = (sel) => $(sel, mo.body.parentNode).focus({ preventScroll: true });
    const go = (k, dir) => mo.swap(() => { mo.body.innerHTML = html(k); bind(k); }, dir);
    const bind = (k) => {
      const root = mo.body.firstChild; mo.head(NAME[k], k && (() => { go('', -1); focus(`[data-go=${k}]`); }));
      if (k === 'eq') bindEq(root); else if (k === 'sleep') bindSleep(root, MH.closeMenu);
      else root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-go]'), sw = e.target.closest('[data-fo]');
        if (b) { go(b.dataset.go, 1); focus('.mo-back'); }
        else if (sw) { if (sw.dataset.fo === 'eq') eqToggle(); else { S.nation = !S.nation; MH.saveSettings(); MH.emit('settings'); } }
      });
    };
    bind(first);
  }
  function syncOpts() {
    const s = sums(); optBtn.classList.toggle('act', !!(S.nation || SL.on || eq().on));
    MH.$$('.fo [data-sum]').forEach((el) => { el.textContent = s[el.dataset.sum]; });
    MH.$$('.fo [data-fo]').forEach((el) => { const on = el.dataset.fo === 'eq' ? eq().on : !!S.nation; el.classList.toggle('on', on); el.setAttribute('aria-checked', on); });
  }
  ['sleep', 'eq', 'settings'].forEach((n) => MH.on(n, syncOpts)); syncOpts();
  optBtn.addEventListener('click', () => openOpts(''));

  // ---- sleep chips ----
  const chips = ['mSleepChip', 'fSleepChip'].map((id) => $('#' + id));
  MH.on('sleep', () => chips.forEach((c) => { c.hidden = !SL.on; if (SL.on) c.textContent = (SL.track ? 'End of song' : label()); c.setAttribute('aria-label', 'Sleep timer, ' + label()); }));
  $('#mSleepChip').addEventListener('click', (e) => sleepMenu(e.currentTarget)); $('#fSleepChip').addEventListener('click', () => openOpts('sleep'));
})();
