// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Workbench Viewport, Zoom/Pan Geometry, Card Layout & Orientation Helpers
import { SVG_NS, BASE_VB, GRID_SNAP } from '../../core/constants';
import { state } from '../../store/state';
import { $, must, showToast, syncWorkbenchToggles } from '../dom-utils';
import { isMobileShell, usesTouchSizes } from '../layout/viewport';
import { readHitScale, syncHitSizes } from './hit-size';
import { getCompDef } from '../../core/hardware';
import { listPartBounds } from '../../core/circuit-part-places';
import { CIRCUIT_CURVE_SWING, getRotatedBoxBounds, boardToMaster, type BoundingBox } from '../../core/routing';
import { boardOf, getBoardGeometry } from '../../boards';
import { t } from '../../i18n/index';
import { changeProject } from '../../store/project';
import type { ActiveComponentInstance, EditableDesign, EditableInstance, ViewBoxRect } from '../../types';
import { findCard, getCanvasDrawing } from './canvas-drawing';
import { getViewBox, setViewBox } from './view-box';

export interface PlacedComponentBox {
  inst: ActiveComponentInstance;
  side: 'left' | 'right';
  x: number;
  y: number;
  w: number;
  h: number;
}
import {
  clientToSvgWithVb,
  clientToSvg,
  capturePointerSafe,
  getCanvasSvg,
  releasePointerSafe
} from './shared';

export { clientToSvgWithVb, clientToSvg, capturePointerSafe, releasePointerSafe };

/** Puts `getViewBox()` on the canvas. */
export function applyViewBox(): void {
  const { x, y, w, h } = getViewBox();
  getCanvasSvg().setAttribute('viewBox', `${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`);
  must('#btnZoomPct').textContent = `${Math.round((BASE_VB.w / w) * 100)}%`;
  scheduleTouchHitRefresh();
}

/** Shows this part of the canvas; numbers that make no view box give the default one. */
export function showView(next: Readonly<ViewBoxRect>): void {
  const isUsable = [next.x, next.y, next.w, next.h].every(Number.isFinite) && next.w > 0 && next.h > 0;
  setViewBox(isUsable ? next : BASE_VB);
  applyViewBox();
}

/** Quiet time after the last view box change or resize before the hit areas follow (#86: "zoom end"). */
export const HIT_REFRESH_MS = 120;
let hitRefreshTimer: ReturnType<typeof setTimeout> | null = null;

/** #86: sizes rewire-handle, wire-segment and board-pin hit areas for the current zoom and viewport class. */
export function refreshTouchHitSizes(): void {
  if (hitRefreshTimer !== null) clearTimeout(hitRefreshTimer);
  hitRefreshTimer = null;
  const svg = typeof document !== 'undefined' ? document.getElementById('masterSvg') : null;
  if (!svg) return;
  const boardScale = getBoardGeometry(state).scale;
  syncHitSizes(svg, readHitScale(usesTouchSizes(), getViewBox()), boardScale);
}

/** Debounced refreshTouchHitSizes(): runs once a pinch, wheel zoom or resize has settled. */
export function scheduleTouchHitRefresh(): void {
  if (hitRefreshTimer !== null) clearTimeout(hitRefreshTimer);
  hitRefreshTimer = setTimeout(refreshTouchHitSizes, HIT_REFRESH_MS);
}

export function zoomAt(factor: number, centerX: number, centerY: number): void {
  const { x, y, w } = getViewBox();
  const newW = Math.max(BASE_VB.w / 4.5, Math.min(BASE_VB.w / 0.4, w * factor));
  const ratio = newW / w;
  showView({ x: centerX - (centerX - x) * ratio, y: centerY - (centerY - y) * ratio, w: newW, h: newW * (BASE_VB.h / BASE_VB.w) });
}

export function prepareCardFlipTexts(cardG: Element, box: PlacedComponentBox): void {
  const hdrContent = cardG.querySelector<SVGElement>('.card-hdr-content');
  if (hdrContent) {
    hdrContent.dataset.flipCx = (box.x + box.w / 2).toFixed(1);
    hdrContent.dataset.flipCy = (box.y + 11.5).toFixed(1);
  }

  cardG.querySelectorAll<SVGTextElement>('.comp-svg-inner text').forEach((el) => {
    const origTr = el.getAttribute('transform') || '';
    el.dataset.origTransform = origTr;
    const rotMatch = origTr.match(/rotate\(\s*([-\d.]+)/);
    el.dataset.origAngle = rotMatch ? String(parseFloat(rotMatch[1])) : '0';

    let tx: number | null = null;
    let ty: number | null = null;
    try {
      const bb = el.getBBox();
      if (bb && bb.width > 0 && bb.height > 0) {
        tx = bb.x + bb.width / 2;
        ty = bb.y + bb.height / 2;
      }
    } catch {
      // Some browsers measure only what is on the page already; x and y of the text below do then
    }

    if (tx === null || ty === null || !Number.isFinite(tx) || !Number.isFinite(ty)) {
      const x = parseFloat(el.getAttribute('x') || '0');
      const y = parseFloat(el.getAttribute('y') || '0');
      const fs = parseFloat(el.getAttribute('font-size') || '8');
      const anchor = el.getAttribute('text-anchor') || 'start';
      const tw = (el.textContent || '').trim().length * fs * 0.6;
      tx = anchor === 'middle' ? x : (anchor === 'end' ? x - tw / 2 : x + tw / 2);
      ty = y - fs * 0.3;
    }
    el.dataset.flipCx = tx.toFixed(2);
    el.dataset.flipCy = ty.toFixed(2);
  });
}

export function updateCardTextOrientations(cardG: Element | null, deg: number): void {
  if (!cardG) return;
  const normDeg = ((deg % 360) + 360) % 360;
  const flipHdr = normDeg > 90 && normDeg < 270;

  const hdrContent = cardG.querySelector<SVGElement>('.card-hdr-content');
  if (hdrContent) {
    if (flipHdr) {
      hdrContent.setAttribute('transform', `rotate(180, ${hdrContent.dataset.flipCx}, ${hdrContent.dataset.flipCy})`);
    } else {
      hdrContent.removeAttribute('transform');
    }
  }

  cardG.querySelectorAll<SVGTextElement>('.comp-svg-inner text').forEach((el) => {
    const origAngle = parseFloat(el.dataset.origAngle || '0');
    const netAngle = (((origAngle + normDeg) % 360) + 360) % 360;
    const shouldFlip = netAngle > 90 && netAngle < 270;
    const origTr = el.dataset.origTransform || '';
    if (shouldFlip) {
      const flipTr = `rotate(180, ${el.dataset.flipCx}, ${el.dataset.flipCy})`;
      el.setAttribute('transform', origTr ? `${origTr} ${flipTr}` : flipTr);
    } else if (origTr) {
      el.setAttribute('transform', origTr);
    } else {
      el.removeAttribute('transform');
    }
  });
}

export function computePlacedBoxes(active: readonly ActiveComponentInstance[] = state.active): PlacedComponentBox[] {
  const leftItems: ActiveComponentInstance[] = [];
  const rightItems: ActiveComponentInstance[] = [];
  active.forEach((inst) => {
    const def = getCompDef(inst.compId);
    if (!def || def.onboardWirelessSlot) return;
    if (def.interface === 'I2C' && rightItems.length <= leftItems.length + 1) rightItems.push(inst);
    else if (leftItems.length <= rightItems.length) leftItems.push(inst);
    else rightItems.push(inst);
  });

  const dockLayout = (list: ActiveComponentInstance[], side: 'left' | 'right'): PlacedComponentBox[] => {
    const count = list.length;
    if (!count) return [];
    const padTop = 18;
    const availH = 654;
    const slotH = Math.min(205, availH / count);
    const cardW = 278;
    const cardX = side === 'left' ? 18 : 1320 - 18 - cardW;
    return list.map((inst, idx) => {
      const defaultX = cardX;
      const defaultY = padTop + idx * slotH + (availH - count * slotH) / 2;
      const defaultH = slotH - 12;
      if (inst.customPos) {
        return {
          inst,
          side,
          x: inst.customPos.x,
          y: inst.customPos.y,
          w: inst.customPos.w || cardW,
          h: inst.customPos.h || defaultH
        };
      }
      return { inst, side, x: defaultX, y: defaultY, w: cardW, h: defaultH };
    });
  };

  return [...dockLayout(leftItems, 'left'), ...dockLayout(rightItems, 'right')];
}

/** The auto-dock slot a planned instance would get if it were added now (#70 suggested slot). */
export function computeSuggestedSlot(draft: ActiveComponentInstance): PlacedComponentBox | null {
  const probe: ActiveComponentInstance = { ...draft, customPos: null };
  return computePlacedBoxes([...state.active, probe]).find((b) => b.inst === probe) || null;
}

/** Grid step for free card positions, or `null` while Snap to Grid is off. */
export function getCardGridSnap(): number | null {
  return state.snapToGrid ? GRID_SNAP : null;
}

/** The board on the canvas, together with the breadboard it sits on. */
export function getBoardBounds(): BoundingBox {
  const { left, top, right, bottom } = getBoardGeometry(state);
  return { minX: left, minY: top, maxX: right, maxY: bottom };
}

/** Rotated bounds of all rendered external module cards (board-mounted slot modules excluded). */
export function getPlacedCardBounds(): BoundingBox[] {
  return getCanvasDrawing().cards.filter((e) => !e.isBoardMounted).map((e) => getRotatedBoxBounds(e.box));
}

/** There is only the board: no module, no part of a circuit. */
const isCanvasEmpty = (): boolean => !state.active.length && !state.circuit?.parts.length;

type Room = Readonly<Record<'left' | 'top' | 'right' | 'bottom', number>>;
const allAround = (room: number): Room => ({ left: room, top: room, right: room, bottom: room });

/** For the buttons of a card and the first bend of its wires. */
const CARD_ROOM: Room = { left: 34, top: 34, right: 34, bottom: 38 };
/** For the label of a part, and for a wire that leads up to 36 straight out of a pin with the name of its net in the middle. */
const PART_ROOM = allAround(48);
/** For the wires that leave the board. */
const BOARD_ROOM: Room = { left: 0, top: 60, right: 0, bottom: 75 };
/** For the name of the net on a wire that somebody laid by hand. */
const CORNER_ROOM = allAround(20);

const withRoom = (b: BoundingBox, room: Room): BoundingBox =>
  ({ minX: b.minX - room.left, minY: b.minY - room.top, maxX: b.maxX + room.right, maxY: b.maxY + room.bottom });

/** Everything the design puts on the canvas, with the room it needs. */
function listTakenRoom(): BoundingBox[] {
  if (isCanvasEmpty()) return [];
  const { active, wireMode } = state;
  const { parts = [], laidWires = [] } = state.circuit ?? {};
  const cards = computePlacedBoxes().map((box) => ({ inst: box.inst, bounds: getRotatedBoxBounds(box) }));
  const partBoxes = listPartBounds(parts);
  const boxes = [
    withRoom(getBoardBounds(), BOARD_ROOM),
    ...cards.map(({ bounds }) => withRoom(bounds, CARD_ROOM)),
    ...partBoxes.map((bounds) => withRoom(bounds, PART_ROOM))
  ];
  if (wireMode === 'curved') {
    // Only the wires of the circuit swing out so far: at parts, and at modules that take their supply from one
    const supplied = cards.filter(({ inst }) => inst.supplyNets).map(({ bounds }) => bounds);
    return [...boxes, ...[...partBoxes, ...supplied].map((bounds) => withRoom(bounds, allAround(CIRCUIT_CURVE_SWING)))];
  }
  // Curved wires do not follow the corners that somebody gave them
  const corners = [...active.flatMap(({ wireWaypoints }) => Object.values(wireWaypoints ?? {}).flat()), ...laidWires.flatMap((laid) => laid.corners)];
  return [...boxes, ...corners.map(({ x, y }) => withRoom({ minX: x, minY: y, maxX: x, maxY: y }, CORNER_ROOM))];
}

/** The part of the canvas that shows the whole design, in the shape of the canvas and never less than the empty one. */
export function computeLayoutBounds(): ViewBoxRect {
  const taken = [{ minX: BASE_VB.x, minY: BASE_VB.y, maxX: BASE_VB.x + BASE_VB.w, maxY: BASE_VB.y + BASE_VB.h }, ...listTakenRoom()];
  let minX = Math.min(...taken.map((b) => b.minX));
  let minY = Math.min(...taken.map((b) => b.minY));
  const maxX = Math.max(...taken.map((b) => b.maxX));
  const maxY = Math.max(...taken.map((b) => b.maxY));

  const rawW = maxX - minX;
  const rawH = maxY - minY;
  const targetAspect = BASE_VB.w / BASE_VB.h;
  let w = rawW;
  let h = rawH;
  if (rawW / rawH > targetAspect) {
    h = rawW / targetAspect;
    minY -= (h - rawH) / 2;
  } else {
    w = rawH * targetAspect;
    minX -= (w - rawW) / 2;
  }
  return { x: minX, y: minY, w, h };
}

/** The view right after a fit (or at the start). As long as the canvas still shows this one, nobody has moved it. */
let lastFit: { board: boolean; vb: Readonly<ViewBoxRect> } = { board: false, vb: getViewBox() };

function fitTo(board: boolean, vb: ViewBoxRect): void {
  showView(vb);
  lastFit = { board, vb: getViewBox() };
}

export function resetViewFit() {
  fitTo(false, computeLayoutBounds());
}

export function zoomToBoard() {
  const g = getBoardGeometry(state);
  fitTo(true, { x: Math.round(g.left - 32), y: Math.round(g.top - 18), w: Math.round(g.width + 64), h: Math.round(g.height + 36) });
}

/** The view of a fresh start: an empty board fills a phone, everything else shows with its surroundings. */
export function fitAnew(): void {
  if (isCanvasEmpty() && isMobileShell()) zoomToBoard();
  else resetViewFit();
}

/**
 * After a rotation or a new size class (#97, MF-18): an untouched view is fitted like a fresh start in the new layout. A
 * view moved by hand keeps its middle, because the SVG centres its view box; so does "Board" with something around it.
 */
export function refitView(): void {
  const now = getViewBox();
  if ((['x', 'y', 'w', 'h'] as const).some((side) => now[side] !== lastFit.vb[side])) return;
  if (isCanvasEmpty() || !lastFit.board) fitAnew();
}

export function panToComponent(instanceId: string): void {
  const entry = findCard(instanceId);
  if (!entry) return;
  panToBounds(getRotatedBoxBounds(entry.box, entry.box.inst.rotation || 0));
}

/** Centre of the visible canvas area in SVG master coordinates (#72: start of a touch / keyboard ghost). */
export function getVisibleCanvasCentre(): { x: number; y: number } {
  const { x, y, w, h } = getViewBox();
  return { x: x + w / 2, y: y + h / 2 };
}

/** Pans (or fits, if it is larger than the view) so that `rb` is fully visible; no change while it already is. */
export function panToBounds(rb: { minX: number; minY: number; maxX: number; maxY: number }): void {
  const pad = 36;
  const { x, y, w, h } = getViewBox();
  const inView = rb.minX >= x + pad && rb.maxX <= x + w - pad && rb.minY >= y + pad && rb.maxY <= y + h - pad;
  if (inView) return;

  const boxW = rb.maxX - rb.minX + pad * 2;
  const boxH = rb.maxY - rb.minY + pad * 2;
  if (boxW > w || boxH > h) {
    resetViewFit();
    return;
  }
  const cx = (rb.minX + rb.maxX) / 2;
  const cy = (rb.minY + rb.maxY) / 2;
  showView({ x: cx - w / 2, y: cy - h / 2, w, h });
}

export function renderRotationBadge(cx: number, cy: number, deg: number): void {
  const layer = must<SVGGElement>('#dragOverlayLayer');
  layer.innerHTML = '';
  const pw = 46;
  const bg = document.createElementNS(SVG_NS, 'rect');
  bg.setAttribute('x', (cx - pw / 2).toFixed(1));
  bg.setAttribute('y', (cy - 11).toFixed(1));
  bg.setAttribute('width', String(pw));
  bg.setAttribute('height', '22');
  bg.setAttribute('rx', '6');
  bg.setAttribute('fill', '#0f172a');
  bg.setAttribute('stroke', '#38bdf8');
  bg.setAttribute('stroke-width', '1.4');
  layer.appendChild(bg);

  const lbl = document.createElementNS(SVG_NS, 'text');
  lbl.setAttribute('x', cx.toFixed(1));
  lbl.setAttribute('y', (cy + 3.8).toFixed(1));
  lbl.setAttribute('fill', '#e0f2fe');
  lbl.setAttribute('font-family', 'Consolas, monospace');
  lbl.setAttribute('font-size', '11');
  lbl.setAttribute('font-weight', '700');
  lbl.setAttribute('text-anchor', 'middle');
  lbl.textContent = `${deg}°`;
  layer.appendChild(lbl);
}

export function updateResetPositionsVisibility() {
  const hasMoved = state.active.some(
    (i) => !!i.customPos || !!(i.rotation && i.rotation % 360 !== 0) || !!(i.wireWaypoints && Object.keys(i.wireWaypoints).length > 0)
  );
  const hasActive = state.active.some((i) => !getCompDef(i.compId)?.onboardWirelessSlot);
  const btn = $('#btnResetPositions');
  if (btn) btn.classList.toggle('hidden', !hasMoved);
  const tidyBtn = $('#btnAutoLayout');
  if (tidyBtn) tidyBtn.classList.toggle('hidden', !hasActive);
  const sep = $('#hudOptLayoutSep');
  if (sep) sep.classList.toggle('hidden', !hasActive && !hasMoved);
  syncWorkbenchToggles();
}

/** Puts the modules into two columns, each on the side and at the height of the board pins it uses. */
export function autoLayoutComponents(): void {
  if (!state.active.length) return;
  changeProject((p) => arrangeInColumns(p), { redraw: 'always', beforeDraw: resetViewFit });
  showToast(t('toast.autoLayoutDone'));
}

/** All modules back to their automatic places, angles and wire paths. */
export function resetModulePositions(): void {
  changeProject((p) => {
    for (const inst of p.active) {
      inst.customPos = null;
      inst.rotation = 0;
      delete inst.wireWaypoints;
    }
  }, { redraw: 'always', beforeDraw: resetViewFit });
}

interface ColumnEntry {
  inst: EditableInstance;
  avgY: number;
}

function arrangeInColumns(design: EditableDesign): void {
  const { pins } = boardOf(design);
  const g = getBoardGeometry(design);
  const boardMidX = g.left + g.width / 2;
  const leftGroup: ColumnEntry[] = [];
  const rightGroup: ColumnEntry[] = [];

  for (const inst of design.active) {
    const def = getCompDef(inst.compId);
    if (!def || def.onboardWirelessSlot) continue;
    let sumX = 0, sumY = 0, cnt = 0;
    for (const p of def.pins) {
      const bpId = inst.pinMap[p.id];
      const raw = bpId && pins[bpId];
      if (!raw) continue;
      const weight = (p.role === 'POWER' || p.role === 'GND') ? 0.25 : 1.0;
      const mPt = boardToMaster(design, raw.x, raw.y);
      sumX += mPt.x * weight;
      sumY += mPt.y * weight;
      cnt += weight;
    }
    const avgX = cnt ? sumX / cnt : boardMidX;
    const avgY = cnt ? sumY / cnt : 345;
    const side = avgX < boardMidX ? 'left' : 'right';
    (side === 'left' ? leftGroup : rightGroup).push({ inst, avgY });
  }

  leftGroup.sort((a, b) => a.avgY - b.avgY);
  rightGroup.sort((a, b) => a.avgY - b.avgY);

  const placeColumn = (list: ReadonlyArray<ColumnEntry>, side: 'left' | 'right'): void => {
    const count = list.length;
    if (!count) return;
    const padTop = 18;
    const availH = 654;
    const slotH = Math.min(200, availH / count);
    const cardW = 278;
    const cardH = Math.max(122, Math.round(slotH - 12));
    const cardX = side === 'left' ? 18 : 1320 - 18 - cardW;
    list.forEach(({ inst }, idx) => {
      const y = Math.round(padTop + idx * slotH + (availH - count * slotH) / 2);
      inst.customPos = { x: cardX, y, w: cardW, h: cardH };
      inst.rotation = 0;
      delete inst.wireWaypoints;
    });
  };

  placeColumn(leftGroup, 'left');
  placeColumn(rightGroup, 'right');
}
