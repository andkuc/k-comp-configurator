// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #86 Touch canvas robustness: a second finger always wins (the pinch cancels a running rewire, segment or card
// drag and restores it), and rewire-handle, wire-segment and board-pin hit areas stay ≥ 24 px on screen at any
// zoom in the mobile viewport class, re-sized at zoom end and on a viewport-class change. jsdom has no
// PointerEvent, so the sequences are MouseEvents carrying pointerId / pointerType (as in placement-touch-keys).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardGeometry, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { addComponent } from '../core/hardware';
import { pushUndoState } from '../core/persistence';
import { getActiveOnboardDefs, state } from '../core/state';
import { initI18n } from '../i18n';
import { projectStore } from '../store';
import { appBus } from '../store/bus';
import { mountBoardSvg } from '../ui/workbench/board-layer';
import { renderDockedComponentsAndWires } from '../ui/workbench/component-cards';
import { bindViewportAndDragEvents } from '../ui/workbench/events';
import {
  HANDLE_HIT_R, MIN_HIT_PX, SEGMENT_HIT_W,
  handleHitRadius, hitRadius, hitStrokeWidth, screenPxPerUnit, segmentHitWidth
} from '../ui/workbench/hit-size';
import { HIT_REFRESH_MS, refreshTouchHitSizes, resetViewFit } from '../ui/workbench/layout';

type Pt = { x: number; y: number };
type Viewport = { innerWidth: number; canvas: { width: number; height: number } };

/** 390×844 phone, Board view: the canvas measured by `npm run audit:mobile` (390×506). */
const PHONE: Viewport = { innerWidth: 390, canvas: { width: 390, height: 506 } };
/** 1440×900 desktop, mouse: Hardware canvas 844×707. */
const DESKTOP: Viewport = { innerWidth: 1440, canvas: { width: 844, height: 707 } };

describe('#86 hit size vs. zoom (hit-size.ts)', () => {
  it('measures screen pixels per SVG unit like preserveAspectRatio="xMidYMid meet"', () => {
    expect(screenPxPerUnit({ width: 390, height: 506 }, { w: 1320, h: 690 })).toBeCloseTo(390 / 1320, 6);
    expect(screenPxPerUnit({ width: 844, height: 138 }, { w: 1320, h: 690 })).toBeCloseTo(138 / 690, 6);
    expect(screenPxPerUnit({ width: 0, height: 0 }, { w: 1320, h: 690 })).toBe(0);
  });

  it('never drops below 24 px on screen when zoomed out and keeps the base size when zoomed in', () => {
    for (const ppu of [0.05, 0.118, 0.2, 0.2955, 0.4, 0.8, 1, 1.6, 3]) {
      const r = hitRadius(HANDLE_HIT_R.mobile, ppu);
      expect(2 * r * ppu).toBeGreaterThanOrEqual(MIN_HIT_PX);
      expect(r).toBeGreaterThanOrEqual(HANDLE_HIT_R.mobile);
      const w = hitStrokeWidth(SEGMENT_HIT_W.mobile, ppu);
      expect(w * ppu).toBeGreaterThanOrEqual(MIN_HIT_PX);
      expect(w).toBeGreaterThanOrEqual(SEGMENT_HIT_W.mobile);
    }
    // Fit on a 390 px phone (≈ 0.3 px per unit): the old radius 15 was ≈ 9 px across on screen.
    expect(2 * 15 * 0.2955).toBeLessThan(MIN_HIT_PX);
    expect(hitRadius(15, 0.2955)).toBeCloseTo(40.7, 1);
    // Zoomed in far enough, the base size already covers 24 px.
    expect(hitRadius(15, 1)).toBe(15);
    expect(hitStrokeWidth(15, 2)).toBe(15);
  });

  it('keeps the desktop and mobile base sizes when there is no scale to measure', () => {
    expect(handleHitRadius({ mobile: false, pxPerUnit: 0 })).toBe('9');
    expect(segmentHitWidth({ mobile: false, pxPerUnit: 0 })).toBe('11');
    expect(handleHitRadius({ mobile: true, pxPerUnit: 0 })).toBe('15');
    expect(segmentHitWidth({ mobile: true, pxPerUnit: 0 })).toBe('15');
  });
});

describe('#86 touch canvas (events.ts, wire-svg.ts, board-layer.ts)', () => {
  const k2Svg = readFileSync(resolve(process.cwd(), 'src/boards/kcomp-v2/board.svg'), 'utf-8');
  const originalInnerWidth = window.innerWidth;
  const offs: Array<() => void> = [];
  let svg: SVGSVGElement;
  let canvas = PHONE.canvas;

  const setViewport = (v: Viewport): void => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: v.innerWidth });
    canvas = v.canvas;
  };
  const ppu = (): number => screenPxPerUnit(canvas, state.vb);
  /** SVG master coordinates → client pixels (the inverse of `clientToSvg`). */
  const toClient = (pt: Pt): Pt => {
    const s = ppu();
    return {
      x: (canvas.width - state.vb.w * s) / 2 + (pt.x - state.vb.x) * s,
      y: (canvas.height - state.vb.h * s) / 2 + (pt.y - state.vb.y) * s
    };
  };
  const pointer = (type: string, target: EventTarget, id: number, pt: Pt, pointerType = 'touch'): void => {
    const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: pt.x, clientY: pt.y, button: 0 });
    Object.defineProperty(ev, 'pointerType', { value: pointerType });
    Object.defineProperty(ev, 'pointerId', { value: id });
    target.dispatchEvent(ev);
  };
  const circleCentre = (el: Element): Pt => ({ x: Number(el.getAttribute('cx')), y: Number(el.getAttribute('cy')) });
  /** The transparent hit circle of every rewire handle (first child of `.wire-drag-handle`). */
  const handles = (): SVGCircleElement[] =>
    Array.from(document.querySelectorAll<SVGCircleElement>('#handlesLayer .wire-drag-handle > circle:first-child'));
  const pinHits = (): SVGCircleElement[] =>
    Array.from(document.querySelectorAll<SVGCircleElement>('#boardMount circle.kcomp-pin-hit'));
  const instOf = (el: Element) => state.active.find((i) => i.instanceId === el.closest('[data-inst-id]')!.getAttribute('data-inst-id'))!;
  const wireSnapshot = () => JSON.stringify(state.active.map((i) => ({
    pinMap: i.pinMap, attachments: i.attachments ?? null, waypoints: i.wireWaypoints ?? null,
    pos: i.customPos ?? null, rot: i.rotation || 0
  })));

  beforeAll(() => {
    setViewport(PHONE);
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '');
    svg = document.getElementById('masterSvg') as unknown as SVGSVGElement;
    svg.getBoundingClientRect = () => ({
      left: 0, top: 0, right: canvas.width, bottom: canvas.height, width: canvas.width, height: canvas.height,
      x: 0, y: 0, toJSON: () => ({})
    });
    bindViewportAndDragEvents();
  });

  afterAll(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalInnerWidth });
  });

  beforeEach(async () => {
    setViewport(PHONE);
    initI18n();
    setActiveBoard('kcomp-v2');
    state.boardId = 'kcomp-v2';
    state.carrierEnabled = false;
    state.catalog = CATALOG;
    state.active = [];
    state.placedEntries = [];
    state.breadboardRails = [];
    state.circuit = null;
    state.focusedId = null;
    state.wireMode = 'smart';
    state.nextInst = 1;
    state.snapToGrid = true;
    state.undoStack = [];
    state.redoStack = [];
    state.onboard = {};
    for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
    state.touchPointers.clear();
    state.pinch = null;
    state.panning = null;
    state.dragWire = null;
    state.dragWireSeg = null;
    state.dragComp = null;
    state.rotateComp = null;
    state.svgCache.clear();
    for (const comp of CATALOG.components) {
      state.svgCache.set(comp.svgFile, document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    }
    projectStore.reset(); // clears every bus listener, so the app wiring below comes after it
    offs.push(appBus.on('workspace:recompute', () => renderDockedComponentsAndWires()));
    offs.push(appBus.on('history:push', () => pushUndoState()));
    mountBoardSvg(k2Svg);
    await addComponent('ds18b20', { skipUndo: true });
    await addComponent('soil-moisture', { skipUndo: true });
    resetViewFit();
    renderDockedComponentsAndWires();
    refreshTouchHitSizes();
    state.undoStack = [];
    expect(handles().length).toBeGreaterThan(1);
  });

  afterEach(() => {
    vi.useRealTimers();
    while (offs.length) offs.pop()!();
  });

  describe('a second finger always wins', () => {
    it('a pinch that starts on a rewire handle changes the viewBox and leaves the wire unchanged', () => {
      const [hit, otherHit] = handles();
      const inst = instOf(hit);
      const before = wireSnapshot();
      const focusBefore = state.focusedId;
      const vbBefore = svg.getAttribute('viewBox');
      const a = toClient(circleCentre(hit));
      pointer('pointerdown', hit, 1, a);
      expect(state.dragWire).not.toBeNull(); // the first finger did start the rewire drag
      expect(state.focusedId).toBe(inst.instanceId);
      expect(focusBefore).not.toBe(inst.instanceId);
      const wireKey = `${inst.instanceId}::${state.dragWire!.compPinId}`;
      // The finger moves onto another free pin: lifting it now would rewire.
      const target = state.dragWire!.validTargets.find((tgt: { boardPinId?: string }) => tgt.boardPinId !== state.dragWire!.origPin);
      expect(target).toBeTruthy();
      const onTarget = toClient(target.masterPt);
      pointer('pointermove', window, 1, onTarget);
      expect(state.dragWire!.snappedTarget).not.toBeNull();

      // The second finger lands on another rewire handle: it starts no drag of its own.
      const b = toClient(circleCentre(otherHit));
      pointer('pointerdown', otherHit, 2, b);
      expect(state.dragWire).toBeNull();
      expect(state.pinch).not.toBeNull();
      expect(svg.classList.contains('wiring-drag')).toBe(false);
      expect(document.getElementById('dragOverlayLayer')!.innerHTML).toBe('');
      expect(state.focusedId).toBe(focusBefore);

      // Spread the fingers: the view zooms in.
      pointer('pointermove', window, 2, { x: b.x + (b.x - onTarget.x) * 1.5, y: b.y + (b.y - onTarget.y) * 1.5 });
      expect(svg.getAttribute('viewBox')).not.toBe(vbBefore);
      pointer('pointerup', window, 2, b);
      pointer('pointerup', window, 1, onTarget);

      expect(state.pinch).toBeNull();
      expect(state.dragWire).toBeNull();
      expect(state.touchPointers.size).toBe(0);
      expect(wireSnapshot()).toBe(before);
      expect(state.undoStack).toEqual([]);
      // The re-render shows the original wire again, not the faded drag look.
      const wireEl = document.querySelector(`[data-wire-key="${wireKey}"]`)!;
      expect(wireEl).not.toBeNull();
      expect(wireEl.getAttribute('opacity')).not.toBe('0.18');
      expect(wireEl.getAttribute('stroke-dasharray')).not.toBe('4,4');
    });

    it('a second finger cancels a moved card drag and puts the card back', () => {
      const card = document.querySelector<SVGGElement>('#componentsLayer .comp-card-svg[data-inst-id]')!;
      const inst = instOf(card);
      expect(inst.customPos ?? null).toBeNull(); // auto-placed
      const before = wireSnapshot();
      const entry = state.placedEntries.find((e) => e.box.inst.instanceId === inst.instanceId)!;
      const a = toClient({ x: entry.box.x + entry.box.w / 2, y: entry.box.y + entry.box.h / 2 });
      pointer('pointerdown', card, 1, a);
      expect(state.dragComp).not.toBeNull();
      pointer('pointermove', window, 1, { x: a.x + 40, y: a.y + 25 });
      expect(state.dragComp!.moved).toBe(true);
      expect(inst.customPos).not.toBeNull();

      pointer('pointerdown', svg, 2, { x: a.x + 120, y: a.y });
      expect(state.dragComp).toBeNull();
      expect(state.pinch).not.toBeNull();
      expect(inst.customPos).toBeNull();
      expect(svg.classList.contains('comp-dragging')).toBe(false);
      pointer('pointerup', window, 2, { x: a.x + 120, y: a.y });
      pointer('pointerup', window, 1, { x: a.x + 40, y: a.y + 25 });
      expect(wireSnapshot()).toBe(before);
      expect(state.undoStack).toEqual([]);
    });

    it('a second finger cancels a moved wire-segment drag without an undo step', () => {
      const seg = document.querySelector<SVGLineElement>('#wiresLayer .wire-seg-hit')!;
      expect(seg).not.toBeNull();
      const before = wireSnapshot();
      const mid = {
        x: (Number(seg.getAttribute('x1')) + Number(seg.getAttribute('x2'))) / 2,
        y: (Number(seg.getAttribute('y1')) + Number(seg.getAttribute('y2'))) / 2
      };
      const a = toClient(mid);
      pointer('pointerdown', seg, 1, a);
      expect(state.dragWireSeg).not.toBeNull();
      pointer('pointermove', window, 1, { x: a.x + 20, y: a.y + 20 });
      expect(state.dragWireSeg!.moved).toBe(true);

      pointer('pointerdown', svg, 2, { x: a.x + 150, y: a.y });
      expect(state.dragWireSeg).toBeNull();
      expect(state.pinch).not.toBeNull();
      expect(svg.classList.contains('wire-seg-dragging')).toBe(false);
      pointer('pointerup', window, 2, { x: a.x + 150, y: a.y });
      pointer('pointerup', window, 1, { x: a.x + 20, y: a.y + 20 });
      expect(wireSnapshot()).toBe(before);
      expect(state.undoStack).toEqual([]);
    });

    it('re-sizes the hit areas when the pinch ends (zoom end)', () => {
      const [hit] = handles();
      const a = toClient(circleCentre(hit));
      const b = { x: a.x + 160, y: a.y };
      pointer('pointerdown', svg, 1, a);
      pointer('pointerdown', svg, 2, b);
      // Pinch in: the view zooms out, so the hit areas must grow (in SVG units) to stay 24 px on screen.
      pointer('pointermove', window, 2, { x: a.x + 40, y: a.y });
      const zoomedOutW = state.vb.w;
      expect(zoomedOutW).toBeGreaterThan(1320);
      pointer('pointerup', window, 2, { x: a.x + 40, y: a.y });
      pointer('pointerup', window, 1, a);
      const s = ppu();
      for (const h of handles()) expect(2 * Number(h.getAttribute('r')) * s).toBeGreaterThanOrEqual(MIN_HIT_PX);
      for (const segHit of document.querySelectorAll('.wire-seg-hit')) {
        expect(Number(segHit.getAttribute('stroke-width')) * s).toBeGreaterThanOrEqual(MIN_HIT_PX);
      }
      expect(handles()[0].getAttribute('r')).toBe(handleHitRadius({ mobile: true, pxPerUnit: s }));
    });

    it('leaves the mouse path alone: a mouse rewire drag is not tracked as a touch pointer', () => {
      setViewport(DESKTOP);
      renderDockedComponentsAndWires();
      const [hit] = handles();
      const a = toClient(circleCentre(hit));
      pointer('pointerdown', hit, 1, a, 'mouse');
      expect(state.dragWire).not.toBeNull();
      expect(state.touchPointers.size).toBe(0);
      pointer('pointerdown', svg, 2, { x: a.x + 100, y: a.y }, 'mouse');
      expect(state.dragWire).not.toBeNull();
      expect(state.pinch).toBeNull();
      pointer('pointerup', window, 1, a, 'mouse');
      expect(state.dragWire).toBeNull();
    });

    it('a mouse segment drag still leaves exactly one undo step and commits the route', () => {
      setViewport(DESKTOP);
      renderDockedComponentsAndWires();
      const seg = document.querySelector<SVGLineElement>('#wiresLayer .wire-seg-hit')!;
      const mid = {
        x: (Number(seg.getAttribute('x1')) + Number(seg.getAttribute('x2'))) / 2,
        y: (Number(seg.getAttribute('y1')) + Number(seg.getAttribute('y2'))) / 2
      };
      const inst = instOf(seg);
      const a = toClient(mid);
      pointer('pointerdown', seg, 1, a, 'mouse');
      pointer('pointermove', window, 1, { x: a.x + 30, y: a.y + 30 }, 'mouse');
      pointer('pointerup', window, 1, { x: a.x + 30, y: a.y + 30 }, 'mouse');
      expect(state.undoStack).toHaveLength(1);
      expect(Object.keys(inst.wireWaypoints || {})).not.toHaveLength(0);
    });
  });

  describe('hit areas in screen pixels', () => {
    it('at Fit on a 390 px phone, rewire-handle, segment and pin hit areas are at least 24 px on screen', () => {
      vi.useFakeTimers();
      state.vb = { x: 0, y: 0, w: 900, h: 470 };
      resetViewFit(); // Fit → applyViewBox → hit areas follow once the zoom has settled
      vi.advanceTimersByTime(HIT_REFRESH_MS);
      const s = ppu();
      expect(s).toBeLessThan(0.31);
      const boardScale = getBoardGeometry().scale;
      expect(handles().length).toBeGreaterThan(1);
      for (const h of handles()) expect(2 * Number(h.getAttribute('r')) * s).toBeGreaterThanOrEqual(MIN_HIT_PX);
      const segs = Array.from(document.querySelectorAll('.wire-seg-hit'));
      expect(segs.length).toBeGreaterThan(0);
      for (const segHit of segs) expect(Number(segHit.getAttribute('stroke-width')) * s).toBeGreaterThanOrEqual(MIN_HIT_PX);
      expect(pinHits().length).toBeGreaterThan(40);
      for (const pin of pinHits()) {
        expect(2 * Number(pin.getAttribute('r')) * boardScale * s).toBeGreaterThanOrEqual(MIN_HIT_PX);
        expect(pin.getAttribute('data-hit-r')).toBe('4.8');
      }
    });

    it('re-sizes on a viewport-class change across 1024 px and restores the desktop sizes exactly', () => {
      vi.useFakeTimers();
      setViewport(DESKTOP);
      window.dispatchEvent(new Event('resize'));
      vi.advanceTimersByTime(HIT_REFRESH_MS);
      for (const h of handles()) expect(h.getAttribute('r')).toBe('9');
      for (const segHit of document.querySelectorAll('.wire-seg-hit')) expect(segHit.getAttribute('stroke-width')).toBe('11');
      for (const pin of pinHits()) {
        expect(pin.getAttribute('r')).toBe('4.8');
        expect(pin.hasAttribute('data-hit-r')).toBe(false);
      }

      setViewport(PHONE);
      window.dispatchEvent(new Event('resize'));
      vi.advanceTimersByTime(HIT_REFRESH_MS);
      const s = ppu();
      for (const h of handles()) expect(2 * Number(h.getAttribute('r')) * s).toBeGreaterThanOrEqual(MIN_HIT_PX);
      for (const pin of pinHits()) {
        expect(2 * Number(pin.getAttribute('r')) * getBoardGeometry().scale * s).toBeGreaterThanOrEqual(MIN_HIT_PX);
      }
    });

    it('zoomed in on a phone, handles keep their 15 units, pins still reach 24 px, fixed wire ends never grow', () => {
      state.vb = { x: 300, y: 100, w: 1320 / 4.5, h: 690 / 4.5 }; // maximum zoom
      refreshTouchHitSizes();
      const s = ppu();
      expect(s).toBeGreaterThan(1.3);
      for (const h of handles()) expect(h.getAttribute('r')).toBe('15'); // 2 × 15 × 1.33 ≈ 40 px
      const boardScale = getBoardGeometry().scale;
      expect(2 * 4.8 * boardScale * s).toBeLessThan(MIN_HIT_PX); // even here a bare pin is ≈ 15 px
      for (const pin of pinHits()) {
        expect(Number(pin.getAttribute('r'))).toBe(hitRadius(4.8, boardScale * s));
        expect(2 * Number(pin.getAttribute('r')) * boardScale * s).toBeGreaterThanOrEqual(MIN_HIT_PX);
      }
      resetViewFit();
      renderDockedComponentsAndWires();
      const fixedEnds = Array.from(document.querySelectorAll('#handlesLayer .wire-net-group:not(.wire-drag-handle) > circle[fill="transparent"]'));
      for (const c of fixedEnds) expect(c.getAttribute('r')).toBe('15');
    });
  });
});
