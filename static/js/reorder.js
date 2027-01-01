// Reordering lists by drag and drop (queue, local playlists), and putting songs back after an undo.
(function () {
  'use strict';
  const MH = window.MH, EDGE = 96, PAST = 120, MAX = 1500;   // px from the edge where scrolling starts, px it goes on past the edge, px per second

  // Scroll speed in px/s (negative = up) for a pointer at y over a list between top and bottom.
  function dragSpeed(y, top, bottom) {
    const zone = Math.min(EDGE, (bottom - top) / 3), up = top + zone - y, down = y - bottom + zone, d = Math.max(up, down);
    if (d <= 0 || y < top - PAST || y > bottom + PAST) return 0;
    const k = Math.min(1, d / zone);
    return (up > down ? -1 : 1) * MAX * k * k * (3 - 2 * k);
  }

  // `now` with `items` back where they stood in `was`: each goes behind its nearest earlier neighbour that is still there, never above `floor`.
  function putBack(now, was, items, floor = 0, key = (x) => x) {
    const keys = new Set(items.map(key)), out = now.filter((x) => !keys.has(key(x)));
    was.forEach((x, i) => {
      if (!keys.has(key(x))) return;
      let at = floor;
      for (let j = i - 1; j >= 0; j--) { const p = out.findIndex((y) => key(y) === key(was[j])); if (p >= floor) { at = p + 1; break; } }
      out.splice(at, 0, x);
    });
    return out;
  }
  MH.putBack = putBack;

  // Several moves of one song in a row share a toast; its Undo goes back to before the first.
  let last = null;
  MH.movedToast = (item, was, undo) => {
    const old = last && last.item === item && last.el.isConnected ? last : null;
    if (old) was = old.was;
    last = { item, was, el: MH.toast('Song moved', '', { swap: old && old.el, action: { label: 'Undo', fn: () => { last = null; undo(was); } } }) };
  };

  // o: { row: selector, scroller(): element, start(row): the dragged item or nothing, drop(item, row, after) }
  let stop = null;
  MH.dragSort = (box, o) => box.addEventListener('dragstart', (e) => {
    const from = e.target.closest && e.target.closest(o.row), item = from && o.start(from); if (!item) return;
    if (stop) stop();
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); from.classList.add('dragging');
    let x = e.clientX, y = e.clientY, over = null, after = false, vel = 0, pos = null;
    const off = new AbortController(), on = (n, f) => document.addEventListener(n, f, { capture: true, signal: off.signal });
    // the part of the list that can be seen: the player bar floats over the bottom of the page
    const area = (el) => {
      const r = el.getBoundingClientRect(), m = document.getElementById('mini').getBoundingClientRect();
      const bottom = m.height && m.top > r.top + r.height / 2 && m.left < r.right && m.right > r.left ? Math.min(r.bottom, m.top) : r.bottom;
      return { left: r.left, right: r.right, top: r.top, bottom, near: x > r.left - 40 && x < r.right + 40 };
    };
    const unmark = () => { if (over) over.classList.remove('drop-before', 'drop-after'); over = null; };
    const mark = () => {
      const el = o.scroller(); if (!el) return unmark();
      const r = area(el), px = Math.max(r.left + 12, Math.min(x, r.right - 12)), py = Math.max(r.top + 1, Math.min(y, r.bottom - 2)); let hit = null;
      if (r.near && y > r.top - PAST && y < r.bottom + PAST) {
        for (const d of [0, -14, 14, -30, 30]) { const t = document.elementFromPoint(px, py + d); hit = t && box.contains(t) ? t.closest(o.row) : null; if (hit) break; }
        if (!hit) {                                          // just above the first row or below the last one
          const all = box.querySelectorAll(o.row), a = all[0], z = all[all.length - 1];
          const up = a && a.getBoundingClientRect().top - py, down = z && py - z.getBoundingClientRect().bottom;
          hit = up >= 0 && up < PAST ? a : down >= 0 && down < PAST ? z : null;
        }
      }
      const b = hit && hit.getBoundingClientRect(), low = !!hit && y > b.top + b.height / 2;
      if (hit === over && low === after) return;
      unmark(); over = hit; after = low; if (hit) hit.classList.add(low ? 'drop-after' : 'drop-before');
    };
    const speed = () => { const el = o.scroller(), r = el && area(el); return r && r.near ? dragSpeed(y, r.top, r.bottom) : 0; };
    const halt = () => { loop.stop(); vel = 0; pos = null; };
    const loop = MH.frame.on('dragscroll', (dt) => {
      dt = Math.min(dt, 50); const v = speed(); if (!v) return halt();
      const el = o.scroller(), max = el.scrollHeight - el.clientHeight; if (pos == null) pos = el.scrollTop;
      vel += (v - vel) * (1 - Math.exp(-dt / 80)); pos = Math.max(0, Math.min(max, pos + vel * dt / 1000));
      el.scrollTop = pos;                                  // from our own position: the browser's drag scrolling in the last 20px would add to it
      if (pos === (v < 0 ? 0 : max)) halt();               // the end; the next dragover looks again
    });
    stop = () => { stop = null; off.abort(); halt(); unmark(); MH.$$('.dragging', box).forEach((r) => r.classList.remove('dragging')); };
    const hover = (ev) => {
      x = ev.clientX; y = ev.clientY; mark();
      if (over) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; }
      speed() ? loop.start() : halt();
    };
    on('dragover', hover); on('dragenter', hover);         // while the list scrolls each row under the pointer is a new target, which gets dragenter only
    on('wheel', () => { pos = null; });
    on('scroll', mark);                                    // the list moved under a still pointer
    on('dragleave', (ev) => { if (!ev.relatedTarget) { halt(); unmark(); } });   // left the window
    on('drop', (ev) => {
      x = ev.clientX; y = ev.clientY; mark(); const row = over, low = after; if (row) ev.preventDefault();
      stop(); if (row) o.drop(item, row, low);
    });
    on('dragend', () => stop());
    on('pointermove', () => stop());                       // no pointer events come during a drag: it ended without a dragend (its row was drawn again)
    on('keydown', (ev) => { if (ev.key === 'Escape') stop(); });
  });
})();
