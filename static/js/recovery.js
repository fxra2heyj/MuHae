// Blocking <head> script, runs before every app script: applies queued recovery actions, repairs damaged saved state,
// exposes safe mode, and sends the heartbeat the desktop watchdog listens to. Needs nothing from the app bundle.
(function () {
  'use strict';
  var B = window.__MH_BOOT || {}, doc = document.documentElement, ls = null;
  try { ls = window.localStorage; ls.length; } catch (e) { ls = null; }
  var R = window.MHRecovery = { safe: !!B.safe, why: B.why || '', bad: B.bad || [], healed: (B.healed || []).slice(), booted: false, ready: false };
  if (R.safe) doc.dataset.safe = '1';
  var mine = function (k) { return k.indexOf('muhae.') === 0 || k.indexOf('mh.') === 0; };
  var keys = function () { var o = []; if (ls) for (var i = 0; i < ls.length; i++) { var k = ls.key(i); if (mine(k)) o.push(k); } return o; };
  var parse = function (raw) { try { return JSON.parse(raw); } catch (e) { return undefined; } };
  var post = function (url, body) { try { return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(function () {}); } catch (e) { return null; } };
  var clamp = function (o, k, lo, hi) { if (k in o && (typeof o[k] !== 'number' || !isFinite(o[k]) || o[k] < lo || o[k] > hi)) delete o[k]; };

  // Repairs a decoded value in place, or returns null when it is unusable. Settings: plain object, sane size and numbers.
  var CHECK = {
    settings: function (o, raw) {
      if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).length > 300 || raw.length > 600000) return null;
      clamp(o, 'vol', 0, 1); clamp(o, 'crossfade', 0, 12); clamp(o, 'lyFs', 8, 120); clamp(o, 'vizSens', 0, 300);
      return o;
    },
    session: function (o) {
      if (!o || typeof o !== 'object' || !Array.isArray(o.queue) || o.queue.length > 2000) return null;
      var bad = R.bad, keep = [], idx = Math.max(0, Math.min(o.queue.length - 1, Math.floor(+o.index) || 0)), ni = 0;
      for (var i = 0; i < o.queue.length; i++) {
        var t = o.queue[i];
        if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id || bad.indexOf(t.id) >= 0) continue;   // also drops songs that froze a previous run
        if (i < idx) ni++;
        keep.push(t);
      }
      if (!keep.length) return null;
      o.queue = keep; o.index = Math.min(ni, keep.length - 1);
      if (typeof o.pos !== 'number' || !isFinite(o.pos) || o.pos < 0) o.pos = 0;
      return o;
    },
  };

  function backupLs() {
    try { var x = new XMLHttpRequest(); x.open('GET', '/api/muhae/recovery/backup', false); x.send(); var j = JSON.parse(x.responseText); return j && j.ls; } catch (e) { return null; }
  }
  function fixed(name, bk) {
    var k = 'muhae.' + name, raw = ls.getItem(k);
    if (raw == null) return;
    var v = CHECK[name](parse(raw), raw);
    if (v) { ls.setItem(k, JSON.stringify(v)); return; }
    post('/api/muhae/recovery/corrupt', { key: name, raw: raw });
    var old = (bk = bk || backupLs() || {})[k], ov = typeof old === 'string' ? CHECK[name](parse(old), old) : null;
    if (ov) { ls.setItem(k, JSON.stringify(ov)); R.healed.push(name + ' (restored from backup)'); } else { ls.removeItem(k); R.healed.push(name + ' (reset)'); }
    return bk;
  }

  if (ls) {
    try {
      var A = B.actions || [], imp = B.import;
      if (A.indexOf('factory') >= 0) ls.clear();
      if (A.indexOf('restore') >= 0 && imp) { keys().forEach(function (k) { ls.removeItem(k); }); }
      if (imp) Object.keys(imp).forEach(function (k) { if (mine(k) && typeof imp[k] === 'string' && (A.indexOf('restore') >= 0 || ls.getItem(k) == null)) ls.setItem(k, imp[k]); });
      if (A.indexOf('reset_session') >= 0) ls.removeItem('muhae.session');
      if (A.indexOf('reset_appearance') >= 0) {
        var s = parse(ls.getItem('muhae.settings') || '{}');
        if (s && typeof s === 'object') {
          ['fx', 'eco', 'saver', 'theme', 'glassOn', 'glassEngine', 'glass', 'motion', 'motionMini', 'perfMode', 'fps', 'viz', 'vizStyle', 'vizSens', 'vizBars', 'vizSpin', 'vizReduce', 'coloredBg'].forEach(function (k) { delete s[k]; });
          Object.keys(s).forEach(function (k) { if (k.indexOf('viz') === 0) delete s[k]; });
          ls.setItem('muhae.settings', JSON.stringify(s));
        }
        ['muhae.hz'].forEach(function (k) { ls.removeItem(k); });
      }
      var bk = fixed('settings'); fixed('session', bk);
      keys().forEach(function (k) { if (parse(ls.getItem(k)) === undefined) ls.removeItem(k); });     // any other unreadable key: the app falls back to its default
    } catch (e) { /* storage unavailable or full: the app still starts with defaults */ }
  }

  // Safe mode: called by util.js right after the settings are loaded. Heavy/optional features are forced off in memory only:
  // saving writes the user's real values back, so leaving safe mode restores their setup.
  R.applySafe = function (MH) {
    var S = MH.settings, orig = {}, force = { perfMode: 'lite', fx: false, viz: false, glassOn: false, motion: false, motionMini: false, resume: false, autoplay: false, autoUpdate: false, lyPreload: false, lpRemember: false };
    Object.keys(force).forEach(function (k) { orig[k] = S[k]; S[k] = force[k]; });
    MH.saveSettings = function () { var o = Object.assign({}, S); Object.keys(orig).forEach(function (k) { if (orig[k] === undefined) delete o[k]; else o[k] = orig[k]; }); MH.store.set('settings', o); };
  };

  // Called by player.js just before a saved session is restored (the step that froze the app once).
  R.onRestore = function (t) {
    try { navigator.sendBeacon('/api/muhae/recovery/restoring', String(t && t.id)); } catch (e) { /* ignore */ }
    if (B.freeze && !R.safe) { var f = function () { Promise.resolve().then(f); }; f(); }          // test-only hook (MUHAE_TEST_FREEZE_ON_RESTORE=1): a microtask loop that blocks the page
  };

  // Heartbeat every 2 s from the main thread: a frozen page cannot send it. Ready = booted + ~5 s of unbroken beats.
  var gen = Math.random().toString(36).slice(2, 10), last = 0, since = 0;
  function beat() {
    var now = Date.now();
    if (last && now - last > 6000) since = 0;                                   // the page was starved: the healthy streak starts over
    last = now;
    if (R.booted && !since) since = now;
    try { fetch('/api/muhae/health/hb?g=' + gen + '&b=' + (R.booted ? 1 : 0), { cache: 'no-store', keepalive: true }).catch(function () {}); } catch (e) { /* ignore */ }
    if (R.booted && !R.ready && now - since >= 5000) {
      R.ready = true; post('/api/muhae/health/ready', {}); if (!R.safe) setTimeout(R.snapshot, 1500);
    }
  }
  // Known-good copy of the saved state for the rolling backups (3 kept by the server).
  R.snapshot = function () {
    if (!ls || !R.ready || R.safe) return;
    var o = {}; keys().forEach(function (k) { o[k] = ls.getItem(k); });
    if (JSON.stringify(o).length < 1900000) post('/api/muhae/recovery/snapshot', { ls: o });
  };
  setInterval(beat, 2000); beat();
  setInterval(R.snapshot, 240000);
})();
