(function () {
  'use strict';
  const MH = window.MH, P = MH.player, a = MH.audio, esc = MH.esc;
  const clamp = (v) => Math.max(0, Math.min(1, v));

  // Single source for the key handler, the cheat sheet and Settings > Keyboard shortcuts.
  // Esc (close full-screen player / menus / dialogs) is handled by playerui.js and menus.js.
  MH.SHORTCUTS = [
    { g: 'Playback', keys: ['Space'], label: 'Play / pause' },
    { g: 'Playback', keys: ['Ctrl', '\u2190'], label: 'Previous song' },
    { g: 'Playback', keys: ['Ctrl', '\u2192'], label: 'Next song' },
    { g: 'Playback', keys: ['\u2190'], label: 'Rewind 5 seconds' },
    { g: 'Playback', keys: ['\u2192'], label: 'Forward 5 seconds' },
    { g: 'Playback', keys: ['Shift', '\u2190'], label: 'Rewind 10 seconds' },
    { g: 'Playback', keys: ['Shift', '\u2192'], label: 'Forward 10 seconds' },
    { g: 'Playback', keys: ['\u2191'], label: 'Volume up' },
    { g: 'Playback', keys: ['\u2193'], label: 'Volume down' },
    { g: 'Playback', keys: ['M'], label: 'Mute / unmute' },
    { g: 'Playback', keys: ['S'], label: 'Shuffle on / off' },
    { g: 'Playback', keys: ['R'], label: 'Repeat: off, all, one' },
    { g: 'Playback', keys: ['L'], label: 'Like the current song' },
    { g: 'Navigation', keys: ['F'], label: 'Full-screen player on / off' },
    { g: 'Navigation', keys: ['Y'], label: 'Lyrics panel on / off' },
    { g: 'Navigation', keys: ['Q'], label: 'Queue panel on / off' },
    { g: 'Navigation', keys: ['Esc'], label: 'Close full-screen player, lyrics panel, menus and dialogs' },
    { g: 'Navigation', keys: ['/'], label: 'Search' },
    { g: 'Navigation', keys: ['Ctrl', 'K'], label: 'Command palette: commands and songs' },
    { g: 'Navigation', keys: ['Ctrl', ','], label: 'Open Settings' },
    { g: 'Navigation', keys: ['?'], label: 'Show keyboard shortcuts' },
  ];
  const kbds = (keys) => keys.map((k) => `<kbd>${esc(k)}</kbd>`).join('');
  MH.shortcutsHtml = () => MH.SHORTCUTS.map((s, i, a) => `${i && a[i - 1].g === s.g ? '' : `</div><div class="sgroup-l">${s.g}</div><div class="slist">`}<div class="srow"><div class="srow-t"><b>${esc(s.label)}</b></div><div class="srow-c kbds">${kbds(s.keys)}</div></div>`).join('');

  let sheet = null;
  const toggleSheet = () => {
    if (sheet && sheet.isConnected) return sheet.done(null);
    const rows = (g) => MH.SHORTCUTS.filter((s) => s.g === g).map((s) => `<div class="kb-row"><span>${esc(s.label)}</span><span class="kbds">${kbds(s.keys)}</span></div>`).join('');
    MH.modal(`<h3>Keyboard shortcuts</h3><div class="kb-cols"><div><h4>Playback</h4>${rows('Playback')}</div><div><h4>Navigation</h4>${rows('Navigation')}</div></div>
      <div class="modal-act"><button class="btn primary" data-v="">Done</button></div>`);
    sheet = MH._modal; sheet.classList.add('kb-modal');
    sheet.addEventListener('click', (e) => { if (e.target.closest('[data-v]')) sheet.done(null); });
  };
  MH.showShortcuts = toggleSheet;

  const typing = (el) => !!el && (/^(input|textarea|select)$/i.test(el.tagName) || el.getAttribute('role') === 'combobox' || el.isContentEditable);
  const inSlider = (el) => !!el.closest && !!el.closest('[role=slider],input[type=range]');
  const isFS = () => { const f = document.getElementById('fs'); return !!f && !f.hidden; };

  let keys = false;   // did focus get here by keyboard? After a mouse click Space must still play / pause, not press that button again
  window.addEventListener('pointerdown', () => { keys = false; }, true);

  // Capture phase and stopImmediatePropagation: this table replaces the older handler in player.js.
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.metaKey || e.isComposing) return;
    const el = e.target, k = e.key, ctrl = e.ctrlKey;
    if (k === 'Tab' || (el.closest && el.closest('[role=menu],[role=dialog]'))) keys = true;
    if (document.querySelector('.modal:not(.out)') && !(k === '?' && sheet && sheet.isConnected)) return;
    const used = () => { e.preventDefault(); e.stopImmediatePropagation(); return true; };
    const toast = (m) => MH.toast(m);

    if (ctrl) {
      if (k === 'k' || k === 'K') return used() && (MH.cmdk ? MH.cmdk.toggle() : MH.focusSearch());
      if (k === ',') return used() && MH.openSettings();
      if (k === 'Enter') return used() && (isFS() ? MH.closeFS() : MH.openFS());
      if (typing(el) || e.shiftKey) return;
      if (k === 'ArrowLeft') return used() && P.prev();
      if (k === 'ArrowRight') return used() && P.next();
      return;
    }
    if (typing(el)) return;
    const onBtn = el.closest && el.closest('button,[role=button],a,summary');
    switch (k) {
      case ' ': if (!(onBtn && keys) && !inSlider(el)) used() && P.toggle(); break;
      case 'ArrowLeft': case 'ArrowRight':
        if (inSlider(el)) break;
        used(); P.seek(a.currentTime + (k === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 5)); break;
      case 'ArrowUp': case 'ArrowDown':
        if (inSlider(el) || (el.closest && el.closest('[role=menu]'))) break;
        used(); P.setVolume(clamp(Math.round((a.volume + (k === 'ArrowUp' ? 0.05 : -0.05)) * 100) / 100)); break;
      case 'm': case 'M': used(); P.setMuted(!P.muted); toast(P.muted ? 'Muted' : 'Unmuted'); break;
      case 's': case 'S': used(); P.setShuffle(!P.shuffle); toast('Shuffle ' + (P.shuffle ? 'on' : 'off')); break;
      case 'r': case 'R': used(); P.cycleRepeat(); toast('Repeat ' + ({ off: 'off', all: 'all', one: 'one song' }[P.repeat])); break;
      case 'l': case 'L': used(); P.cur && MH.toggleLike(P.cur); break;
      case 'y': case 'Y': used(); P.cur && MH.toggleLyricsPanel('lyrics'); break;
      case 'q': case 'Q': used(); P.cur && MH.toggleLyricsPanel('queue'); break;
      case 'f': case 'F': used(); isFS() ? MH.closeFS() : MH.openFS(); break;
      case '/': used(); MH.focusSearch(); break;
      case '?': used(); toggleSheet(); break;
    }
  }, true);

  // ---- Media Session: Windows media overlay, hardware media keys, Bluetooth headsets ----
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession, set = (n, f) => { try { ms.setActionHandler(n, f); } catch (_) { /* unsupported */ } };
    const art = (u) => (u ? [96, 128, 192, 256, 384, 512].map((n) => ({ src: MH.thumb(u, n), sizes: n + 'x' + n })) : []);
    const meta = () => {
      const t = P.cur; if (!t) return;
      ms.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album || 'MuHae', artwork: art(t.thumbnail) });
    };
    MH.on('track', meta);
    set('play', () => { if (a.paused) P.toggle(); });
    set('pause', () => { if (!a.paused) P.toggle(); });
    set('stop', () => { if (!a.paused) P.toggle(); });
    set('previoustrack', () => P.prev()); set('nexttrack', () => P.next());
    set('seekto', (d) => P.seek(d.seekTime));
    set('seekbackward', (d) => P.seek(a.currentTime - (d.seekOffset || 10)));
    set('seekforward', (d) => P.seek(a.currentTime + (d.seekOffset || 10)));
    let last = 0;
    const pos = () => {
      if (!isFinite(a.duration) || a.duration <= 0) return;
      try { ms.setPositionState({ duration: a.duration, position: Math.min(a.currentTime, a.duration), playbackRate: a.playbackRate || 1 }); } catch (_) { /* ignore */ }
    };
    a.addEventListener('timeupdate', () => { const n = Date.now(); if (n - last > 1000) { last = n; pos(); } });
    meta();
  }
})();
