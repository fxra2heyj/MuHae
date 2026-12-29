(function () {
  'use strict';
  // Option panels that grow out of the button that opened them: the panel covers the button, whose icon turns into the X, and closing shrinks it back.
  // One spring per panel drives clip-path, transform and opacity only (plus the outline of the empty shadow box); it can be reversed at any moment. MH.menu uses it for every menu opened by a button.
  const MH = window.MH;
  const EDGE = 8, BAR = 44, RAD = 18, live = new Map();   // live: button -> its panel (also while that one still closes)
  const clamp01 = (x) => Math.max(0, Math.min(1, x)), mix = (a, b, t) => a + (b - a) * t;

  // Pure: where a panel of w x h goes so that its corner (where the X is) lies over button b. Returns the edges it hangs from. was: the answer from last time.
  function spot(b, w, h, vw, vh, was) {
    const cx = (b.left + b.right) / 2, cy = (b.top + b.bottom) / 2, left = cx < vw / 2;
    const hold = (v, size, room) => Math.max(EDGE, Math.min(v, room - EDGE - size));
    const down = Math.min(b.top - 4, cy - BAR / 2), up = vh - Math.max(b.bottom + 4, cy + BAR / 2), below = was ? was.below : down + h <= vh - EDGE || down < up;   // once open it never flips
    const room = vh - EDGE - (below ? down : up), maxH = room >= Math.min(h, 360) ? room : vh - 2 * EDGE;   // too tall: scroll inside; hardly any room: leave the button
    return { left, below, x: hold(left ? Math.min(b.left - 4, cx - BAR / 2) : vw - Math.max(b.right + 4, cx + BAR / 2), w, vw), y: hold(below ? down : up, Math.min(h, maxH), vh), maxH };
  }

  // panel: a detached element (.menu) holding the content. Returns { body, place, swap, head, close }.
  MH.morph = (btn, panel, title) => {
    const old = live.get(btn), from = old && old.rect(), lite = MH.lite();
    const wrap = document.createElement('div'), body = document.createElement('div'), bar = document.createElement('div');
    wrap.className = 'mo'; body.className = 'mo-body'; bar.className = 'mo-bar';
    body.append(...panel.childNodes);
    bar.innerHTML = `<b>${MH.esc(title)}</b><button class="mo-x" type="button" aria-label="Close" title="Close">${MH.ic('close')}</button>`;
    wrap.innerHTML = '<i class="mo-rim"></i>'; wrap.append(panel); panel.append(bar, body);
    const x = bar.lastChild, rim = wrap.firstChild, ghost = wrap.appendChild(document.createElement('span'));
    document.body.appendChild(wrap);

    // the button's own face, sized as it is on screen: it fades out while the X fades in at the same place
    const box = btn.getBoundingClientRect(), cs = getComputedStyle(btn);
    ghost.className = 'mo-ghost'; ghost.setAttribute('aria-hidden', 'true'); ghost.innerHTML = btn.innerHTML;
    ghost.style.cssText = `width:${box.width}px;height:${box.height}px;color:${cs.color};font:${cs.font};gap:${cs.columnGap}`;
    const svgs = MH.$$('svg', ghost); MH.$$('svg', btn).forEach((s, i) => { const r = getComputedStyle(s); svgs[i].style.cssText = `width:${r.width};height:${r.height};fill:${r.fill};stroke:${r.stroke};stroke-width:${r.strokeWidth}`; });
    if (old) old.drop(); if (lite) ghost.remove();

    let p = 0, v = 0, to = 1, at = null, start = null, gx = 0, gy = 0, done = false, seen = !!from;
    const radOf = (el, r) => { const c = getComputedStyle(el).borderTopLeftRadius, n = parseFloat(c) || 0; return Math.min(c.endsWith('%') ? 1e3 : n, r.width / 2, r.height / 2); };
    const insets = (b, r, rad) => ({ t: b.top - r.top, r: r.right - b.right, b: r.bottom - b.bottom, l: b.left - r.left, rad });
    function place() {
      const b = btn.isConnected && btn.getClientRects().length ? btn.getBoundingClientRect() : box;
      wrap.style.transform = panel.style.maxHeight = x.style.transform = '';
      at = spot(b, panel.offsetWidth, panel.offsetHeight, innerWidth, innerHeight, at);
      panel.style.maxHeight = at.maxH + 'px';
      wrap.style.cssText = `${at.left ? 'left' : 'right'}:${at.x}px;${at.below ? 'top' : 'bottom'}:${at.y}px;transform-origin:${at.left ? 'left' : 'right'} ${at.below ? 'top' : 'bottom'}`;
      wrap.classList.toggle('l', at.left); wrap.classList.toggle('up', !at.below);
      if (at.below ? panel.firstChild !== bar : panel.lastChild !== bar) panel[at.below ? 'prepend' : 'append'](bar);   // tab order follows the screen
      const r = panel.getBoundingClientRect(), xr = x.getBoundingClientRect();
      start = insets(b, r, radOf(btn, b));
      gx = (b.left + b.right - xr.left - xr.right) / 2; gy = (b.top + b.bottom - xr.top - xr.bottom) / 2;
      ghost.style.left = b.left - r.left + 'px'; ghost.style.top = b.top - r.top + 'px';
      if (!lite) apply();
    }
    function apply() {
      const q = clamp01(p), over = Math.max(0, p - 1), s = start, ix = (1 - q) ** 1.35, iy = 1 - q, late = clamp01((q - 0.35) / 0.5), face = clamp01(q / 0.55), turn = clamp01((q - 0.2) / 0.4);
      const box = `${s.t * iy}px ${s.r * ix}px ${s.b * iy}px ${s.l * ix}px`, rad = mix(s.rad, RAD, Math.min(1, q * 2)) + 'px';
      panel.style.clipPath = q === 1 ? '' : `inset(${box} round ${rad})`; rim.style.inset = box; rim.style.borderRadius = rad; rim.style.opacity = clamp01(q * 3);
      const solid = seen && to ? 1 : clamp01(q / 0.12);
      panel.style.opacity = solid; btn.classList.toggle('mo-src', solid === 1);
      wrap.style.transform = over ? `scale(${1 + over * 0.7})` : '';
      body.style.opacity = MH.$('b', bar).style.opacity = late; body.style.transform = late === 1 ? '' : `translateY(${(1 - late) * (at.below ? -14 : 14)}px)`;
      ghost.style.opacity = seen ? 0 : 1 - face * face; ghost.style.transform = `translate(${-gx * q}px,${-gy * q}px) rotate(${face * 60}deg) scale(${1 - face * 0.5})`;
      x.style.opacity = seen ? 1 : 1 - (1 - turn) ** 2; x.style.transform = turn === 1 ? '' : `translate(${gx * (1 - q)}px,${gy * (1 - q)}px) rotate(${(turn - 1) * 90}deg) scale(${0.5 + turn * 0.5})`;
    }
    function drop() {
      if (done) return; done = true;
      loop.stop(); removeEventListener('resize', place); wrap.remove(); btn.classList.remove('mo-src'); if (live.get(btn) === api) live.delete(btn);
    }
    const loop = MH.frame.on('option', (ms) => {
      const dt = Math.min(0.05, ms / 1000 || 0.016), k = to ? 520 : 620, c = 2 * Math.sqrt(k) * (to ? 0.68 : 0.8), n = Math.ceil(dt * 240), h = dt / n;
      for (let i = 0; i < n; i++) { v += (-k * (p - to) - c * v) * h; p += v * h; }
      if (!to && p <= 0.01) {
        drop();
        return void btn.animate([{ scale: 0.84, easing: 'ease-out' }, { scale: 1.12, offset: 0.4, easing: 'ease-in-out' }, { scale: 0.98, offset: 0.75, easing: 'ease-in-out' }, { scale: 1 }], { duration: 300 });   // the button takes over the speed of the fall
      }
      if (to && Math.abs(p - 1) < 0.0008 && Math.abs(v) < 0.02) { p = 1; loop.stop(); }
      apply();
    });
    // Replace the content (another page of the same panel): the new one slides in and the panel's far edge glides to the new height.
    let glide = [];
    function swap(paint, dir) {
      glide.forEach((a) => a.cancel()); panel.style.height = '';
      const h0 = panel.offsetHeight; paint(); body.scrollTop = 0; place();
      if (lite) return MH.fadeIn(body);
      const h1 = panel.offsetHeight, H = Math.max(h0, h1), o = { duration: 380, easing: MH.EASE.spring }, clip = (h) => (at.below ? `inset(0 0 ${H - h}px 0 round ${RAD}px)` : `inset(${H - h}px 0 0 0 round ${RAD}px)`);
      body.animate([{ opacity: 0, transform: `translateX(${dir * 28}px)` }, {}], { duration: 300, easing: MH.EASE.soft });
      if (h0 === h1) return;
      panel.style.height = H + 'px';
      const side = at.below ? 'bottom' : 'top', a = panel.animate([{ clipPath: clip(h0) }, { clipPath: clip(h1) }], o);
      glide = [a, rim.animate([{ [side]: H - h0 + 'px' }, { [side]: H - h1 + 'px' }], o)];
      a.onfinish = () => { panel.style.height = ''; };
    }
    function close() {
      if (!to || done) return; to = 0; seen = false;
      btn.setAttribute('aria-expanded', 'false'); panel.classList.add('out'); wrap.inert = true; wrap.style.pointerEvents = 'none';
      if (lite) { wrap.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' }).onfinish = drop; return; }
      glide.forEach((a) => a.cancel()); panel.style.height = '';
      place(); if (!btn.getClientRects().length) return drop();   // its button is gone: nothing to shrink into
      loop.start();
    }
    // what is visible of it right now, in window coordinates
    const rect = () => { const r = panel.getBoundingClientRect(), q = clamp01(p), ix = (1 - q) ** 1.35, iy = 1 - q; return lite ? r : { left: r.left + start.l * ix, right: r.right - start.r * ix, top: r.top + start.t * iy, bottom: r.bottom - start.b * iy }; };
    const head = (text, back) => {   // title of the bar, with a back arrow on inner pages
      MH.$('.mo-back', bar)?.remove(); MH.$('b', bar).textContent = text; panel.setAttribute('aria-label', text); if (!back) return;
      const b = Object.assign(document.createElement('button'), { className: 'mo-back', type: 'button', title: 'Back', innerHTML: MH.ic('left') }); b.setAttribute('aria-label', 'Back'); b.addEventListener('click', back); bar.prepend(b);
    };
    const api = { body, place, swap, head, close, rect, drop };
    live.set(btn, api); btn.setAttribute('aria-expanded', 'true');
    x.addEventListener('click', () => MH.closeMenu());
    panel.addEventListener('keydown', (e) => {   // a dialog keeps Tab inside; a menu closes on Tab (care.js)
      if (e.key !== 'Tab' || panel.getAttribute('role') === 'menu') return;
      const f = MH.$$('button, input, [tabindex="0"]', panel).filter((el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length), i = f.indexOf(document.activeElement);
      e.preventDefault(); e.stopPropagation(); f[(i + (e.shiftKey ? (i < 0 ? 0 : -1) : 1) + f.length) % f.length].focus();
    });
    place(); addEventListener('resize', place);
    if (lite) wrap.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
    else {
      if (from) { start = insets(from, panel.getBoundingClientRect(), RAD); apply(); }   // the same button opened another panel: carry on from the shape on screen
      loop.start();
    }
    return api;
  };
  MH.morph.spot = spot;
})();
