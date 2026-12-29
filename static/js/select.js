(function () {
  'use strict';
  // MH dropdown: every native <select> is kept (value, change event, ids, data-*) but hidden; a combobox button + listbox
  // that reuses the .menu surface is shown instead. New selects (settings, RPC editor, EQ) are picked up by an observer.
  const MH = window.MH;
  let cur = null, uid = 0;
  const vdesc = (k) => Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, k);

  const sync = (s) => {
    const b = s._mhBtn; if (!b) return;
    const o = s.options[s.selectedIndex];
    b.firstChild.textContent = o ? o.textContent : '';
    b.disabled = s.disabled;
    if (cur && cur.s === s) paint();
  };

  function enhance(s) {
    if (s._mhBtn || s.multiple || s.size > 1) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'sel mh-sel'; b.id = 'mhs' + (++uid);
    b.setAttribute('role', 'combobox'); b.setAttribute('aria-haspopup', 'listbox'); b.setAttribute('aria-expanded', 'false');
    const al = s.getAttribute('aria-label'); if (al) b.setAttribute('aria-label', al);
    b.innerHTML = '<span class="mh-sel-t"></span>' + MH.ic('down');
    s._mhBtn = b; s.classList.add('mh-native'); s.tabIndex = -1; s.setAttribute('aria-hidden', 'true');
    s.after(b);
    for (const k of ['value', 'selectedIndex']) {
      const d = vdesc(k);
      Object.defineProperty(s, k, { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); sync(this); } });
    }
    s.addEventListener('change', () => sync(s));
    sync(s);
    b.addEventListener('click', () => (cur && cur.s === s ? close() : open(s)));
    b.addEventListener('keydown', (e) => key(e, s));
    b.addEventListener('blur', () => { if (cur && cur.s === s) close(); });
  }

  function paint() {
    const { s, list } = cur;
    list.innerHTML = [...s.options].map((o, i) => `<button type="button" role="option" tabindex="-1" id="${cur.id}-${i}" data-i="${i}" aria-selected="${i === s.selectedIndex}" ${o.disabled ? 'disabled' : ''} class="${i === cur.i ? 'act' : ''}">${i === s.selectedIndex ? MH.ic('check') : '<span class="ic"></span>'}<span>${MH.esc(o.textContent)}</span></button>`).join('');
    s._mhBtn.setAttribute('aria-activedescendant', `${cur.id}-${cur.i}`);
  }

  function place() {
    const { s, list } = cur, r = s._mhBtn.getBoundingClientRect();
    list.style.minWidth = r.width + 'px'; list.style.maxHeight = '';
    const h = Math.min(list.scrollHeight, 320), below = innerHeight - r.bottom - 14, above = r.top - 14;
    const up = h > below && above > below, room = Math.max(120, up ? above : below);
    list.style.maxHeight = Math.min(320, room) + 'px';
    list.style.left = Math.max(8, Math.min(r.left, innerWidth - list.offsetWidth - 8)) + 'px';
    list.style.top = (up ? r.top - Math.min(h, room) - 6 : r.bottom + 6) + 'px';
    list.style.transformOrigin = up ? 'bottom left' : 'top left';
  }

  function open(s) {
    if (s.disabled) return;
    if (!s.closest('.menu')) MH.closeMenu(); close(true);
    const list = document.createElement('div');
    list.className = 'menu mh-list'; list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', s.getAttribute('aria-label') || 'Options');
    cur = { s, list, i: Math.max(0, s.selectedIndex), id: 'mhl' + (++uid), typed: '', t: 0 };
    list.id = cur.id; s._mhBtn.setAttribute('aria-controls', cur.id); s._mhBtn.setAttribute('aria-expanded', 'true');
    document.body.appendChild(list); paint(); place();
    list.addEventListener('pointerdown', (e) => e.preventDefault());   // keep focus on the combobox
    list.addEventListener('click', (e) => { const o = e.target.closest('[data-i]'); if (o && !o.disabled) pick(+o.dataset.i); });
    list.addEventListener('pointermove', (e) => { const o = e.target.closest('[data-i]'); if (o && +o.dataset.i !== cur.i) move(+o.dataset.i, true); });
    const a = list.children[cur.i]; a && a.scrollIntoView({ block: 'nearest' });
  }

  function close(instant) {
    if (!cur) return;
    const { s, list } = cur; cur = null;
    s._mhBtn.setAttribute('aria-expanded', 'false'); s._mhBtn.removeAttribute('aria-activedescendant'); s._mhBtn.removeAttribute('aria-controls');
    if (instant === true) return list.remove();
    list.classList.add('out'); list.style.pointerEvents = 'none'; setTimeout(() => list.remove(), 140);
  }

  function move(i, noScroll) {
    const n = cur.s.options.length; if (!n) return;
    i = Math.max(0, Math.min(n - 1, i));
    const ch = cur.list.children;
    ch[cur.i] && ch[cur.i].classList.remove('act'); cur.i = i; ch[i].classList.add('act');
    cur.s._mhBtn.setAttribute('aria-activedescendant', `${cur.id}-${i}`);
    if (!noScroll) ch[i].scrollIntoView({ block: 'nearest' });
  }

  function pick(i) {
    const s = cur.s, was = s.selectedIndex; close();
    if (i !== was) { s.selectedIndex = i; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); }
    s._mhBtn.focus({ preventScroll: true });
  }

  function key(e, s) {
    const k = e.key, isOpen = cur && cur.s === s;
    if (!isOpen) {
      if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Enter' || k === ' ') { e.preventDefault(); open(s); }
      return;
    }
    const n = s.options.length, enabled = (i) => !s.options[i].disabled;
    const step = (d) => { let i = cur.i + d; while (i >= 0 && i < n && !enabled(i)) i += d; if (i >= 0 && i < n) move(i); };
    if (k === 'ArrowDown') step(1);
    else if (k === 'ArrowUp') step(-1);
    else if (k === 'Home') move(0);
    else if (k === 'End') move(n - 1);
    else if (k === 'Enter' || k === ' ') { if (cur.typed && k === ' ') { cur.typed += ' '; } else { pick(cur.i); } }
    else if (k === 'Escape') { close(); s._mhBtn.focus({ preventScroll: true }); }
    else if (k === 'Tab') { close(); return; }
    else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {   // typeahead
      cur.typed += k.toLowerCase(); clearTimeout(cur.t); cur.t = setTimeout(() => { if (cur) cur.typed = ''; }, 600);
      const opts = [...s.options], start = cur.typed.length > 1 ? cur.i : cur.i + 1;
      const hit = [...opts.keys()].map((_, j) => (start + j) % n).find((i) => enabled(i) && opts[i].textContent.trim().toLowerCase().startsWith(cur.typed));
      if (hit !== undefined) move(hit);
    } else return;
    e.preventDefault(); e.stopPropagation();
  }

  // outside click, scroll, resize, route change
  document.addEventListener('pointerdown', (e) => { if (cur && !cur.list.contains(e.target) && !cur.s._mhBtn.contains(e.target)) close(); }, true);
  document.addEventListener('scroll', (e) => { if (cur && e.target.contains(cur.s)) close(); }, true);   // only a scroll that moves the select, not the lyrics behind it
  addEventListener('resize', () => close()); addEventListener('blur', () => close()); addEventListener('hashchange', () => close());

  const scan = (root) => { if (root.nodeType !== 1 || root.matches('.trow,.card,.cmp,.arow,.q-row,.srow,.ly-line,.toast,.sk,.sk-wrap')) return;   // list rows never hold a <select>: skip the subtree query
    if (root.matches('select')) enhance(root); root.querySelectorAll('select').forEach(enhance); };
  new MutationObserver((ms) => {
    ms.forEach((m) => m.addedNodes.forEach(scan));
    if (cur && !cur.s.isConnected) close(true);
  }).observe(document.body, { childList: true, subtree: true });
  scan(document.body);
  MH.select = enhance;
})();
