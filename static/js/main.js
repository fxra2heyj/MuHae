/* main.js - boot. */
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
  MH.api('/api/muhae/google/status').then((j) => { if (j && j.status) { MH.pls.status = j.status; MH.renderSidebar(); } }).catch(() => {});
})();
