// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the flows read from the page. These functions run in the browser: `CdpPage.call` hands them over as text, so each one
// knows its arguments and the page, but nothing else of this file.

/** Fills the storage of a first visit. A reload finds what the app wrote itself. */
export function writeWhereMissing(entries) {
  try {
    for (const [key, value] of Object.entries(entries)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
  } catch (_) { /* about:blank has no storage, and the app is not there either */ }
}

/** All on the page that depends on the board. */
export function readBoardPage() {
  const list = (selector, read) => [...document.querySelectorAll(selector)].map(read);
  return {
    list: document.getElementById('boardSelect').value,
    place: document.getElementById('boardMount').getAttribute('transform'),
    zones: list('#boardMount [data-ob-hit]', (e) => e.dataset.obHit),
    pins: list('#boardMount .kcomp-pin-hit', (e) => e.dataset.pin),
    parts: list('#onboardStrip .ob-pill', (e) => e.dataset.obPill),
    presets: list('#presetSelect option', (e) => e.value),
    categories: list('#categoryTabs .cat-btn', (e) => e.dataset.cat),
    modules: list('.cat-item[data-add]', (e) => e.dataset.add)
  };
}

export function readMessage() {
  const message = document.getElementById('statusToast');
  return message.classList.contains('hidden') ? null : message.textContent;
}

export function readErrorBox() {
  const box = document.getElementById('errorBox');
  if (box.classList.contains('hidden')) return null;
  return { title: box.querySelector('strong').textContent, text: box.querySelector('p').textContent, report: box.querySelector('pre').textContent };
}

export function readTooltip() {
  const tooltip = document.getElementById('boardTooltip');
  return tooltip.classList.contains('hidden') ? null : tooltip.querySelector('strong')?.textContent ?? null;
}

/** Counts for `ms` how often a canvas is drawn and how often `draftKey` is written. */
export async function countWork(ms, draftKey) {
  const work = { drawings: 0, saves: 0 };
  const { clearRect } = CanvasRenderingContext2D.prototype;
  const { setItem } = Storage.prototype;
  CanvasRenderingContext2D.prototype.clearRect = function (...args) {
    work.drawings++;
    return clearRect.apply(this, args);
  };
  Storage.prototype.setItem = function (key, value) {
    if (key === draftKey) work.saves++;
    return setItem.call(this, key, value);
  };
  await new Promise((done) => setTimeout(done, ms));
  CanvasRenderingContext2D.prototype.clearRect = clearRect;
  Storage.prototype.setItem = setItem;
  return work;
}

export function readList(selector) {
  const list = document.querySelector(selector);
  return { at: list.selectedIndex, values: [...list.options].map((option) => option.value) };
}

/** The IDs of the module cards in the order in which the modules were added. */
export function readCardIds() {
  const age = (id) => Number(id.split('_')[1]);
  return [...document.querySelectorAll('#componentsLayer .comp-card-svg')].map((card) => card.dataset.instId).sort((a, b) => age(a) - age(b));
}

export function centersOf(selector) {
  return [...document.querySelectorAll(selector)].map((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
  });
}

/** The middle of the longest piece of a wire that nothing covers there, and whether it runs across (`h`) or up (`v`). */
export function findLongestWirePiece(layer) {
  const pieces = [...document.querySelectorAll(`${layer} .wire-seg-hit`)].map((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    const at = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
    return { at, axis: width > height ? 'h' : 'v', length: Math.max(width, height), free: document.elementFromPoint(at.x, at.y) === element };
  });
  const [longest] = pieces.filter((piece) => piece.free).sort((a, b) => b.length - a.length);
  return longest ? { at: longest.at, axis: longest.axis } : null;
}

/** The first spot of the canvas that is not on one of the `occupied` elements. */
export function findEmptySpot(occupied) {
  const margin = 40;
  const step = 12;
  const { top, right, bottom, left } = document.getElementById('masterSvg').getBoundingClientRect();
  for (let y = top + margin; y < bottom - margin; y += step) {
    for (let x = left + margin; x < right - margin; x += step) {
      const hit = document.elementFromPoint(x, y);
      if (hit?.closest('#masterSvg') && !hit.closest(occupied)) return { x, y };
    }
  }
  return null;
}

/** The size of the Shield drawing on the screen and what the page says about the place under the pointer. */
export function readShieldCanvas() {
  const { left, top, width, height } = document.querySelector('.shield-canvas').getBoundingClientRect();
  return { left, top, width, height, cursor: document.querySelector('[data-shield-cursor]').textContent };
}

/** A spot of the screen in the coordinates of the drawing, which stay when the view moves. */
export function toDrawing(x, y) {
  const p = new DOMPoint(x, y).matrixTransform(document.getElementById('masterSvg').getScreenCTM().inverse());
  return { x: p.x, y: p.y };
}
