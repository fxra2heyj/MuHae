(function () {
  'use strict';
  // Settings sub-page for the audio visualizer: master switch, live preview, presets, searchable grouped controls.
  const MH = window.MH, S = MH.settings, V = MH.VIZ, esc = MH.esc, $ = MH.$;
  const GROUPS = ['Style', 'Reactivity', 'Geometry', 'Color', 'Behaviour', 'Performance'];
  const NT_PREV = () => `<div class="nt-prev"><div class="nt-stage" id="ntStage"><div class="nt-disc">${MH.ic('note')}</div></div></div>`;
  const fmt = (sp, v) => (sp.k === 'vizSpinSpeed' ? (v ? String(v) : 'Off') : v + (sp.u || ''));
  let tm = 0;
  const emitSoon = () => { if (!tm) tm = requestAnimationFrame(() => { tm = 0; MH.emit('settings'); }); };
  const hay = (sp) => (sp.l + ' ' + sp.s + ' ' + sp.g).toLowerCase();
  const sw = (k, on, l) => `<button class="switch ${on ? 'on' : ''}" data-vk="${k}" role="switch" aria-checked="${!!on}" aria-label="${esc(l)}"><i></i></button>`;
  function row(sp) {
    const v = S[sp.k], left = `<div class="srow-t"><b>${esc(sp.l)}</b><span>${esc(sp.s)}</span></div>`;
    if (sp.t === 'range') return `<label class="srow slider vz-row" data-t="${esc(hay(sp))}" data-g="${sp.g}">${left}<input type="range" data-vr="${sp.k}" min="${sp.min}" max="${sp.max}" step="${sp.step}" value="${v}" aria-label="${esc(sp.l)}"><output>${fmt(sp, v)}</output></label>`;
    let c = '';
    if (sp.t === 'switch') c = sw(sp.k, v, sp.l);
    else if (sp.t === 'select') c = `<select class="sel" data-vk="${sp.k}" aria-label="${esc(sp.l)}">${sp.o.map(([a, b]) => `<option value="${a}" ${v === a ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
    else c = `<input type="color" class="vz-col" data-vk="${sp.k}" value="${v}" aria-label="${esc(sp.l)}">`;
    return `<div class="srow vz-row" data-t="${esc(hay(sp))}" data-g="${sp.g}">${left}<div class="srow-c">${c}</div></div>`;
  }
  function html() {
    const chips = V.PRESETS.map(([id, n]) => `<button class="vz-chip" data-vp="${id}">${n}</button>`).join('') + '<button class="vz-chip" data-vp="custom" disabled>Custom</button>';
    return `<div class="vz-page"><div class="slist vz-master"><div class="srow"><span class="tile t-purple">${MH.ic('eq')}</span><div class="srow-t"><b>Audio visualizer</b><span>Turn the visualizer around the cover on or off.</span></div><div class="srow-c">${sw('viz', S.viz !== false, 'Audio visualizer')}</div></div></div>
      <div class="vz-prev"><div class="vz-stage"><div class="vz-cover" id="vzCover">${MH.ic('note')}</div></div><div class="vz-cap" id="vzCap"></div></div>
      <div class="vz-bar" id="vzBar">${chips}<span class="grow"></span><button class="btn ghost" id="vzReset">Reset to defaults</button></div>
      <label class="searchbox">${MH.ic('search')}<input id="vzQ" type="search" placeholder="Search visualizer settings" autocomplete="off" aria-label="Search visualizer settings"></label>
      <div id="vzList">${GROUPS.map((g) => `<div class="sgroup-l" data-g="${g}">${g}</div><div class="slist" data-g="${g}">${V.SPEC.filter((s) => s.g === g).map(row).join('')}</div>`).join('')}</div><p class="set-empty" id="vzNone" hidden>No visualizer settings match your search.</p></div>`;
  }
  // Nation has its own page: same rows and search, none of the classic visualizer's controls
  const NT_SECTIONS = [
    ['Cover', 'Size CoverSpin Pulse Shake'],
    ['Reaction to sound', 'Sens Range BassStart Span Smooth Spatial'],
    ['Layers', 'Layers Height Sharp Reach Gap Delay Style Line Opacity Glow Spin'],
    ['Colors', 'Cover C1 C2 C3 C4 C5 C6 C7 C8'],
    ['Particles', 'Particles PSize PSpeed PBoost POpacity PColor'],
  ];
  const ntRows = () => NT_SECTIONS.map(([title, keys]) => `<div class="sgroup-l">${title}</div><div class="slist" data-g="Nation">${keys.split(' ').map((k) => {
    const s = V.BY['nation' + k]; return row({ ...s, l: s.l.replace(/^Nation: (.)/, (m, c) => c.toUpperCase()) });
  }).join('')}</div>`).join('');
  function nationHtml() {
    return `<div class="vz-page"><div class="slist vz-master"><div class="srow"><span class="tile t-purple">${MH.ic('disc')}</span><div class="srow-t"><b>Nation visualizer</b><span>Round cover with a layered ring in the full-screen player. It takes the audio visualizer's place while on.</span></div><div class="srow-c">${sw('nation', !!S.nation, 'Nation visualizer')}</div></div></div>
      ${NT_PREV()}
      <div class="vz-bar"><span class="grow"></span><button class="btn ghost" id="ntReset">Reset to defaults</button></div>
      <label class="searchbox">${MH.ic('search')}<input id="vzQ" type="search" placeholder="Search Nation settings" autocomplete="off" aria-label="Search Nation settings"></label>
      ${ntRows()}<p class="set-empty" id="vzNone" hidden>No Nation settings match your search.</p></div>`;
  }
  function bind(root, nation) {
    const pg = root.querySelector('.vz-page'), cap = $('#vzCap'), q = $('#vzQ');
    const capText = () => {
      if (!cap) return;
      cap.textContent = !MH.viz.wants() ? (S.viz === false ? 'The visualizer is switched off. The preview still shows your settings.' : 'The visualizer is off in Lite mode. The preview still shows your settings.')
        : MH.player.playing ? 'Live: reacting to the song that is playing.' : 'Sample spectrum. Play a song to see it react to the real audio.';
    };
    const sync = () => {
      const cur = V.preset();
      pg.querySelectorAll('.vz-chip').forEach((b) => { const on = b.dataset.vp === cur; b.classList.toggle('on', on); b.disabled = b.dataset.vp === 'custom' ? !on : false; });
      capText();
    };
    const fill = () => {
      pg.querySelectorAll('[data-vr]').forEach((i) => { i.value = S[i.dataset.vr]; i.nextElementSibling.textContent = fmt(V.BY[i.dataset.vr], S[i.dataset.vr]); });
      pg.querySelectorAll('select[data-vk]').forEach((s) => { s.value = S[s.dataset.vk]; s.dispatchEvent(new Event('mh-sync')); });
      pg.querySelectorAll('input[data-vk]').forEach((i) => { i.value = S[i.dataset.vk]; });
      pg.querySelectorAll('.switch[data-vk]').forEach((b) => { b.classList.toggle('on', !!S[b.dataset.vk]); b.setAttribute('aria-checked', !!S[b.dataset.vk]); });
    };
    const put = (k, v) => { S[k] = V.clamp(k, v); MH.saveSettings(); sync(); emitSoon(); };
    pg.addEventListener('click', (e) => {
      const b = e.target.closest('.switch[data-vk]');
      if (b) { const on = !S[b.dataset.vk]; put(b.dataset.vk, on); b.classList.toggle('on', on); b.setAttribute('aria-checked', on); return; }
      const c = e.target.closest('.vz-chip[data-vp]'); if (!c || c.dataset.vp === 'custom') return;
      Object.assign(S, V.PRESETS.find((p) => p[0] === c.dataset.vp)[2]); MH.saveSettings(); fill(); sync(); emitSoon();
    });
    pg.addEventListener('input', (e) => {
      const t = e.target;
      if (t.matches('input[data-vr]')) { put(t.dataset.vr, +t.value); t.nextElementSibling.textContent = fmt(V.BY[t.dataset.vr], S[t.dataset.vr]); }
      else if (t.matches('input[type=color][data-vk]')) put(t.dataset.vk, t.value);
    });
    pg.addEventListener('change', (e) => { if (e.target.matches('select[data-vk]')) put(e.target.dataset.vk, e.target.value); });
    $('#vzReset')?.addEventListener('click', () => { Object.keys(V.DEF).forEach((k) => { if (k !== 'viz' && !k.startsWith('nation')) S[k] = V.DEF[k]; }); MH.saveSettings(); MH.refreshRoute(); emitSoon(); });
    $('#ntReset')?.addEventListener('click', () => { Object.keys(V.DEF).forEach((k) => { if (k.startsWith('nation') && k !== 'nation') S[k] = V.DEF[k]; }); MH.saveSettings(); fill(); emitSoon(); });
    q.addEventListener('input', () => {
      const t = q.value.trim().toLowerCase(); let any = false;
      pg.querySelectorAll('.vz-row').forEach((r) => { const ok = !t || r.dataset.t.includes(t); r.hidden = !ok; any = any || ok; });
      pg.querySelectorAll('.slist[data-g]').forEach((l) => { const has = !!l.querySelector('.vz-row:not([hidden])'); l.hidden = !has; l.previousElementSibling.hidden = !has; });
      $('#vzNone').hidden = any; const pv = pg.querySelector('.nt-prev'); if (pv) pv.hidden = !!t;
    });
    if (nation) { MH.nation.preview.mount($('#ntStage')); return; }
    MH.on('state', capText);
    sync();
    MH.vizPreview.mount($('#vzCover'));
  }
  const index = () => V.SPEC.map((s) => (s.g === 'Nation' ? { page: 'nation', icon: 'disc', title: s.l, sum: s.s, where: 'Nation visualizer settings' } : { page: 'viz', icon: 'eq', title: s.l, sum: s.s, where: 'Audio visualizer settings' }));
  MH.vizUi = { html, nationHtml, bind, index };
})();
