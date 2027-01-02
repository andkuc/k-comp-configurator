// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Moving and turning a module card. A running drag only changes the picture; the project gets the result with the drop (#54).
import { GRID_SNAP } from '../../core/constants';
import { state } from '../../store/state';
import { appBus } from '../../store/bus';
import { editModule } from '../../store/project';
import { must } from '../dom-utils';
import type { DragHandlers } from '../input/drags';
import { pointerKind } from '../input/gestures';
import { findCard } from './canvas-drawing';
import { renderRotationBadge, updateCardTextOrientations } from './layout';
import { capturePointerSafe, clientToSvg, getCanvasSvg, releasePointerSafe } from './shared';
import { renderWiresAndHandles, setHoveredNet } from './wire-layer';

function startPress(press: PointerEvent): void {
  press.preventDefault();
  press.stopPropagation();
  appBus.emit('tooltip:hide');
  setHoveredNet(null);
}

/** Lifts the card above the others without drawing it anew; returns how to put it back where and as it was. */
function raise(card: SVGElement): () => void {
  const next = card.nextSibling;
  const looks = ['transform', 'opacity'].map((name) => ({ name, before: card.getAttribute(name) }));
  card.setAttribute('opacity', '1');
  card.parentNode?.appendChild(card);
  return () => {
    for (const { name, before } of looks) {
      if (before === null) card.removeAttribute(name);
      else card.setAttribute(name, before);
    }
    card.parentNode?.insertBefore(card, next);
    renderWiresAndHandles();
  };
}

/** Moves the card; its wires follow. */
export function startCompDrag(press: PointerEvent, instanceId: string): DragHandlers | null {
  const entry = findCard(instanceId);
  if (!entry) return null;
  startPress(press);

  const { box, cardG } = entry;
  const from = clientToSvg(press.clientX, press.clientY);
  const rotation = box.inst.rotation || 0;
  const turn = rotation ? ` rotate(${rotation}, ${(box.x + box.w / 2).toFixed(1)}, ${(box.y + box.h / 2).toFixed(1)})` : '';
  /** Set as soon as the card moves. */
  let putBack: (() => void) | null = null;
  let dx = 0;
  let dy = 0;

  const begin = (): void => {
    capturePointerSafe(press.pointerId);
    getCanvasSvg().classList.add('comp-dragging');
    appBus.emit('tooltip:hide');
    cardG.classList.add('is-dragging');
    putBack = raise(cardG);
  };
  const end = (): void => {
    releasePointerSafe(press.pointerId);
    cardG.classList.remove('is-dragging');
    getCanvasSvg().classList.remove('comp-dragging');
  };

  return {
    move(ev) {
      if (!putBack) begin();
      const to = clientToSvg(ev.clientX, ev.clientY);
      const onGrid = state.snapToGrid && !ev.altKey;
      // Without the grid the way counts in whole units: a card placed automatically may lie between them, back there it is 0
      const wayTo = (orig: number, way: number): number => (onGrid ? Math.round((orig + way) / GRID_SNAP) * GRID_SNAP - orig : Math.round(way));
      dx = wayTo(box.x, to.x - from.x);
      dy = wayTo(box.y, to.y - from.y);
      // Moves the picture that is there; only wires and their handles are drawn again
      cardG.setAttribute('transform', `translate(${dx}, ${dy})${turn}`);
      renderWiresAndHandles(instanceId, dx, dy, rotation);
    },
    drop() {
      end();
      editModule(instanceId, (inst) => {
        // Back where it was: a card that is placed automatically stays that way
        if (dx || dy) inst.customPos = { x: Math.round(box.x + dx), y: Math.round(box.y + dy), w: box.w, h: box.h };
      }, { redraw: 'always' });
    },
    /** A second finger or `pointercancel` puts the card back (#86). */
    cancel() {
      end();
      putBack?.();
    }
  };
}

/** Whole degrees, or steps of 15° with *Shift*. Near a quarter turn it is the quarter turn. */
function snapAngle(deg: number, inSteps: boolean): number {
  const step = inSteps ? 15 : 1;
  const angle = Math.round((((deg % 360) + 360) % 360) / step) * step;
  const quarter = Math.round(angle / 90) * 90;
  return (Math.abs(angle - quarter) <= 2 ? quarter : angle) % 360;
}

/** Rotation knob: turns past the drag threshold; the mouse shows the angle from the press on. */
export function compRotateHandlers(press: PointerEvent, instanceId: string): DragHandlers | null {
  const entry = findCard(instanceId);
  if (!entry) return null;

  const { box, cardG } = entry;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const angleAt = (ev: PointerEvent): number => {
    const { x, y } = clientToSvg(ev.clientX, ev.clientY);
    return (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
  };
  const startAngle = angleAt(press);
  const startRotation = box.inst.rotation || 0;
  const immediate = pointerKind(press.pointerType) === 'mouse';
  let shown = false;
  /** Set as soon as the card turns. */
  let putBack: (() => void) | null = null;
  let rotation = startRotation;

  const show = (): void => {
    shown = true;
    startPress(press);
    cardG.classList.add('is-rotating');
    getCanvasSvg().classList.add('comp-rotating');
    renderRotationBadge(cx, cy, startRotation);
  };
  const end = (): void => {
    releasePointerSafe(press.pointerId);
    cardG.classList.remove('is-rotating');
    getCanvasSvg().classList.remove('comp-rotating');
    must<SVGGElement>('#dragOverlayLayer').innerHTML = '';
  };

  if (immediate) show();
  return {
    immediate,
    move(ev, inPlace) {
      if (inPlace) return; // still a click: a hand that is not quite still must not turn the module
      if (!shown) show();
      rotation = snapAngle(startRotation + angleAt(ev) - startAngle, ev.shiftKey);
      if (rotation !== startRotation && !putBack) {
        // Not on the press: with the pointer captured or the card raised, the knob gets no click and no double click (#126)
        capturePointerSafe(press.pointerId);
        putBack = raise(cardG);
      }
      cardG.setAttribute('transform', `rotate(${rotation}, ${cx.toFixed(1)}, ${cy.toFixed(1)})`);
      updateCardTextOrientations(cardG, rotation);
      renderRotationBadge(cx, cy, rotation);
      renderWiresAndHandles(instanceId, 0, 0, rotation);
    },
    drop() {
      end();
      if (!putBack) return;
      editModule(instanceId, (inst) => {
        if (rotation === startRotation) return;
        inst.rotation = rotation;
        delete inst.wireWaypoints; // drawn for the old angle
      }, { redraw: 'always' });
    },
    cancel() {
      if (!shown) return;
      end();
      if (!putBack) return;
      updateCardTextOrientations(cardG, startRotation);
      putBack();
    }
  };
}
