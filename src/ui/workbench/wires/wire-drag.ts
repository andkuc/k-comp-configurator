// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Drag-to-Rewire State Machine, Drop-Target Discovery & Rewire Commit Actions
import type { ComponentDef, I2CHeaderPinRole, PinAttachment } from '../../../types';
import { state } from '../../../core/state';
import { $, showToast } from '../../dom-utils';
import { getCompDef, getPinUsageCounts, getSuitableBoardPins, moduleSupportsDualPower } from '../../../core/hardware';
import { canUseSupplyNet } from '../../../core/power';
import { getBreadboardDropTarget, type BreadboardRail } from '../../../core/breadboard';
import {
  getCarrierRowAnchorBoardPt, getCarrierRowHoleTargets, getCarrierPowerRailTargets,
  type CarrierFeederSpec
} from '../../../core/carrier-breadboard';
import { boardToMaster } from '../../../core/routing';
import { getActiveBoard, isBoardCarrierActive } from '../../../boards';
import { t } from '../../../i18n/index';
import { appBus } from '../../../store/bus';
import { connectModulePin, moveToI2CHeader } from '../../../store/project';
import type { DragHandlers } from '../../input/drags';
import { pointerKind } from '../../input/gestures';
import {
  getLastCarrierWireHoles, clientToSvg, capturePointerSafe, releasePointerSafe
} from '../shared';
import { setHoveredNet } from './net-highlight';
import { renderDragOverlay } from './drag-overlay';
import { getModuleLinkHost } from './module-links';
import type { LockedDropTarget, WireDragMeta, WireDragState, WireDropTarget } from './types';

const I2C_PIN_ROLES = ['I2C_VCC', 'I2C_GND', 'I2C_SCL', 'I2C_SDA'] as const;
const I2C_HEADER_KEYS: ReadonlyArray<I2CHeaderPinRole> = ['VCC', 'GND', 'SCL', 'SDA'];
const SHARED_ATTACHMENT_ROLES = ['GND', 'POWER_5V', 'POWER_3V3', 'RESET'];

function collectOccupiedCarrierHoles(
  instId: string,
  compPinId: string
): { occupiedRowHoles: Map<string, Set<number>>; occupiedRailHoles: Map<string, Set<number>> } {
  const occupiedRowHoles = new Map<string, Set<number>>();
  const occupiedRailHoles = new Map<string, Set<number>>();

  for (const h of getLastCarrierWireHoles()) {
    if (h.instId === instId && h.compPinId === compPinId) continue;
    if (h.kind === 'row' && h.bpId) {
      let set = occupiedRowHoles.get(h.bpId);
      if (!set) {
        set = new Set<number>();
        occupiedRowHoles.set(h.bpId, set);
      }
      set.add(h.holeIdx);
    } else if (h.kind === 'rail' && h.railId) {
      let set = occupiedRailHoles.get(h.railId);
      if (!set) {
        set = new Set<number>();
        occupiedRailHoles.set(h.railId, set);
      }
      set.add(h.holeIdx);
    }
  }

  for (const f of ((state.carrierFeeders || []) as CarrierFeederSpec[])) {
    if (f.feederPinId && typeof f.feederRowHoleIdx === 'number') {
      let set = occupiedRowHoles.get(f.feederPinId);
      if (!set) {
        set = new Set<number>();
        occupiedRowHoles.set(f.feederPinId, set);
      }
      set.add(f.feederRowHoleIdx);
    }
  }

  return { occupiedRowHoles, occupiedRailHoles };
}

/**
 * A rewire drag from a wire end or an optional-pin pad. The mouse picks a wire end up at once (`immediate`: the free
 * pins light up on the press); touch, pen and the pad wait for the drag threshold.
 */
export function wireDragHandlers(press: PointerEvent, meta: WireDragMeta, immediate = pointerKind(press.pointerType) === 'mouse'): DragHandlers {
  let started = false;
  let captured = false;
  const start = (ev: PointerEvent): void => {
    started = true;
    startWireDrag(ev, meta);
  };
  if (immediate) start(press);
  return {
    immediate,
    move(ev, inPlace) {
      if (!started) start(ev);
      if (!captured && !inPlace) { // not on the press: the double click on a wire end would go to the canvas (#128)
        captured = true;
        capturePointerSafe(press.pointerId);
      }
      onWireDragMove(ev);
    },
    drop: dropWire,
    cancel: cancelWireDrag
  };
}

/** A supply pin of a servo or a motor driver may also end at a part of the circuit, e.g. at a battery. */
function listPartTargets(def: ComponentDef, pinId: string): WireDropTarget[] {
  if (!canUseSupplyNet(def, pinId)) return [];
  return (getModuleLinkHost()?.listTargets() ?? []).map((part) => ({
    boardPinId: '', part, label: part.label, shortLabel: part.shortLabel, masterPt: part.pt
  }));
}

function startWireDrag(ev: PointerEvent, meta: WireDragMeta): void {
  appBus.emit('tooltip:hide');
  setHoveredNet(null);
  const pf = $('#pinFlagsLayer') as SVGGElement | null;
  if (pf) pf.innerHTML = '';

  const inst = state.active.find((i) => i.instanceId === meta.instanceId);
  if (!inst) return;
  const def = getCompDef(inst.compId);
  if (!def) return;
  const pSpec = def.pins.find((p) => p.id === meta.compPinId);
  if (!pSpec) return;

  const board = getActiveBoard();
  const pinRole = pSpec.role || '';
  const isI2C = (I2C_PIN_ROLES as readonly string[]).includes(pinRole);
  const hasMultiI2cHeaders = Object.keys(board.i2cHeaders || {}).length > 1;
  const carrierOn = isBoardCarrierActive(board, state.carrierEnabled);

  const { occupiedRowHoles, occupiedRailHoles } = carrierOn
    ? collectOccupiedCarrierHoles(inst.instanceId, pSpec.id)
    : { occupiedRowHoles: new Map<string, Set<number>>(), occupiedRailHoles: new Map<string, Set<number>>() };

  const validTargets: WireDropTarget[] = listPartTargets(def, pSpec.id);
  const lockedTargets: LockedDropTarget[] = [];

  if (isI2C && def.i2cHeaderSelectable && hasMultiI2cHeaders) {
    // K-Comp V2 multi-header mode (H1 / H2 / H3)
    const roleKey = pinRole.replace('I2C_', '') as I2CHeaderPinRole;
    for (const [hk, hv] of Object.entries(board.i2cHeaders)) {
      const mainPin = hv[roleKey];
      for (const rk of I2C_HEADER_KEYS) {
        const bpId = hv[rk];
        const raw = board.pins[bpId];
        if (!raw) continue;
        validTargets.push({
          boardPinId: bpId,
          i2cHeader: hk,
          label: t('drag.i2cHeader', { hk }),
          shortLabel: bpId === mainPin ? hk : '',
          masterPt: boardToMaster(raw.x, raw.y)
        });
      }
    }
    // Dual-voltage I2C modules can also drag VCC/VIN directly to 3.3V (keeping SDA/SCL/GND on the header!)
    if (pSpec.role === 'I2C_VCC' && moduleSupportsDualPower(def)) {
      for (const [bpId, raw] of Object.entries(board.pins)) {
        if (raw.blocked || !(raw.caps || []).includes('3V3')) continue;
        validTargets.push({
          boardPinId: bpId,
          label: raw.label || bpId,
          shortLabel: bpId.replace('PWR_', ''),
          masterPt: boardToMaster(raw.x, raw.y)
        });
      }
    }
  } else if (pSpec.selectable || isI2C) {
    const cands = getSuitableBoardPins(pSpec, inst.instanceId, pSpec.id, def).filter((c) => !c.takenBy);
    for (const c of cands) {
      const raw = board.pins[c.id];
      if (!raw) continue;
      if (c.onboardBy) {
        const lockAnchor = getCarrierRowAnchorBoardPt(c.id) || raw;
        lockedTargets.push({
          boardPinId: c.id,
          onboardId: c.onboardBy.onboardId,
          onboardName: c.onboardBy.name,
          canToggle: !c.onboardBy.hardwired && !c.onboardBy.lockedBySlot,
          label: t('drag.lockedByOnboard', { pin: c.id, name: c.onboardBy.name }),
          shortLabel: c.id,
          masterPt: boardToMaster(lockAnchor.x, lockAnchor.y)
        });
      } else if (carrierOn) {
        // Expose EVERY free individual breadboard tie-point hole (e.g. 1a, 1b, 1c, 1d) on this row!
        for (const hTgt of getCarrierRowHoleTargets(c.id, raw, occupiedRowHoles)) {
          validTargets.push(hTgt);
        }
      } else {
        validTargets.push({
          boardPinId: c.id,
          label: c.label,
          shortLabel: c.id.replace('PWR_', ''),
          masterPt: boardToMaster(raw.x, raw.y)
        });
      }
    }
    // K-Comp V2: explicit drop target directly on the red Breadboard rail
    const bbTgt = getBreadboardDropTarget(pSpec, (state.breadboardRails || []) as BreadboardRail[]);
    if (bbTgt) validTargets.push(bbTgt);
    // ESP32-S3 Breadboard: explicit per-hole drop targets along outer Power Rails (Left +3.3V/GND, Right +5V/GND)
    if (carrierOn) {
      for (const rTgt of getCarrierPowerRailTargets(pSpec, def, occupiedRailHoles)) {
        validTargets.push(rTgt);
      }
    }
  } else if (validTargets.length === 0) {
    return;
  }

  const prevFocusedId = state.focusedId;
  state.focusedId = inst.instanceId;
  const dragState: WireDragState = {
    instanceId: inst.instanceId,
    pointerId: ev.pointerId,
    compPinId: pSpec.id,
    color: pSpec.color || '#94a3b8',
    isI2C,
    startPt: meta.startPt,
    exitX: meta.exitX,
    vertical: meta.vertical,
    validTargets,
    lockedTargets,
    snappedTarget: null,
    hoveredLocked: null,
    cursorPt: clientToSvg(ev.clientX, ev.clientY),
    prevFocusedId,
    unfadeWire: fadeWire(document.querySelector<SVGElement>(`[data-wire-key="${inst.instanceId}::${pSpec.id}"]`))
  };
  state.dragWire = dragState;

  const masterSvg = $('#masterSvg') as SVGSVGElement | null;
  if (masterSvg) masterSvg.classList.add('wiring-drag');
  renderDragOverlay();
}

/** Fades the wire that is being moved; returns how to undo that without rendering. */
function fadeWire(el: SVGElement | null): () => void {
  if (!el) return () => {};
  const looks = [['opacity', '0.18'], ['stroke-dasharray', '4,4']].map(([name, value]) => {
    const before = el.getAttribute(name);
    el.setAttribute(name, value);
    return { name, before };
  });
  return () => {
    for (const { name, before } of looks) {
      if (before === null) el.removeAttribute(name);
      else el.setAttribute(name, before);
    }
  };
}

function onWireDragMove(ev: PointerEvent): void {
  const dw = state.dragWire as WireDragState | null;
  if (!dw) return;
  dw.cursorPt = clientToSvg(ev.clientX, ev.clientY);

  let best: WireDropTarget | null = null;
  let bestScore = Infinity;
  for (const tgt of dw.validTargets) {
    const maxR = tgt.isCarrierHole ? 13 : (tgt.isBreadboardTarget ? 26 : 18);
    const d = Math.hypot(tgt.masterPt.x - dw.cursorPt.x, tgt.masterPt.y - dw.cursorPt.y);
    if (d < maxR && d < bestScore) {
      bestScore = d;
      best = tgt;
    }
  }
  dw.snappedTarget = best;

  let nearLock: LockedDropTarget | null = null;
  if (!best && dw.lockedTargets && dw.lockedTargets.length) {
    let ld = 16;
    for (const lt of dw.lockedTargets) {
      const d = Math.hypot(lt.masterPt.x - dw.cursorPt.x, lt.masterPt.y - dw.cursorPt.y);
      if (d < ld) {
        ld = d;
        nearLock = lt;
      }
    }
  }
  dw.hoveredLocked = nearLock;
  renderDragOverlay();
}

/** Takes the picture of the drag away; the wire looks as it did before the press. Nothing is rendered. */
function endWireDrag(): WireDragState | null {
  const dw = state.dragWire as WireDragState | null;
  if (!dw) return null;
  releasePointerSafe(dw.pointerId);
  state.dragWire = null;
  $('#masterSvg')?.classList.remove('wiring-drag');
  const overlayLayer = $('#dragOverlayLayer') as SVGGElement | null;
  if (overlayLayer) overlayLayer.innerHTML = '';
  dw.unfadeWire();
  return dw;
}

/**
 * Drops a running rewire drag without committing it: a second finger starts a pinch (#86), or the press ended in place.
 * The design and the focus stay as before the press. Nothing is rendered: a new wire end under the mouse would cost the
 * browser the click and the double click that follow (#128).
 */
function cancelWireDrag(): void {
  const dw = endWireDrag();
  if (dw) state.focusedId = dw.prevFocusedId;
}

/** The click after a drop is not for the element below. */
function suppressNextClick(): void {
  state.suppressClick = true;
  setTimeout(() => { state.suppressClick = false; }, 60);
}

function dropWire(): void {
  const dw = endWireDrag();
  if (!dw) return;
  suppressNextClick();
  const { snappedTarget: target, hoveredLocked: locked } = dw;
  if (target?.part) {
    state.focusedId = dw.prevFocusedId;
    getModuleLinkHost()?.connect(dw.instanceId, dw.compPinId, target.part);
    return;
  }
  const changed = target ? connectToTarget(dw, target) : false;
  if (!target && locked) reportLockedPin(dw, locked);
  if (!changed) appBus.emit('workspace:recompute'); // the drag selected the module
}

/** Connects the pin with the board where the wire was dropped. */
function connectToTarget(dw: WireDragState, target: WireDropTarget): boolean {
  const inst = state.active.find((i) => i.instanceId === dw.instanceId);
  const role = getCompDef(inst?.compId ?? '')?.pins.find((p) => p.id === dw.compPinId)?.role ?? '';
  if (!inst) return false;
  if (dw.isI2C && target.i2cHeader) {
    if (target.i2cHeader !== inst.i2cHeader) return moveToI2CHeader(dw.instanceId, target.i2cHeader);
    // Its own header: the supply pin may come back from 3.3 V, the others are there already
    const boardPinId = getActiveBoard().i2cHeaders[target.i2cHeader][role.replace('I2C_', '') as I2CHeaderPinRole];
    return connectModulePin(dw.instanceId, dw.compPinId, { boardPinId });
  }
  return connectModulePin(dw.instanceId, dw.compPinId, {
    boardPinId: target.boardPinId,
    attachment: attachmentAt(target, dw, role),
    label: target.label
  });
}

/** How the wire ends at the target: in the hole it was dropped on, or for shared nets where the board has room for one more. */
function attachmentAt(target: WireDropTarget, dw: WireDragState, role: string): PinAttachment | null {
  if (target.forceBreadboard) return { kind: 'board-breadboard', forceRail: true };
  if (target.carrierRailId) {
    return {
      kind: 'carrier-rail',
      railId: target.carrierRailId,
      ...(typeof target.carrierRailHoleIdx === 'number' ? { holeIndex: target.carrierRailHoleIdx } : {})
    };
  }
  if (typeof target.carrierRowHoleIdx === 'number') return { kind: 'carrier-row', holeIndex: target.carrierRowHoleIdx };
  if (!SHARED_ATTACHMENT_ROLES.includes(role)) return null;
  const board = getActiveBoard();
  if (isBoardCarrierActive(board, state.carrierEnabled)) return { kind: 'carrier-row' };
  const isTaken = Boolean(getPinUsageCounts(dw.instanceId, dw.compPinId)[target.boardPinId]);
  return board.breadboard && isTaken ? { kind: 'board-breadboard', forceRail: true } : null;
}

/** The pin belongs to a part of the board: says so, and offers to switch that part off if this is possible. */
function reportLockedPin(dw: WireDragState, locked: LockedDropTarget): void {
  const { boardPinId, onboardId, onboardName } = locked;
  const msg = t('toast.rewiredBlocked', { pin: boardPinId, name: onboardName || '' });
  if (!locked.canToggle || !onboardId) {
    showToast(msg);
    return;
  }
  showToast(msg, {
    actionLabel: t('toast.freeAndConnect', { name: onboardName || boardPinId }),
    duration: 5500,
    onAction: () => { connectModulePin(dw.instanceId, dw.compPinId, { boardPinId, freesOnboardId: onboardId }); }
  });
}
