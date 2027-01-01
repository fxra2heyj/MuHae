// Main-window side of the always-on-top mini player (templates/mini.html). The two pages talk over a BroadcastChannel, so neither
// Python nor a poll sits between a click and its effect. Silent until that window says hello.
(function () {
  'use strict';
  const MH = window.MH, P = MH.player, a = MH.audio, ch = new BroadcastChannel('muhae-mini');
  let on = false, queued = false, sent = null;
  const dur = () => a.duration || (P.cur && P.cur.duration) || 0;
  const post = () => {
    queued = false; if (!on) return;
    const s = window.MuHae.state();
    sent = { ...s, id: P.cur ? P.cur.id : '', cover: MH.thumb(s.cover, 400), solid: document.body.style.getPropertyValue('--solid'), t: a.currentTime || 0, d: dur(), busy: !!P.buffering, at: Date.now(), theme: document.documentElement.dataset.theme, lite: MH.lite(), glass: MH.glassMat?.('sheet'), see: !!MH.settings.miniSee, vol: P.muted ? 0 : MH.settings.vol };
    ch.postMessage({ state: sent });
  };
  // The lines as the user reads them (romanization / translation choices applied), small enough to post whole.
  const postLy = () => {
    if (!on) return;
    const L = MH.lyrics, S = MH.settings, ok = L.status === 'ok' && L.sync !== 'plain';
    ch.postMessage({ ly: { id: L.id, off: L.offset() + L.cfg('offG'), items: !ok ? [] : L.items.map((l) => {
      if (l.type === 'gap') return { gap: 1, s: l.s, e: l.e };
      const rm = L.romanOf(l), only = S.lyMode === 'romaji' && !!rm;
      return { s: l.s, e: l.e, x: only ? rm : l.text, w: only ? [] : l.words.map((w, i) => [w.s, w.e, w.t + (w.pw || i === l.words.length - 1 || /\s$/.test(w.t) ? '' : ' ')]),
        r: S.lyMode === 'both' ? rm : '', tr: S.lyTr ? L.trOf(l) : '', b: l.bgs.map((b) => (only && L.romanOf(b)) || b.text).join(' ') };
    }) } });
  };
  const send = () => { if (on && !queued) { queued = true; queueMicrotask(post); } };
  ['track', 'state', 'mode', 'like', 'palette', 'settings', 'glass'].forEach((e) => MH.on(e, send));
  ['lyrics', 'settings'].forEach((e) => MH.on(e, postLy));
  MH.on('time', () => {   // the mini window runs its own clock: correct it only when it is off (seek, buffering, new length)
    if (on && sent && (Math.abs(sent.t + (sent.playing ? (Date.now() - sent.at) / 1000 : 0) - a.currentTime) > 0.35 || Math.abs(sent.d - dur()) > 0.5)) send();
  });
  const cmd = { play: 'playPause', prev: 'prev', next: 'next', shuffle: 'toggleShuffle', repeat: 'toggleRepeat', like: 'toggleLike', mute: 'toggleMute' };
  ch.onmessage = ({ data: m }) => {
    if (m.hello) { on = true; sent = null; send(); postLy(); }
    else if (m.bye) { on = false; ch.postMessage({ up: true }); }   // the other one (window or settings preview) may still be open: it says hello again
    else if (m.vol != null) P.setVolume(m.vol);
    else if (m.seek != null) { P.seek(m.seek); send(); }
    else if (cmd[m.cmd]) window.MuHae[cmd[m.cmd]]();
  };
  ch.postMessage({ up: true });   // a reloaded main page finds a mini window that is already open
})();
