/* shell.js - window chrome inside the pywebview frameless window: controls, drag, edge resize. */
(function () {
  'use strict';
  let ready = false;
  function setup() {
    if (ready || !window.pywebview || !window.pywebview.api) return;
    ready = true;
    const root = document.documentElement, api = () => window.pywebview.api;
    root.classList.add('in-app');
    const bar = document.getElementById('appControls'); if (bar) bar.hidden = false;
    const setMax = (v) => {
      root.classList.toggle('is-maximized', !!v);
      const u = document.querySelector('#appMax use'); if (u) u.setAttribute('href', v ? '#i-restore' : '#i-max');
    };
    const toggle = () => api().toggle_maximize().then(setMax);
    document.getElementById('appMin')?.addEventListener('click', () => api().minimize());
    document.getElementById('appMax')?.addEventListener('click', toggle);
    document.getElementById('appClose')?.addEventListener('click', () => api().close());
    document.querySelectorAll('.topbar, .sb-logo, .fs-top').forEach((e) => e.addEventListener('dblclick', (ev) => {
      if (ev.target.closest('button,a,input')) return; toggle();
    }));
    api().is_maximized().then(setMax);
    window.addEventListener('resize', () => api().is_maximized().then(setMax));
    ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'].forEach((edge) => {
      const h = document.createElement('div'); h.className = 'app-rz'; h.dataset.e = edge; document.body.appendChild(h);
      h.addEventListener('mousedown', async (ev) => {
        ev.preventDefault();
        const dpr = window.devicePixelRatio || 1, r = await api().get_rect();
        const sx = ev.screenX * dpr, sy = ev.screenY * dpr;
        let raf = 0, last = null;
        const apply = () => { raf = 0; if (last) api().set_rect(...last); };
        const move = (e) => {
          const dx = e.screenX * dpr - sx, dy = e.screenY * dpr - sy;
          let [x, y, w, hh] = r;
          if (edge.includes('e')) w = r[2] + dx;
          if (edge.includes('s')) hh = r[3] + dy;
          if (edge.includes('w')) { w = r[2] - dx; x = r[0] + dx; }
          if (edge.includes('n')) { hh = r[3] - dy; y = r[1] + dy; }
          last = [x, y, w, hh];
          if (!raf) raf = requestAnimationFrame(apply);
        };
        const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
        window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
      });
    });
  }
  window.addEventListener('pywebviewready', setup);
  if (window.pywebview && window.pywebview.api) setup();
  else document.addEventListener('DOMContentLoaded', setup);
})();
