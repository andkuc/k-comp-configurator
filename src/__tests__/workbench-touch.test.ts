// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #86 Touch canvas robustness: a second finger always wins (the pinch cancels a running rewire, segment or card
// drag and restores it), and rewire-handle, wire-segment and board-pin hit areas stay ≥ 24 px on screen at any
// zoom in the mobile viewport class, re-sized at zoom end and on a viewport-class change.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardGeometry } from '../boards';
import { state } from '../store/state';
import { addComponent, getHistoryDepth } from '../store/project';
import { resetHistory } from '../store/project/history';
import { canvasDrags, getCanvasPhase } from '../ui/workbench/canvas-drag';
import { findCard } from '../ui/workbench/canvas-drawing';
import { renderDockedComponentsAndWires } from '../ui/workbench/component-cards';
import {
  HANDLE_HIT_R, MIN_HIT_PX, SEGMENT_HIT_W,
  handleHitRadius, hitRadius, hitStrokeWidth, pathHitWidth, screenPxPerUnit, segmentHitWidth
} from '../ui/workbench/hit-size';
import { HIT_REFRESH_MS, refreshTouchHitSizes, resetViewFit } from '../ui/workbench/layout';
import { DESKTOP, PHONE, createCanvasEnv, type CanvasEnv, type Pt } from './helpers/canvas-env';
import { canvasSelection } from '../store/canvas-selection';
import { getViewBox, setViewBox } from '../ui/workbench/view-box';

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

  it('whole-wire hit paths keep their own width with the mouse and are as wide as a segment for a finger (#95)', () => {
    expect(pathHitWidth({ mobile: false, pxPerUnit: 0 }, '7')).toBe('7');
    expect(Number(pathHitWidth({ mobile: true, pxPerUnit: 0.3 }, '7')) * 0.3).toBeGreaterThanOrEqual(MIN_HIT_PX);
  });
});

describe('#86 touch canvas (events.ts, wire-svg.ts, board-layer.ts)', () => {
  let env: CanvasEnv;
  let svg: SVGSVGElement;
  const setViewport = (v: typeof PHONE): void => env.setViewport(v);
  const ppu = (): number => env.ppu();
  const toClient = (pt: Pt): Pt => env.toClient(pt);
  const pointer: CanvasEnv['pointer'] = (...args) => env.pointer(...args);
  const circleCentre = (el: Element): Pt => ({ x: Number(el.getAttribute('cx')), y: Number(el.getAttribute('cy')) });
  /** The transparent hit circle of every rewire handle (first child of `.wire-drag-handle`). */
  const handles = (): SVGCircleElement[] =>
    Array.from(document.querySelectorAll<SVGCircleElement>('#handlesLayer .wire-drag-handle > circle:first-child'));
  const pinHits = (): SVGCircleElement[] =>
    Array.from(document.querySelectorAll<SVGCircleElement>('#boardMount circle.kcomp-pin-hit'));
  const instOf = (el: Element) => state.active.find((i) => i.instanceId === el.closest('[data-inst-id]')!.getAttribute('data-inst-id'))!;
  const isRewiring = (): boolean => svg.classList.contains('wiring-drag');
  const wireSnapshot = () => JSON.stringify(state.active.map((i) => ({
    pinMap: i.pinMap, attachments: i.attachments ?? null, waypoints: i.wireWaypoints ?? null,
    pos: i.customPos ?? null, rot: i.rotation || 0
  })));

  beforeAll(() => {
    env = createCanvasEnv();
    svg = env.svg;
  });

  afterAll(() => env.restoreWindow());

  beforeEach(async () => {
    env.reset();
    await addComponent('ds18b20');
    await addComponent('soil-moisture');
    resetViewFit();
    renderDockedComponentsAndWires();
    refreshTouchHitSizes();
    resetHistory();
    expect(handles().length).toBeGreaterThan(1);
  });

  afterEach(() => {
    vi.useRealTimers();
    env.release();
  });

  describe('a second finger always wins', () => {
    it('a pinch that starts on a rewire handle changes the viewBox and leaves the wire unchanged', () => {
      const inst = instOf(handles()[0]);
      canvasSelection.set({ kind: 'module', instanceId: inst.instanceId }); // #95: a finger drags only what is selected
      renderDockedComponentsAndWires();
      const [hit, otherHit] = handles();
      const before = wireSnapshot();
      const vbBefore = svg.getAttribute('viewBox');
      const a = toClient(circleCentre(hit));
      pointer('pointerdown', hit, 1, a);
      expect(isRewiring()).toBe(false); // a press alone could still be a tap
      pointer('pointermove', window, 1, { x: a.x + 9, y: a.y });
      expect(isRewiring()).toBe(true); // the first finger did start the rewire drag
      const faded = document.querySelector('#wiresLayer [data-wire-key][opacity="0.18"]')!;
      const wireKey = faded.getAttribute('data-wire-key');
      // The finger moves onto another free pin: lifting it now would rewire.
      const at = circleCentre(hit);
      const target = Array.from(document.querySelectorAll('#dragOverlayLayer circle.pin-drop-target'), circleCentre)
        .find((pt) => Math.hypot(pt.x - at.x, pt.y - at.y) > 40)!;
      const onTarget = toClient(target);
      pointer('pointermove', window, 1, onTarget);
      expect(document.querySelectorAll('#dragOverlayLayer .pin-drop-snap')).toHaveLength(1);

      // The second finger lands on another rewire handle: it starts no drag of its own.
      const b = toClient(circleCentre(otherHit));
      pointer('pointerdown', otherHit, 2, b);
      expect([canvasDrags.active, isRewiring(), getCanvasPhase()]).toEqual([false, false, 'pinching']);
      expect(document.getElementById('dragOverlayLayer')!.innerHTML).toBe('');
      expect(canvasSelection.moduleId()).toBe(inst.instanceId);

      // Spread the fingers: the view zooms in.
      pointer('pointermove', window, 2, { x: b.x + (b.x - onTarget.x) * 1.5, y: b.y + (b.y - onTarget.y) * 1.5 });
      expect(svg.getAttribute('viewBox')).not.toBe(vbBefore);
      pointer('pointerup', window, 2, b);
      pointer('pointerup', window, 1, onTarget);

      expect([canvasDrags.active, getCanvasPhase()]).toEqual([false, 'idle']);
      expect(wireSnapshot()).toBe(before);
      expect(getHistoryDepth().undo).toBe(0);
      // The re-render shows the original wire again, not the faded drag look.
      const wireEl = document.querySelector(`[data-wire-key="${wireKey}"]`)!;
      expect(wireEl).not.toBeNull();
      expect(wireEl.getAttribute('opacity')).not.toBe('0.18');
      expect(wireEl.getAttribute('stroke-dasharray')).not.toBe('4,4');
    });

    it('a second finger cancels a moved card drag and puts the card back', () => {
      const inst = instOf(document.querySelector('#componentsLayer .comp-card-svg[data-inst-id]')!);
      canvasSelection.set({ kind: 'module', instanceId: inst.instanceId });
      renderDockedComponentsAndWires();
      const card = document.querySelector<SVGGElement>(`#componentsLayer .comp-card-svg[data-inst-id="${inst.instanceId}"]`)!;
      expect(inst.customPos ?? null).toBeNull(); // auto-placed
      const before = wireSnapshot();
      const { box } = findCard(inst.instanceId)!;
      const a = toClient({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
      pointer('pointerdown', card, 1, a);
      expect([canvasDrags.active, getCanvasPhase()]).toEqual([true, 'pending']);
      pointer('pointermove', window, 1, { x: a.x + 40, y: a.y + 25 });
      expect([svg.classList.contains('comp-dragging'), getCanvasPhase()]).toEqual([true, 'dragging']);
      expect(card.getAttribute('transform')).toMatch(/^translate\((?!0, 0\))/);
      expect(wireSnapshot()).toBe(before); // only the picture moves, the project changes with the drop

      pointer('pointerdown', svg, 2, { x: a.x + 120, y: a.y });
      expect([canvasDrags.active, getCanvasPhase()]).toEqual([false, 'pinching']);
      expect(inst.customPos).toBeNull();
      expect(svg.classList.contains('comp-dragging')).toBe(false);
      pointer('pointerup', window, 2, { x: a.x + 120, y: a.y });
      pointer('pointerup', window, 1, { x: a.x + 40, y: a.y + 25 });
      expect(wireSnapshot()).toBe(before);
      expect(getHistoryDepth().undo).toBe(0);
    });

    it('a second finger cancels a moved wire-segment drag without an undo step', () => {
      canvasSelection.set({ kind: 'module', instanceId: instOf(document.querySelector('#wiresLayer .wire-seg-hit')!).instanceId });
      renderDockedComponentsAndWires();
      const seg = document.querySelector<SVGLineElement>(`#wiresLayer [data-inst-id="${canvasSelection.moduleId()}"] .wire-seg-hit`)!;
      const before = wireSnapshot();
      const mid = {
        x: (Number(seg.getAttribute('x1')) + Number(seg.getAttribute('x2'))) / 2,
        y: (Number(seg.getAttribute('y1')) + Number(seg.getAttribute('y2'))) / 2
      };
      const a = toClient(mid);
      pointer('pointerdown', seg, 1, a);
      expect([canvasDrags.active, getCanvasPhase()]).toEqual([true, 'pending']);
      pointer('pointermove', window, 1, { x: a.x + 20, y: a.y + 20 });
      expect(getCanvasPhase()).toBe('dragging');
      const cursors = (): string[] => ['wire-seg-dragging-h', 'wire-seg-dragging-v'].filter((name) => svg.classList.contains(name));
      expect(cursors()).toHaveLength(1);

      pointer('pointerdown', svg, 2, { x: a.x + 150, y: a.y });
      expect([canvasDrags.active, getCanvasPhase()]).toEqual([false, 'pinching']);
      expect(cursors()).toEqual([]);
      pointer('pointerup', window, 2, { x: a.x + 150, y: a.y });
      pointer('pointerup', window, 1, { x: a.x + 20, y: a.y + 20 });
      expect(wireSnapshot()).toBe(before);
      expect(getHistoryDepth().undo).toBe(0);
    });

    it('re-sizes the hit areas when the pinch ends (zoom end)', () => {
      const [hit] = handles();
      const a = toClient(circleCentre(hit));
      const b = { x: a.x + 160, y: a.y };
      pointer('pointerdown', svg, 1, a);
      pointer('pointerdown', svg, 2, b);
      // Pinch in: the view zooms out, so the hit areas must grow (in SVG units) to stay 24 px on screen.
      pointer('pointermove', window, 2, { x: a.x + 40, y: a.y });
      const zoomedOutW = getViewBox().w;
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
      expect([isRewiring(), getCanvasPhase()]).toEqual([true, 'pending']);
      pointer('pointerdown', svg, 2, { x: a.x + 100, y: a.y }, 'mouse');
      expect([isRewiring(), getCanvasPhase()]).toEqual([true, 'pending']);
      pointer('pointerup', window, 1, a, 'mouse');
      expect([isRewiring(), canvasDrags.active, getCanvasPhase()]).toEqual([false, false, 'idle']);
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
      expect(getHistoryDepth().undo).toBe(1);
      expect(Object.keys(inst.wireWaypoints || {})).not.toHaveLength(0);
    });
  });

  describe('hit areas in screen pixels', () => {
    it('at Fit on a 390 px phone, rewire-handle, segment and pin hit areas are at least 24 px on screen', () => {
      vi.useFakeTimers();
      setViewBox({ x: 0, y: 0, w: 900, h: 470 });
      resetViewFit(); // Fit → applyViewBox → hit areas follow once the zoom has settled
      vi.advanceTimersByTime(HIT_REFRESH_MS);
      const s = ppu();
      expect(s).toBeLessThan(0.31);
      const boardScale = getBoardGeometry(state).scale;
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
        expect(2 * Number(pin.getAttribute('r')) * getBoardGeometry(state).scale * s).toBeGreaterThanOrEqual(MIN_HIT_PX);
      }
    });

    it('zoomed in on a phone, handles keep their 15 units, pins still reach 24 px, fixed wire ends never grow', () => {
      setViewBox({ x: 300, y: 100, w: 1320 / 4.5, h: 690 / 4.5 }); // maximum zoom
      refreshTouchHitSizes();
      const s = ppu();
      expect(s).toBeGreaterThan(1.3);
      for (const h of handles()) expect(h.getAttribute('r')).toBe('15'); // 2 × 15 × 1.33 ≈ 40 px
      const boardScale = getBoardGeometry(state).scale;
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
