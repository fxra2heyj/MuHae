(function () {
  'use strict';
  // Command palette (Ctrl+K): commands + song search. Keys only act while it is open.
  const MH = window.MH, P = MH.player, esc = MH.esc, ic = MH.ic;
  const go = (h) => () => { MH.closeFS && MH.closeFS(); location.hash = h; };
  const side = (t) => () => { if (!P.cur) return MH.toast('Play a song first'); MH.isFS && MH.isFS() ? MH.toggleFsSide(t) : MH.toggleLyricsPanel(t); };
  const sl = () => MH.fx.sleep;
  const sleepAt = (m) => ({ id: 'sleep' + m, label: `Sleep timer: ${m} minutes`, icon: 'moon', k: 'sleep timer stop pause bed', fn: () => sl().start(m) });
  const commands = () => [
    { id: 'playpause', label: P.playing ? 'Pause' : 'Play', icon: P.playing ? 'pause' : 'play', k: 'play pause resume toggle', fn: () => P.toggle(), need: 1 },
    { id: 'next', label: 'Next song', icon: 'next', k: 'skip forward', fn: () => P.next(), need: 1 },
    { id: 'prev', label: 'Previous song', icon: 'prev', k: 'back rewind', fn: () => P.prev(), need: 1 },
    { id: 'like', label: MH.liked && P.cur && MH.liked.has(P.cur.id) ? 'Unlike this song' : 'Like this song', icon: 'star', k: 'favorite love heart', fn: () => MH.toggleLike(P.cur), need: 1 },
    { id: 'shuffle', label: 'Shuffle: ' + (P.shuffle ? 'turn off' : 'turn on'), icon: 'shuffle', k: 'random', fn: () => { P.setShuffle(!P.shuffle); MH.toast('Shuffle ' + (P.shuffle ? 'on' : 'off')); } },
    { id: 'repeat', label: 'Repeat mode: ' + P.repeat + ' (cycle)', icon: 'repeat', k: 'loop', fn: () => { P.cycleRepeat(); MH.toast('Repeat ' + ({ off: 'off', all: 'all', one: 'one song' }[P.repeat])); } },
    { id: 'mute', label: P.muted ? 'Unmute' : 'Mute', icon: P.muted ? 'mute' : 'vol', k: 'volume sound', fn: () => P.setMuted(!P.muted) },
    { id: 'fs', label: 'Full-screen player', icon: 'monitor', k: 'now playing expand', fn: () => (MH.isFS && MH.isFS() ? MH.closeFS() : MH.openFS()), need: 1 },
    { id: 'lyrics', label: 'Lyrics panel', icon: 'lyrics', k: 'words karaoke', fn: side('lyrics') },
    { id: 'queue', label: 'Queue (Up next)', icon: 'queue', k: 'up next list', fn: side('queue') },
    sleepAt(15), sleepAt(30), sleepAt(45), sleepAt(60),
    { id: 'sleeptrack', label: 'Sleep timer: end of this song', icon: 'moon', k: 'sleep timer stop pause bed', fn: () => sl().track(), need: 1 },
    ...(sl().active() ? [{ id: 'sleepoff', label: 'Sleep timer: turn off', icon: 'close', k: 'sleep timer cancel', fn: () => sl().cancel() }] : []),
    { id: 'home', label: 'Go to Home', icon: 'home', k: 'page', fn: go('#/home') },
    { id: 'search', label: 'Go to Search', icon: 'search', k: 'find page', fn: () => MH.focusSearch() },
    { id: 'new', label: 'Go to New', icon: 'new', k: 'page releases', fn: go('#/new') },
    { id: 'recent', label: 'Go to Recently Played', icon: 'clock', k: 'library history page', fn: go('#/recent') },
    { id: 'artists', label: 'Go to Artists', icon: 'mic', k: 'library page', fn: go('#/artists') },
    { id: 'albums', label: 'Go to Albums', icon: 'disc', k: 'library page', fn: go('#/albums') },
    { id: 'songs', label: 'Go to Songs', icon: 'note', k: 'library page', fn: go('#/songs') },
    { id: 'mixes', label: 'Go to Made for You', icon: 'user', k: 'library mixes page', fn: go('#/mixes') },
    { id: 'downloads', label: 'Go to Downloads', icon: 'download', k: 'library offline page', fn: go('#/downloads') },
    { id: 'playlists', label: 'Go to Playlists', icon: 'layers', k: 'library page', fn: go('#/playlists') },
    { id: 'liked', label: 'Go to Liked Music', icon: 'star', k: 'library favorites page', fn: go('#/pl/fav-01') },
    { id: 'settings', label: 'Open Settings', icon: 'gear', k: 'preferences', fn: go('#/settings') },
    { id: 's-playback', label: 'Settings: Playback', icon: 'play', k: 'crossfade loudness normalization autoplay quality', fn: go('#/settings/playback') },
    { id: 's-eq', label: 'Settings: Equalizer', icon: 'eq', k: 'bass treble', fn: go('#/settings/eq') },
    { id: 's-sleep', label: 'Settings: Sleep timer', icon: 'moon', k: 'custom minutes', fn: go('#/settings/sleep') },
    { id: 's-look', label: 'Settings: Appearance', icon: 'sliders', k: 'theme glass', fn: go('#/settings/appearance') },
    { id: 's-keys', label: 'Keyboard shortcuts', icon: 'keyboard', k: 'help keys hotkeys', fn: () => MH.showShortcuts() },
    { id: 's-about', label: 'Settings: About', icon: 'info', k: 'version update', fn: go('#/settings/about') },
  ].filter((c) => !c.need || P.cur);

  const RK = 'cmdk.recent', recent = () => MH.store.get(RK, []);
  const rank = (c, q) => {   // 0 label starts with, 1 word starts with, 2 label contains, 3 keywords; -1 = no match
    const l = c.label.toLowerCase(), t = q.split(/\s+/);
    if (!t.every((w) => l.includes(w) || c.k.includes(w))) return -1;
    return l.startsWith(q) ? 0 : t.every((w) => (' ' + l).includes(' ' + w)) ? 1 : t.every((w) => l.includes(w)) ? 2 : 3;
  };
  const hi = (s, q) => {
    const t = q.split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return t.length ? esc(s).replace(new RegExp('(' + t.map(esc).join('|') + ')', 'ig'), '<mark>$1</mark>') : esc(s);
  };

  let el = null, restore = null, ctl = null, songs = [], busy = false;
  const close = () => {
    if (!el) return; const o = el; el = null; if (ctl) ctl.abort();
    o.classList.add('out'); setTimeout(() => o.remove(), 160);
    restore && restore.isConnected && restore.focus && restore.focus({ preventScroll: true });
  };
  function open() {
    if (el) return;
    MH.closeMenu && MH.closeMenu();
    restore = document.activeElement; songs = []; busy = false;
    const o = el = document.createElement('div'); o.className = 'cmdk';
    o.innerHTML = `<div class="cmdk-card" role="dialog" aria-modal="true" aria-label="Command palette">
      <div class="cmdk-in">${ic('search')}<input type="text" role="combobox" aria-expanded="true" aria-controls="cmdkList" aria-autocomplete="list" placeholder="Type a command or search songs" autocomplete="off" spellcheck="false" aria-label="Command palette"><kbd>Esc</kbd></div>
      <div class="cmdk-list" id="cmdkList" role="listbox" aria-label="Results"></div>
      <div class="cmdk-foot"><span><kbd>\u2191</kbd><kbd>\u2193</kbd> move</span><span><kbd>Enter</kbd> run</span><span><kbd>Esc</kbd> close</span></div></div>`;
    document.body.appendChild(o);
    const inp = MH.$('input', o), list = MH.$('.cmdk-list', o);
    let items = [], ai = 0, last = '';
    const draw = () => {
      const q = inp.value.trim().toLowerCase(), all = commands(), rc = recent();
      let cs, nr = 0;
      if (!q) { const r = rc.map((id) => all.find((c) => c.id === id)).filter(Boolean); nr = r.length; cs = [...r, ...all.filter((c) => !rc.includes(c.id))].slice(0, 14); }
      else cs = all.map((c, i) => ({ c, r: rank(c, q), i, f: rc.indexOf(c.id) })).filter((x) => x.r >= 0)
        .sort((x, y) => x.r - y.r || (x.f < 0 ? 99 : x.f) - (y.f < 0 ? 99 : y.f) || x.i - y.i).map((x) => x.c).slice(0, 8);
      items = cs.map((c) => ({ cmd: c })).concat(q.length > 1 ? songs.map((t) => ({ song: t })) : []);
      if (q !== last) { ai = 0; last = q; }
      ai = Math.min(ai, Math.max(0, items.length - 1));
      let h = '', sec = '';
      items.forEach((it, i) => {
        const s = it.cmd ? (i < nr ? 'Recent' : 'Commands') : 'Songs';
        if (s !== sec) { sec = s; h += `<div class="cmdk-h" role="presentation">${s}</div>`; }
        h += it.cmd
          ? `<div class="cmdk-it${i === ai ? ' act' : ''}" role="option" id="ck${i}" data-i="${i}" aria-selected="${i === ai}">${ic(it.cmd.icon)}<span>${hi(it.cmd.label, q)}</span></div>`
          : `<div class="cmdk-it song${i === ai ? ' act' : ''}" role="option" id="ck${i}" data-i="${i}" aria-selected="${i === ai}">${MH.img(it.song.thumbnail, 56, 'cmdk-cv')}<span><b>${hi(it.song.title, q)}</b><small>${esc(it.song.artist)}</small></span>${ic('play')}</div>`;
      });
      if (q.length > 1 && !songs.length) h += `<div class="cmdk-h" role="presentation">Songs</div><div class="cmdk-none">${busy ? 'Searching songs...' : 'No songs found'}</div>`;
      if (!items.length && !(q.length > 1)) h = '<div class="cmdk-none">No matching commands</div>';
      list.innerHTML = h; inp.setAttribute('aria-activedescendant', items.length ? 'ck' + ai : '');
      const a = MH.$('.act', list); a && a.scrollIntoView({ block: 'nearest' });
    };
    const mark = () => { MH.$$('.cmdk-it', list).forEach((n, i) => { n.classList.toggle('act', i === ai); n.setAttribute('aria-selected', i === ai); }); inp.setAttribute('aria-activedescendant', 'ck' + ai); const a = MH.$('.act', list); a && a.scrollIntoView({ block: 'nearest' }); };
    const run = (i) => {
      const it = items[i]; if (!it) return; close();
      if (it.cmd) { MH.store.set(RK, [it.cmd.id, ...recent().filter((x) => x !== it.cmd.id)].slice(0, 6)); setTimeout(it.cmd.fn, 30); }
      else P.playList([it.song]);
    };
    const find = MH.debounce(async (v) => {
      if (!el) return;
      if (ctl) ctl.abort(); songs = [];
      if (v.length < 2) { busy = false; return draw(); }
      ctl = new AbortController(); busy = true; draw();
      try {
        const j = await (await fetch('/api/muhae/search?q=' + encodeURIComponent(v) + '&limit=5', { signal: ctl.signal })).json();
        if (!el || inp.value.trim() !== v) return;
        songs = (j.results || []).map(MH.norm).filter((t) => t.id).slice(0, 5);
      } catch (_) { return; }   // aborted or offline: commands still work
      busy = false; draw();
    }, 260);
    inp.addEventListener('input', () => { songs = []; busy = inp.value.trim().length > 1; draw(); find(inp.value.trim()); });
    o.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { ai = (ai + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; mark(); } }
      else if (e.key === 'Enter') { e.preventDefault(); run(ai); }
      else if (e.key === 'Tab') e.preventDefault();   // focus stays in the input
    });
    list.addEventListener('mousemove', (e) => { const n = e.target.closest('.cmdk-it'); if (n && +n.dataset.i !== ai) { ai = +n.dataset.i; mark(); } });
    list.addEventListener('click', (e) => { const n = e.target.closest('.cmdk-it'); if (n) run(+n.dataset.i); });
    o.addEventListener('pointerdown', (e) => { if (e.target === o) close(); });
    draw(); inp.focus();
  }
  MH.cmdk = { open, close, toggle: () => (el ? close() : open()), isOpen: () => !!el };
  MH.acts.cmdk = () => open();
})();
