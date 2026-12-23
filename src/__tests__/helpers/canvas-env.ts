// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Hardware canvas in jsdom: the real index.html body and bindings, a canvas of a given size and pointer sequences. jsdom
// has no PointerEvent, so they are MouseEvents that carry pointerId / pointerType.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setActiveBoard } from '../../boards';
import { CATALOG } from '../../catalog';
import { pushUndoState } from '../../core/persistence';
import { getActiveOnboardDefs, state } from '../../core/state';
import { initI18n } from '../../i18n';
import { projectStore } from '../../store';
import { appBus } from '../../store/bus';
import { hideTooltip, pinTooltip, showCustomTooltip } from '../../ui/inspector';
import { mountBoardSvg } from '../../ui/workbench/board-layer';
import { renderDockedComponentsAndWires } from '../../ui/workbench/component-cards';
import { bindViewportAndDragEvents } from '../../ui/workbench/events';
import { screenPxPerUnit } from '../../ui/workbench/hit-size';

export type Pt = { x: number; y: number };
export type Viewport = { innerWidth: number; canvas: { width: number; height: number } };

/** 390×844 phone, Board view: the canvas measured by `npm run audit:mobile` (390×506). */
export const PHONE: Viewport = { innerWidth: 390, canvas: { width: 390, height: 506 } };
/** 1440×900 desktop, mouse: Hardware canvas 844×707. */
export const DESKTOP: Viewport = { innerWidth: 1440, canvas: { width: 844, height: 707 } };

export interface CanvasEnv {
  readonly svg: SVGSVGElement;
  setViewport(v: Viewport): void;
  /** Screen pixels per SVG unit at the current zoom. */
  ppu(): number;
  /** SVG master coordinates → client pixels (the inverse of `clientToSvg`). */
  toClient(pt: Pt): Pt;
  pointer(type: string, target: EventTarget, id: number, pt: Pt, pointerType?: string, button?: number): void;
  /** Clean K-Comp V2 workbench without modules; `onRecompute` runs after the cards are rendered. */
  reset(onRecompute?: () => void): void;
  /** Unsubscribes what `reset` wired up. */
  release(): void;
  restoreWindow(): void;
}

/** Call once per file (`beforeAll`): the canvas listeners cannot be removed again. */
export function createCanvasEnv(): CanvasEnv {
  const originalInnerWidth = window.innerWidth;
  const boardSvg = readFileSync(resolve(process.cwd(), 'src/boards/kcomp-v2/board.svg'), 'utf-8');
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
  const offs: Array<() => void> = [];
  let canvas = PHONE.canvas;

  document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '');
  const svg = document.getElementById('masterSvg') as unknown as SVGSVGElement;
  const box = (): DOMRect => ({
    left: 0, top: 0, right: canvas.width, bottom: canvas.height, width: canvas.width, height: canvas.height,
    x: 0, y: 0, toJSON: () => ({})
  });
  svg.getBoundingClientRect = box;
  document.getElementById('canvasWrapper')!.getBoundingClientRect = box;
  bindViewportAndDragEvents();

  const setWidth = (value: number): void => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value });
  };
  const env: CanvasEnv = {
    svg,
    setViewport(v) {
      setWidth(v.innerWidth);
      canvas = v.canvas;
    },
    ppu: () => screenPxPerUnit(canvas, state.vb),
    toClient(pt) {
      const s = env.ppu();
      return {
        x: (canvas.width - state.vb.w * s) / 2 + (pt.x - state.vb.x) * s,
        y: (canvas.height - state.vb.h * s) / 2 + (pt.y - state.vb.y) * s
      };
    },
    pointer(type, target, id, pt, pointerType = 'touch', button = 0) {
      const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: pt.x, clientY: pt.y, button });
      Object.defineProperty(ev, 'pointerType', { value: pointerType });
      Object.defineProperty(ev, 'pointerId', { value: id });
      target.dispatchEvent(ev);
    },
    reset(onRecompute) {
      window.dispatchEvent(new Event('blur')); // forgets contacts, presses and drags of the test before
      env.setViewport(PHONE);
      initI18n();
      setActiveBoard('kcomp-v2');
      Object.assign(state, {
        boardId: 'kcomp-v2', carrierEnabled: false, catalog: CATALOG, active: [], placedEntries: [], breadboardRails: [],
        circuit: null, focusedId: null, wireMode: 'smart', nextInst: 1, snapToGrid: true, undoStack: [], redoStack: [],
        onboard: {}, pinch: null, panning: null, dragWire: null, dragWireSeg: null, dragComp: null, rotateComp: null,
        suppressClick: false
      });
      for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
      state.touchPointers.clear();
      state.svgCache.clear();
      for (const comp of CATALOG.components) {
        state.svgCache.set(comp.svgFile, document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
      }
      projectStore.reset(); // clears every bus listener, so the app wiring below comes after it
      offs.push(
        appBus.on('workspace:recompute', () => {
          renderDockedComponentsAndWires();
          onRecompute?.();
        }),
        appBus.on('history:push', () => pushUndoState()),
        appBus.on('tooltip:showCustom', ({ html: tip, ev }) => showCustomTooltip(tip, ev)),
        appBus.on('tooltip:pin', ({ html: tip, at }) => pinTooltip(tip, at)),
        appBus.on('tooltip:hide', () => hideTooltip())
      );
      mountBoardSvg(boardSvg);
    },
    release() {
      while (offs.length) offs.pop()!();
    },
    restoreWindow: () => setWidth(originalInnerWidth)
  };
  return env;
}
