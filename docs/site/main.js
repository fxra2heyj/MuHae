// Interactive previews. One clock drives them all: nothing runs while a preview is off screen, the tab is hidden or the page is paused.
'use strict';
{
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)], root = document.documentElement;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), io = (t) => t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
  const tween = (ms, fn) => {
    let id = 0, t0 = 0; if (calm.matches) { fn(1); return () => {}; }
    const f = (n) => { t0 ||= n; const t = Math.min(1, (n - t0) / (ms || 1)); fn(io(t)); if (t < 1) id = requestAnimationFrame(f); };
    id = requestAnimationFrame(f); return () => cancelAnimationFrame(id);
  };

  // ---- clock ----
  let playing = !calm.matches, raf = 0, last = 0;
  const views = {};
  const frame = (n) => {
    const dt = last ? Math.min(.05, (n - last) / 1000) : 0; last = n; raf = 0;
    let any = false; for (const k in views) { const v = views[k]; if (v.on && v.tick) { any = true; v.tick(dt); } }
    if (any && playing && !document.hidden) raf = requestAnimationFrame(frame); else last = 0;
  };
  const wake = () => { if (!raf && playing && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
  const setPlaying = (v) => {
    playing = v; root.classList.toggle('paused', !v); $$('[data-play]').forEach((b) => b.setAttribute('aria-label', v ? 'Pause' : 'Play'));
    $$('[data-v]').forEach((e) => e.classList.toggle('live', v && !!views[e.dataset.v]?.on)); wake();
  };
  addEventListener('visibilitychange', wake);
  const seen = new IntersectionObserver((es) => {
    for (const e of es) { (views[e.target.dataset.v] ||= {}).on = e.isIntersecting; e.target.classList.toggle('here', e.isIntersecting); e.target.classList.toggle('live', e.isIntersecting && playing); }
    wake();
  }, { rootMargin: '-2px' });

  // ---- lyrics: '*word' is the key word of a line ----
  class Lyrics {
    constructor(el, lines, onLine) { this.el = el; this.onLine = onLine; this.load(lines); }
    load(lines) {
      let t = .5; this.cur = -1; this.el.textContent = '';
      this.lines = lines.map((s) => {
        const ln = document.createElement('div'); ln.className = 'ln';
        const l = { el: ln, s: t, w: s.split(' ').map((w, i) => {
          const key = w[0] === '*', x = w.replaceAll('*', ''), el = document.createElement('span');
          el.className = key ? 'wd key' : 'wd'; el.textContent = el.dataset.w = x; el.style.setProperty('--n', x.length);
          if (i) ln.append(' '); ln.append(el);
          const d = .17 + x.length * .052, o = { el, s: t, e: t + d, st: -1 }; t += d + .05; return o;
        }) };
        t += .75; this.el.append(ln); return l;
      });
      this.len = t;
    }
    at(t) {
      const L = this.lines; let i = 0; while (i + 1 < L.length && t >= L[i + 1].s - .2) i++;
      if (i !== this.cur) {
        this.cur = i; L.forEach((l, k) => { l.el.classList.toggle('on', k === i); l.el.classList.toggle('past', k < i); if (k !== i) l.w.forEach((w) => this.word(w, k < i ? 2 : 0)); });
        this.onLine?.(L[i], i);
      }
      for (const w of L[i].w) { const st = t < w.s ? 0 : t < w.e ? 1 : 2; this.word(w, st); if (st === 1) w.el.style.setProperty('--p', ((t - w.s) / (w.e - w.s)).toFixed(3)); }
    }
    word(w, st) {
      if (w.st === st) return; w.st = st; w.el.classList.toggle('act', st === 1); w.el.classList.toggle('sung', st > 0); w.el.style.setProperty('--p', st === 2 ? 1 : 0);
    }
    voice(t) { for (const l of this.lines) for (const w of l.w) if (t >= w.s && t < w.e) return Math.sin((t - w.s) / (w.e - w.s) * Math.PI) ** .5; return 0; }
    mid(i) { return this.lines[i].w[2].s + .1; }
  }
  const center = (box, ly, share) => (l) => { ly.style.transform = `translate3d(0, ${Math.round(box.clientHeight * share - l.el.offsetTop - l.el.offsetHeight / 2)}px, 0)`; };

  // ---- hero player ----
  const SONGS = [
    ['Tidepool', ['This is how a line lights up', 'Every word waits for its turn', 'The room takes the color of the cover', 'Click any line to jump to it', 'Press next for another cover']],
    ['Clay Court', ['New cover, new colors', 'The background follows along', 'Long words fill more slowly than short ones', 'Small ones go by fast']],
    ['Orchard', ['Drag the bar to move through a song', 'The words keep up with you', 'Nothing on this page plays a sound', 'In the app, everything does']],
    ['Night Bus', ['Pause it and the page holds still', 'Play it and the words go on', 'This is the last of four covers', 'After this it starts again']],
  ];
  const mmss = (t) => `0:${String(Math.floor(t)).padStart(2, '0')}`;
  const album = $('#album'); let song = 0, pos = 0, shown = -1, swap = 0;
  const hly = new Lyrics($('#hly'), SONGS[0][1]), follow = center($('.hly'), $('#hly'), .46), seek = $('#seek'); hly.onLine = follow;
  const show = () => {
    hly.at(pos); $('#fill').style.transform = `scaleX(${pos / hly.len})`;
    const s = Math.floor(pos); if (s === shown) return; shown = s;
    $('#now').textContent = mmss(pos); seek.value = pos; seek.setAttribute('aria-valuetext', `${s} of ${Math.floor(hly.len)} seconds`);
  };
  const pick = (i, auto) => {
    song = (i + SONGS.length) % SONGS.length; pos = 0; shown = -1;
    const art = () => { root.dataset.t = song; album.classList.remove('swap'); }; clearTimeout(swap);   // the disc goes back in first, then the sleeve changes
    if (calm.matches || !playing || !views.hero.on) art(); else { album.classList.add('swap'); swap = setTimeout(art, 300); }
    hly.load(SONGS[song][1]); seek.max = hly.len; $('#len').textContent = mmss(hly.len); $$('#title, [data-title]').forEach((e) => { e.textContent = SONGS[song][0]; }); $$('#nth, [data-nth]').forEach((e) => { e.textContent = `Demo song ${song + 1} of ${SONGS.length}`; });
    for (const q of ['.pk', '.sl']) $$(q).forEach((b, k) => b.setAttribute('aria-pressed', k === song));
    if (!playing && !auto) pos = hly.mid(1);
    show();
  };
  views.hero = { tick(dt) { pos += dt; if (pos >= hly.len) pick(song + 1, true); else show(); } };
  $$('#next, [data-next]').forEach((b) => { b.onclick = () => pick(song + 1); }); $$('#prev, [data-prev]').forEach((b) => { b.onclick = () => pick(song - 1); });
  for (const q of ['.pk', '.sl']) $$(q).forEach((b, i) => { b.onclick = () => pick(i); });
  const meter = (box) => { let t = 4; const a = $('span', box), u = $('u', box); return (dt) => { t = (t + dt) % 17; u.style.transform = `scaleX(${t / 17})`; a.textContent = mmss(t); }; };
  seek.oninput = () => { pos = clamp(+seek.value, 0, hly.len - .05); show(); };
  $('#hly').onclick = (e) => { const l = hly.lines.find((x) => x.el.contains(e.target)); if (l) { pos = l.s + (playing ? -.1 : .35); show(); } };
  const hero = $('.hero'), win = $('.win');
  if (matchMedia('(hover: hover)').matches) {
    hero.addEventListener('pointermove', (e) => { if (calm.matches || !playing) return; win.style.setProperty('--rx', (e.clientX / innerWidth * 2 - 1).toFixed(3)); win.style.setProperty('--ry', (e.clientY / innerHeight * 2 - 1).toFixed(3)); }, { passive: true });
    hero.addEventListener('pointerleave', () => { win.style.setProperty('--rx', 0); win.style.setProperty('--ry', 0); });
  }

  // ---- lyrics styles ----
  const DESC = { classic: 'Smooth and simple', poster: 'Words fill the width like a gig poster', kinetic: 'One line at a time, words jump in', story: 'Soft book type that fades in', hand: 'Written out as it is sung', type: 'Typed letter by letter', karaoke: 'A ball bounces over the words', neon: 'Words switch on like a sign', chat: 'Lines arrive as messages' };
  const stage = $('#stage'), sly = $('#sly'), SL = new Lyrics(sly, ['This is how a *line* lights up', 'Every word *waits* for its turn', 'The color comes from the *cover*', 'Pick another *style* below']);
  let st = 0; const sfollow = center(stage, sly, .5); SL.onLine = sfollow;
  const fit = () => {
    SL.lines.forEach((l) => { l.el.style.fontSize = ''; });
    if (sly.dataset.s === 'poster') {
      const W = Math.min(stage.clientWidth * .96, stage.clientHeight * 2.3), ws = SL.lines.map((l) => { const a = l.w[0].el, b = l.w.at(-1).el; return b.offsetLeft + b.offsetWidth - a.offsetLeft; });
      SL.lines.forEach((l, i) => { l.el.style.fontSize = `${(W / ws[i]).toFixed(3)}em`; });
    }
    if (SL.cur >= 0) sfollow(SL.lines[SL.cur]);
  };
  let sw = 0;
  $('.styles').onchange = (e) => {
    const s = e.target.value; $('#sdesc').textContent = DESC[s]; clearTimeout(sw); sly.classList.add('hush');
    sw = setTimeout(() => { sly.dataset.s = s; sly.classList.toggle('fill', s === 'classic'); st = playing ? 0 : SL.mid(1); SL.cur = -1; fit(); SL.at(st); sly.offsetWidth; sly.classList.remove('hush'); }, calm.matches ? 0 : 190);
  };
  views.styles = { tick(dt) { st = (st + dt) % SL.len; SL.at(st); } };

  // ---- read along: the Korean line sets the time, the romanization under it follows ----
  const rd = $('#rd'), KO = new Lyrics($('#ko'), [$('#ko').textContent.trim()]), RO = new Lyrics($('#ro'), [$('#ro').textContent.trim()]); let rt = 0;
  KO.lines[0].w.forEach((w, i) => { w.s *= 1.9; w.e *= 1.9; Object.assign(RO.lines[0].w[i], { s: w.s, e: w.e }); });
  const RLEN = KO.lines[0].w.at(-1).e + 1.4, sing = () => { const t = 'k' in rd.dataset ? rt : 99; KO.at(t); RO.at(t); };
  const opt = (b, v) => { b.setAttribute('aria-pressed', v); rd.toggleAttribute(`data-${b.dataset.o}`, v); if (b.dataset.o === 'k') { rt = playing ? 0 : 2; sing(); } };
  $('#tools').onclick = (e) => { const b = e.target.closest('button'); if (b) opt(b, b.getAttribute('aria-pressed') !== 'true'); };
  views.read = { tick(dt) { if ('k' in rd.dataset) { rt = (rt + dt) % RLEN; sing(); } } };

  // ---- karaoke: the voice wave follows the words above it ----
  const KL = new Lyrics($('#kly'), ['The ball shows where you are', 'Lower the slider and sing it yourself', 'The music stays as loud as before']);
  const wav = $('#wav'), voc = $('#voc'); let kt = 0, gain = 1, kstop = () => {};
  const noise = (n) => { const x = Math.sin(n * 127.1) * 43758.5; return x - Math.floor(x); };
  const ctx = (c) => { const d = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); } const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); return [g, w, h]; };
  const bars = (g, x, y, w, h) => { g.beginPath(); g.roundRect(x, y - h / 2, w, h, w / 2); g.fill(); };
  const drawWaves = () => {
    const [g, w, h] = ctx(wav), step = 7, sec = .034, mid = w / 2, n0 = Math.floor(kt / sec), off = kt / sec - n0, half = Math.ceil(mid / step) + 1, c3 = getComputedStyle(root).getPropertyValue('--c3');
    for (let k = -half; k <= half; k++) {
      const n = n0 + k, x = mid + (k - off) * step, t = ((n * sec) % KL.len + KL.len) % KL.len, far = k > 0 ? .42 : 1;
      const v = KL.voice(t) * (.45 + .55 * noise(n)), beat = (n * sec) % .5, m = .2 + .62 * Math.exp(-beat * 7) + .25 * noise(n + 900);
      g.globalAlpha = far; g.fillStyle = c3; bars(g, x, h * .29, 3.5, Math.max(3.5, v * gain * h * .4));
      g.globalAlpha = far * .6; g.fillStyle = '#f5f5f7'; bars(g, x, h * .79, 3.5, Math.max(3.5, m * h * .38));
    }
    g.globalAlpha = 1;
  };
  const range = (el, out) => { el.style.setProperty('--f', `${(el.value - el.min) / (el.max - el.min) * 100}%`); out.textContent = `${el.value}%`; el.setAttribute('aria-valuetext', `${el.value}%`); };
  voc.oninput = () => {
    range(voc, $('#vocv')); $('#kmic').setAttribute('aria-pressed', voc.value < 100); kstop(); const a = gain, b = .05 + .95 * voc.value / 100;
    kstop = tween(180, (t) => { gain = a + (b - a) * t; if (!playing) drawWaves(); });
  };
  $('#kmic').onclick = () => { voc.value = voc.value < 100 ? 100 : 12; voc.oninput(); };
  views.kara = { tick(dt) { kt += dt; KL.at(kt % KL.len); drawWaves(); } };

  // ---- mini player ----
  const desk = $('#desk'), mini = $('#mini'), gl = $('.gl', mini), note = $('.note'), say = $('.say', mini);
  const SAY = ['Short line', 'A longer line makes a wider capsule', 'The words turn dark on a bright page', 'Then light again']; let si = 0, mt = 0, mx = 0, my = 0, mw = 300, mh = 76, mr = 38, wstop = () => {}, boxes = null;
  const place = () => {
    boxes ||= { W: desk.clientWidth, H: desk.clientHeight, n: [note.offsetLeft, note.offsetTop, note.offsetWidth, note.offsetHeight] };
    const { W, H, n } = boxes, h = mh; mx = clamp(mx, mw / 2 + 8, W - mw / 2 - 8); my = clamp(my, 8, H - h - 8);
    mini.style.transform = `translate3d(${(mx - mw / 2).toFixed(1)}px, ${my.toFixed(1)}px, 0)`;
    const ox = Math.max(0, Math.min(mx + mw / 2, n[0] + n[2]) - Math.max(mx - mw / 2, n[0])), oy = Math.max(0, Math.min(my + h, n[1] + n[3]) - Math.max(my, n[1]));
    const c = $('.code').offsetLeft, cov = Math.max(0, Math.min(mx + mw / 2, n[0] + n[2]) - c), under = my + h / 2 > $('.code').offsetTop ? cov : 0;   // the dark window lies over the notes
    mini.classList.toggle('dk', (ox - under) * oy > mw * h * .5);
  };
  // Liquid glass, a small version of static/js/lg_live.js: a displacement map of a rounded box, used through backdrop-filter. Only Chromium can draw it, the stylesheet blurs elsewhere.
  const LENS = !!window.chrome && CSS.supports('backdrop-filter', 'url(#x)') && !matchMedia('(prefers-reduced-transparency: reduce)').matches;
  const gls = $('#gls'), maps = new Map(), shared = new Map(), using = new Map(); let defs, own, fid = 0;
  const lensMap = (w, h, r) => {
    const key = `${w} ${h} ${r}`; if (maps.has(key)) return maps.get(key); if (maps.size > 24) maps.clear();
    const bevel = Math.min(r, 27), c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), im = g.createImageData(w, h), d = im.data;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
      const dx = x + .5 - clamp(x + .5, r, w - r), dy = y + .5 - clamp(y + .5, r, h - r), out = Math.hypot(dx, dy) || 1, t = clamp((r - out) / bevel, 0, 1), m = (1 - t) ** 2.4;
      d[i] = 128 - dx / out * m * 127; d[i + 1] = 128 - dy / out * m * 127; d[i + 2] = 128; d[i + 3] = 255;
    }
    g.putImageData(im, 0, 0); const img = new Image(); img.src = c.toDataURL(); const p = img.decode().catch(() => {}).then(() => img.src); maps.set(key, p); return p;
  };
  const filter = () => {
    defs ||= (() => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('aria-hidden', 'true'); s.style.cssText = 'position:absolute;width:0;height:0'; document.body.append(s); return s; })();
    const id = `lens${fid++}`, ch = [['r', 1.08, '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0'], ['g', 1, '0 0 0 0 0 0 1 0 0 0 0 0 0 0 0'], ['b', .92, '0 0 0 0 0 0 0 0 0 0 0 0 1 0 0']];
    defs.insertAdjacentHTML('beforeend', `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feImage x="0" y="0" preserveAspectRatio="none" result="m"/>${ch.map(([n, k, m]) => `<feDisplacementMap in="SourceGraphic" in2="m" data-k="${k}" xChannelSelector="R" yChannelSelector="G" result="d${n}"/><feColorMatrix in="d${n}" values="${m} 0 0 0 1 0" result="${n}"/>`).join('')}<feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="b" mode="screen"/></filter>`);
    const el = defs.lastElementChild; return { id, el, img: $('feImage', el) };
  };
  const fill = async (f, w, h, r) => { const id = f.job = (f.job || 0) + 1, src = await lensMap(w, h, r); if (id === f.job) for (const [k, v] of [['href', src], ['width', w], ['height', h]]) f.img.setAttribute(k, v); };
  // One amount for all glass. The blur is part of the style on purpose: changing it makes the browser read the filter again.
  const power = () => { const v = gls.value / 100; for (const [el, f] of using) { $$('feDisplacementMap', f.el).forEach((d) => d.setAttribute('scale', (d.dataset.k * v * 84).toFixed(1))); el.style.setProperty('--lens', `blur(${(4 - 3.6 * v).toFixed(1)}px) url(#${f.id}) saturate(1.35)`); } };
  // Surfaces that keep their size share one filter per size; a new one is made only when the size really changes.
  const glass = (box) => {
    const el = $('.gl', box); let wait = 0;
    const fit = async () => {
      const w = box.offsetWidth, h = box.offsetHeight; if (!w) return; const key = `${w} ${h}`; let f = shared.get(key);
      if (!f) { shared.set(key, f = filter()); f.ready = fill(f, w, h, Math.floor(Math.min(parseFloat(getComputedStyle(box).borderTopLeftRadius), h / 2))); }
      using.set(el, f); await f.ready; for (const [k, x] of shared) if (![...using.values()].includes(x)) { x.el.remove(); shared.delete(k); } power();
    };
    new ResizeObserver(() => { clearTimeout(wait); wait = setTimeout(fit, using.has(el) ? 120 : 0); }).observe(box);
  };
  if (!LENS) $('#glr').style.display = 'none';
  // The mini player changes shape all the time, so it stretches its own filter and swaps the map when it has arrived.
  const lens = async () => { if (!LENS) return; if (!own) { own = filter(); using.set(gl, own); } await fill(own, Math.round(mw), Math.round(mh), Math.round(mr)); power(); };
  const LOOK = { standard: [372, 126, 22], compact: [332, 58, 20], cover: [260, 260, 22] };
  const size = () => LOOK[mini.dataset.m] || [14 + 48 + 14 + $('.mt:not(.gone)', say).offsetWidth + 26, 76, 38];
  const set = (w, h, r) => {
    mw = w; mh = h; mr = r; Object.assign(mini.style, { width: `${w.toFixed(1)}px`, height: `${h.toFixed(1)}px`, borderRadius: `${r.toFixed(1)}px` });
    if (own) { own.img.setAttribute('width', w); own.img.setAttribute('height', h); } place();
  };
  const resize = () => {
    wstop(); const a = [mw, mh, mr], b = [...size()]; b[0] = Math.min(b[0], desk.clientWidth - 16);
    wstop = tween(520, (t) => { set(...a.map((v, i) => v + (b[i] - v) * t)); if (t === 1) lens(); });
  };
  let morph = 0;
  const look = (m) => {
    if (m === mini.dataset.m) return; clearTimeout(morph); mini.classList.add('morph'); $(`#looks [value="${m}"]`).checked = true;
    morph = setTimeout(() => { mini.dataset.m = m; resize(); morph = setTimeout(() => mini.classList.remove('morph'), calm.matches ? 0 : 230); }, calm.matches ? 0 : 140);
  };
  const line = (text) => {
    const o = $('.mt:not(.gone)', say), n = o.cloneNode(); n.textContent = text; n.classList.add('new'); o.classList.remove('new'); o.classList.add('gone'); say.prepend(n); setTimeout(() => o.remove(), 300);
    resize();
  };
  $('#looks').onchange = (e) => look(e.target.value); $('#mly').onclick = () => { look('lyrics'); mini.focus(); };
  const mbar = meter($('#mpb'));
  gls.oninput = () => { range(gls, $('#glv')); power(); };
  if (LENS) $$('.dock, .pill').forEach(glass);
  let grab = null;
  mini.onpointerdown = (e) => { if (e.button || e.target.closest('button')) return; grab = [e.clientX - mx, e.clientY - my]; mini.setPointerCapture(e.pointerId); };
  mini.onpointermove = (e) => { if (grab) { mx = e.clientX - grab[0]; my = e.clientY - grab[1]; place(); } };
  mini.onpointerup = mini.onpointercancel = () => { grab = null; };
  mini.onkeydown = (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d || e.target !== mini) return; e.preventDefault();
    const s = e.shiftKey ? 64 : 24; mx += d[0] * s; my += d[1] * s; place();
  };
  views.mini = { tick(dt) { mt += dt; mbar(dt); if (mt > 2.9) { mt = 0; if (mini.dataset.m === 'lyrics') line(SAY[si = (si + 1) % SAY.length]); } } };

  // ---- equalizer: presets from static/js/audiofx.js ----
  const PRE = { 'Flat': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'Bass Boost': [6, 5, 4, 2.5, 1, 0, 0, 0, 0, 0], 'Vocal': [-2, -2, -1, 1, 3, 4, 3, 1, 0, -1], 'Electronic': [5, 4, 1, 0, -2, 2, 1, 2, 4, 5], 'Acoustic': [4, 4, 3, 1, 2, 2, 3, 3, 3, 2] };
  const HZ = ['31', '62', '125', '250', '500', '1000', '2000', '4000', '8000', '16000'], spec = $('#spec'); let gains = [...PRE['Bass Boost']], et = 1.1, estop = () => {};
  $('#bands').innerHTML = HZ.map((f) => `<input type="range" min="-12" max="12" step=".5" aria-orientation="vertical" aria-label="${f} hertz">`).join('');
  $('#pre').innerHTML = Object.keys(PRE).map((n) => `<button type="button" aria-pressed="${n === 'Bass Boost'}">${n}</button>`).join('');
  const bands = $$('#bands input'), yOf = (v) => 11 + (1 - (v + 12) / 24) * 290;                       // where the 22px thumb sits in the 312px plot
  const curve = () => {
    const y = gains.map(yOf), p = (i) => y[clamp(i, 0, 9)], m = (i) => (p(i) - p(i - 1)) * (p(i + 1) - p(i)) > 0 ? (p(i + 1) - p(i - 1)) * .18 : 0; let d = `M0 ${y[0]}L50 ${y[0]}`;
    for (let i = 0; i < 9; i++) d += `C${50 + i * 100 + 36} ${(p(i) + m(i)).toFixed(1)} ${50 + i * 100 + 64} ${(p(i + 1) - m(i + 1)).toFixed(1)} ${150 + i * 100} ${p(i + 1).toFixed(1)}`;
    $('#cur').setAttribute('d', `${d}L1000 ${y[9]}`);
  };
  const say2 = (b, v) => b.setAttribute('aria-valuetext', `${v > 0 ? 'plus ' : v < 0 ? 'minus ' : ''}${Math.abs(v)} decibels`);
  const drawSpec = () => {
    const [g, w, h] = ctx(spec), n = Math.round(clamp(w / 15, 20, 50)), bw = w / n, kick = Math.exp(-(et % .5) * 6), hat = Math.exp(-((et + .25) % .5) * 9); g.fillStyle = 'rgba(255, 255, 255, .11)';
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1) * 9, k = Math.min(8, Math.floor(f)), db = gains[k] + (gains[k + 1] - gains[k]) * (f - k), u = f / 9;
      const lv = (.5 - u * .2) * (.55 + .5 * kick * (1 - u) ** 2 + .35 * hat * u + .17 * Math.sin(et * (2.1 + i % 5 * .55) + i * 1.7)), bh = clamp(lv * 10 ** (db / 22), .02, 1) * h;
      g.beginPath(); g.roundRect(i * bw + 2, h - bh, bw - 4, bh, [4, 4, 0, 0]); g.fill();
    }
  };
  const eqSet = (to, ms) => { estop(); const a = [...gains]; estop = tween(ms, (t) => { gains = a.map((v, i) => v + (to[i] - v) * t); bands.forEach((b, i) => { b.value = gains[i]; }); curve(); if (!playing) drawSpec(); if (t === 1) bands.forEach((b, i) => say2(b, to[i])); }); };
  const mark = (n) => $$('#pre button').forEach((b) => b.setAttribute('aria-pressed', b.textContent === n));
  $('#pre').onclick = (e) => { const b = e.target.closest('button'); if (b) { mark(b.textContent); eqSet(PRE[b.textContent], 420); } };
  $('#bands').oninput = (e) => { estop(); const i = bands.indexOf(e.target); gains[i] = +e.target.value; say2(e.target, gains[i]); mark(Object.keys(PRE).find((n) => PRE[n].every((v, k) => v === gains[k]))); curve(); if (!playing) drawSpec(); };
  views.eq = { tick(dt) { et += dt; drawSpec(); } };

  // ---- AI filter ----
  const rows = $$('#songs li'), order = (hide) => { let i = 0; rows.forEach((r) => { const off = hide && 'ai' in r.dataset; r.classList.toggle('off', off); r.style.setProperty('--i', i); if (!off) i++; }); return i; };
  order(false); $('#aisw').checked = false;
  $('#aisw').onchange = (e) => { const n = order(e.target.checked); $('#count').textContent = e.target.checked ? `${n} songs in the queue, ${rows.length - n} hidden` : `${n} songs in the queue`; };

  // ---- playlists from Spotify, Discord card ----
  const imp = $('#imp'); let istop = () => {}, iwait = 0;
  const bring = () => {
    istop(); clearTimeout(iwait); imp.classList.remove('done'); $('#found').textContent = '0 of 45 found';
    iwait = setTimeout(() => { imp.classList.add('done'); istop = tween(1900, (t) => { $('#found').textContent = `${Math.round(42 * t)} of 45 found`; }); }, calm.matches ? 0 : 1000);
  };
  $('#again').onclick = bring;
  new IntersectionObserver((es, o) => { if (es.some((e) => e.isIntersecting)) { o.disconnect(); bring(); } }, { threshold: .6 }).observe(imp);
  $('#dcs').onchange = (e) => $('#dc').classList.toggle('sp', e.target.value === 'sp');
  $('#dc2').checked = true; $('#dc2').onchange = (e) => $('#dc').classList.toggle('one', !e.target.checked);
  views.dc = { tick: meter($('#dpb')) };

  // ---- start ----
  $$('[data-play]').forEach((b) => { b.onclick = () => setPlaying(!playing); });
  $$('.sing').forEach((h) => { h.innerHTML = h.textContent.split(' ').map((w, i) => `<span class="hw" style="--i:${i}">${w}</span>`).join(' '); });
  const once = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('lit', 'seen'); once.unobserve(e.target); } }), { rootMargin: '0px 0px -14% 0px' });
  $$('.sing, .rv').forEach((e) => once.observe(e));
  seek.max = hly.len; $('#len').textContent = mmss(hly.len); voc.value = 100; gls.value = 80; range(voc, $('#vocv')); range(gls, $('#glv'));
  $('.styles input').checked = $('#dcs input').checked = $('#looks [value="lyrics"]').checked = true; opt($('[data-o="tr"]'), false); sing();
  pos = hly.mid(1); st = SL.mid(1); kt = KL.mid(0); show(); SL.at(st); KL.at(kt); eqSet(gains, 0); curve(); bands.forEach((b, i) => { b.value = gains[i]; }); drawWaves(); drawSpec();
  mx = desk.clientWidth * .58; my = desk.clientHeight * .13; set(Math.min(size()[0], desk.clientWidth - 16), 76, 38); lens();
  let rw = innerWidth; addEventListener('resize', () => { if (innerWidth === rw) return; rw = innerWidth; boxes = null; fit(); follow(hly.lines[hly.cur]); drawWaves(); drawSpec(); resize(); });
  setPlaying(playing); $$('[data-v]').forEach((e) => seen.observe(e));

  // The button goes straight to the newest installer; without the answer it opens the release page.
  const get = async () => {
    const r = await (await fetch('https://api.github.com/repos/fxra2heyj/MuHae/releases/latest')).json();
    const a = (r.assets || []).find((x) => /^MuHae-Setup.*\.exe$/.test(x.name) && x.browser_download_url.startsWith('https://github.com/fxra2heyj/MuHae/')); if (!a) return;
    $$('[data-get]').forEach((b) => { b.href = a.browser_download_url; });
    $('[data-ver]').textContent = `Version ${r.tag_name.replace(/^v/, '')}, ${Math.round(a.size / 1048576)} MB. Windows 10 and 11.`;
  };
  const load = () => get().catch(() => {}); document.readyState === 'complete' ? load() : addEventListener('load', load);
}
