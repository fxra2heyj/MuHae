// Power saver: the one place that decides when background motion rests. Loops read MH.calm and listen for 'calm'; CSS has html.calm.
(function () {
  'use strict';
  const MH = window.MH, S = MH.settings, root = document.documentElement;
  let full = false, watched = null;      // full: another program fills a screen (told by webview_app.py)

  const why = () => (!S.saver ? '' : MH.onBattery() ? 'on battery' : full ? 'another app is full screen' : '');
  MH.saverNote = () => (why() ? 'Saving power now: ' + why() : '');
  MH.calm = false;

  function sync() {
    watch();
    const on = !!why();
    MH.$$('.saver-now').forEach((e) => { e.textContent = MH.saverNote(); e.hidden = !on; });
    if (on === MH.calm) return;
    MH.calm = on; root.classList.toggle('calm', on); MH.emit('calm', on);
  }
  function watch() {                     // the desktop app only looks for full-screen programs while the setting is on
    const api = window.pywebview && window.pywebview.api;
    if (!api || !api.watch_fullscreen || watched === S.saver) return;
    watched = S.saver; full = false; api.watch_fullscreen(watched);
  }
  MH.saverFull = (v) => { full = !!v; sync(); };

  MH.on('settings', sync); addEventListener('pywebviewready', sync);
  sync();
})();
