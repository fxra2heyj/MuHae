// Settings > Playback > Lyrics: providers, behaviour, display and a live preview. State lives in MH.settings (lyx + older ly* keys).
(function () {
  'use strict';
  const MH = window.MH, L = MH.lyrics, S = MH.settings, esc = MH.esc, $ = MH.$;
  if (!L) return;
  const SYN = L.SYNC, RANK = { syllable: 4, word: 3, line: 2, plain: 1 }, SPEED = { instant: 0, fast: 1, medium: 2, slow: 3 };
  const results = {};                      // provider id -> last Test result shown in the list
  let root = null, applyT = 0, stats = null, dirInfo = null;

  const LANGS = [['en', 'English'], ['id', 'Indonesian'], ['es', 'Spanish'], ['pt', 'Portuguese'], ['fr', 'French'], ['de', 'German'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh-CN', 'Chinese (Simplified)'], ['ru', 'Russian'], ['ar', 'Arabic']];
  const MODES = [['orig', 'Original only'], ['roman', 'Original + romanization'], ['tr', 'Original + translation'], ['both', 'Original + romanization + translation'], ['romaji', 'Romanization only']];
  const modeNow = () => (S.lyMode === 'romaji' ? 'romaji' : S.lyMode === 'both' ? (S.lyTr ? 'both' : 'roman') : (S.lyTr ? 'tr' : 'orig'));

  // One entry per simple setting: drives the page, the search index and the generic binding.
  // top: stored as S[key]; otherwise S.lyx[key] via L.cfg. back: changes which lyrics the backend returns (re-fetch). dep: dimmed while that toggle is off.
  const px = (u) => (v) => v + u;
  const SPEC = [
    { sec: 'behaviour', id: 'sync', key: 'sync', t: 'select', back: 1, title: 'Preferred sync level', sum: 'Stop looking once lyrics this detailed are found. Syllable and Word follow the singing, Line shows one line at a time, Any takes the first result.', opts: [['syllable', 'Syllable'], ['word', 'Word'], ['line', 'Line'], ['any', 'Any']] },
    { sec: 'behaviour', id: 'strat', key: 'strat', t: 'select', back: 1, title: 'Fallback strategy', sum: 'Race asks every provider at once and is fastest. In order asks one at a time by priority, so fewer requests are made.', opts: [['parallel', 'Race in parallel'], ['sequential', 'One by one, in priority order']] },
    { sec: 'behaviour', id: 'to', key: 'to', t: 'range', back: 1, title: 'Provider timeout', sum: 'How long to wait for a single provider before giving up on it.', min: 1.5, max: 15, step: 0.5, fmt: px('s') },
    { sec: 'behaviour', id: 'total', key: 'total', t: 'range', back: 1, title: 'Overall timeout', sum: 'The longest the whole search may take.', min: 4, max: 30, step: 1, fmt: px('s') },
    { sec: 'behaviour', id: 'min', key: 'min', t: 'select', back: 1, title: 'Minimum quality', sum: 'Ignore anything below this. Word-synced only may leave many songs without lyrics.', opts: [['any', 'Any (plain text allowed)'], ['line', 'Line-synced or better'], ['word', 'Word-synced only']] },
    { sec: 'behaviour', id: 'prefer', top: 1, key: 'lyPrefer', t: 'toggle', back: 1, title: 'Prefer synced over plain', sum: 'Pick lyrics that scroll with the song over plain text, even from a lower-priority provider. Off follows your provider order strictly.' },
    { sec: 'behaviour', id: 'orig', key: 'orig', t: 'toggle', back: 1, title: 'Prefer original language', sum: 'For songs in Korean, Japanese, Chinese or Russian, skip copies written in Latin letters when an original-script version exists.' },
    { sec: 'behaviour', id: 'inst', key: 'inst', t: 'toggle', back: 1, title: 'Skip instrumental notice lines', sum: 'Hide lines like [Instrumental], Interlude or music notes.' },
    { sec: 'behaviour', id: 'credit', key: 'credit', t: 'toggle', back: 1, title: 'Hide credit lines', sum: 'Hide lines such as Lyrics by, Composer, Arranger (also in Chinese, Japanese and Korean).' },
    { sec: 'behaviour', id: 'preload', top: 1, key: 'lyPreload', t: 'toggle', title: 'Prefetch lyrics for upcoming songs', sum: 'Fetch lyrics ahead of time so they appear instantly. Starts when the current song is 20% in.' },
    { sec: 'behaviour', id: 'pre', key: 'pre', t: 'range', dep: 'preload', title: 'Songs to prefetch', sum: 'How many upcoming songs to prepare.', min: 1, max: 3, step: 1, fmt: px('') },
    { sec: 'behaviour', id: 'cache', key: 'cache', t: 'toggle', back: 1, title: 'Cache lyrics on this computer', sum: 'Keep found lyrics so repeat plays are instant and work with a weak connection.' },
    { sec: 'behaviour', id: 'ttl', key: 'ttl', t: 'range', dep: 'cache', title: 'Keep cached lyrics for', sum: 'Older entries are removed automatically.', min: 1, max: 90, step: 1, fmt: px(' days') },
    { sec: 'behaviour', id: 'cmax', key: 'cmax', t: 'range', dep: 'cache', title: 'Cache size limit', sum: 'The oldest lyrics are removed first.', min: 50, max: 3000, step: 50, fmt: px(' songs') },
    { sec: 'behaviour', id: 'remember', top: 1, key: 'lpRemember', t: 'toggle', title: 'Remember lyrics panel', sum: 'Reopen the lyrics panel on the right the next time MuHae starts.' },

    { sec: 'display', id: 'style', key: 'style', t: 'style', title: 'Lyrics style', sum: 'Typography and motion of the lyrics. The color comes from the album cover.' },
    { sec: 'display', id: 'fs', top: 1, key: 'lyFs', t: 'range', title: 'Text size', sum: 'Also available as A- and A+ above the lyrics.', min: 18, max: 52, step: 2, fmt: px('px') },
    { sec: 'display', id: 'sp', key: 'sp', t: 'range', title: 'Line spacing', sum: 'Space above and below every line.', min: 0, max: 24, step: 1, fmt: px('px') },
    { sec: 'display', id: 'align', top: 1, key: 'lyAlign', t: 'select', title: 'Alignment', sum: 'Align the lyrics to the left or center them.', opts: [['left', 'Left'], ['center', 'Center']] },
    { sec: 'display', id: 'scale', classic: 1, key: 'scale', t: 'range', title: 'Active line scale', sum: 'Classic style only. How large the line being sung is. Other lines stay smaller.', min: 90, max: 120, step: 1, fmt: px('%') },
    { sec: 'display', id: 'blur', classic: 1, key: 'blur', t: 'range', title: 'Inactive line blur', sum: 'Classic style only. Blur added for every line away from the current one. 0 keeps all lines sharp.', min: 0, max: 2.5, step: 0.1, fmt: (v) => (+v).toFixed(1) + 'px' },
    { sec: 'display', id: 'dim', key: 'dim', t: 'range', title: 'Inactive line opacity', sum: 'How visible the lines that are not being sung are.', min: 20, max: 80, step: 1, fmt: px('%') },
    { sec: 'display', id: 'wipe', classic: 1, key: 'wipe', t: 'select', title: 'Word highlight', sum: 'Classic style only. Fill sweeps each word as it is sung, Glow lights it up, Line only highlights the whole line at once.', opts: [['fill', 'Fill sweep'], ['glow', 'Glow'], ['none', 'Line only']] },
    { sec: 'display', id: 'speed', key: 'speed', t: 'range', title: 'Animation speed', sum: 'Speed of line transitions and scrolling. 100% is the default.', min: 50, max: 200, step: 5, fmt: px('%') },
    { sec: 'display', id: 'lift', classic: 1, key: 'lift', t: 'toggle', title: 'Syllable lift', sum: 'Classic style only. Raise the word being sung slightly, like karaoke.' },
    { sec: 'display', id: 'mode', t: 'mode', title: 'Extra text under lyrics', sum: 'Show romanization, a translation, both, or only romanization when the provider has it.' },
    { sec: 'display', id: 'lang', top: 1, key: 'lyLang', t: 'select', title: 'Translate to', sum: 'Language used for translations and the Translate button above the lyrics.', opts: LANGS },
    { sec: 'display', id: 'src', key: 'showSrc', t: 'toggle', title: 'Show provider credit', sum: 'Show which provider the lyrics came from at the end of the lyrics.' },
    { sec: 'display', id: 'off', t: 'offset', title: 'Sync offset', sum: 'Shift lyrics earlier or later for every song. Use the buttons above the lyrics for a single song.' },
    { sec: 'display', id: 'offmem', key: 'offMem', t: 'toggle', title: 'Remember offset per song', sum: 'Save the offset you set above the lyrics separately for each song.' },
  ];
  L.STYLES = [['classic', 'Classic', 'Smooth and simple'], ['poster', 'Poster', 'Words fill the width like a gig poster'], ['kinetic', 'Kinetic', 'One line at a time, words jump in'],
    ['story', 'Story', 'Soft book type that fades in'], ['hand', 'Handwritten', 'Written out as it is sung'], ['type', 'Typewriter', 'Typed letter by letter'],
    ['karaoke', 'Karaoke', 'Two lines and a bouncing ball'], ['neon', 'Neon', 'A sign that lights up word by word'], ['chat', 'Chat', 'Lines arrive as messages, duets on both sides']];
  const tiles = () => `<div class="lst-g" role="radiogroup" aria-label="Lyrics style">${L.STYLES.map(([id, n, d]) => `<button class="lst${L.cfg('style') === id ? ' on' : ''}" data-lst="${id}" role="radio" aria-checked="${L.cfg('style') === id}" title="${esc(d)}"><b>${n}</b></button>`).join('')}</div>`;
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lst]'); if (!b) return;
    L.setCfg('style', b.dataset.lst); MH.emit('settings');
    document.querySelectorAll('[data-lst]').forEach((x) => { const on = x.dataset.lst === b.dataset.lst; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
    document.querySelectorAll('[data-classic]').forEach((x) => x.classList.toggle('dis', b.dataset.lst !== 'classic'));
    if (root && root.isConnected) deps();
  });
  const SPECS = new Map(SPEC.map((r) => [r.id, r]));
  const val = (r) => (r.top ? S[r.key] : L.cfg(r.key));
  const store = (r, v) => { if (r.top) { S[r.key] = v; MH.saveSettings(); } else L.setCfg(r.key, v); };

  const IDX = [['Providers', 'Enable, order and test every lyrics source'], ['Lyrics presets', 'Best quality, Fastest, Local files first, Privacy-minded, Synced only'], ['Reset provider order', 'Restore the default priority'],
    ['Enable or disable all providers', 'Switch every source on or off'], ['Local lyrics folder', 'Folder with .lrc, .ttml and .txt files'], ['Lyrics cache', 'Size, clear cache'], ['Live lyrics preview', 'See text size, spacing, blur and highlight']];
  L.searchIndex = () => [...IDX, ...SPEC.map((r) => [r.title, r.sum]), ...((L.provs || []).map((p) => [p.label, 'Lyrics provider. ' + (p.desc || '')]))];

  // ---------- html ----------
  const sw = (id, on, label) => `<button class="switch ${on ? 'on' : ''}" data-ls="${id}" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}"><i></i></button>`;
  const rowOf = (r, ctl, cls = '') => `<div class="srow lys-r ${cls}" data-row="${r.id}"><div class="srow-t"><b>${esc(r.title)}</b><span>${esc(r.sum)}</span></div><div class="srow-c">${ctl}</div></div>`;
  function control(r) {
    if (r.t === 'style') return tiles();
    if (r.t === 'toggle') return sw(r.id, val(r), r.title);
    if (r.t === 'select') return `<select class="sel" data-ls="${r.id}" aria-label="${esc(r.title)}">${r.opts.map(([v, l]) => `<option value="${v}" ${String(val(r)) === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    if (r.t === 'range') { const v = val(r); return `<input type="range" data-ls="${r.id}" min="${r.min}" max="${r.max}" step="${r.step}" value="${v}" aria-label="${esc(r.title)}"><output>${esc(r.fmt(v))}</output>`; }
    if (r.t === 'mode') return `<select class="sel" data-ls="mode" aria-label="${esc(r.title)}">${MODES.map(([v, l]) => `<option value="${v}" ${modeNow() === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    if (r.t === 'offset') { const v = L.cfg('offG'); return `<div class="lys-off"><button class="btn" data-off="-0.1" aria-label="0.1 seconds earlier">-0.1</button><output id="lysOffV">${fmtOff(v)}</output><button class="btn" data-off="0.1" aria-label="0.1 seconds later">+0.1</button><button class="btn ghost" data-off="0">Reset</button></div>`; }
    return '';
  }
  const fmtOff = (v) => (v > 0 ? '+' : '') + v.toFixed(1) + 's';
  const rows = (sec) => SPEC.filter((r) => r.sec === sec).map((r) => rowOf(r, control(r), r.t === 'range' ? 'range' : r.t === 'style' ? 'lst-row' : '')).join('');

  const hue = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
  const ago = (ts) => { const m = Math.max(0, Math.round((Date.now() / 1000 - ts) / 60)); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  function badge(p) {
    const h = p.health;
    if (!p.available) return ['warn', 'Needs token', 'Add your Apple Music media-user-token to use this provider.'];
    if (!h) return ['mut', 'Not tested yet', 'Press Test to check this provider.'];
    const when = h.ts ? ' - ' + ago(h.ts) : '';
    if (h.status === 'error' || h.status === 'timeout') return ['bad', 'Failed', `${h.status === 'timeout' ? 'Timed out' : 'Error: ' + (h.err || 'no response')}${when}`];
    if (h.ms >= 3000 || (h.avg || 0) >= 3000) return ['warn', 'Slow', `${h.ms} ms${when}`];
    return ['ok', h.status === 'miss' ? 'No match' : 'Working', `${h.ms} ms${when}`];
  }
  function providerHtml(p, i, n) {
    const off = (S.lyOff || []).includes(p.id), [bk, bt, tip] = badge(p), r = results[p.id], h = p.health;
    const res = !r ? '' : r.busy ? '<div class="lys-res"><span class="lys-spin"></span>Testing...</div>'
      : r.status === 'ok' ? `<div class="lys-res ok"><em class="badge s-${r.sync}">${SYN[r.sync] || r.sync}</em><b>${r.ms} ms</b><span>${r.lines} lines${r.words ? ', ' + r.words + ' words' : ''}</span><i>${esc((r.sample || []).join(' / '))}</i></div>`
      : `<div class="lys-res bad"><b>${r.status === 'miss' ? 'No lyrics for this song' : r.status === 'timeout' ? 'Timed out' : 'Failed'}</b><span>${r.ms} ms${r.error ? ', ' + esc(r.error) : ''}</span></div>`;
    const failNote = h && (h.status === 'error' || h.status === 'timeout') && !r ? `<div class="lys-res bad"><span>Last error: ${esc(h.err || h.status)}, ${ago(h.ts)}</span></div>` : '';
    return `<div class="lys-p${off ? ' off' : ''}" data-id="${esc(p.id)}"><div class="lys-p-main">
      <span class="lymv"><button data-mv="-1" aria-label="Move up" ${i ? '' : 'disabled'}>${MH.ic('down')}</button><button data-mv="1" aria-label="Move down" ${i < n - 1 ? '' : 'disabled'}>${MH.ic('down')}</button></span>
      <span class="lys-chip" style="--h:${hue(p.id)}" aria-hidden="true">${esc((p.label.match(/[A-Za-z0-9]/) || ['?'])[0].toUpperCase())}</span>
      <div class="srow-t"><b>${esc(p.label)} <em class="badge s-${p.sync}">${SYN[p.sync] || p.sync}</em><em class="badge sp">${esc(p.speed)}</em><em class="lys-st ${bk}" title="${esc(tip)}">${esc(bt)}</em></b>
        <span>${esc(p.desc || p.note || '')}${p.langs ? ` <u>${esc(p.langs)}</u>` : ''}</span></div>
      <div class="srow-c"><button class="btn lys-test" data-test="${esc(p.id)}" ${r && r.busy ? 'disabled' : ''}>Test</button>${sw('pv:' + p.id, !off, p.label)}</div></div>${res || failNote}</div>`;
  }
  function drawProviders() {
    const el = $('#lysProv'); if (!el) return;
    const list = L.ordered(), on = list.filter((p) => !(S.lyOff || []).includes(p.id)).length;
    el.innerHTML = list.length ? list.map((p, i) => providerHtml(p, i, list.length)).join('') : '<div class="srow"><div class="srow-t"><span>Could not load providers. Is the MuHae server up to date?</span></div></div>';
    const c = $('#lysCount'); if (c) c.textContent = `${on} of ${list.length} on`;
  }

  const SECS = [['providers', 'Providers'], ['behaviour', 'Behaviour'], ['display', 'Display'], ['preview', 'Preview']];
  const PRESETS = [['best', 'Best quality', 'Word and syllable sync first'], ['fast', 'Fastest', 'Quick line-synced providers'], ['local', 'Local first', 'Your own files, then best quality'], ['private', 'Privacy-minded', 'Fewer third-party requests'], ['synced', 'Synced only', 'No plain text']];

  L.pageHtml = () => `<div class="lys">
    <div class="lys-hero"><div><p>Choose where lyrics come from, how they are picked and how they look. Changes apply right away.</p></div><button class="btn ghost" id="lysResetAll">Reset all</button></div>
    <nav class="lys-nav" aria-label="Sections">${SECS.map(([id, t]) => `<button class="chip" data-go="${id}">${t}</button>`).join('')}</nav>

    <section data-sec="providers"><div class="sgroup-l">Providers <span id="lysCount" class="lys-cnt"></span></div>
      <div class="slist">
        <div class="srow lys-tools"><div class="srow-t"><b>Presets</b><span>Quick priority orders. You can still fine-tune below.</span></div><div class="srow-c lypre">${PRESETS.map(([k, t, s]) => `<button class="btn" data-pre="${k}" title="${esc(s)}">${t}</button>`).join('')}</div></div>
        <div class="srow lys-tools"><div class="srow-t"><b>All providers</b><span>Providers are tried from the top. Use the arrows to change priority.</span></div><div class="srow-c lypre"><button class="btn" data-all="on">Enable all</button><button class="btn" data-all="off">Disable all</button><button class="btn" data-reset-order>Reset order</button></div></div>
        <div class="srow lys-tools"><div class="srow-t"><b>Test with</b><span id="lysTestNote">Each Test button asks one provider for this song and shows what it returned.</span></div><div class="srow-c lys-ts"><input class="field sm" id="lysTt" placeholder="Title" aria-label="Test song title"><input class="field sm" id="lysTa" placeholder="Artist" aria-label="Test song artist"></div></div>
        <div id="lysProv" class="lys-provs"><div class="srow"><div class="srow-t"><span>Loading providers...</span></div></div></div>
      </div></section>

    <section data-sec="behaviour"><div class="sgroup-l">Behaviour</div><div class="slist">${rows('behaviour')}
      <div class="srow lys-r" data-row="cachebox"><div class="srow-t"><b>Lyrics cache</b><span id="lysCacheInfo">Checking...</span></div><div class="srow-c"><button class="btn" id="lysClear">Clear cache</button></div></div>
      <div class="srow lys-r lys-dir" data-row="dirbox"><div class="srow-t"><b>Local lyrics folder</b><span id="lysDirInfo">Put .lrc, .ttml or .txt files named after the song id or "Artist - Title" here.</span></div></div>
      <div class="srow lys-r lys-dir2"><input class="field" id="lysDir" placeholder="Default folder" spellcheck="false" aria-label="Local lyrics folder path"><button class="btn" id="lysDirApply">Apply</button><button class="btn" id="lysDirOpen">Open folder</button><button class="btn ghost" id="lysDirDef">Use default</button></div>
    </div></section>

    <section data-sec="display"><div class="sgroup-l">Display and preview</div>
      <div class="lys-prev" data-sec="preview"><div class="lys-prev-h"><b>Live preview</b><span>A sample song. The settings below change it as you move them.</span></div><div class="ly lys-ly" id="lysPrev" aria-hidden="true"></div></div>
      <div class="slist">${rows('display')}</div></section>
  </div>`;

  // ---------- live preview ----------
  const SAMPLE = [
    { t: 'Midnight lights are calling out' }, { t: 'Hold the moment, do not let go' },
    { t: '\ud558\ub298 \ub05d\uae4c\uc9c0 \ub2ec\ub824\uac00\uc790', roman: 'haneul kkeutkkaji dallyeogaja', tr: 'Let us run to the edge of the sky' },
    { t: 'Every echo finds its way back home' }, { t: 'We stay awake until the sun comes up' }];
  const LEN = 2.8, LOOP = SAMPLE.length * LEN + 1.2;
  SAMPLE.forEach((l, i) => {
    l.s = i * LEN; l.e = l.s + LEN - 0.3;
    const ws = l.t.split(' '), tot = ws.reduce((a, w) => a + w.length + 1, 0); let at = l.s + 0.1;
    l.ws = ws.map((w) => { const d = (w.length + 1) / tot * (l.e - l.s - 0.2), o = { w, s: at, e: at + d }; at += d; return o; });
  });
  let pv = null;
  function buildPreview() {
    const el = $('#lysPrev'); if (!el) return;
    const mode = S.lyMode, tr = !!S.lyTr;
    el.innerHTML = SAMPLE.map((l, i) => {
      const main = mode === 'romaji' && l.roman ? `<span class="ly-w ly-ln">${esc(l.roman)}</span>` : l.ws.map((x) => `<span class="ly-g"><span class="ly-w">${esc(x.w)}</span></span>`).join(' ');
      return `<div class="ly-line" data-i="${i}"><div class="ly-m">${main}</div>${mode === 'both' && l.roman ? `<div class="ly-r">${esc(l.roman)}</div>` : ''}${tr && l.tr ? `<div class="ly-tr">${esc(l.tr)}</div>` : ''}</div>`;
    }).join('');
    const lines = [...el.querySelectorAll('.ly-line')];
    pv = { el, lines, words: lines.map((ln, i) => [...ln.querySelectorAll('.ly-w')].map((w, n) => ({ el: w, s: (mode === 'romaji' && SAMPLE[i].roman ? { s: SAMPLE[i].s, e: SAMPLE[i].e } : SAMPLE[i].ws[n]).s, e: (mode === 'romaji' && SAMPLE[i].roman ? { e: SAMPLE[i].e } : SAMPLE[i].ws[n]).e }))), idx: -2, sc: 0 };
    L.applyDisplay(el, el); L.fit(el);
  }
  MH.on('settings', () => { if (pv && pv.el.isConnected) { L.applyDisplay(pv.el, pv.el); L.fit(pv.el); } });
  let raf = 0;
  function loopPreview(now) {
    if (!pv || !pv.el.isConnected) { raf = 0; pv = null; return; }
    raf = requestAnimationFrame(loopPreview);
    const t = (now / 1000) % LOOP, ni = SAMPLE.findIndex((l) => t >= l.s - 0.12 && t < l.s + LEN - 0.12), el = pv.el;
    if (ni !== pv.idx) {
      pv.idx = ni;
      pv.lines.forEach((ln, i) => { ln.style.setProperty('--d', Math.min(Math.abs(i - Math.max(ni, 0)), 6)); ln.classList.toggle('on', i === ni); ln.classList.toggle('past', ni >= 0 && i < ni); });
      pv.words.forEach((ws) => ws.forEach((w) => { w.el.style.removeProperty('--p'); w.el.classList.remove('act', 'sung'); }));
    }
    if (ni >= 0) pv.words[ni].forEach((w) => {
      const p = Math.max(0, Math.min(1, (t - w.s) / Math.max(0.05, w.e - w.s)));
      w.el.style.setProperty('--p', Math.round(p * 500) / 500); w.el.classList.toggle('act', t >= w.s && t < w.e); w.el.classList.toggle('sung', t >= w.s);
    });
    const ln = pv.lines[Math.max(ni, 0)], target = ln.offsetTop + ln.offsetHeight / 2 - el.clientHeight / 2;
    pv.sc += (target - pv.sc) * Math.min(1, 0.06 * L.cfg('speed') / 100 * 2); el.scrollTop = pv.sc;
  }
  const startPreview = () => { buildPreview(); if (!raf) raf = requestAnimationFrame(loopPreview); };

  // ---------- actions ----------
  const sched = () => { clearTimeout(applyT); applyT = setTimeout(L.providersChanged, 600); };
  function deps() {
    root.querySelectorAll('[data-row]').forEach((row) => { const r = SPECS.get(row.dataset.row); if (r && r.classic) row.classList.toggle('dim', L.cfg('style') !== 'classic'); if (r && r.dep) row.classList.toggle('dim', !val(SPECS.get(r.dep))); });
    const on = L.cfg('cache'); ['lysClear'].forEach((id) => { const b = $('#' + id); if (b) b.disabled = false; }); void on;
  }
  function changed(r) {
    MH.emit('settings'); if (r && r.back) sched(); deps();
    if (r && (r.id === 'mode')) buildPreview();
  }
  function setProviders(order, off) {
    if (order) S.lyOrder = order; if (off) S.lyOff = off;
    MH.saveSettings(); drawProviders(); MH.emit('settings'); sched();
  }
  function applyPreset(k) {
    const ps = [...(L.provs || [])], r = (p) => RANK[p.sync] || 0, sp = (p) => SPEED[p.speed] || 0;
    const best = (a, b) => r(b) - r(a) || sp(a) - sp(b) || ps.indexOf(a) - ps.indexOf(b);
    let off = [], extra = null;
    if (k === 'best') ps.sort(best);
    else if (k === 'fast') { ps.sort((a, b) => (a.sync === 'plain') - (b.sync === 'plain') || sp(a) - sp(b) || r(b) - r(a)); off = ps.filter((p) => p.sync === 'plain' || p.speed === 'slow').map((p) => p.id); extra = { sync: 'line', strat: 'parallel' }; }
    else if (k === 'local') { ps.sort((a, b) => (b.id === 'local') - (a.id === 'local') || best(a, b)); }
    else if (k === 'private') { const keep = ['local', 'lrclib', 'ytmusic']; ps.sort((a, b) => keep.indexOf(a.id) - keep.indexOf(b.id) || best(a, b)); ps.sort((a, b) => (keep.includes(b.id) ? 1 : 0) - (keep.includes(a.id) ? 1 : 0) || keep.indexOf(a.id) - keep.indexOf(b.id)); off = ps.filter((p) => !keep.includes(p.id)).map((p) => p.id); extra = { strat: 'sequential' }; }
    else if (k === 'synced') { ps.sort(best); off = ps.filter((p) => p.sync === 'plain').map((p) => p.id); S.lyPrefer = true; }
    if (k === 'best') extra = { sync: 'syllable' };
    if (extra) Object.entries(extra).forEach(([a, b]) => L.setCfg(a, b));
    setProviders(ps.map((p) => p.id), off);
    syncControls(); MH.toast('Lyrics order updated');
  }
  function syncControls() {                                  // push current values back into the controls after a bulk change
    SPEC.forEach((r) => {
      const row = root.querySelector(`[data-row="${r.id}"]`), c = row && row.querySelector('[data-ls]'); if (!c) return;
      if (c.matches('.switch')) { c.classList.toggle('on', !!val(r)); c.setAttribute('aria-checked', !!val(r)); }
      else if (r.t === 'range') { c.value = val(r); c.nextElementSibling.textContent = r.fmt(val(r)); }
      else if (r.t === 'select') c.value = String(val(r));
      else if (r.t === 'mode') c.value = modeNow();
    });
    deps();
  }
  const sample = () => {
    const c = MH.player && MH.player.cur;
    return { title: $('#lysTt').value.trim(), artist: $('#lysTa').value.trim(), duration: c && c.title === $('#lysTt').value.trim() ? Math.round(c.duration || 0) : 0, id: c && c.title === $('#lysTt').value.trim() ? c.id : '' };
  };
  async function testOne(id) {
    const q = sample(); if (!q.title) return MH.toast('Enter a song title to test with', 'err');
    results[id] = { busy: true }; drawProviders();
    const j = await MH.api('/api/muhae/lyrics/test', { provider: id, ...q, opts: L.opts() }).catch(() => null);
    results[id] = j && j.success ? j : { status: 'error', ms: 0, error: 'Could not reach MuHae' };
    await L.loadProviders(true); drawProviders();
  }
  async function loadCache() {
    const j = await MH.api('/api/muhae/lyrics/cache').catch(() => null), el = $('#lysCacheInfo'); if (!el) return;
    stats = j; el.textContent = j && j.success ? `${j.items} songs on disk, ${j.bytes > 1048576 ? (j.bytes / 1048576).toFixed(1) + ' MB' : Math.max(0, Math.round(j.bytes / 1024)) + ' KB'}. Fetched again when needed after clearing.` : 'Could not read the cache.';
  }
  async function dirAct(action) {
    const input = $('#lysDir'), dir = action === 'default' ? '' : input.value.trim();
    const j = await MH.api('/api/muhae/lyrics/folder', { dir, action: action === 'open' ? 'open' : '' }).catch(() => null), el = $('#lysDirInfo');
    if (!j || !j.success) { if (el) el.textContent = (j && j.error) || 'Could not reach MuHae.'; return MH.toast((j && j.error) || 'Could not use that folder', 'err'); }
    dirInfo = j; if (action !== 'open') { L.setCfg('dir', dir); sched(); }
    input.value = j.custom ? j.dir : ''; input.placeholder = j.dir;
    if (el) el.textContent = `${j.files} lyrics file${j.files === 1 ? '' : 's'} in ${j.dir}`;
    if (action === 'open' && !(window.pywebview || /localhost|127\.0\.0\.1/.test(location.hostname))) MH.toast(j.dir);
  }

  L.bindSettings = (page) => {
    root = page; L.pp = null;
    const c = MH.player && MH.player.cur;
    $('#lysTt').value = c ? c.title || '' : 'Get Lucky'; $('#lysTa').value = c ? c.artist || '' : 'Daft Punk';
    if (!c) $('#lysTestNote').textContent = 'No song is playing, so a sample song is used. Edit it to test any song.';
    L.loadProviders(true).then(drawProviders); drawProviders();
    loadCache(); dirAct('info'); deps(); startPreview();

    page.addEventListener('click', (e) => {
      const t = e.target, b = (s) => t.closest(s);
      let x;
      if ((x = b('[data-mv]'))) {
        const ids = L.ordered().map((p) => p.id), id = x.closest('.lys-p').dataset.id, i = ids.indexOf(id), j = i + (+x.dataset.mv);
        if (j < 0 || j >= ids.length) return; ids.splice(j, 0, ids.splice(i, 1)[0]); setProviders(ids);
      } else if ((x = b('.switch[data-ls]'))) {
        const id = x.dataset.ls;
        if (id.startsWith('pv:')) { const off = new Set(S.lyOff || []), pid = id.slice(3); off.has(pid) ? off.delete(pid) : off.add(pid); if (!(S.lyOrder || []).length) S.lyOrder = L.ordered().map((p) => p.id); setProviders(null, [...off]); }
        else { const r = SPECS.get(id), on = !val(r); store(r, on); x.classList.toggle('on', on); x.setAttribute('aria-checked', on); changed(r); }
      } else if ((x = b('[data-test]'))) testOne(x.dataset.test);
      else if ((x = b('[data-pre]'))) applyPreset(x.dataset.pre);
      else if ((x = b('[data-all]'))) { const ids = L.ordered().map((p) => p.id); if (!(S.lyOrder || []).length) S.lyOrder = ids; setProviders(null, x.dataset.all === 'on' ? [] : ids.filter((id) => id !== 'local')); MH.toast(x.dataset.all === 'on' ? 'All providers on' : 'All providers off except local files'); }
      else if (b('[data-reset-order]')) { setProviders([], null); MH.toast('Provider order reset'); }
      else if ((x = b('[data-off]'))) {
        const v = +x.dataset.off, n = v === 0 ? 0 : Math.max(-5, Math.min(5, Math.round((L.cfg('offG') + v) * 10) / 10));
        L.setCfg('offG', n); $('#lysOffV').textContent = fmtOff(n); MH.emit('settings');
      } else if ((x = b('[data-go]'))) { const s = page.querySelector(`[data-sec="${x.dataset.go}"]`); if (s) s.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      else if (b('#lysClear')) { L.clearCache(); MH.api('/api/muhae/lyrics/cache', { action: 'clear' }).then((j) => { MH.toast(j && j.success ? `Cleared ${j.cleared} cached songs` : 'Could not clear the cache', j && j.success ? '' : 'err'); loadCache(); }); }
      else if (b('#lysDirApply')) dirAct('apply');
      else if (b('#lysDirOpen')) dirAct('open');
      else if (b('#lysDirDef')) dirAct('default');
      else if (b('#lysResetAll')) {
        S.lyx = {}; Object.assign(S, { lyFs: 30, lyAlign: 'left', lyPrefer: true, lyPreload: true, lyMode: 'orig', lyTr: false, romanDefault: false, lpRemember: true, lyOrder: [], lyOff: [] });
        MH.saveSettings(); MH.emit('settings'); L.providersChanged(); MH.refreshRoute(); MH.toast('Lyrics settings reset');
      }
    });
    page.addEventListener('input', (e) => {
      const el = e.target; if (!el.matches('input[type=range][data-ls]')) return;
      const r = SPECS.get(el.dataset.ls), v = +el.value; store(r, v); el.nextElementSibling.textContent = r.fmt(v); changed(r);
    });
    page.addEventListener('change', (e) => {
      const el = e.target; if (!el.matches('select[data-ls]')) return;
      if (el.dataset.ls === 'mode') {
        const m = el.value; S.lyMode = m === 'romaji' ? 'romaji' : (m === 'roman' || m === 'both') ? 'both' : 'orig'; S.lyTr = m === 'tr' || m === 'both'; S.romanDefault = S.lyMode === 'both';
        L.setCfg('autoTr', S.lyTr); MH.saveSettings(); changed(SPECS.get('mode'));
        if (S.lyTr && !L.hasTr && L.items.length && L.translate) L.translate();
        return;
      }
      const r = SPECS.get(el.dataset.ls); store(r, el.value); changed(r);
    });
  };

  // ---------- in-player popovers (properties and Lyric Sources) ----------
  const place = (m, anchor) => {
    const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
    m.style.top = Math.max(8, r.bottom + 6 + h > innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
  };
  const pop = (anchor, cls, draw, after) => {                // reuse MH.menu for placement, outside-click and Escape handling
    const m = MH.menu([{ head: '' }], 0, 0, anchor); m.classList.add('ly-pop', cls); m.setAttribute('role', 'dialog');
    const paint = () => { m.innerHTML = draw(); place(m, anchor); };
    paint(); m._paint = paint; after(m, paint); return m;
  };
  const seg = (id, cur, opts) => `<div class="lyp-seg" data-seg="${id}">${opts.map(([v, l]) => `<button class="${cur === v ? 'on' : ''}" data-v="${v}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div>`;
  const pr = (label, ctl, cls = '') => `<div class="lyp-r ${cls}"${/^(Inactive blur|Highlight)$/.test(label) ? ' data-classic' : ''}><span>${label}</span>${ctl}</div>`;
  const pRange = (id, v, min, max, step, out) => `<input type="range" data-p="${id}" min="${min}" max="${max}" step="${step}" value="${v}" aria-label="${id}"><output>${out}</output>`;

  L.openProps = (anchor) => {
    const body = () => {
      const off = L.offset(), rom = L.hasRoman;
      return `<div class="mhead">Lyrics properties</div>
        ${tiles()}<hr>
        ${pr('Sync offset', `<div class="lyp-step"><button data-off="-0.1" aria-label="Earlier">-</button><output id="lypOff">${fmtOff(off)}</output><button data-off="0.1" aria-label="Later">+</button><button data-off="0" class="rs">Reset</button></div>`, L.timed ? '' : 'dis')}
        ${pr('Text size', pRange('fs', S.lyFs, 18, 52, 2, S.lyFs + 'px'))}
        ${pr('Line spacing', pRange('sp', L.cfg('sp'), 0, 24, 1, L.cfg('sp') + 'px'))}
        ${pr('Inactive blur', pRange('blur', L.cfg('blur'), 0, 2.5, 0.1, L.cfg('blur').toFixed(1) + 'px'), L.cfg('style') === 'classic' ? '' : 'dis')}
        ${pr('Alignment', seg('align', S.lyAlign === 'center' ? 'center' : 'left', [['left', 'Left'], ['center', 'Center']]))}
        ${pr('Highlight', seg('wipe', L.cfg('wipe'), [['fill', 'Fill'], ['glow', 'Glow'], ['none', 'Line']]), L.cfg('style') === 'classic' ? '' : 'dis')}
        ${pr('Romanization only', sw('p:romaji', S.lyMode === 'romaji', 'Romanization only'), rom ? '' : 'dis')}
        ${pr('Lyrics only', sw('p:only', L.isOnly(), 'Lyrics only'))}
        <hr>${L.actionItems().map((it, i) => (it === 'sep' ? '<hr>' : `<button class="lyp-a" data-a="${i}">${esc(it.label)}</button>`)).join('')}
        <hr><button class="lyp-a" data-a="settings">All lyrics settings...</button>`;
    };
    pop(anchor, 'ly-props', body, (m, paint) => {
      const acts = L.actionItems();
      m.addEventListener('click', (e) => {
        const t = e.target; let x;
        if ((x = t.closest('[data-off]'))) { const v = +x.dataset.off; L.setOffset(v === 0 ? 0 : L.offset() + v); m.querySelector('#lypOff').textContent = fmtOff(L.offset()); }
        else if ((x = t.closest('[data-seg] button'))) {
          const id = x.parentNode.dataset.seg; if (id === 'align') S.lyAlign = x.dataset.v; else L.setCfg('wipe', x.dataset.v);
          MH.saveSettings(); MH.emit('settings'); x.parentNode.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b === x); b.setAttribute('aria-pressed', b === x); });
        } else if ((x = t.closest('.switch[data-ls]'))) {
          const on = !x.classList.contains('on'); x.classList.toggle('on', on); x.setAttribute('aria-checked', on);
          if (x.dataset.ls === 'p:only') { L.setOnly(on); MH.closeMenu(); }
          else { S.lyMode = on ? 'romaji' : 'both'; S.romanDefault = true; MH.saveSettings(); MH.emit('settings'); }
        } else if ((x = t.closest('[data-a]'))) {
          MH.closeMenu();
          if (x.dataset.a === 'settings') { const c = $('#fsClose'); if (c && !$('#fs').hidden) c.click(); location.hash = '#/settings/lyrics'; }
          else { const it = acts[+x.dataset.a]; it && it.fn && it.fn(); }
        }
      });
      m.addEventListener('input', (e) => {
        const el = e.target; if (!el.matches('input[data-p]')) return; const v = +el.value, id = el.dataset.p;
        if (id === 'fs') { S.lyFs = v; MH.saveSettings(); } else L.setCfg(id, v);
        el.nextElementSibling.textContent = id === 'blur' ? v.toFixed(1) + 'px' : v + 'px'; MH.emit('settings');
      });
      void paint;
    });
  };

  L.openSources = (anchor) => {
    const body = () => {
      const list = L.ordered(), off = S.lyOff || [], cur = L.source, picked = L.pickedSource();
      const item = (p) => {
        const h = p.health, bad = h && (h.status === 'error' || h.status === 'timeout'), lat = h && h.ms ? h.ms + ' ms' : '';
        return `<button class="lyp-s${cur === p.id ? ' cur' : ''}${off.includes(p.id) ? ' off' : ''}" data-src="${esc(p.id)}" role="menuitemradio" aria-checked="${cur === p.id}" ${p.available === false ? 'disabled' : ''}>
          <span class="lyp-ck">${cur === p.id ? MH.ic('check') : ''}</span><span class="lyp-n">${esc(p.label)}</span>
          <em class="badge s-${p.sync}">${SYN[p.sync] || p.sync}</em><small class="${bad ? 'bad' : ''}">${bad ? 'Failed' : off.includes(p.id) ? 'Off' : p.available === false ? 'Needs token' : lat}</small></button>`;
      };
      return `<div class="mhead">Lyric Sources${L.source ? ' - now ' + esc(L.provLabel(L.source)) : ''}</div>
        <button class="lyp-s${picked ? '' : ' cur'}" data-src="" role="menuitemradio" aria-checked="${!picked}"><span class="lyp-ck">${picked ? '' : MH.ic('check')}</span><span class="lyp-n">Automatic</span><small>Best available</small></button>
        <hr>${list.map(item).join('') || '<div class="mhead">Loading...</div>'}
        <hr><button class="lyp-a" data-a="settings">Lyrics settings...</button>`;
    };
    pop(anchor, 'ly-srcs', body, (m, paint) => {
      L.loadProviders(true).then(() => { if (m.isConnected) paint(); });
      m.addEventListener('click', (e) => {
        const b = e.target.closest('[data-src],[data-a]'); if (!b || b.disabled) return;
        MH.closeMenu();
        if (b.dataset.a) { const c = $('#fsClose'); if (c && !$('#fs').hidden) c.click(); location.hash = '#/settings/lyrics'; }
        else if (b.dataset.src) L.useSource(b.dataset.src); else L.autoSource();
      });
    });
  };
})();
