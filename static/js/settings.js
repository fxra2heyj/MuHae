(function () {
  'use strict';
  const MH = window.MH, esc = MH.esc, ic = MH.ic, S = MH.settings, $ = MH.$;
  let rpcTimer = 0, pollTimer = 0;

  const QUALITIES = [['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['lossless', 'Lossless']];
  const GROUPS = [
    { label: '', rows: [{ id: 'account', icon: 'user', title: 'Account & Integrations', sum: 'YouTube Music, Spotify, ListenBrainz, Discord' }] },
    { label: '', rows: [
      { id: 'downloads', icon: 'download', title: 'Downloads', sum: 'Offline playback' },
      { id: 'playback', icon: 'play', title: 'Playback', sum: 'Quality, crossfade, equalizer, karaoke, sleep timer' },
      { id: 'content', icon: 'spark', title: 'Content', sum: 'Songs made with AI, hidden songs and artists' },
      { id: 'appearance', icon: 'sliders', title: 'Appearance', sum: 'Theme, artwork, liquid glass' },
      { id: 'desktop', icon: 'monitor', title: 'Desktop', sum: 'Startup, tray, mini player' },
      { id: 'shortcuts', icon: 'keyboard', title: 'Keyboard shortcuts', sum: 'Playback, navigation. Press ? anywhere' }] },
    { label: '', rows: [{ id: 'storage', icon: 'layers', title: 'Storage & backup', sum: 'Cache, export, import, reset' }, { id: 'recovery', icon: 'refresh', title: 'Recovery', sum: 'Safe mode, reset, restore from backup' }, { id: 'about', icon: 'info', title: 'About', sum: 'v' + MH.VERSION }] },
  ];
  const PAGES = {
    account: { title: 'Account & Integrations', items: [
      { kind: 'group', title: 'YouTube Music account' },
      { kind: 'google', title: 'Google / YouTube Music', sum: 'Sign in, sign out, account' },
      { kind: 'group', title: 'Spotify' },
      { kind: 'spotify', title: 'Spotify import', sum: 'Copy playlists and Liked Songs to this PC' },
      { kind: 'group', title: 'Scrobbling' },
      { kind: 'scrobble', title: 'ListenBrainz scrobbling', sum: 'Save what you play to your profile. Last.fm is coming soon.' },
      { kind: 'group', title: 'Discord Rich Presence' },
      { kind: 'discord' },
      { kind: 'link', to: 'rpc', icon: 'discord', title: 'Customize Rich Presence', sum: 'Live preview, text, images, buttons and presets.' }] },
    rpc: { title: 'Discord Rich Presence', raw: true, items: [{ kind: 'rpc' }] },
    downloads: { title: 'Downloads', items: [
      { kind: 'select', key: 'quality', icon: 'download', title: 'Download quality', sum: 'Same setting as audio quality. Applies to new downloads.', opts: QUALITIES },
      { kind: 'toggle', key: 'dlLyrics', icon: 'lyrics', title: 'Download lyrics with songs', sum: 'Keep the lyrics next to each offline song and use them without a connection.' },
      { kind: 'toggle', key: 'dlArt', icon: 'image', title: 'Download animated song art', sum: 'Preference only for now: animated art is not downloaded yet.' }] },
    playback: { title: 'Playback', items: [
      { kind: 'group', title: 'Audio' },
      { kind: 'select', key: 'quality', icon: 'note', title: 'Audio quality', sum: 'Applies to the next song you play.', opts: QUALITIES },
      { kind: 'toggle', key: 'loudNorm', icon: 'vol', title: 'Loudness normalization', sum: 'Evens out loud and quiet songs with a gentle compressor so you rarely reach for the volume.' },
      { kind: 'toggle', key: 'spatialAudio', icon: 'vol', title: 'Spatial Audio', sum: 'Plays left and right from virtual speakers around you. Best with headphones.' },
      { kind: 'range', key: 'spatialWidth', icon: 'vol', title: 'Spatial width', sum: 'How far apart the Spatial Audio speakers sit.', min: 15, max: 90, step: 5, unit: '°' },
      { kind: 'range', key: 'crossfade', icon: 'layers', title: 'Crossfade', sum: 'Blend the end of a song into the next one. Off at 0.', min: 0, max: 12, step: 1, unit: 's' },
      { kind: 'link', to: 'eq', icon: 'eq', title: 'Equalizer', get sum() { return MH.fx.eqSummary(); } },
      { kind: 'group', title: 'Karaoke' },
      { kind: 'karaoke', icon: 'kmic', title: 'Karaoke mode', sum: 'Lowers the lead vocals with an AI model that runs on this PC. Turn it on with the microphone button above the lyrics.' },
      { kind: 'group', title: 'Listening' },
      { kind: 'link', to: 'lyrics', icon: 'lyrics', title: 'Lyrics', get sum() { return MH.lyrics.summary(); } },
      { kind: 'toggle', key: 'autoplay', icon: 'repeat', title: 'Autoplay', sum: 'When the queue ends, keep playing similar songs.' },
      { kind: 'toggle', key: 'resume', icon: 'clock', title: 'Resume where I left off', sum: 'Reopen with your last queue, song and position, paused.' },
      { kind: 'link', to: 'sleep', icon: 'moon', title: 'Sleep timer', get sum() { return MH.fx.sleepSummary(); } }] },
    content: { title: 'Content', items: [
      { kind: 'select', key: 'aiSongs', icon: 'spark', title: 'Songs made with AI', sum: 'Hidden from Home, Search, radio and Autoplay, and skipped in the queue. A song you pick yourself still plays, and your playlists stay as they are.', opts: [['standard', 'Hide (default)'], ['strict', 'Hide, strict'], ['off', 'Show']] },
      { kind: 'info', icon: 'info', title: 'How MuHae can tell', sum: 'It uses YouTube\u2019s own \u201cMade with AI\u201d label and a list of AI artists that people have confirmed. Strict also hides artists who only look like AI from how often they release, so some real artists can disappear. No list is complete.', val: '' },
      { kind: 'link', to: 'hidden', icon: 'hide', title: 'Hidden songs and artists', sum: 'What you marked "Not interested". Kept on this PC only.' }] },
    hidden: { title: 'Hidden', raw: true, items: [{ kind: 'hidden' }] },
    lyrics: { title: 'Lyrics', raw: true, items: [{ kind: 'lypage' }] },
    eq: { title: 'Equalizer', items: [{ kind: 'fx', page: 'eq' }] },
    sleep: { title: 'Sleep timer', items: [{ kind: 'fx', page: 'sleep' }] },
    appearance: { title: 'Appearance', items: [
      { kind: 'group', title: 'Theme' },
      { kind: 'select', key: 'theme', icon: 'moon', title: 'Theme', sum: 'Gray matches Apple Music. Black saves power on OLED screens.', opts: [['gray', 'Gray (default)'], ['black', 'Black (OLED)']] },
      { kind: 'text', key: 'appName', icon: 'type', title: 'App name', sum: 'Shown in the sidebar, window title and player (max 24 characters).' },
      { kind: 'logo', icon: 'image', title: 'App logo', sum: 'PNG, JPG, WebP or SVG. Resized to 128x128 and kept on this device.' },
      { kind: 'group', title: 'Visuals and performance' },
      { kind: 'toggle', key: 'fx', icon: 'spark', title: 'Full visuals', sum: 'Blur and animations. Turn off for a lighter UI.' },
      { kind: 'select', key: 'perfMode', icon: 'spark', title: 'Performance mode', sum: 'Auto picks the best one for this device. Balanced (60 fps) and Lite (30 fps) use fewer effects.', opts: [['auto', 'Auto (recommended)'], ['full', 'Full'], ['balanced', 'Balanced'], ['lite', 'Lite']] },
      { kind: 'select', key: 'fps', icon: 'monitor', title: 'Frame rate', get sum() { return 'Auto follows your display' + (MH.perf ? ' (' + MH.perf.hz + ' Hz)' : '') + '. Higher is smoother but uses more CPU and GPU.'; }, opts: [['auto', 'Auto (match display)'], ['30', '30 fps'], ['60', '60 fps'], ['90', '90 fps'], ['120', '120 fps'], ['144', '144 fps'], ['165', '165 fps'], ['240', '240 fps']] },
      { kind: 'toggle', key: 'saver', icon: 'spark', title: 'Save power automatically', sum: 'Background motion, animated covers and the visualizer rest on battery or while another app is full screen. Everything else stays the same.', note: () => MH.saverNote() },
      { kind: 'toggle', key: 'eco', icon: 'spark', title: 'Efficiency mode', sum: 'Lighter visuals on battery. Used while Save power automatically is off.' },
      { kind: 'group', title: 'Liquid glass' },
      { kind: 'toggle', key: 'glassOn', icon: 'drop', title: 'Liquid glass', sum: 'Glass that bends what is behind it, on the mini player, dialogs and buttons. Needs Full visuals.' },
      { kind: 'select', key: 'glassEngine', icon: 'layers', title: 'Liquid glass engine', sum: 'Live follows scrolling in real time. Snapshot (WebGL) redraws the mini player after changes.', opts: [['live', 'Live (recommended)'], ['webgl', 'Snapshot (WebGL)']] },
      { kind: 'link', to: 'glass', icon: 'sliders', title: 'Liquid glass settings', sum: 'Blur, refraction, bevel, tint and more.' },
      { kind: 'group', title: 'Album cover' },
      { kind: 'toggle', key: 'coloredBg', icon: 'image', title: 'Colored background in full-screen player', sum: 'Tint the player with the album cover colors.' },
      { kind: 'toggle', key: 'motion', icon: 'image', title: 'Animated album cover', sum: 'Play the looping animated cover (when the album has one) in the full-screen player. Needs Full visuals.' },
      { kind: 'toggle', key: 'motionMini', icon: 'image', title: 'Also animate the mini player cover', sum: 'Animate the small cover in the bottom bar too. Uses a little more data.' },
      { kind: 'group', title: 'Visualizer' },
      { kind: 'toggle', key: 'viz', icon: 'eq', title: 'Audio visualizer', sum: 'A spectrum that moves with the music around the album cover in the full-screen player. Spectrum, equalizer, waveform.' },
      { kind: 'link', to: 'viz', icon: 'eq', title: 'Audio visualizer settings', sum: 'Style, impact, geometry, color, presets and a live preview.' },
      { kind: 'link', to: 'nation', icon: 'disc', title: 'Nation visualizer', sum: 'The Trap Nation style ring, with its own colors, motion and particles.' }] },
    desktop: { title: 'Desktop', items: [
      { kind: 'group', title: 'Startup' },
      { kind: 'dsk', key: 'startup', icon: 'monitor', title: 'Launch at Windows startup', sum: 'Start MuHae when you sign in to Windows. Only in the installed app.' },
      { kind: 'dsk', key: 'start_min', icon: 'monitor', title: 'Start minimized to tray', sum: 'Open in the system tray without showing the window.' },
      { kind: 'group', title: 'Window' },
      { kind: 'dsk', key: 'close_tray', icon: 'monitor', title: 'Close button minimizes to tray', sum: 'Keep playing from the tray when you close the window. Turn off to quit instead.' },
      { kind: 'dsk', key: 'on_top', icon: 'monitor', title: 'Always on top', sum: 'Keep the MuHae window above other windows.' },
      { kind: 'dskmini', icon: 'monitor', title: 'Mini player window', sum: 'A small always-on-top player. Its lyrics button turns it into a glass capsule that follows each line. Also in the tray menu.' },
      { kind: 'link', to: 'miniwin', icon: 'sliders', title: 'Customize the mini player window', sum: 'Presets, size, background, buttons, lyrics and a live preview.' },
      { kind: 'group', title: 'Notifications' },
      { kind: 'dsk', key: 'notify', icon: 'monitor', title: 'Notify when the song changes', sum: 'Show a Windows notification for each new song while MuHae is in the background.' }] },
    miniwin: { title: 'Mini player window', raw: true, items: [{ kind: 'miniwin' }] },
    shortcuts: { title: 'Keyboard shortcuts', items: [{ kind: 'keys' }] },
    storage: { title: 'Storage & backup', items: [{ kind: 'care', page: 'storage' }] },
    recovery: { title: 'Recovery', get items() { return MH.recovery.items(); } },
    about: { title: 'About', items: [{ kind: 'about' }, { kind: 'group', title: 'Help' }, { kind: 'care', page: 'about' }, { kind: 'group', title: 'Credits' }, { kind: 'credits' }] },
  };
  if (MH.miniItems) PAGES.appearance.items.push(...MH.miniItems);   // mini.js
  // One searchable entry per slider so "refraction", "tint" etc. find the glass page.
  const glassItems = () => [{ kind: 'sliders', title: 'Liquid glass', sum: '' }];
  const pages = () => Object.assign({ glass: { title: 'Liquid glass settings', items: glassItems() }, viz: { title: 'Audio visualizer', raw: true, items: [{ kind: 'viz' }] }, nation: { title: 'Nation visualizer', raw: true, items: [{ kind: 'nation' }] } }, PAGES);

  const sw = (key, on, label) => `<button class="switch ${on ? 'on' : ''}" data-key="${key}" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}"><i></i></button>`;
  const TINT = { discord: 'indigo', google: 'blue', user: 'blue', download: 'green', play: 'red', note: 'red', repeat: 'orange', spark: 'purple', drop: 'cyan', layers: 'indigo', sliders: 'purple', eq: 'purple', moon: 'indigo', image: 'pink', lyrics: 'orange', type: 'gray', monitor: 'gray', info: 'blue', gear: 'gray', heart: 'pink', mic: 'pink', keyboard: 'gray', refresh: 'blue' };
  const tile = (n) => `<span class="tile t-${TINT[n] || 'gray'}">${ic(n)}</span>`;
  const left = (it) => `${it.icon ? tile(it.icon) : ''}<div class="srow-t"><b>${esc(it.title)}</b>${it.sum ? `<span>${esc(it.sum)}</span>` : ''}${it.note ? `<span class="saver-now" role="status"${it.note() ? '' : ' hidden'}>${esc(it.note())}</span>` : ''}</div>`;
  const gval = (d) => (S.glass && S.glass[d.key] != null ? S.glass[d.key] : d.def);

  function itemHtml(it) {
    if (it.kind === 'viz') return MH.vizUi.html();
    if (it.kind === 'nation') return MH.vizUi.nationHtml();
    if (it.kind === 'miniwin') return MH.miniLook.html();
    if (it.kind === 'about') return aboutHtml();
    if (it.kind === 'credits') return creditsHtml();
    if (it.kind === 'care') return MH.care.html(it.page);
    if (it.kind === 'hidden') return MH.hidden.html();
    if (it.kind === 'rec') return MH.recovery.html(it, tile, sw);
    if (it.kind === 'fx') return MH.fx.html(it.page);
    if (it.kind === 'range') return `<label class="srow range">${left(it)}<input type="range" data-num="${it.key}" min="${it.min}" max="${it.max}" step="${it.step}" value="${S[it.key] || 0}" aria-label="${esc(it.title)}" data-unit="${it.unit}"><output>${S[it.key] ? S[it.key] + it.unit : 'Off'}</output></label>`;
    if (it.kind === 'karaoke') return `<div id="kbCard"><div class="srow">${left(it)}</div></div>`;
    if (it.kind === 'lypage') return MH.lyrics.pageHtml();
    if (it.kind === 'keys') return MH.shortcutsHtml ? MH.shortcutsHtml() : '';
    if (it.kind === 'dsk') return `<div class="srow dsk">${left(it)}<div class="srow-c">${sw('', false, it.title).replace('data-key=""', `data-dk="${it.key}"`)}</div></div>`;
    if (it.kind === 'dskmini') return `<div class="srow dsk">${left(it)}<div class="srow-c"><button class="btn" id="dskMini">Open</button></div></div>`;
    if (it.kind === 'google') return '<div class="srow sblock"><div class="int" id="gCard"></div></div>';
    if (it.kind === 'spotify') return '<div class="srow sblock"><div class="int" id="spCard"></div></div>';
    if (it.kind === 'scrobble') return '<div id="lbCard"></div>';
    if (it.kind === 'discord') return '<div class="srow sblock"><div class="int" id="dCard"></div></div>';
    if (it.kind === 'group') return `</div><div class="sgroup-l">${esc(it.title)}</div><div class="slist">`;
    if (it.kind === 'rpc') return '<div id="rpcRoot" class="rp-root"></div>';
    if (it.kind === 'link') return `<a class="srow" href="#/settings/${it.to}">${left(it)}${ic('right', 'chev')}</a>`;
    if (it.kind === 'sliders') {
      return `</div>${MH.glassPreview()}<div class="slist"><div class="srow gl-note"><div class="srow-t"><b>Live preview</b><span id="glState">${esc(MH.glassStateText())}</span></div><button class="btn ghost" id="glReset">Reset to defaults</button></div>` +
        MH.glassList().map((d) => `<label class="srow slider"><div class="srow-t"><b>${esc(d.label)}</b></div><input type="range" data-g="${d.key}" min="${d.min}" max="${d.max}" step="${d.step}" value="${gval(d)}" aria-label="${esc(d.label)}"><output>${gval(d)}</output></label>`).join('');
    }
    let ctl = '';
    if (it.kind === 'toggle') ctl = sw(it.key, S[it.key], it.title);
    else if (it.kind === 'select') ctl = `<select class="sel" data-key="${it.key}" aria-label="${esc(it.title)}">${it.opts.map(([v, l]) => `<option value="${v}" ${S[it.key] === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    else if (it.kind === 'text') ctl = `<input class="field sm" data-key="${it.key}" maxlength="24" value="${esc(S[it.key])}" aria-label="${esc(it.title)}">`;
    else if (it.kind === 'info') ctl = `<span class="srow-sum">${esc(it.val)}</span>`;
    else if (it.kind === 'logo') ctl = `<img class="logo-prev" id="logoPrev" src="${esc(S.appLogo || MH.DEFAULT_ICON)}" alt=""><label class="btn" tabindex="0">Choose image<input type="file" id="logoFile" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden></label><button class="btn ghost" id="logoReset">Reset</button>`;
    return `<div class="srow">${left(it)}<div class="srow-c">${ctl}</div></div>`;
  }

  const L = (href, t) => `<a href="${href}" target="_blank" rel="noopener">${t}</a>`;
  const CREDITS = [['SF Pro Display', '© Apple Inc.', 'https://developer.apple.com/fonts/'], ['yt-dlp', 'Unlicense', 'https://github.com/yt-dlp/yt-dlp'], ['ytmusicapi', 'MIT', 'https://github.com/sigma67/ytmusicapi'], ['am-lyrics', 'MIT', 'https://github.com/uimaxbai/apple-music-web-components'], ['Ammit (list of AI artists)', 'GPL-3.0', 'https://github.com/CappyT/ammit'], ['UVR-MDX-NET Karaoke 2', 'MIT', 'https://huggingface.co/AI4future/RVC'], ['ONNX Runtime', 'MIT', 'https://github.com/microsoft/onnxruntime'], ['NumPy', 'BSD-3-Clause', 'https://github.com/numpy/numpy'], ['hls.js', 'Apache-2.0', 'https://github.com/video-dev/hls.js'], ['ybouane/liquidglass', 'MIT', 'https://github.com/ybouane/liquidglass'], ['Inter font', 'SIL OFL 1.1', 'https://rsms.me/inter/']];
  const aboutHtml = () => `<div class="srow about"><img src="${esc(S.appLogo || MH.DEFAULT_ICON)}" alt=""><h2>MuHae</h2><p>Your music, your experience.</p><p>Version v${esc(MH.VERSION)}</p><p>Made by ${L('https://github.com/fxra2heyj', 'JoeeJu (@fxra_heyj)')}</p></div>
    </div><div class="sgroup-l">Updates</div><div class="slist"><div class="srow sblock"><div class="int" id="upCard"></div></div>
    <div class="srow">${tile('refresh')}<div class="srow-t"><b>Check for updates automatically</b><span>Looks for a new version at launch and every 6 hours, and notifies you. MuHae never installs without your OK.</span></div><div class="srow-c">${sw('autoUpdate', S.autoUpdate !== false, 'Check for updates automatically')}</div></div>`;
  const creditsHtml = () => CREDITS.map(([n, lic, u]) => `<div class="srow cred"><b>${esc(n)}</b><span>${esc(lic)}</span>${L(u, 'View')}</div>`).join('') + '</div><p class="snote">Install SF Pro Display from developer.apple.com/fonts for the full Apple Music look.</p><div class="slist">';

  // ---- page ----
  const RPC_KW = [['Activity type', 'Listening, playing, watching'], ['Presence buttons', 'Up to 2 buttons on Discord'], ['Lyrics as Discord status', 'Current lyric line'], ['Large image and badge', 'Cover, app logo, custom'], ['Presence presets', 'Default, minimal, lyrics, compact'], ['Hide when paused', 'Discord status'], ['Presence text templates', 'Details and state placeholders']];
  const index = () => {
    const out = [];
    GROUPS.forEach((g) => g.rows.forEach((r) => out.push({ page: r.id, icon: r.icon, title: r.title, sum: r.sum, where: 'Settings' })));
    Object.entries(PAGES).forEach(([id, p]) => p.items.filter((it) => it.title && it.kind !== 'group').forEach((it) => out.push({ page: it.to || id, icon: it.icon || 'gear', title: it.title, sum: it.sum, where: p.title })));
    MH.lyrics.searchIndex().forEach(([t, sm]) => out.push({ page: 'lyrics', icon: 'lyrics', title: t, sum: sm, where: 'Lyrics settings' }));
    RPC_KW.forEach(([t, sm]) => out.push({ page: 'rpc', icon: 'discord', title: t, sum: sm, where: 'Discord Rich Presence' }));
    MH.miniLook.index().forEach((r) => out.push(r));
    (MH.SHORTCUTS || []).forEach((s) => out.push({ page: 'shortcuts', icon: 'keyboard', title: s.label, sum: s.keys.join(' '), where: 'Keyboard shortcuts' }));
    [...new Map([...MH.GLASS_LIVE, ...MH.GLASS_GL].map((d) => [d.label, d])).values()].forEach((d) => out.push({ page: 'glass', icon: 'disc', title: d.label, sum: 'Liquid glass setting', where: 'Liquid glass settings' }));
    (MH.vizUi ? MH.vizUi.index() : []).forEach((r) => out.push(r));
    return out;
  };
  const link = (r) => `<a class="srow" href="#/settings/${r.page}">${tile(r.icon)}<div class="srow-t"><b>${esc(r.title)}</b>${r.where ? `<span>${esc(r.where)}</span>` : ''}</div>${r.sum && !r.where ? `<span class="srow-sum">${esc(r.sum)}</span>` : ''}${ic('right', 'chev')}</a>`;

  MH.pages.settings = (arg) => {
    const all = pages(), page = all[arg];
    if (page) {
      const back = arg === 'glass' || arg === 'viz' || arg === 'nation' ? '#/settings/appearance' : arg === 'eq' || arg === 'sleep' || arg === 'lyrics' ? '#/settings/playback' : arg === 'rpc' ? '#/settings/account' : arg === 'miniwin' ? '#/settings/desktop' : arg === 'hidden' ? '#/settings/content' : '#/settings';
      return { html: `<div class="set-page"><div class="set-title"><a class="back" href="${back}" aria-label="Back">${ic('left')}</a><h1>${esc(page.title)}</h1></div>${page.raw ? page.items.map(itemHtml).join('') : `<div class="slist">${page.items.map(itemHtml).join('')}</div>`}</div>`, after: () => bindPage(arg) };
    }
    const main = GROUPS.map((g) => `<div class="sgroup-l">${g.label}</div><div class="slist">${g.rows.map((r) => link({ ...r, page: r.id })).join('')}</div>`).join('');
    return { html: `<div class="set-page"><div class="set-title"><h1>Settings</h1></div>
      <label class="searchbox">${ic('search')}<input id="sq" type="search" placeholder="Search settings" autocomplete="off" aria-label="Search settings"></label><div id="sres">${main}</div></div>`,
    after() {
      const q = $('#sq'), res = $('#sres');
      q.addEventListener('input', () => {
        const t = q.value.trim().toLowerCase();
        if (!t) { res.innerHTML = main; return; }
        const hits = index().filter((r) => (r.title + ' ' + r.sum + ' ' + r.where).toLowerCase().includes(t));
        res.innerHTML = hits.length ? `<div class="slist" style="margin-top:14px">${hits.map(link).join('')}</div>` : '<p class="set-empty">No settings match your search.</p>';
      });
    } };
  };

  function bindPage(arg) {
    const root = $('.set-page');
    root.addEventListener('click', (e) => {
      const b = e.target.closest('.switch'); if (!b || !b.dataset.key || b.dataset.key === 'rpc') return;
      const on = !S[b.dataset.key]; set(b.dataset.key, on);
      b.classList.toggle('on', on); b.setAttribute('aria-checked', on);
    });
    root.addEventListener('change', (e) => { if (e.target.matches('select[data-key]')) set(e.target.dataset.key, e.target.value); });
    root.addEventListener('input', (e) => {
      if (e.target.matches('input[data-key]')) set(e.target.dataset.key, e.target.value.slice(0, 24));
      if (e.target.matches('input[data-num]')) {
        const v = +e.target.value; set(e.target.dataset.num, v); e.target.nextElementSibling.textContent = v ? v + (e.target.dataset.unit || 's') : 'Off';
      }
      if (e.target.matches('input[data-g]')) {
        S.glass = Object.assign({}, S.glass, { [e.target.dataset.g]: +e.target.value }); MH.saveSettings();
        e.target.nextElementSibling.textContent = e.target.value; MH.emit('glass');
      }
    });
    $('#glReset')?.addEventListener('click', () => { S.glass = {}; MH.saveSettings(); MH.emit('glass'); MH.refreshRoute(); });
    if (arg === 'glass') MH.bindGlassPreview();
    const f = $('#logoFile');
    if (f) {
      f.addEventListener('change', async () => { const url = f.files[0] && await toLogo(f.files[0]).catch(() => null); if (!url) return MH.toast('Could not read that image', 'err'); set('appLogo', url); $('#logoPrev').src = url; });
      $('#logoReset').addEventListener('click', () => { set('appLogo', ''); $('#logoPrev').src = MH.DEFAULT_ICON; });
    }
    if (arg === 'viz' || arg === 'nation') MH.vizUi.bind(root, arg === 'nation');
    if (arg === 'desktop') bindDesktop(root);
    if (arg === 'miniwin') MH.miniLook.bind(root);
    if (arg === 'hidden') MH.hidden.bind(root);
    if (arg === 'recovery') MH.recovery.bind(root);
    if (arg === 'about' && MH.update) MH.update.mount($('#upCard'));
    if (arg === 'about' || arg === 'storage') MH.care.bind(arg, root);
    if (arg === 'eq' || arg === 'sleep') MH.fx.bind(arg, root);
    if (arg === 'playback') bindKaraoke(PAGES.playback.items.find((it) => it.kind === 'karaoke'));
    if (arg === 'lyrics') MH.lyrics.bindSettings(root);
    if (arg === 'rpc') MH.rpcUi.mount($('#rpcRoot'));
    if (arg === 'account') { renderGoogle(); MH.connect.mount(); renderRpc(); clearInterval(rpcTimer); rpcTimer = setInterval(() => { if (!$('#dCard')) return clearInterval(rpcTimer); renderRpc(); }, 6000); }
  }

  // Karaoke card: model download / cancel / remove, vocal level, cache.
  function bindKaraoke(it) {
    const box = $('#kbCard'), K = MH.karaoke; let timer = 0, m = null;
    const size = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : (n || 0) < 1e6 ? '0 MB' : Math.round(n / 1e6) + ' MB'), pct = (v) => (v > 0 ? Math.round(v * 100) + '%' : 'Off');
    const btn = (act, label, dis) => `<button class="btn" data-kb="${act}"${dis ? ' disabled' : ''}>${label}</button>`;
    const draw = (err) => {
      const md = (m && m.model) || {}, down = m && m.installing;
      const st = err || (!m ? 'Checking...' : m.supported === false ? m.error || 'Not available on this PC.' : m.error && !down && !m.installed ? m.error : down ? `Downloading ${size(m.done_bytes)} of ${size(m.total_bytes)}` : m.installed ? `Installed, uses ${size(m.disk_bytes)}${m.device ? `. Runs on the ${m.device === 'gpu' ? 'graphics card' : 'processor'}` : ''}` : `Not downloaded. It also downloads by itself the first time you turn karaoke on.`);
      const foc = document.activeElement && document.activeElement.dataset.kb;
      box.innerHTML = `<div class="srow">${left(it)}</div>
        <div class="srow kb-model"><div class="srow-t"><b>AI model</b><span${err || (m && m.error) ? ' class="warn"' : ''} role="status">${esc(st)}</span>${md.name ? `<span>${esc(md.name)}${md.license ? ', ' + esc(md.license) + ' license' : ''}</span>` : ''}${down ? `<div class="up-bar" role="progressbar" aria-label="Model download" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(m.progress * 100)}"><i style="width:${(m.progress * 100).toFixed(1)}%"></i></div>` : ''}</div>
          <div class="srow-c">${!m || m.supported === false ? '' : down ? btn('cancel', 'Cancel') : m.installed ? btn('remove', 'Remove') : btn('install', `Download${m.total_bytes || md.size ? ' (' + size(m.total_bytes || md.size) + ')' : ''}`)}</div></div>
        <label class="srow range"><div class="srow-t"><b>Vocal level</b><span>How much of the lead vocals stays in karaoke mode. The slider in full screen changes the same level.</span></div><input type="range" id="kbVocal" min="0" max="100" step="1" value="${Math.round(K.vocal * 100)}" aria-label="Vocal level"><output>${pct(K.vocal)}</output></label>
        <div class="srow"><div class="srow-t"><b>Karaoke cache</b><span>${m ? size(m.cache_bytes) : '...'}. Songs you already sang start right away.</span></div><div class="srow-c">${btn('clear-cache', 'Clear', !m || !m.cache_bytes)}</div></div>`;
      if (foc) { const b = box.querySelector(`[data-kb="${foc}"]`) || box.querySelector('.kb-model [data-kb]'); if (b) b.focus(); }
    };
    const load = async (act) => {
      clearTimeout(timer); let err = '';
      try { m = await K.model(act); } catch (e) { err = e.message; }
      if (!box.isConnected) return;
      draw(err); if (m && m.installing) timer = setTimeout(load, 700);
    };
    box.addEventListener('click', async (e) => {
      const act = e.target.dataset.kb; if (!act) return;
      if (act === 'remove' && !(await MH.confirm('Remove the karaoke model? You can download it again later.', 'Remove'))) return;
      if (act === 'remove' && K.on) K.toggle();
      load(act);
    });
    box.addEventListener('input', (e) => { if (e.target.id === 'kbVocal') { K.setVocal(e.target.value / 100); e.target.nextElementSibling.textContent = pct(K.vocal); } });
    draw(); load();
  }

  // Desktop options live in the native app (Python side); in a plain browser they are shown disabled.
  async function bindDesktop(root) {
    const api = window.pywebview && window.pywebview.api, rows = [...root.querySelectorAll('.dsk')];
    const lock = (el, note) => { el.style.opacity = '.5'; el.querySelectorAll('button').forEach((b) => { b.disabled = true; }); if (note) el.querySelector('.srow-t span').textContent = note; };
    if (!api || !api.desktop_get) { rows.forEach((r) => lock(r, 'Available in the MuHae desktop app.')); return; }
    let cfg; try { cfg = await api.desktop_get(); } catch (_) { return; }
    root.querySelectorAll('.switch[data-dk]').forEach((b) => {
      const k = b.dataset.dk, on = k === 'startup' ? cfg.startup : cfg.prefs[k];
      b.classList.toggle('on', !!on); b.setAttribute('aria-checked', !!on);
      if (k === 'startup' && !cfg.frozen) lock(b.closest('.dsk'), 'Only in the installed app (this is a development run).');
      b.addEventListener('click', async () => {
        const v = !b.classList.contains('on');
        try { await api.desktop_set(k, v); b.classList.toggle('on', v); b.setAttribute('aria-checked', v); } catch (_) { MH.toast('Could not change that setting', 'err'); }
      });
    });
    $('#dskMini')?.addEventListener('click', () => api.toggle_mini());
  }

  function set(key, v) {
    S[key] = v;
    if (key === 'romanDefault') S.lyMode = v ? 'both' : 'orig';
    MH.saveSettings();
    if (key === 'fx' || key === 'eco' || key === 'saver') MH.applyFx();
    if (key === 'perfMode' && v === 'auto' && MH.perf) MH.perf.reset();
    if (key === 'lyPrefer') MH.lyrics.providersChanged();
    if (key === 'theme') MH.applyTheme();
    if (key === 'appName' || key === 'appLogo') MH.applyBrand();
    MH.emit('settings');
  }

  // Crop to a centered square and downscale so localStorage stays small.
  const toLogo = (file) => new Promise((res, rej) => {
    const u = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const w = im.naturalWidth || 128, h = im.naturalHeight || 128, side = Math.min(w, h);
      c.getContext('2d').drawImage(im, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 128, 128); URL.revokeObjectURL(u); res(c.toDataURL('image/png'));
    };
    im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('bad image')); };
    im.src = u;
  });

  // ---- Google ----
  const desktopLogin = () => window.pywebview && window.pywebview.api && window.pywebview.api.google_login;

  let acctRetry = 0;
  const acctIncomplete = () => { const st = MH.pls.status || {}, u = st.user; return !!st.logged_in && !(u && typeof u === 'object' && u.name && u.avatar); };
  // Single writer of the account state; also persisted so the next launch shows the last known account at once.
  MH.saveAcct = (st) => {
    MH.pls.status = st;
    try { st.logged_in ? localStorage.setItem('mh.acct', JSON.stringify(st)) : localStorage.removeItem('mh.acct'); } catch (e) { /* ignore */ }
  };
  // Desktop only: re-collect cookies from the WebView2 jar (source of truth); backend keeps them only if they validate.
  let silentAt = 0;
  const silentRefresh = async (force) => {
    const a = window.pywebview && window.pywebview.api, st = MH.pls.status || {};
    if (!a || !a.google_refresh_cookies || !st.configured || (!force && Date.now() - silentAt < 5 * 60e3)) return;
    silentAt = Date.now();
    try { const r = await a.google_refresh_cookies(); if (r && r.success) MH.refreshAccount(); } catch (e) { /* keep current state */ }
  };
  setTimeout(() => silentRefresh(true), 45e3);
  setInterval(() => silentRefresh(true), 25 * 60e3);
  MH.refreshAccount = async (known) => {
    const j = known ? { status: known } : await MH.api('/api/muhae/google/status').catch(() => null);
    if (j && j.status) MH.saveAcct(j.status);
    if (j && j.status && j.status.degraded) silentRefresh();
    await Promise.all([MH.loadPlaylists(), MH.loadLikes()]);
    MH.renderSidebar();
    if ($('#gCard')) renderGoogle();
    if (!location.hash.startsWith('#/settings')) MH.render();
    // Right after sign-in YouTube can answer a moment late: re-check a few times until name + photo show up.
    clearTimeout(acctRetry);
    if (acctIncomplete()) { const n = (MH.refreshAccount.n = (MH.refreshAccount.n || 0) + 1); if (n <= 4) acctRetry = setTimeout(() => MH.refreshAccount(), [1500, 3000, 6000, 12000][n - 1]); } else MH.refreshAccount.n = 0;
  };
  window.addEventListener('focus', () => { if (acctIncomplete()) { MH.refreshAccount.n = 0; MH.refreshAccount(); } });

  // Desktop app: Google's own sign-in window. Browser: device-flow OAuth fallback on the account page.
  MH.googleSignIn = async () => {
    if (desktopLogin()) {
      MH.$$('[data-gsign]').forEach((b) => { b.disabled = true; b.textContent = 'Waiting for sign-in...'; });
      MH.refreshAccount.n = 0;
      try {
        const r = await window.pywebview.api.google_login();
        r && r.success ? MH.toast('Signed in with Google') : MH.toast((r && r.error) || 'Sign-in was cancelled', 'err');
      } catch (e) { MH.toast('Sign-in failed: ' + e.message, 'err'); }
      await MH.refreshAccount();
    } else if ($('#gMsg')) deviceFlow();
    else location.hash = '#/settings/account';
  };
  MH.googleSignOut = async () => { await MH.api('/api/muhae/google/logout', {}); MH.toast('Google disconnected'); await MH.refreshAccount(); };

  async function renderGoogle(msg = '') {
    const box = $('#gCard'); if (!box) return;
    const j = await MH.api('/api/muhae/google/status').catch(() => null);
    if (j && j.status) MH.saveAcct(j.status);          // a failed request keeps the last known state instead of showing Guest
    const st = MH.pls.status || { logged_in: false }; MH.renderSidebar();
    const u = MH.accountUser();
    const ago = (t) => { if (!t) return 'not yet'; const m = Math.max(0, Math.round((Date.now() / 1000 - t) / 60)); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
    const sub = !st.logged_in ? 'Not signed in' : 'Signed in as ' + esc(u.name) + (u.handle && u.handle !== u.name ? ' (' + esc(u.handle) + ')' : '')
      + `<br><small class="mut">${st.degraded ? 'Session needs attention - last verified ' + ago(st.verified_at) : st.reconnecting ? 'Reconnecting - last verified ' + ago(st.verified_at) : 'Verified ' + ago(st.verified_at)}</small>`;
    box.innerHTML = `<div class="int-h">${u.in && u.avatar ? `<img class="av" src="${esc(u.avatar)}" alt="" referrerpolicy="no-referrer" onerror="this.outerHTML=MH.ic('google')">` : ic('google')}<div><b>Google / YouTube Music ${!st.logged_in ? '<span class="stc off"><i></i>Not connected</span>' : st.degraded ? '<span class="stc warn"><i></i>Needs attention</span>' : st.reconnecting ? '<span class="stc warn"><i></i>Reconnecting</span>' : '<span class="stc ok"><i></i>Connected</span>'}</b><span>${sub}</span></div>
      ${st.logged_in ? `${st.degraded || st.reconnecting ? '<button class="btn primary" id="gRe" data-gsign>Reconnect</button>' : ''}<button class="btn" id="gOut">Sign out</button>` : '<button class="btn primary" id="gAuth" data-gsign>Sign in with Google</button>'}</div><div class="int-note" id="gMsg">${msg}</div>`;
    $('#gOut')?.addEventListener('click', MH.googleSignOut);
    $('#gAuth')?.addEventListener('click', MH.googleSignIn);
    $('#gRe')?.addEventListener('click', MH.googleSignIn);
  }

  async function deviceFlow() {
    const w = window.open('', '_blank');               // opened at click time so the popup is not blocked
    const btn = $('#gAuth'); if (btn) btn.disabled = true;
    const j = await MH.api('/api/muhae/google/oauth/start', {}).catch((e) => ({ error: e.message }));
    if (j.need_credentials) {
      if (w) w.close(); if (btn) btn.disabled = false;
      $('#gMsg').innerHTML = '<p class="warn">Browser sign-in needs Google credentials: add <code>GOOGLE_OAUTH_CLIENT_ID</code> and <code>GOOGLE_OAUTH_CLIENT_SECRET</code> to <code>.env</code> (OAuth client type "TVs and Limited Input devices", YouTube Data API v3 enabled), then restart MuHae. The desktop app signs in without this.</p>';
      return;
    }
    if (!j.success || !j.url) { if (w) w.close(); if (btn) btn.disabled = false; return MH.toast(j.error || 'Could not start Google login', 'err'); }
    if (w) w.location.href = j.url;
    $('#gMsg').innerHTML = `<p>Enter this code on the Google page: <b class="code">${esc(j.user_code || '')}</b> <a href="${esc(j.url)}" target="_blank" rel="noopener">Open page</a></p><p class="mut">Waiting for approval...</p>`;
    const end = Date.now() + (j.expires_in || 600) * 1000;
    clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      const p = await MH.api('/api/muhae/google/oauth/poll', {}).catch(() => ({}));
      if (p.done || (p.success === true && !p.pending)) { clearInterval(pollTimer); MH.toast('Google connected'); MH.refreshAccount(p.status); }
      else if (p.error || Date.now() > end) { clearInterval(pollTimer); renderGoogle(`<p class="warn">${esc(p.error || 'Login timed out. Try again.')}</p>`); }
    }, Math.max(2, j.interval || 5) * 1000);
  }

  // ---- Discord Rich Presence ----
  async function renderRpc() {
    const box = $('#dCard'); if (!box) return;
    const j = await MH.api('/api/muhae/rpc/status').catch(() => null), r = (j && j.rpc) || {};
    if (!$('#dCard')) return;
    MH.rpc.enabled = !!r.enabled;
    const ui = r.user_info || {}, name = ui.global_name || ui.username || (typeof r.user === 'string' ? r.user : '') || '';
    const avatar = r.connected && ui.avatar_url;
    const hint = !r.enabled ? 'Turn this on to show the song you are playing on your Discord profile.'
      : r.connected ? 'Your status updates while a song is playing.'
      : 'Open the Discord desktop app. MuHae connects by itself.' + (r.last_error ? ` <span class="warn">${esc(r.last_error)}</span>` : '');
    box.innerHTML = `<div class="int-h">${avatar ? `<img class="av" src="${esc(avatar)}" alt="" referrerpolicy="no-referrer">` : `<span class="tile t-indigo">${ic('discord')}</span>`}<div><b>Show on my Discord profile ${MH.rpcChip ? MH.rpcChip(r) : ''}</b><span>${hint}</span></div>${sw('rpc', r.enabled, 'Discord Rich Presence')}</div>`;
    $('[data-key=rpc]', box).addEventListener('click', async () => {
      const on = !MH.rpc.enabled;
      const t = await MH.api('/api/muhae/rpc/toggle', { enabled: on }).catch(() => null);
      MH.rpc.enabled = on; renderRpc();
      if (on && MH.player.cur) MH.audio.dispatchEvent(new Event('seeked'));
      if (!t) MH.toast('Could not reach Discord RPC', 'err');
    });
  }

  // ---- sidebar account popover ----
  $('#sbAcct').addEventListener('click', (e) => {
    const u = MH.accountUser();
    MH.menu(u.in
      ? [{ head: u.name }, { label: 'Add Account', icon: 'plus', fn: MH.googleSignIn }, { label: 'Disconnect', icon: 'close', danger: true, fn: MH.googleSignOut }]
      : [{ head: 'Guest' }, { label: 'Sign in with Google', icon: 'google', fn: MH.googleSignIn }, { label: 'Settings', icon: 'gear', fn: MH.openSettings }],
    0, 0, e.currentTarget);
  });

  MH.initIntegrations = async () => { const j = await MH.api('/api/muhae/rpc/settings').catch(() => null); if (!j) return; MH.rpc.enabled = !!(j.rpc && j.rpc.enabled); MH.rpc.lyrics = !!(j.settings && j.settings.lyrics_state); MH.rpc.tray = !j.settings || j.settings.show_in_tray !== false; };
})();
