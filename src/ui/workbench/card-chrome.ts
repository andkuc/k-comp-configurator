// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Component Card Chrome (#70): focus/reset/rotate listeners, [i] [↻] [✕] header buttons,
// optional-pin pads and the rotation handle (all stripped on SVG export, never on the placement ghost).
import { SVG_NS } from '../../core/constants';
import { escapeHtml } from '../../core/html';
import { activateOptionalPin, getDisplayLabel, removeComponent } from '../../core/hardware';
import { rotatePoint } from '../../core/routing';
import { t } from '../../i18n/index';
import { appBus } from '../../store/bus';
import { settingsStore } from '../../store/settings';
import type { ComponentDef } from '../../types';
import { showToast } from '../dom-utils';
import type { DragHandlers } from '../input/drags';
import { setTouchTarget, type TouchInfo } from '../input/touch-model';
import { updateResetPositionsVisibility, type PlacedComponentBox } from './layout';
import { canvasDrags } from './canvas-drag';
import { bindCanvasInfo, bindHoverTip } from './info-tip';
import { moduleTouch } from './module-actions';
import { wireDragHandlers } from './wire-layer';

/** A rendered card (card-render.ts) with the anchors the chrome attaches to. */
export interface RenderedComponentCard {
  cardG: SVGGElement;
  frame: SVGRectElement;
  hdrContent: SVGGElement;
  drawX: number;
  drawY: number;
  scale: number;
}

export interface CardChromeActions {
  /** Hit areas sized for a finger. */
  mobile: boolean;
  /** True right after a drag or pan ended, so the trailing click is ignored. */
  isClickSuppressed(): boolean;
  toggleFocus(instanceId: string): void;
  quickRotate(instanceId: string, deltaDeg: number): void;
  /** Starts moving the card (touch: only while it is selected). */
  dragCard(press: PointerEvent, instanceId: string): DragHandlers | null;
  rotateByHandle(press: PointerEvent, instanceId: string): DragHandlers | null;
  /** Re-renders all cards and wires (after a position or rotation reset). */
  rerender(): void;
}

const CARD_CONTROL_SELECTORS = ['.comp-rotate-handle', '.comp-quick-btn', '.opt-pin-pad'];

function hitsControl(e: Event, selectors: string[] = CARD_CONTROL_SELECTORS): boolean {
  const target = e.target instanceof Element ? e.target : null;
  return Boolean(target && selectors.some((sel) => target.closest(sel)));
}

const cardKey = (box: PlacedComponentBox): string => `card:${box.inst.instanceId}`;

function cardTouchInfo(def: ComponentDef): TouchInfo {
  return {
    html: `<strong>${escapeHtml(getDisplayLabel(def))}</strong> (${escapeHtml(def.voltage)})<br><span class="tip-accent">${escapeHtml(t('touch.cardHint'))}</span>`
  };
}

function bindCardListeners(cardG: SVGGElement, box: PlacedComponentBox, def: ComponentDef, actions: CardChromeActions): void {
  setTouchTarget(cardG, {
    key: cardKey(box),
    solid: true,
    ...moduleTouch(box.inst, def),
    info: () => cardTouchInfo(def),
    drag: (press) => actions.dragCard(press, box.inst.instanceId)
  });
  cardG.addEventListener('click', (e: MouseEvent) => {
    e.stopPropagation();
    if (actions.isClickSuppressed() || hitsControl(e)) return;
    actions.toggleFocus(box.inst.instanceId);
  });
  cardG.addEventListener('dblclick', (e: MouseEvent) => {
    e.stopPropagation();
    if (hitsControl(e)) return;
    if (box.inst.customPos || (box.inst.rotation && box.inst.rotation % 360 !== 0)) {
      box.inst.customPos = null;
      box.inst.rotation = 0;
      updateResetPositionsVisibility();
      showToast(t('toast.resetCardPos', { name: def.name }));
      actions.rerender();
    }
  });
  cardG.addEventListener('contextmenu', (e: MouseEvent) => {
    if (hitsControl(e, ['.comp-quick-btn', '.opt-pin-pad'])) return;
    e.preventDefault();
    e.stopPropagation();
    appBus.emit('tooltip:hide');
    actions.quickRotate(box.inst.instanceId, 90);
  });
}

interface ActionButtonSpec {
  cls: string;
  x: number;
  label: string;
  fontFamily: string;
  fontStyle: string;
  fontSize: string;
  stroke: string;
  fill: string;
  textFill: string;
  /** `null`: tapped. */
  onClick: (e: MouseEvent | null) => void;
  tipHtml: string;
}

function makeCardActionBtn(spec: ActionButtonSpec, qy: number, isSelected: () => boolean): SVGGElement {
  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('class', `comp-quick-btn ${spec.cls}`);
  const r = document.createElementNS(SVG_NS, 'rect');
  r.setAttribute('x', spec.x.toFixed(1));
  r.setAttribute('y', qy.toFixed(1));
  r.setAttribute('width', '16');
  r.setAttribute('height', '16');
  r.setAttribute('rx', '4');
  r.setAttribute('fill', spec.fill);
  r.setAttribute('stroke', spec.stroke);
  r.setAttribute('stroke-width', '1');
  g.appendChild(r);

  const txt = document.createElementNS(SVG_NS, 'text');
  txt.setAttribute('x', (spec.x + 8).toFixed(1));
  txt.setAttribute('y', (qy + 11.7).toFixed(1));
  txt.setAttribute('fill', spec.textFill);
  txt.setAttribute('font-family', spec.fontFamily);
  if (spec.fontStyle) txt.setAttribute('font-style', spec.fontStyle);
  txt.setAttribute('font-size', spec.fontSize);
  txt.setAttribute('font-weight', '700');
  txt.setAttribute('text-anchor', 'middle');
  txt.textContent = spec.label;
  g.appendChild(txt);

  g.addEventListener('click', (e: MouseEvent) => {
    e.stopPropagation();
    spec.onClick(e);
  });
  bindHoverTip(g, () => ({ html: spec.tipHtml }), false);
  // A few px wide on a phone: only on the selected card, elsewhere the tap means the card
  setTouchTarget(g, {
    key: spec.cls,
    direct() {
      if (!isSelected()) return false;
      spec.onClick(null);
      return true;
    }
  });
  return g;
}

/** Card listeners plus the [i] Info, [↻] +90° and [✕] Remove header buttons. */
export function attachCardHeaderChrome(
  card: RenderedComponentCard,
  box: PlacedComponentBox,
  def: ComponentDef,
  light: boolean,
  actions: CardChromeActions
): void {
  bindCardListeners(card.cardG, box, def, actions);
  const qy = box.y + 3.5;
  const borderCol = light ? '#cbd5e1' : '#384a63';
  const btnFill = light ? '#ffffff' : '#0f172a';
  const specs: ActionButtonSpec[] = [
    {
      cls: 'comp-quick-info', x: box.x + box.w - 58, label: 'i',
      fontFamily: "Georgia, 'Times New Roman', serif", fontStyle: 'italic', fontSize: '11',
      stroke: borderCol, fill: btnFill, textFill: light ? '#0369a1' : '#38bdf8',
      onClick: () => appBus.emit('modal:openComponentInfo', { compId: def.id }),
      tipHtml: t('card.infoTip', { name: escapeHtml(getDisplayLabel(def)) })
    },
    {
      cls: 'comp-quick-rotate', x: box.x + box.w - 39, label: '↻',
      fontFamily: 'system-ui, sans-serif', fontStyle: '', fontSize: '11',
      stroke: borderCol, fill: btnFill, textFill: light ? '#0f172a' : '#e0f2fe',
      onClick: (e) => actions.quickRotate(box.inst.instanceId, e?.shiftKey ? -90 : 90),
      tipHtml: t('card.rotTip')
    },
    {
      cls: 'comp-quick-remove', x: box.x + box.w - 20, label: '✕',
      fontFamily: 'system-ui, sans-serif', fontStyle: '', fontSize: '9.5',
      stroke: light ? '#fca5a5' : '#7f1d1d', fill: light ? '#fef2f2' : '#1f0d12', textFill: light ? '#b91c1c' : '#fca5a5',
      onClick: () => removeComponent(box.inst.instanceId),
      tipHtml: t('card.delTip', { name: escapeHtml(getDisplayLabel(def)) })
    }
  ];
  const { isSelected } = moduleTouch(box.inst, def);
  for (const spec of specs) card.hdrContent.appendChild(makeCardActionBtn(spec, qy, isSelected));
}

function renderOptionalPinPad(
  card: RenderedComponentCard,
  box: PlacedComponentBox,
  def: ComponentDef,
  op: ComponentDef['pins'][number],
  light: boolean,
  actions: CardChromeActions
): void {
  const anc = def.pinAnchors?.[op.id];
  if (!anc) return;
  const [ax, ay] = Array.isArray(anc) ? anc : [anc.x, anc.y];
  const px = card.drawX + ax * card.scale;
  const py = card.drawY + ay * card.scale;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const rot = box.inst.rotation || 0;

  const opG = document.createElementNS(SVG_NS, 'g');
  opG.setAttribute('class', 'opt-pin-pad');
  opG.setAttribute('data-inst-id', box.inst.instanceId);
  opG.setAttribute('data-opt-pin', op.id);

  const hitC = document.createElementNS(SVG_NS, 'circle');
  hitC.setAttribute('cx', px.toFixed(1));
  hitC.setAttribute('cy', py.toFixed(1));
  hitC.setAttribute('r', actions.mobile ? '13' : '8.5');
  hitC.setAttribute('fill', 'transparent');
  opG.appendChild(hitC);

  const ring = document.createElementNS(SVG_NS, 'circle');
  ring.setAttribute('class', 'opt-pin-ring');
  ring.setAttribute('cx', px.toFixed(1));
  ring.setAttribute('cy', py.toFixed(1));
  ring.setAttribute('r', '5.4');
  ring.setAttribute('fill', light ? 'rgba(56, 189, 248, 0.14)' : 'rgba(56, 189, 248, 0.18)');
  ring.setAttribute('stroke', op.color || '#38bdf8');
  ring.setAttribute('stroke-width', '1.3');
  ring.setAttribute('stroke-dasharray', '2.4,1.8');
  opG.appendChild(ring);

  const plusTxt = document.createElementNS(SVG_NS, 'text');
  plusTxt.setAttribute('x', px.toFixed(1));
  plusTxt.setAttribute('y', (py + 2.8).toFixed(1));
  plusTxt.setAttribute('fill', light ? '#0369a1' : '#e0f2fe');
  plusTxt.setAttribute('font-family', 'Consolas, monospace');
  plusTxt.setAttribute('font-size', '8.2');
  plusTxt.setAttribute('font-weight', '800');
  plusTxt.setAttribute('text-anchor', 'middle');
  plusTxt.setAttribute('pointer-events', 'none');
  plusTxt.textContent = '+';
  opG.appendChild(plusTxt);

  const activate = (): void => { activateOptionalPin(box.inst.instanceId, op.id); };
  const pullWire = (ev: PointerEvent): DragHandlers => {
    const startMaster = rotatePoint(px, py, cx, cy, rot);
    return wireDragHandlers(ev, {
      instanceId: box.inst.instanceId,
      compPinId: op.id,
      startPt: startMaster,
      exitX: startMaster.x + (px >= cx ? 24 : -24),
      vertical: false
    }, false);
  };
  bindCanvasInfo(opG, (touch) => {
    const noteStr = op.note ? `<br><span class="tip-muted">${escapeHtml(op.note)}</span>` : '';
    const hint = t(touch ? 'touch.padHint' : 'tip.optPinClickOrDrag');
    return {
      html: `<strong>${escapeHtml(getDisplayLabel(def))} • ${escapeHtml(op.id)}</strong> <span class="badge">${escapeHtml(t('pin.optionalTag'))}</span>${noteStr}<br><span class="tip-accent">${escapeHtml(hint)}</span>`
    };
  }, { key: `pad:${box.inst.instanceId}:${op.id}`, pin: true, ...moduleTouch(box.inst, def), activate, drag: pullWire });

  opG.addEventListener('pointerdown', (ev: PointerEvent) => {
    ev.stopPropagation();
    ev.preventDefault();
    canvasDrags.begin(ev, () => ({ ...pullWire(ev), release: activate }));
  });

  card.cardG.appendChild(opG);
}

function renderRotationHandle(
  card: RenderedComponentCard,
  box: PlacedComponentBox,
  def: ComponentDef,
  light: boolean,
  actions: CardChromeActions
): void {
  const cx = box.x + box.w / 2;
  const rotG = document.createElementNS(SVG_NS, 'g');
  rotG.setAttribute('class', 'comp-rotate-handle');
  rotG.setAttribute('data-inst-id', box.inst.instanceId);

  const rotStem = document.createElementNS(SVG_NS, 'line');
  rotStem.setAttribute('x1', cx.toFixed(1));
  rotStem.setAttribute('y1', box.y.toFixed(1));
  rotStem.setAttribute('x2', cx.toFixed(1));
  rotStem.setAttribute('y2', (box.y - 12).toFixed(1));
  rotStem.setAttribute('stroke', '#38bdf8');
  rotStem.setAttribute('stroke-width', '1.4');
  rotStem.setAttribute('stroke-dasharray', '2,2');
  rotG.appendChild(rotStem);

  const rotHit = document.createElementNS(SVG_NS, 'circle');
  rotHit.setAttribute('cx', cx.toFixed(1));
  rotHit.setAttribute('cy', (box.y - 18).toFixed(1));
  rotHit.setAttribute('r', actions.mobile ? '18' : '12');
  rotHit.setAttribute('fill', 'transparent');
  rotG.appendChild(rotHit);

  const rotKnob = document.createElementNS(SVG_NS, 'circle');
  rotKnob.setAttribute('class', 'rot-knob');
  rotKnob.setAttribute('cx', cx.toFixed(1));
  rotKnob.setAttribute('cy', (box.y - 18).toFixed(1));
  rotKnob.setAttribute('r', '7.5');
  rotKnob.setAttribute('fill', light ? '#ffffff' : '#1e293b');
  rotKnob.setAttribute('stroke', light ? '#0284c7' : '#38bdf8');
  rotKnob.setAttribute('stroke-width', '1.5');
  rotG.appendChild(rotKnob);

  const rotArc = document.createElementNS(SVG_NS, 'path');
  rotArc.setAttribute('d', `M ${(cx - 3.3).toFixed(1)} ${(box.y - 18.6).toFixed(1)} A 3.4 3.4 0 1 1 ${(cx + 2.5).toFixed(1)} ${(box.y - 15.6).toFixed(1)}`);
  rotArc.setAttribute('fill', 'none');
  rotArc.setAttribute('stroke', light ? '#0369a1' : '#e0f2fe');
  rotArc.setAttribute('stroke-width', '1.3');
  rotArc.setAttribute('stroke-linecap', 'round');
  rotArc.setAttribute('pointer-events', 'none');
  rotG.appendChild(rotArc);

  const rotArrow = document.createElementNS(SVG_NS, 'polygon');
  rotArrow.setAttribute('points', `${(cx - 5.1).toFixed(1)},${(box.y - 18.0).toFixed(1)} ${(cx - 1.5).toFixed(1)},${(box.y - 18.0).toFixed(1)} ${(cx - 3.3).toFixed(1)},${(box.y - 21.0).toFixed(1)}`);
  rotArrow.setAttribute('fill', light ? '#0369a1' : '#e0f2fe');
  rotArrow.setAttribute('pointer-events', 'none');
  rotG.appendChild(rotArrow);

  bindHoverTip(rotG, () => ({ html: t('card.rotHandleTip', { name: escapeHtml(def.name), deg: box.inst.rotation || 0 }) }));
  setTouchTarget(rotG, {
    key: cardKey(box),
    ...moduleTouch(box.inst, def),
    info: () => cardTouchInfo(def),
    drag: (press) => actions.rotateByHandle(press, box.inst.instanceId)
  });
  rotG.addEventListener('dblclick', (e: MouseEvent) => {
    e.stopPropagation();
    if (box.inst.rotation && box.inst.rotation % 360 !== 0) {
      box.inst.rotation = 0;
      updateResetPositionsVisibility();
      showToast(t('toast.resetCardRot', { name: def.name }));
      actions.rerender();
    }
  });
  card.cardG.appendChild(rotG);
}

/** Pull-to-activate pads for inactive optional pins plus the mouse rotation handle. */
export function attachCardPinChrome(
  card: RenderedComponentCard,
  box: PlacedComponentBox,
  def: ComponentDef,
  light: boolean,
  actions: CardChromeActions
): void {
  const inactiveOptPins = settingsStore.getFeature('optionalPins')
    ? def.pins.filter((p) => p.tier === 'optional' && !box.inst.pinMap[p.id])
    : [];
  for (const op of inactiveOptPins) renderOptionalPinPad(card, box, def, op, light, actions);
  renderRotationHandle(card, box, def, light, actions);
}
