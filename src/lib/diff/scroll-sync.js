// Keeps two scroll containers in step using sentence anchors.
// The pane the user is working in (pointer, wheel, touch or focus) leads;
// scroll events from the other pane are ours and are ignored.

import { buildMap, syncedScrollTop } from './scroll-map.js';

/**
 * @param {HTMLElement} left scroll container
 * @param {HTMLElement} right scroll container
 * @param {() => Array<[number, number]>} getAnchors content-space [leftY, rightY] pairs
 */
export function createScrollSync(left, right, getAnchors) {
  let map = { xs: [0, 1], ys: [0, 1] };
  let lead = left;
  let enabled = true;
  let frame = 0;

  const setLead = (el) => () => { lead = el; };
  for (const el of [left, right]) {
    for (const type of ['pointerenter', 'pointerdown', 'wheel', 'touchstart', 'focusin']) {
      el.addEventListener(type, setLead(el), { passive: true });
    }
    el.addEventListener('scroll', () => onScroll(el), { passive: true });
  }

  function onScroll(el) {
    if (!enabled || el !== lead) return;
    follow(el);
  }

  function follow(src) {
    const dst = src === left ? right : left;
    const from = src === left ? map.xs : map.ys;
    const to = src === left ? map.ys : map.xs;
    const top = syncedScrollTop(
      { scrollTop: src.scrollTop, viewport: src.clientHeight, content: src.scrollHeight },
      { viewport: dst.clientHeight, content: dst.scrollHeight },
      from,
      to,
    );
    if (Math.abs(dst.scrollTop - top) >= 1) dst.scrollTop = top;
  }

  function measure() {
    map = buildMap(getAnchors(), left.scrollHeight, right.scrollHeight);
  }

  /** Re-measure after layout changes (render, resize, font load). */
  function refresh() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      measure();
      if (enabled) follow(lead);
    });
  }

  const ro = new ResizeObserver(refresh);
  ro.observe(left);
  ro.observe(right);

  return {
    refresh,
    observe(el) { ro.observe(el); },
    setEnabled(on) { enabled = on; if (on) refresh(); },
    get enabled() { return enabled; },
  };
}

/** Top/bottom of an inline element relative to its scroll container's content. */
export function contentBox(el, container, containerRect = container.getBoundingClientRect()) {
  const rects = el.getClientRects();
  if (rects.length === 0) return null;
  const top = rects[0].top - containerRect.top + container.scrollTop;
  const bottom = rects[rects.length - 1].bottom - containerRect.top + container.scrollTop;
  return { top, bottom };
}
