// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Draggable/Rotatable External Component Cards & Onboard-Mounted Wireless Slot Modules
import { GRID_SNAP, MAX_HISTORY } from '../../core/constants';
import { state, escapeHtml, isLightTheme } from '../../core/state';
import { $ } from '../dom-utils';
import { isCompactViewport } from '../layout/viewport';
import { getCompDef, getDisplayLabel, removeComponent } from '../../core/hardware';
import { boardToMaster } from '../../core/routing';
import { getBoardGeometry } from '../../boards';
import { t } from '../../i18n/index';
import type { ComponentDef } from '../../types';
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

export function startCompDrag(ev: PointerEvent, instId: string): void {
  const entry = state.placedEntries.find((e) => e.box.inst.instanceId === instId);
  if (!entry) return;

  ev.preventDefault();
  ev.stopPropagation();
  appBus.emit('tooltip:hide');
  setHoveredNet(null);
  const pf = $('#pinFlagsLayer'); if (pf) pf.innerHTML = '';

  state.dragComp = {
    instanceId: instId,
    pointerId: ev.pointerId,
    startClientX: ev.clientX,
    startClientY: ev.clientY,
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
}

export function onCompDragMove(ev: PointerEvent): void {
  const dc = state.dragComp;
  if (!dc) return;

  if (!dc.moved) {
    if (Math.hypot(ev.clientX - dc.startClientX, ev.clientY - dc.startClientY) <= 3) return;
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

export function onCompDragEnd() {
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
    renderDockedComponentsAndWires();
  }
}

export function startCompRotate(ev: PointerEvent, instId: string): void {
  const entry = state.placedEntries.find((e) => e.box.inst.instanceId === instId);
  if (!entry) return;

  ev.preventDefault();
  ev.stopPropagation();
  appBus.emit('tooltip:hide');
  setHoveredNet(null);
  const pf = $('#pinFlagsLayer'); if (pf) pf.innerHTML = '';
  capturePointerSafe(ev.pointerId);

  const cx = entry.box.x + entry.box.w / 2;
  const cy = entry.box.y + entry.box.h / 2;
  const pt = clientToSvg(ev.clientX, ev.clientY);
  const startAngle = (Math.atan2(pt.y - cy, pt.x - cx) * 180) / Math.PI;
  const origRot = entry.box.inst.rotation || 0;

  if (entry.cardG && entry.cardG.parentNode) {
    entry.cardG.classList.add('is-rotating');
    entry.cardG.setAttribute('opacity', '1');
    entry.cardG.parentNode.appendChild(entry.cardG);
  }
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

export function onCompRotateMove(ev: PointerEvent): void {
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

  if (deg !== rc.origRot) rc.moved = true;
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

export function onCompRotateEnd() {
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
    renderDockedComponentsAndWires();
  }
}

export function quickRotateComponent(instId: string, deltaDeg = 90): void {
  const inst = state.active.find((i) => i.instanceId === instId);
  if (!inst || getCompDef(inst.compId)?.onboardWirelessSlot) return;
  appBus.emit('history:push');
  const next = ((Math.round(((inst.rotation || 0) + deltaDeg) / 90) * 90) % 360 + 360) % 360;
  inst.rotation = next; delete inst.wireWaypoints; state.focusedId = instId;
  updateResetPositionsVisibility();
  renderDockedComponentsAndWires();
}

function buildMountedHc05Art(g: SVGElement, rx: number, ry: number, rw: number, rh: number, isFocused: boolean, isConflict: boolean): void {
  // Subtle shadow onto K-Comp PCB (pure vector, zero <filter>)
  g.appendChild(createSvgEl('rect', { x: rx + 2, y: ry + 2.2, width: rw, height: rh, rx: 3, fill: '#1e0338', opacity: 0.6 }));
  // Blue HC-05 carrier PCB
  g.appendChild(createSvgEl('rect', {
    class: 'comp-card-frame',
    x: rx, y: ry, width: rw, height: rh, rx: 3,
    fill: '#1d4ed8',
    stroke: isConflict ? '#ef4444' : (isFocused ? '#38bdf8' : '#60a5fa'),
    'stroke-width': isFocused || isConflict ? 1.8 : 1.0,
    ...(isConflict ? { 'stroke-dasharray': '3,2' } : {})
  }));
  // Left 4-pin soldered header bar aligned 1:1 with PCB HC05_VCC/GND/TX/RX (x=200, y=209/221/233/245)
  g.appendChild(createSvgEl('rect', { x: rx + 2, y: ry + 4, width: 8, height: 52, rx: 1, fill: '#0f172a', stroke: '#475569', 'stroke-width': 0.6 }));
  const pinColors = ['#ef4444', '#94a3b8', '#38bdf8', '#10b981'];
  const yOff = ry - 198;
  [209, 221, 233, 245].forEach((py, idx) => {
    g.appendChild(createSvgEl('circle', { cx: rx + 6, cy: py + yOff, r: 2.1, fill: '#eab308', stroke: '#92400e', 'stroke-width': 0.5 }));
    g.appendChild(createSvgEl('circle', { cx: rx + 6, cy: py + yOff, r: 1.0, fill: pinColors[idx] }));
  });
  // Tiny SMD red status LED
  g.appendChild(createSvgEl('circle', { cx: rx + 6, cy: ry + 59.5, r: 1.7, fill: '#ef4444', stroke: '#fecaca', 'stroke-width': 0.4 }));
  // Green Bluetooth core daughterboard
  g.appendChild(createSvgEl('rect', { x: rx + 14, y: ry + 5, width: 80, height: 54, rx: 2, fill: '#15803d', stroke: '#14532d', 'stroke-width': 0.9 }));
  // BC417 dark IC chip with silver leads
  const icX = rx + 20, icY = ry + 13, icW = 28, icH = 30;
  for (let i = 0; i < 5; i++) {
    const px = icX + 3.5 + i * 5.2;
    g.appendChild(createSvgEl('rect', { x: px, y: icY - 2, width: 1.6, height: 2.2, fill: '#cbd5e1' }));
    g.appendChild(createSvgEl('rect', { x: px, y: icY + icH - 0.2, width: 1.6, height: 2.2, fill: '#cbd5e1' }));
  }
  g.appendChild(createSvgEl('rect', { x: icX, y: icY, width: icW, height: icH, rx: 1.5, fill: '#0f172a', stroke: '#475569', 'stroke-width': 0.7 }));
  g.appendChild(createSvgEl('circle', { cx: icX + 3.5, cy: icY + 3.5, r: 1.1, fill: '#64748b' }));
  g.appendChild(createSvgEl('text', {
    x: icX + icW / 2, y: icY + 13.5, fill: '#f8fafc',
    'font-family': 'Consolas, monospace', 'font-size': 5.8, 'font-weight': 'bold', 'text-anchor': 'middle'
  }, 'HC-05'));
  g.appendChild(createSvgEl('text', {
    x: icX + icW / 2, y: icY + 21.5, fill: '#93c5fd',
    'font-family': 'Consolas, monospace', 'font-size': 4.8, 'font-weight': 'bold', 'text-anchor': 'middle'
  }, 'BT 2.0'));
  // Silver crystal oscillator can
  g.appendChild(createSvgEl('rect', { x: rx + 52, y: ry + 26, width: 10, height: 14, rx: 1.2, fill: '#cbd5e1', stroke: '#64748b', 'stroke-width': 0.6 }));
  // Iconic gold 2.4 GHz meander PCB antenna on the right edge
  const ax = rx + 68;
  g.appendChild(createSvgEl('path', {
    d: `M ${ax} ${ry + 51} L ${ax} ${ry + 11} L ${ax + 6.5} ${ry + 11} L ${ax + 6.5} ${ry + 47} L ${ax + 13} ${ry + 47} L ${ax + 13} ${ry + 11} L ${ax + 19.5} ${ry + 11} L ${ax + 19.5} ${ry + 47}`,
    fill: 'none', stroke: '#fde047', 'stroke-width': 1.8, 'stroke-linecap': 'square'
  }));
  // Crisp silkscreen label at bottom of daughterboard
  g.appendChild(createSvgEl('text', {
    x: rx + 40, y: ry + 55.2, fill: '#bbf7d0',
    'font-family': 'Consolas, monospace', 'font-size': 4.6, 'font-weight': 'bold', 'text-anchor': 'middle'
  }, 'BLUETOOTH'));
}

function buildMountedEsp01Art(g: SVGElement, rx: number, ry: number, rw: number, rh: number, isFocused: boolean, isConflict: boolean): void {
  // Subtle shadow onto K-Comp PCB (pure vector, zero <filter>)
  g.appendChild(createSvgEl('rect', { x: rx + 1.8, y: ry + 2.0, width: rw, height: rh, rx: 2.5, fill: '#1e0338', opacity: 0.6 }));
  // Matte-black ESP-01S PCB
  g.appendChild(createSvgEl('rect', {
    class: 'comp-card-frame',
    x: rx, y: ry, width: rw, height: rh, rx: 2.5,
    fill: '#0f172a',
    stroke: isConflict ? '#ef4444' : (isFocused ? '#38bdf8' : '#64748b'),
    'stroke-width': isFocused || isConflict ? 1.8 : 1.0,
    ...(isConflict ? { 'stroke-dasharray': '3,2' } : {})
  }));
  // Left 2x4 header footprint aligned 1:1 with PCB ESP_GND..ESP_RX (x=226/234, y=214/224/234/244)
  g.appendChild(createSvgEl('rect', { x: rx + 2, y: ry + 4, width: 16, height: 44, rx: 1, fill: '#1e293b', stroke: '#475569', 'stroke-width': 0.6 }));
  const yOff = ry - 204;
  [214, 224, 234, 244].forEach((py) => {
    [226, 234].forEach((px) => {
      g.appendChild(createSvgEl('circle', { cx: px, cy: py + yOff, r: 1.9, fill: '#eab308', stroke: '#92400e', 'stroke-width': 0.45 }));
      g.appendChild(createSvgEl('circle', { cx: px, cy: py + yOff, r: 0.9, fill: '#0f172a' }));
    });
  });
  // ESP8266EX QFN chip
  g.appendChild(createSvgEl('rect', { x: rx + 21, y: ry + 5, width: 21, height: 20, rx: 1.2, fill: '#1e293b', stroke: '#475569', 'stroke-width': 0.7 }));
  g.appendChild(createSvgEl('text', {
    x: rx + 31.5, y: ry + 14, fill: '#e2e8f0',
    'font-family': 'Consolas, monospace', 'font-size': 4.8, 'font-weight': 'bold', 'text-anchor': 'middle'
  }, 'ESP'));
  g.appendChild(createSvgEl('text', {
    x: rx + 31.5, y: ry + 20.5, fill: '#7dd3fc',
    'font-family': 'Consolas, monospace', 'font-size': 4.8, 'font-weight': 'bold', 'text-anchor': 'middle'
  }, '8266'));
  // 1MB Flash IC
  g.appendChild(createSvgEl('rect', { x: rx + 21, y: ry + 28, width: 21, height: 14, rx: 1.2, fill: '#1e293b', stroke: '#475569', 'stroke-width': 0.7 }));
  g.appendChild(createSvgEl('text', {
    x: rx + 31.5, y: ry + 36.8, fill: '#cbd5e1',
    'font-family': 'Consolas, monospace', 'font-size': 4.4, 'font-weight': 'bold', 'text-anchor': 'middle'
  }, 'FLASH'));
  // Blue Wi-Fi status LED & silver crystal
  g.appendChild(createSvgEl('circle', { cx: rx + 46.5, cy: ry + 8.5, r: 1.8, fill: '#38bdf8', stroke: '#bae6fd', 'stroke-width': 0.4 }));
  g.appendChild(createSvgEl('rect', { x: rx + 44, y: ry + 33, width: 6.5, height: 9, rx: 1, fill: '#cbd5e1', stroke: '#64748b', 'stroke-width': 0.5 }));
  // Iconic gold 2.4 GHz meander Wi-Fi PCB antenna along right edge
  const ax = rx + 53.5;
  g.appendChild(createSvgEl('path', {
    d: `M ${ax} ${ry + 45} L ${ax} ${ry + 7} L ${ax + 5} ${ry + 7} L ${ax + 5} ${ry + 43} L ${ax + 10} ${ry + 43} L ${ax + 10} ${ry + 7} L ${ax + 15} ${ry + 7} L ${ax + 15} ${ry + 43}`,
    fill: 'none', stroke: '#eab308', 'stroke-width': 1.7, 'stroke-linecap': 'square'
  }));
  // Crisp silkscreen label
  g.appendChild(createSvgEl('text', {
    x: rx + 35, y: ry + 48.8, fill: '#cbd5e1',
    'font-family': 'Consolas, monospace', 'font-size': 4.4, 'font-weight': 'bold', 'text-anchor': 'middle'
  }, 'ESP-01 · 3.3V'));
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
    const rx = isHc05 ? 194 : 220;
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
    infoBtnG.addEventListener('click', (e: any) => { e.stopPropagation(); appBus.emit('modal:openComponentInfo', { compId: def.id }); });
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
    rmBtnG.addEventListener('click', (e: any) => { e.stopPropagation(); removeComponent(inst.instanceId); });
    cardG.appendChild(rmBtnG);

    cardG.addEventListener('click', (e: any) => {
      e.stopPropagation();
      if (state.suppressClick || e.target.closest('.comp-quick-btn')) return;
      state.focusedId = state.focusedId === inst.instanceId ? null : inst.instanceId;
      appBus.emit('workspace:recompute');
    });
    cardG.addEventListener('mouseenter', (e: any) => {
      if (state.dragWire || state.dragComp || state.rotateComp) return;
      appBus.emit('tooltip:showCustom', { html: `<strong>${escapeHtml(getDisplayLabel(def))}</strong> (${escapeHtml(def.voltage)})<br><span class="tip-accent">${escapeHtml(t('tip.mountedSlot'))}</span>`, ev: e });
    });
    cardG.addEventListener('mousemove', (e: any) => {
      if (!state.dragWire && !state.dragComp && !state.rotateComp) appBus.emit('tooltip:move', { ev: e });
    });
    cardG.addEventListener('mouseleave', () => appBus.emit('tooltip:hide'));

    compLayer.appendChild(cardG);
    state.placedEntries.push({ box, def, cardG, drawX: box.x, drawY: box.y, scale: 1, isBoardMounted: true });
  });
}

export function getCardChromeActions(): CardChromeActions {
  return {
    mobile: isCompactViewport(),
    isBusy: () => Boolean(state.dragWire || state.dragComp || state.rotateComp),
    isClickSuppressed: () => state.suppressClick,
    toggleFocus: (instanceId) => {
      state.focusedId = state.focusedId === instanceId ? null : instanceId;
      appBus.emit('workspace:recompute');
    },
    quickRotate: (instanceId, deltaDeg) => quickRotateComponent(instanceId, deltaDeg),
    rerender: () => renderDockedComponentsAndWires()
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
