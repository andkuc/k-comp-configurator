// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Draggable/Rotatable External Component Cards & Onboard-Mounted Wireless Slot Modules
import { GRID_SNAP, MAX_HISTORY } from '../../core/constants';
import { escapeHtml } from '../../core/html';
import { state, isLightTheme } from '../../core/state';
import { $ } from '../dom-utils';
import { usesTouchSizes } from '../layout/viewport';
import { getCompDef, getDisplayLabel, removeComponent } from '../../core/hardware';
import { boardToMaster } from '../../core/routing';
import { getBoardGeometry } from '../../boards';
import { t } from '../../i18n/index';
import type { ComponentDef } from '../../types';
import { offersSupply } from '../circuit-scope';
import type { DragHandlers } from '../input/drags';
import { pointerKind } from '../input/gestures';
import { setTouchTarget } from '../input/touch-model';
import { buildMountedEsp01Art, buildMountedHc05Art } from './mounted-module-art';
import { createSvgEl } from './shared';
import {
  clientToSvg, capturePointerSafe, releasePointerSafe,
  prepareCardFlipTexts, updateCardTextOrientations,
  computePlacedBoxes, renderRotationBadge, updateResetPositionsVisibility,
  type PlacedComponentBox
} from './layout';
import { setHoveredNet, renderWiresAndHandles } from './wire-layer';
import { appBus } from '../../store/bus';
import { renderComponentCard, type RenderedComponentCard } from './card-render';
import type { CardChromeActions } from './card-chrome';
import { bindCanvasInfo } from './info-tip';
import { bindModuleFocus, moduleTouch, rotateModule } from './module-actions';

bindModuleFocus({ get: () => state.focusedId, set: (instanceId) => { state.focusedId = instanceId; } });

export function startCompDrag(ev: PointerEvent, instId: string): DragHandlers | null {
  const entry = state.placedEntries.find((e) => e.box.inst.instanceId === instId);
  if (!entry) return null;

  ev.preventDefault();
  ev.stopPropagation();
  appBus.emit('tooltip:hide');
  setHoveredNet(null);
  const pf = $('#pinFlagsLayer'); if (pf) pf.innerHTML = '';

  state.dragComp = {
    instanceId: instId,
    pointerId: ev.pointerId,
    startSvg: clientToSvg(ev.clientX, ev.clientY),
    origX: entry.box.x,
    origY: entry.box.y,
    // #86: a pinch cancels the drag and restores this (null = auto-placed)
    origCustomPos: entry.box.inst.customPos ? { ...entry.box.inst.customPos } : null,
    w: entry.box.w,
    h: entry.box.h,
    dx: 0,
    dy: 0,
    moved: false,
    preSnap: (appBus.invoke('history:captureSnapshot') || '{}'),
    entry
  };
  return { move: onCompDragMove, drop: onCompDragEnd, cancel: cancelCompDrag };
}

function onCompDragMove(ev: PointerEvent): void {
  const dc = state.dragComp;
  if (!dc) return;

  if (!dc.moved) {
    dc.moved = true;
    capturePointerSafe(dc.pointerId);
    $('#masterSvg').classList.add('comp-dragging');
    appBus.emit('tooltip:hide');
    // Raise dragged card to top of #componentsLayer WITHOUT destroying it!
    if (dc.entry.cardG && dc.entry.cardG.parentNode) {
      dc.entry.cardG.classList.add('is-dragging');
      dc.entry.cardG.setAttribute('opacity', '1');
      dc.entry.cardG.parentNode.appendChild(dc.entry.cardG);
    }
  }

  const cur = clientToSvg(ev.clientX, ev.clientY);
  let targetX = Math.round(dc.origX + (cur.x - dc.startSvg.x));
  let targetY = Math.round(dc.origY + (cur.y - dc.startSvg.y));
  if (state.snapToGrid && !ev.altKey) {
    targetX = Math.round(targetX / GRID_SNAP) * GRID_SNAP;
    targetY = Math.round(targetY / GRID_SNAP) * GRID_SNAP;
  }
  dc.dx = targetX - dc.origX;
  dc.dy = targetY - dc.origY;

  const inst = state.active.find((i) => i.instanceId === dc.instanceId);
  if (!inst) return;
  inst.customPos = {
    x: targetX,
    y: targetY,
    w: dc.w,
    h: dc.h
  };

  // Smooth 60fps in-place SVG translation (preserving any active rotation) — zero DOM thrashing!
  const rot = inst.rotation || 0;
  const cx = dc.origX + dc.w / 2;
  const cy = dc.origY + dc.h / 2;
  if (dc.entry.cardG) {
    dc.entry.cardG.setAttribute(
      'transform',
      rot
        ? `translate(${dc.dx}, ${dc.dy}) rotate(${rot}, ${cx.toFixed(1)}, ${cy.toFixed(1)})`
        : `translate(${dc.dx}, ${dc.dy})`
    );
  }
  updateResetPositionsVisibility();
  // Re-route only wires & pin handles live with shifted coordinates
  renderWiresAndHandles(dc.instanceId, dc.dx, dc.dy, rot);
}

/** #86: a second finger (or `pointercancel`) puts the card back, without an undo step. */
function cancelCompDrag(): void {
  const dc = state.dragComp;
  if (!dc) return;
  releasePointerSafe(dc.pointerId);
  if (dc.entry.cardG) dc.entry.cardG.classList.remove('is-dragging');
  $('#masterSvg').classList.remove('comp-dragging');
  state.dragComp = null;
  if (!dc.moved) return;
  const inst = state.active.find((i) => i.instanceId === dc.instanceId);
  if (inst) inst.customPos = dc.origCustomPos ?? null;
  updateResetPositionsVisibility();
  renderDockedComponentsAndWires();
}

function onCompDragEnd() {
  const dc = state.dragComp;
  if (!dc) return;
  releasePointerSafe(dc.pointerId);
  $('#masterSvg').classList.remove('comp-dragging');
  const wasMoved = dc.moved;
  state.dragComp = null;

  if (wasMoved) {
    if (dc.preSnap) {
      state.undoStack.push(dc.preSnap);
      if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
      state.redoStack = [];
      appBus.emit('history:updateButtons');
    }
    state.suppressClick = true;
    setTimeout(() => { state.suppressClick = false; }, 80);
    appBus.emit('workspace:recompute'); // renders the canvas and schedules the draft (#127)
  }
}

/** Rotation knob: turns past the drag threshold; the mouse shows the angle from the press on. */
export function compRotateHandlers(press: PointerEvent, instId: string): DragHandlers {
  const immediate = pointerKind(press.pointerType) === 'mouse';
  let started = immediate;
  if (immediate) startCompRotate(press, instId);
  return {
    immediate,
    move(ev, inPlace) {
      if (inPlace) return; // still a click: a hand that is not quite still must not turn the module
      if (!started) startCompRotate(press, instId);
      started = true;
      onCompRotateMove(ev);
    },
    drop: onCompRotateEnd,
    cancel: cancelCompRotate
  };
}

function startCompRotate(ev: PointerEvent, instId: string): void {
  const entry = state.placedEntries.find((e) => e.box.inst.instanceId === instId);
  if (!entry) return;

  ev.preventDefault();
  ev.stopPropagation();
  appBus.emit('tooltip:hide');
  setHoveredNet(null);
  const pf = $('#pinFlagsLayer'); if (pf) pf.innerHTML = '';

  const cx = entry.box.x + entry.box.w / 2;
  const cy = entry.box.y + entry.box.h / 2;
  const pt = clientToSvg(ev.clientX, ev.clientY);
  const startAngle = (Math.atan2(pt.y - cy, pt.x - cx) * 180) / Math.PI;
  const origRot = entry.box.inst.rotation || 0;

  if (entry.cardG) entry.cardG.classList.add('is-rotating');
  $('#masterSvg').classList.add('comp-rotating');

  state.rotateComp = {
    instanceId: instId,
    pointerId: ev.pointerId,
    cx,
    cy,
    startAngle,
    origRot,
    currentRot: origRot,
    moved: false,
    preSnap: (appBus.invoke('history:captureSnapshot') || '{}'),
    entry
  };
  renderRotationBadge(cx, cy, origRot);
}

function onCompRotateMove(ev: PointerEvent): void {
  const rc = state.rotateComp;
  if (!rc) return;

  const pt = clientToSvg(ev.clientX, ev.clientY);
  const curAngle = (Math.atan2(pt.y - rc.cy, pt.x - rc.cx) * 180) / Math.PI;
  let deg = rc.origRot + (curAngle - rc.startAngle);
  deg = ((deg % 360) + 360) % 360;

  if (ev.shiftKey) {
    deg = Math.round(deg / 15) * 15;
  } else {
    deg = Math.round(deg);
    // Subtle magnetic snap to cardinal angles (0, 90, 180, 270) within ±2°
    for (const snap of [0, 90, 180, 270, 360]) {
      if (Math.abs(deg - snap) <= 2) { deg = snap; break; }
    }
  }
  if (deg >= 360) deg = 0;

  if (deg !== rc.origRot && !rc.moved) {
    rc.moved = true;
    // Not on the press: with the pointer captured or the card raised, the knob gets no click and no double click (#126)
    capturePointerSafe(rc.pointerId);
    if (rc.entry.cardG && rc.entry.cardG.parentNode) {
      rc.entry.cardG.setAttribute('opacity', '1');
      rc.entry.cardG.parentNode.appendChild(rc.entry.cardG);
    }
  }
  rc.currentRot = deg;

  const inst = state.active.find((i) => i.instanceId === rc.instanceId);
  if (!inst) return;
  inst.rotation = deg;

  if (rc.entry.cardG) {
    rc.entry.cardG.setAttribute('transform', `rotate(${deg}, ${rc.cx.toFixed(1)}, ${rc.cy.toFixed(1)})`);
    updateCardTextOrientations(rc.entry.cardG, deg);
  }
  renderRotationBadge(rc.cx, rc.cy, deg);
  updateResetPositionsVisibility();
  renderWiresAndHandles(rc.instanceId, 0, 0, deg);
}

function cancelCompRotate(): void {
  const rc = state.rotateComp;
  if (!rc) return;
  releasePointerSafe(rc.pointerId);
  if (rc.entry.cardG) rc.entry.cardG.classList.remove('is-rotating');
  $('#masterSvg').classList.remove('comp-rotating');
  $('#dragOverlayLayer').innerHTML = '';
  state.rotateComp = null;
  if (!rc.moved) return;
  const inst = state.active.find((i) => i.instanceId === rc.instanceId);
  if (inst) inst.rotation = rc.origRot;
  updateResetPositionsVisibility();
  renderDockedComponentsAndWires();
}

function onCompRotateEnd() {
  const rc = state.rotateComp;
  if (!rc) return;
  releasePointerSafe(rc.pointerId);
  $('#masterSvg').classList.remove('comp-rotating');
  $('#dragOverlayLayer').innerHTML = '';
  if (rc.entry.cardG) rc.entry.cardG.classList.remove('is-rotating');
  const wasMoved = rc.moved;
  state.rotateComp = null;

  if (wasMoved) {
    const rotInst = state.active.find((i) => i.instanceId === rc.instanceId);
    if (rotInst) delete rotInst.wireWaypoints;
    if (rc.preSnap) {
      state.undoStack.push(rc.preSnap);
      if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
      state.redoStack = [];
      appBus.emit('history:updateButtons');
    }
    state.suppressClick = true;
    setTimeout(() => { state.suppressClick = false; }, 80);
    appBus.emit('workspace:recompute');
  }
}

export function quickRotateComponent(instId: string, deltaDeg = 90): void {
  const inst = state.active.find((i) => i.instanceId === instId);
  if (!inst || getCompDef(inst.compId)?.onboardWirelessSlot) return;
  rotateModule(inst, deltaDeg);
}

/** [i] and [✕] on a mounted module; a finger reaches them only while the module is selected. */
function bindMountedButton(btnG: SVGElement, instId: string, run: () => void): void {
  btnG.addEventListener('click', (e: Event) => { e.stopPropagation(); run(); });
  setTouchTarget(btnG, {
    key: 'mounted-btn',
    direct() {
      if (state.focusedId !== instId) return false;
      run();
      return true;
    }
  });
}

function renderMountedWirelessModules(compLayer: Element): void {
  const mounted = state.active.filter((i) => getCompDef(i.compId)?.onboardWirelessSlot);
  if (!mounted.length) return;
  const isConflict = mounted.length > 1;
  const light = isLightTheme();

  mounted.forEach((inst, idx) => {
    const def = getCompDef(inst.compId);
    if (!def) return;
    const isHc05 = inst.compId === 'hc05';
    const rx = isHc05 ? 197 : 226; // pads (rx + 6, rx + 14) sit on the slot's contacts
    const ry = (isHc05 ? 198 : 204) + (isConflict && idx > 0 ? 7 : 0);
    const rw = isHc05 ? 99 : 73;
    const rh = isHc05 ? 64 : 52;

    const tl = boardToMaster(rx, ry);
    const br = boardToMaster(rx + rw, ry + rh);
    const box = { inst, side: 'board', x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y };
    const isFocused = !state.focusedId || state.focusedId === inst.instanceId;
    const cardOpacity = state.focusedId && !isFocused ? 0.45 : 1;

    const cardG = createSvgEl('g', {
      class: `comp-card-svg onboard-mounted-module${state.focusedId === inst.instanceId ? ' is-focused' : ''}`,
      'data-inst-id': inst.instanceId,
      opacity: cardOpacity
    });

    const pcbG = createSvgEl('g', {
      transform: `translate(${getBoardGeometry().tx}, ${getBoardGeometry().ty}) scale(${getBoardGeometry().scale})`
    });
    if (isHc05) buildMountedHc05Art(pcbG, rx, ry, rw, rh, state.focusedId === inst.instanceId, isConflict);
    else buildMountedEsp01Art(pcbG, rx, ry, rw, rh, state.focusedId === inst.instanceId, isConflict);
    cardG.appendChild(pcbG);

    // Compact quick-action buttons [i] & [✕] at top-right (stripped cleanly on SVG export!)
    const btnY = box.y - 16;
    const infoBtnG = createSvgEl('g', { class: 'comp-quick-btn mounted-quick-btn' });
    infoBtnG.appendChild(createSvgEl('rect', {
      x: (box.x + box.w - 34).toFixed(1), y: btnY.toFixed(1), width: 15, height: 14, rx: 4,
      fill: light ? '#e0f2fe' : '#0f172a', stroke: '#38bdf8', 'stroke-width': 1.1
    }));
    infoBtnG.appendChild(createSvgEl('text', {
      x: (box.x + box.w - 26.5).toFixed(1), y: (btnY + 10.2).toFixed(1),
      fill: light ? '#0369a1' : '#7dd3fc', 'font-family': 'Georgia, serif', 'font-style': 'italic',
      'font-size': 9.5, 'font-weight': 700, 'text-anchor': 'middle'
    }, 'i'));
    bindMountedButton(infoBtnG, inst.instanceId, () => appBus.emit('modal:openComponentInfo', { compId: def.id }));
    cardG.appendChild(infoBtnG);

    const rmBtnG = createSvgEl('g', { class: 'comp-quick-btn mounted-quick-btn' });
    rmBtnG.appendChild(createSvgEl('rect', {
      x: (box.x + box.w - 16).toFixed(1), y: btnY.toFixed(1), width: 15, height: 14, rx: 4,
      fill: light ? '#fee2e2' : '#450a0a', stroke: '#ef4444', 'stroke-width': 1.1
    }));
    rmBtnG.appendChild(createSvgEl('text', {
      x: (box.x + box.w - 8.5).toFixed(1), y: (btnY + 10.2).toFixed(1),
      fill: light ? '#b91c1c' : '#fca5a5', 'font-family': 'sans-serif',
      'font-size': 9.5, 'font-weight': 800, 'text-anchor': 'middle'
    }, '✕'));
    bindMountedButton(rmBtnG, inst.instanceId, () => removeComponent(inst.instanceId));
    cardG.appendChild(rmBtnG);

    cardG.addEventListener('click', (e: any) => {
      e.stopPropagation();
      if (state.suppressClick || e.target.closest('.comp-quick-btn')) return;
      state.focusedId = state.focusedId === inst.instanceId ? null : inst.instanceId;
      appBus.emit('workspace:recompute');
    });
    bindCanvasInfo(cardG, (touch) => ({
      html: `<strong>${escapeHtml(getDisplayLabel(def))}</strong> (${escapeHtml(def.voltage)})<br><span class="tip-accent">${escapeHtml(t('tip.mountedSlot'))}</span>`
        + (touch ? `<br><span class="tip-muted">${escapeHtml(t('touch.actionsHint'))}</span>` : '')
    }), { key: `card:${inst.instanceId}`, solid: true, ...moduleTouch(inst, def) });

    compLayer.appendChild(cardG);
    state.placedEntries.push({ box, def, cardG, drawX: box.x, drawY: box.y, scale: 1, isBoardMounted: true });
  });
}

export function getCardChromeActions(): CardChromeActions {
  return {
    mobile: usesTouchSizes(),
    offersSupply: offersSupply(state.circuit),
    isClickSuppressed: () => state.suppressClick,
    toggleFocus: (instanceId) => {
      state.focusedId = state.focusedId === instanceId ? null : instanceId;
      appBus.emit('workspace:recompute');
    },
    quickRotate: (instanceId, deltaDeg) => quickRotateComponent(instanceId, deltaDeg),
    dragCard: startCompDrag,
    rotateByHandle: compRotateHandlers
  };
}

/** Static card look for the placement ghost (#70): cached module art, no buttons, handles or listeners. */
export function renderGhostCard(box: PlacedComponentBox, def: ComponentDef): RenderedComponentCard {
  return renderComponentCard(box, def, {
    light: isLightTheme(),
    svgEl: state.svgCache.get(def.svgFile),
    opacity: 1,
    focused: false,
    idPrefix: 'ghost_'
  });
}

export function renderDockedComponentsAndWires() {
  const compLayer = $('#componentsLayer');
  compLayer.innerHTML = '';
  state.placedEntries = [];

  const placed = computePlacedBoxes();
  const light = isLightTheme();
  const chrome = getCardChromeActions();

  for (const box of placed) {
    const def = getCompDef(box.inst.compId);
    if (!def) continue;
    const isFocused = !state.focusedId || state.focusedId === box.inst.instanceId;
    const { cardG, drawX, drawY, scale } = renderComponentCard(box, def, {
      light,
      svgEl: state.svgCache.get(def.svgFile),
      opacity: state.focusedId && !isFocused ? 0.42 : 1,
      focused: state.focusedId === box.inst.instanceId,
      idPrefix: box.inst.instanceId + '_',
      chrome
    });
    compLayer.appendChild(cardG);
    prepareCardFlipTexts(cardG, box);
    updateCardTextOrientations(cardG, box.inst.rotation || 0);
    state.placedEntries.push({ box, def, cardG, drawX, drawY, scale });
  }

  renderMountedWirelessModules(compLayer);
  renderWiresAndHandles(null, 0, 0);
}
