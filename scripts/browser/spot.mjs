// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Where a finger or a mouse reaches an element: parts of the canvas cover each other, and the centre of a wire is not on it.

/** Runs in the page. A path is walked along, everything else is searched from its centre outwards. */
function findSpot(selector, avoid) {
  const all = Array.from(document.querySelectorAll(selector)).filter((e) => e.checkVisibility());
  if (!all.length) throw new Error(`no visible element matches ${selector}`);
  if (!(all[0] instanceof SVGElement)) all[0].scrollIntoView({ block: 'nearest' });
  const steps = [0.5, 0.35, 0.65, 0.2, 0.8];
  const pointsOf = (el) => {
    if (el instanceof SVGPathElement) {
      const toScreen = el.getScreenCTM();
      return steps.map((f) => el.getPointAtLength(el.getTotalLength() * f).matrixTransform(toScreen));
    }
    const r = el.getBoundingClientRect();
    return steps.flatMap((fy) => steps.map((fx) => ({ x: r.x + r.width * fx, y: r.y + r.height * fy })));
  };
  for (const el of all) {
    for (const { x, y } of pointsOf(el)) {
      const spot = { x: Math.round(x), y: Math.round(y) };
      const hit = document.elementFromPoint(spot.x, spot.y);
      if (hit && el.contains(hit) && !(avoid && hit.closest(avoid))) return spot;
    }
  }
  throw new Error(`covered or off screen: ${selector}`);
}

/**
 * A spot (CSS px) where a visible element of `selector` is on top. Of several elements the first one with such a spot counts.
 * `avoid`: parts of the element that do something else, like the buttons on a card.
 */
export function spotOn(page, selector, { avoid = null } = {}) {
  return page.call(findSpot, selector, avoid);
}
