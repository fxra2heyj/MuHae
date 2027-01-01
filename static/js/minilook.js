// Look of the always-on-top mini player. The pure part is shared by that window (templates/mini.html) and the app; the rest is its settings page.
// The choices live in MH.settings.miniWin (only what differs from Standard), the lyrics view in localStorage muhae.miniLy. Every open page hears both through the storage event.
(function () {
  'use strict';
  const LAYS = ['card', 'row', 'cover'];
  // card: has no effect in the lyrics view. win: how the window behaves, not part of a preset.
  const OPTS = [
    { group: 'Look' },
    { k: 'z', t: 'select', def: 1, title: 'Size', sum: '', opts: [[0.85, 'Small'], [1, 'Medium'], [1.25, 'Large']] },
    { k: 'bg', t: 'select', def: 'auto', title: 'Background', sum: 'See-through glass bends the screen behind the player and needs Liquid glass. Windows then leaves the mini player out of screenshots and screen sharing.', opts: [['see', 'See-through glass'], ['auto', 'Album cover'], ['album', 'Album color'], ['dark', 'Solid dark']] },
    { k: 'op', t: 'range', def: 100, title: 'Background opacity', sum: 'Lower lets the screen behind it through. Not used by see-through glass.', min: 40, max: 100, step: 5, unit: '%' },
    { k: 'r', t: 'range', def: 22, title: 'Rounded corners', sum: '', min: 0, max: 30, step: 1, unit: 'px' },
    { group: 'Controls' },
    { k: 'hov', t: 'toggle', def: false, card: 1, title: 'Show controls only on hover', sum: 'The lyrics view always works this way.' },
    { k: 'pn', t: 'toggle', def: true, title: 'Previous and next', sum: '' },
    { k: 'bar', t: 'toggle', def: true, card: 1, title: 'Progress bar', sum: '' },
    { k: 'vol', t: 'toggle', def: false, card: 1, title: 'Volume', sum: '' },
    { k: 'sh', t: 'toggle', def: true, card: 1, title: 'Shuffle', sum: '' },
    { k: 'rp', t: 'toggle', def: true, card: 1, title: 'Repeat', sum: '' },
    { k: 'lk', t: 'toggle', def: true, card: 1, title: 'Like', sum: '' },
    { k: 'ly', t: 'toggle', def: true, card: 1, title: 'Lyrics button', sum: 'Switches to the lyrics view.' },
    { group: 'Lyrics' },
    { k: 'line', t: 'toggle', def: false, card: 1, title: 'Current lyrics line', sum: 'Adds the line being sung under the player.' },
    { k: 'fs', t: 'range', def: 100, title: 'Lyrics text size', sum: '', min: 80, max: 130, step: 5, unit: '%' },
    { group: 'Window' },
    { k: 'top', t: 'toggle', def: true, win: 1, title: 'Always on top', sum: 'Keep it above other windows.' },
    { k: 'snap', t: 'toggle', def: false, win: 1, title: 'Snap to screen edges', sum: 'Drop it near an edge and it lines up with it.' },
  ];
  const ROWS = OPTS.filter((o) => o.k), DEF = { lay: 'card', ...Object.fromEntries(ROWS.map((o) => [o.k, o.def])) };
  const CARD = ['lay', ...ROWS.filter((o) => o.card).map((o) => o.k)], WIN = ROWS.filter((o) => o.win).map((o) => o.k);
  const PRESETS = [['standard', 'Standard', {}], ['compact', 'Compact', { lay: 'row', sh: false, rp: false }], ['cover', 'Big cover', { lay: 'cover', hov: true }], ['lyrics', 'Lyrics', {}]];
  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
  const L = window.MiniLook = {
    DEF, PRESETS,
    // Saved choices over the defaults; anything unknown or out of range becomes the default.
    of(raw) {
      const c = { ...DEF }, s = raw && typeof raw === 'object' ? raw : {}; if (LAYS.includes(s.lay)) c.lay = s.lay;
      for (const o of ROWS) {
        const v = s[o.k];
        if (o.t === 'toggle' ? typeof v === 'boolean' : o.t === 'select' ? v !== 'see' && o.opts.some(([x]) => x === v) : Number.isFinite(v)) c[o.k] = o.t === 'range' ? Math.max(o.min, Math.min(o.max, v)) : v;
      }
      return c;
    },
    diff: (c) => pick(c, Object.keys(DEF).filter((k) => c[k] !== DEF[k])),
    // Choosing a preset keeps how the window behaves; Lyrics also keeps the player it goes back to.
    use(raw, id) { const c = L.of(raw); return L.diff({ ...DEF, ...pick(c, id === 'lyrics' ? [...WIN, ...CARD] : WIN), ...PRESETS.find((p) => p[0] === id)[2] }); },
    name(raw, lyr) {
      const c = L.of(raw), keys = Object.keys(DEF).filter((k) => !WIN.includes(k) && !(lyr && CARD.includes(k)));
      const hit = PRESETS.find(([id, , o]) => (id === 'lyrics') === !!lyr && keys.every((k) => c[k] === ({ ...DEF, ...o })[k])); return hit ? hit[0] : 'custom';
    },
    // Size of the player in css px before zoom. line: whether there is a lyrics line to show.
    dims(c, line) {
      const ln = line ? Math.round(20 * c.fs / 100) + 8 : 0;
      if (c.lay === 'cover') return { w: 260, h: 260 + ln, ln };
      if (c.lay === 'row') return { w: 276 + (c.pn ? 64 : 0) + (c.sh ? 30 : 0) + (c.rp ? 30 : 0) + (c.ly ? 28 : 0) + (c.lk ? 28 : 0) + (c.vol ? 108 : 0), h: 54 + ln, ln };
      return { w: 372, h: 126 + (c.vol ? 24 : 0) + ln, ln };
    },
  };
  const MH = window.MH; if (!MH) return;

  // ---- Settings > Desktop > Mini player window ----
  const S = MH.settings, esc = MH.esc, $ = MH.$;
  const lyr = () => MH.store.get('miniLy', 0) === 1;
  const val = (o, c) => (o.k === 'bg' && c.bg === 'auto' && S.miniSee ? 'see' : c[o.k]);
  const box = (x, y, w, h, r, a) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="#fff" fill-opacity="${a}"/>`, dots = (x, y) => [0, 9, 18].map((d) => `<circle cx="${x + d}" cy="${y}" r="${d === 9 ? 3 : 1.8}" fill="#fff" fill-opacity=".85"/>`).join('');
  const PIC = {
    standard: box(12, 13, 72, 26, 6, 0.16) + box(15, 16, 20, 20, 4, 0.5) + box(39, 18, 26, 3, 1.5, 0.85) + box(39, 24, 40, 2, 1, 0.4) + dots(50, 32),
    compact: box(8, 19, 80, 14, 5, 0.16) + box(10, 21, 10, 10, 3, 0.5) + box(24, 24.5, 24, 3, 1.5, 0.85) + dots(62, 26),
    cover: box(27, 5, 42, 42, 7, 0.34) + box(32, 31, 22, 3, 1.5, 0.9) + box(32, 38, 32, 2, 1, 0.6),
    lyrics: box(12, 17, 72, 18, 9, 0.16) + box(16, 21, 10, 10, 3, 0.5) + box(31, 21.5, 44, 3.5, 1.75, 0.9) + box(31, 28, 28, 2.5, 1.25, 0.4),
  };
  function control(o, c) {
    const v = val(o, c), at = `data-mw="${o.k}" aria-label="${esc(o.title)}"`;
    if (o.t === 'toggle') return `<button class="switch ${v ? 'on' : ''}" ${at} role="switch" aria-checked="${v}"><i></i></button>`;
    if (o.t === 'select') return `<select class="sel" ${at}>${o.opts.map(([x, t]) => `<option value="${x}" ${x === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
    return `<input type="range" ${at} min="${o.min}" max="${o.max}" step="${o.step}" value="${v}"><output>${v}${o.unit}</output>`;
  }
  const row = (o, c) => o.group ? `</div><div class="sgroup-l">${o.group}</div><div class="slist">`
    : `<div class="srow${o.t === 'range' ? ' range' : ''}" data-mr="${o.k}"><div class="srow-t"><b>${o.title}</b>${o.sum ? `<span>${o.sum}</span>` : ''}</div>${o.t === 'range' ? control(o, c) : `<div class="srow-c">${control(o, c)}</div>`}</div>`;
  const rows = () => { const c = L.of(S.miniWin); return `<div>${OPTS.map((o) => row(o, c)).join('')}</div>`; };
  // Which preset this is, and which options do nothing right now.
  function mark() {
    const c = L.of(S.miniWin), ly = lyr(), id = S.miniSee ? L.name(S.miniWin, ly) : 'custom', see = val({ k: 'bg' }, c) === 'see';
    MH.$$('[data-mp]').forEach((b) => { const on = b.dataset.mp === id; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    $('#mwName').textContent = id === 'custom' ? 'Custom' : PRESETS.find((p) => p[0] === id)[1];
    ROWS.forEach((o) => { const off = (o.card && ly) || (o.k === 'op' && see) || (o.k === 'fs' && !ly && !c.line), el = $(`[data-mr="${o.k}"]`); el.classList.toggle('mw-off', !!off); el.inert = !!off; });
  }
  function save(next) { S.miniWin = L.diff(L.of(next)); MH.saveSettings(); mark(); }
  function set(o, v) {
    if (o.k === 'bg') { if (v === 'see' || v === 'auto') S.miniSee = v === 'see'; save({ ...S.miniWin, bg: v === 'see' ? 'auto' : v }); MH.emit('settings'); } else save({ ...S.miniWin, [o.k]: v });
  }
  const redraw = () => { $('#mwRows').innerHTML = rows(); mark(); };
  const apply = (next, ly) => { S.miniSee = true; MH.store.set('miniLy', ly ? 1 : 0); save(next); MH.emit('settings'); redraw(); };
  window.addEventListener('storage', (e) => { if (e.key === 'muhae.miniLy' && $('#mwRows')) mark(); });   // the lyrics button of the player itself
  MH.miniLook = {
    index: () => [['Mini player presets', 'Standard, Compact, Big cover, Lyrics'], ['See-through mini player', 'Glass that bends the screen behind it'], ...ROWS.map((o) => [o.title, o.sum])].map(([title, sum]) => ({ page: 'miniwin', icon: 'monitor', title, sum, where: 'Mini player window' })),
    html: () => `<div class="gl-prev mw-prev"><iframe src="/mini?preview" title="Preview of the mini player"></iframe></div>
      <div class="slist"><div class="srow"><div class="srow-t"><b>Preset</b><span id="mwName" role="status"></span></div><button class="btn ghost" id="mwReset">Reset</button></div>
      <div class="lst-g mw-g" role="radiogroup" aria-label="Mini player preset">${PRESETS.map(([id, t]) => `<button class="lst" data-mp="${id}" role="radio"><svg viewBox="0 0 96 52" aria-hidden="true">${PIC[id]}</svg><b>${t}</b></button>`).join('')}</div></div>
      <div id="mwRows">${rows()}</div>`,
    bind(root) {
      const opt = (el) => ROWS.find((o) => o.k === el.dataset.mw);
      root.addEventListener('click', (e) => {
        const p = e.target.closest('[data-mp]'), b = e.target.closest('.switch[data-mw]');
        if (p) apply(L.use(S.miniWin, p.dataset.mp), p.dataset.mp === 'lyrics');
        if (b) { const v = !b.classList.contains('on'); b.classList.toggle('on', v); b.setAttribute('aria-checked', v); set(opt(b), v); }
      });
      root.addEventListener('change', (e) => { if (e.target.matches('select[data-mw]')) { const o = opt(e.target); set(o, o.opts.find(([x]) => String(x) === e.target.value)[0]); } });
      root.addEventListener('input', (e) => { if (e.target.matches('input[data-mw]')) { const o = opt(e.target); set(o, +e.target.value); e.target.nextElementSibling.textContent = e.target.value + o.unit; } });
      $('#mwReset').addEventListener('click', () => apply({}, false));
      mark();
    },
  };
})();
