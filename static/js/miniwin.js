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
    sent = { ...s, id: P.cur ? P.cur.id : '', cover: MH.thumb(s.cover, 400), solid: document.body.style.getPropertyValue('--solid'), t: a.currentTime || 0, d: dur(), busy: !!P.buffering, at: Date.now(), theme: document.documentElement.dataset.theme, lite: MH.lite(), glass: MH.glassMat?.('sheet') };
    ch.postMessage({ state: sent });
  };
  const send = () => { if (on && !queued) { queued = true; queueMicrotask(post); } };
  ['track', 'state', 'mode', 'like', 'palette', 'settings', 'glass'].forEach((e) => MH.on(e, send));
  MH.on('time', () => {   // the mini window runs its own clock: correct it only when it is off (seek, buffering, new length)
    if (on && sent && (Math.abs(sent.t + (sent.playing ? (Date.now() - sent.at) / 1000 : 0) - a.currentTime) > 0.35 || Math.abs(sent.d - dur()) > 0.5)) send();
  });
  const cmd = { play: 'playPause', prev: 'prev', next: 'next', shuffle: 'toggleShuffle', repeat: 'toggleRepeat', like: 'toggleLike' };
  ch.onmessage = ({ data: m }) => {
    if (m.hello) { on = true; sent = null; send(); }
    else if (m.bye) on = false;
    else if (m.seek != null) { P.seek(m.seek); send(); }
    else if (cmd[m.cmd]) window.MuHae[cmd[m.cmd]]();
  };
  ch.postMessage({ up: true });   // a reloaded main page finds a mini window that is already open
})();
