(function () {
  'use strict';
  const MH = window.MH;
  MH.renderSidebar();
  MH.player.restore();
  MH.render();
  MH.loadPlaylists().then(() => MH.render && 0);
  MH.loadLikes();
  MH.initIntegrations();
  MH.applyBrand();
  MH.initGlass();
  // Every range input paints its own filled track from --v (volume, glass sliders ...), also ones rendered later.
  const fillRange = (el) => { const mn = +el.min || 0, mx = el.max === '' ? 100 : +el.max; el.style.setProperty('--v', ((el.value - mn) / (mx - mn || 1) * 100) + '%'); };
  document.addEventListener('input', (e) => { if (e.target.matches && e.target.matches('input[type=range]')) fillRange(e.target); }, true);
  new MutationObserver(() => MH.$$('input[type=range]:not([data-rf])').forEach((el) => { el.dataset.rf = 1; fillRange(el); })).observe(document.body, { childList: true, subtree: true });
  MH.$$('input[type=range]').forEach((el) => { el.dataset.rf = 1; fillRange(el); });
  const acct = (n) => MH.api('/api/muhae/google/status').then((j) => { if (j && j.status) { (MH.saveAcct || ((s) => { MH.pls.status = s; }))(j.status); MH.renderSidebar(); } else throw 0; }).catch(() => { if (n < 5) setTimeout(() => acct(n + 1), 2000 * (n + 1)); });   // backend may still be booting
  acct(0);
  if (window.MHRecovery) MHRecovery.booted = true;   // boot finished: the heartbeat can now count towards "ready"
})();
