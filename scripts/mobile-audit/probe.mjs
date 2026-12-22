// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Mobile audit (#83): in-page metrics probe. Runs inside the browser via Runtime.evaluate and only collects raw
// geometry; every threshold is applied in Node by evaluate.mjs, so the rules stay unit-testable.

/**
 * Self-contained: serialised with `Function.prototype.toString()`, so it must not use anything from module scope.
 * Rects are `[left, top, right, bottom]` in CSS px (viewport coordinates), rounded to 0.1 px.
 * @param {{ region: { include: string[], exclude?: string[] }, canvas?: string[], metrics?: Record<string, string> }} spec
 */
export function probePage(spec) {
  const TARGETS = [
    'button', 'a[href]', 'input:not([type="hidden"])', 'select', 'textarea', 'summary',
    '[role="button"]', '[role="tab"]', '[role="menuitem"]', '[role="menuitemradio"]', '[role="menuitemcheckbox"]',
    '[role="switch"]', '[role="checkbox"]', '[role="radio"]', '[role="option"]', '[role="slider"]',
    '[tabindex]:not([tabindex="-1"])'
  ].join(',');
  const STABLE_ATTRS = ['data-ws-id', 'data-mws-id', 'data-mview', 'data-tab', 'data-info', 'data-cat', 'data-view',
    'data-mode', 'data-phase', 'data-layer', 'data-lang', 'data-action', 'data-cmd', 'data-id', 'data-comp-id', 'data-section'];
  const STATE_CLASS = /^(is-|has-)|^(active|open|hidden|selected|disabled|collapsed|dragging|focused|current|show|visible)$/;
  const NO_FONT_INPUTS = ['checkbox', 'radio', 'range', 'color', 'button', 'submit', 'reset', 'image', 'file'];

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const html = document.documentElement;
  const body = document.body;
  const rootCs = getComputedStyle(html);
  const bodyCs = getComputedStyle(body);
  const hiddenOv = (v) => v === 'hidden' || v === 'clip';
  const scrollOv = (v) => v === 'auto' || v === 'scroll';
  const rootVisible = rootCs.overflowX === 'visible' && rootCs.overflowY === 'visible';
  const pageOv = rootVisible ? bodyCs : rootCs;
  const scrolling = document.scrollingElement || html;
  const page = {
    scrollWidth: scrolling.scrollWidth,
    scrollHeight: scrolling.scrollHeight,
    canScrollX: !hiddenOv(pageOv.overflowX) && scrolling.scrollWidth > vw + 1,
    canScrollY: !hiddenOv(pageOv.overflowY) && scrolling.scrollHeight > vh + 1
  };
  const round = (v) => Math.round(v * 10) / 10;
  const box = (r) => [round(r.left), round(r.top), round(r.right), round(r.bottom)];
  const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const clip = (b, c, cx, cy) => {
    if (cx) { b[0] = Math.max(b[0], c[0]); b[2] = Math.min(b[2], c[2]); }
    if (cy) { b[1] = Math.max(b[1], c[1]); b[3] = Math.min(b[3], c[3]); }
  };

  const inRegion = (el) =>
    spec.region.include.some((s) => el.closest(s)) && !(spec.region.exclude || []).some((s) => el.closest(s));
  const canvasSel = (spec.canvas || []).join(',');
  const inCanvas = (el) => Boolean(canvasSel) && Boolean(el.closest(canvasSel));
  const isVisible = (el) => {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 || r.height > 1;
  };

  const selOf = (el) => {
    if (!el || el === document) return null;
    if (el === body || el === html) return el.tagName.toLowerCase();
    if (el.id) return `#${el.id}`;
    const parts = [];
    for (let cur = el; cur && cur !== body && cur !== html && parts.length < 4; cur = cur.parentElement) {
      if (cur.id) { parts.unshift(`#${cur.id}`); break; }
      let s = cur.tagName.toLowerCase();
      const cls = Array.from(cur.classList).filter((c) => !STATE_CLASS.test(c)).slice(0, 2);
      if (cls.length) s += `.${cls.join('.')}`;
      const attr = STABLE_ATTRS.find((a) => cur.hasAttribute(a) && cur.getAttribute(a).length <= 40);
      if (attr) {
        s += `[${attr}="${cur.getAttribute(attr)}"]`;
      } else if (cur.parentElement) {
        const same = Array.from(cur.parentElement.children).filter((c) => c.tagName === cur.tagName);
        if (same.length > 1) s += `:nth-of-type(${same.indexOf(cur) + 1})`;
      }
      parts.unshift(s);
    }
    return parts.join(' > ');
  };

  // Clip chain: only ancestors in the containing-block chain clip (absolute skips static parents, fixed skips all).
  const containers = [];
  const containerIndex = new Map();
  const containerOf = (a) => {
    if (!containerIndex.has(a)) {
      containerIndex.set(a, containers.length);
      containers.push({
        sel: selOf(a),
        canvas: inCanvas(a),
        overflowX: Math.max(0, a.scrollWidth - a.clientWidth),
        overflowY: Math.max(0, a.scrollHeight - a.clientHeight),
        w: a.clientWidth,
        h: a.clientHeight
      });
    }
    return containerIndex.get(a);
  };
  // Per axis: `len` px of the element are reachable inside the window [lo, hi]. Past a scroll container the
  // placement is free (`flex`: the user can scroll the element anywhere into that window).
  const hardClip = (ax, lo, hi) => {
    const nlo = Math.max(ax.lo, lo);
    const nhi = Math.max(nlo, Math.min(ax.hi, hi));
    ax.len = ax.flex ? Math.min(ax.len, nhi - nlo) : nhi - nlo;
    ax.lo = nlo;
    ax.hi = nhi;
  };
  const scrollWindow = (ax, lo, hi) => {
    ax.len = Math.min(ax.len, Math.max(0, hi - lo));
    ax.lo = lo;
    ax.hi = hi;
    ax.flex = true;
  };
  const clipInfo = (el) => {
    const r = el.getBoundingClientRect();
    const rect = box(r);
    const screen = rect.slice();
    const ax = { lo: r.left, hi: r.right, len: r.width, full: r.width, flex: false };
    const ay = { lo: r.top, hi: r.bottom, len: r.height, full: r.height, flex: false };
    const fraction = () => (ax.full > 0 ? ax.len / ax.full : 0) * (ay.full > 0 ? ay.len / ay.full : 0);
    let clippedBy = null;
    let worstDrop = 0.005;
    let scroller = null;
    const apply = (who, lo, hi, axisBehaviour) => {
      const before = fraction();
      for (const [axis, from, to, mode] of [[ax, lo[0], hi[0], axisBehaviour[0]], [ay, lo[1], hi[1], axisBehaviour[1]]]) {
        if (mode === 'hard') hardClip(axis, from, to);
        else if (mode === 'scroll') scrollWindow(axis, from, to);
      }
      const drop = before - fraction();
      if (drop > worstDrop) { worstDrop = drop; clippedBy = who; }
    };
    const mode = (v) => (hiddenOv(v) ? 'hard' : scrollOv(v) ? 'scroll' : 'none');
    let pos = getComputedStyle(el).position;
    for (let a = el.parentElement; a && a !== html; a = a.parentElement) {
      const cs = getComputedStyle(a);
      const transformed = cs.transform !== 'none' || cs.filter !== 'none' || /paint|layout|strict|content/.test(cs.contain);
      const inChain = pos === 'fixed' ? transformed : pos === 'absolute' ? cs.position !== 'static' || transformed : true;
      if (!inChain) continue;
      pos = cs.position;
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      if (a === body && rootVisible) continue; // body overflow propagates to the viewport
      const ar = a.getBoundingClientRect();
      const pad = [ar.left + a.clientLeft, ar.top + a.clientTop, ar.left + a.clientLeft + a.clientWidth, ar.top + a.clientTop + a.clientHeight];
      clip(screen, pad, true, true);
      if (scroller === null && (scrollOv(cs.overflowX) || scrollOv(cs.overflowY))) scroller = selOf(a);
      apply(a, [pad[0], pad[1]], [pad[2], pad[3]], [mode(cs.overflowX), mode(cs.overflowY)]);
    }
    clip(screen, [0, 0, vw, vh], true, true);
    const fixed = pos === 'fixed';
    apply('viewport', [0, 0], [vw, vh], [fixed || !page.canScrollX ? 'hard' : 'scroll', fixed || !page.canScrollY ? 'hard' : 'scroll']);
    return {
      rect,
      fraction: Math.round(fraction() * 100) / 100,
      screen: screen.map(round),
      clippedBy: clippedBy === null || clippedBy === 'viewport' ? clippedBy : containerOf(clippedBy),
      scroller
    };
  };

  const describe = (el) => {
    const cs = getComputedStyle(el);
    const info = clipInfo(el);
    let covered = null;
    if (area(info.screen) > 0) {
      const x = (info.screen[0] + info.screen[2]) / 2;
      const y = (info.screen[1] + info.screen[3]) / 2;
      const hit = document.elementFromPoint(x, y);
      if (!hit || !(hit === el || el.contains(hit) || hit.contains(el))) covered = hit ? selOf(hit) : 'nothing';
    }
    const tag = el.tagName.toLowerCase();
    const type = tag === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : null;
    const form = (tag === 'input' && !NO_FONT_INPUTS.includes(type)) || tag === 'select' || tag === 'textarea';
    const ownText = (el.textContent || '').trim();
    const parentText = (el.parentElement?.textContent || '').trim();
    return {
      sel: selOf(el),
      label: (el.getAttribute('aria-label') || el.getAttribute('title') || ownText || el.getAttribute('placeholder') || '').trim().slice(0, 40),
      tag,
      ...info,
      covered,
      font: form ? parseFloat(cs.fontSize) : null,
      inline: tag === 'a' && cs.display === 'inline' && parentText.length > ownText.length + 10,
      disabled: Boolean(el.disabled) || el.getAttribute('aria-disabled') === 'true'
    };
  };

  // Disabled controls stay targets (they are enabled later); other pointer-events: none elements are decoration.
  const candidates = Array.from(document.querySelectorAll(TARGETS)).filter((el) => {
    if (el.closest('svg') || !inRegion(el) || !isVisible(el)) return false;
    if (canvasSel && el.matches(canvasSel)) return false;
    const disabled = Boolean(el.disabled) || el.getAttribute('aria-disabled') === 'true';
    return disabled || getComputedStyle(el).pointerEvents !== 'none';
  });
  const index = new Map(candidates.map((el, i) => [el, i]));
  const targets = candidates.map((el) => {
    const t = describe(el);
    const anc = [];
    for (let a = el.parentElement; a; a = a.parentElement) if (index.has(a)) anc.push(index.get(a));
    return { ...t, anc };
  });

  // Widest laid-out element outside horizontal scrollers and canvases (a grid blowout shows up here).
  const xScrollers = new Set();
  const region = Array.from(document.querySelectorAll('body *')).filter((el) => !(el instanceof SVGElement && el.tagName.toLowerCase() !== 'svg'));
  for (const el of region) if (scrollOv(getComputedStyle(el).overflowX)) xScrollers.add(el);
  const extent = { left: 0, right: vw, leftSel: null, rightSel: null };
  const truncated = [];
  const clips = []; // overflow: hidden/clip containers whose content does not fit (informational, e.g. "pane clipped by 117 px")
  for (const el of region) {
    if (!inRegion(el) || inCanvas(el) || !isVisible(el)) continue;
    const cs = getComputedStyle(el);
    const ellipsis = cs.textOverflow === 'ellipsis';
    if (ellipsis && truncated.length < 40 && el.scrollWidth > el.clientWidth + 1) {
      truncated.push({ sel: selOf(el), text: (el.textContent || '').trim().slice(0, 40) });
    }
    if (!ellipsis && el.firstElementChild && (hiddenOv(cs.overflowX) || hiddenOv(cs.overflowY))) {
      const x = hiddenOv(cs.overflowX) ? Math.max(0, el.scrollWidth - el.clientWidth) : 0;
      const y = hiddenOv(cs.overflowY) ? Math.max(0, el.scrollHeight - el.clientHeight) : 0;
      if (Math.max(x, y) >= 2) clips.push({ sel: selOf(el), x, y });
    }
    let scrolled = false;
    for (let a = el.parentElement; a && !scrolled; a = a.parentElement) scrolled = xScrollers.has(a);
    if (scrolled) continue;
    const r = el.getBoundingClientRect();
    if (r.right > extent.right + 0.5) { extent.right = round(r.right); extent.rightSel = selOf(el); }
    if (r.left < extent.left - 0.5) { extent.left = round(r.left); extent.leftSel = selOf(el); }
  }
  clips.sort((a, b) => Math.max(b.x, b.y) - Math.max(a.x, a.y));

  const visibleFirst = (sel) => Array.from(document.querySelectorAll(sel)).find(isVisible) || null;
  const metrics = {};
  for (const [name, sel] of Object.entries(spec.metrics || {})) {
    const el = visibleFirst(sel);
    if (!el) { metrics[name] = null; continue; }
    const r = el.getBoundingClientRect();
    metrics[name] = { w: round(r.width), h: round(r.height), scrollW: el.scrollWidth, scrollH: el.scrollHeight };
  }

  // The measured region itself (popover, menu, modal) must not be cut off by an ancestor or the viewport.
  const regionBoxes = [];
  for (const sel of spec.region.include) {
    if (sel === 'body') continue;
    for (const el of document.querySelectorAll(sel)) {
      if (!isVisible(el)) continue;
      const { rect, screen } = clipInfo(el);
      const hidden = {
        top: round(Math.max(0, screen[1] - rect[1])),
        bottom: round(Math.max(0, rect[3] - screen[3])),
        left: round(Math.max(0, screen[0] - rect[0])),
        right: round(Math.max(0, rect[2] - screen[2]))
      };
      regionBoxes.push({ sel: selOf(el), rect, hidden });
    }
  }

  const menuBtn = document.getElementById('btnMobileMenu');
  return {
    viewport: { w: vw, h: vh },
    media: {
      coarse: matchMedia('(pointer: coarse)').matches,
      hoverNone: matchMedia('(hover: none)').matches
    },
    page,
    extent,
    targets,
    containers,
    truncated,
    clips: clips.slice(0, 12),
    regionBoxes,
    metrics,
    switch: {
      tablist: Array.from(document.querySelectorAll('#workspaceSwitchSlot [data-ws-id]')).filter(isVisible).map(describe),
      menuButton: menuBtn && isVisible(menuBtn) ? describe(menuBtn) : null,
      menuEntries: document.querySelectorAll('#mobileWorkspaceSlot [data-mws-id]').length
    }
  };
}
