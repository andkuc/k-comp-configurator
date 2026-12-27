// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Drag-to-Rewire State Machine, Drop-Target Discovery & Rewire Commit Actions
import type { ComponentDef, I2CHeaderPinRole, PinAttachment } from '../../../types';
import { state } from '../../../core/state';
import { $, showToast } from '../../dom-utils';
import {
  getCompDef, getDisplayLabel, getSuitableBoardPins, applyI2CHeaderMapping,
  autoConnectPendingPins, clearSupplyNet, getPinUsageCounts, moduleSupportsDualPower
} from '../../../core/hardware';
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
    origHeader: inst.i2cHeader || null,
    origPin: inst.pinMap[pSpec.id],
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

/**
 * Drops a running rewire drag without committing it: a second finger starts a pinch (#86), or the press ended in place.
 * Pin map, attachments, undo history and focus stay as before the press. Nothing is rendered: a new wire end under the
 * mouse would cost the browser the click and the double click that follow (#128).
 */
function cancelWireDrag(): void {
  const dw = state.dragWire as WireDragState | null;
  if (!dw) return;
  releasePointerSafe(dw.pointerId);
  state.dragWire = null;
  state.focusedId = dw.prevFocusedId;
  const masterSvg = $('#masterSvg') as SVGSVGElement | null;
  if (masterSvg) masterSvg.classList.remove('wiring-drag');
  const overlayLayer = $('#dragOverlayLayer') as SVGGElement | null;
  if (overlayLayer) overlayLayer.innerHTML = '';
  dw.unfadeWire();
}

/** The click after a drop is not for the element below. */
function suppressNextClick(): void {
  state.suppressClick = true;
  setTimeout(() => { state.suppressClick = false; }, 60);
}

function dropWire(): void {
  const dw = state.dragWire as WireDragState | null;
  const part = dw?.snappedTarget?.part;
  if (!dw || !part) {
    onWireDragEnd();
    return;
  }
  cancelWireDrag();
  suppressNextClick();
  getModuleLinkHost()?.connect(dw.instanceId, dw.compPinId, part);
}

function onWireDragEnd(): void {
  const dw = state.dragWire as WireDragState | null;
  if (!dw) return;
  releasePointerSafe(dw.pointerId);
  const masterSvg = $('#masterSvg') as SVGSVGElement | null;
  if (masterSvg) masterSvg.classList.remove('wiring-drag');

  const inst = state.active.find((i) => i.instanceId === dw.instanceId);
  const def = inst ? getCompDef(inst.compId) : null;

  if (dw.snappedTarget && inst && def) {
    if (dw.isI2C && dw.snappedTarget.i2cHeader) {
      const newHdr = dw.snappedTarget.i2cHeader;
      if (newHdr !== dw.origHeader) {
        appBus.emit('history:push');
        if (inst.wireWaypoints) {
          for (const p of def.pins) {
            if ((I2C_PIN_ROLES as readonly string[]).includes(p.role || '')) {
              delete inst.wireWaypoints[p.id];
            }
          }
        }
        applyI2CHeaderMapping(inst, def, newHdr);
        autoConnectPendingPins();
        showToast(t('toast.rewiredI2c', { comp: getDisplayLabel(def), header: newHdr }));
      }
    } else if (dw.snappedTarget.boardPinId) {
      const newPin = dw.snappedTarget.boardPinId;
      if (!inst.attachments) inst.attachments = {};
      const origAttJson = JSON.stringify(inst.attachments[dw.compPinId] || null);
      const isSharedRole = SHARED_ATTACHMENT_ROLES.includes(
        (def.pins.find((p) => p.id === dw.compPinId)?.role) || ''
      );
      let nextAtt: PinAttachment | null = null;
      if (dw.snappedTarget.forceBreadboard) {
        nextAtt = { kind: 'board-breadboard', forceRail: true };
      } else if (dw.snappedTarget.carrierRailId) {
        nextAtt = typeof dw.snappedTarget.carrierRailHoleIdx === 'number'
          ? { kind: 'carrier-rail', railId: dw.snappedTarget.carrierRailId, holeIndex: dw.snappedTarget.carrierRailHoleIdx }
          : { kind: 'carrier-rail', railId: dw.snappedTarget.carrierRailId };
      } else if (typeof dw.snappedTarget.carrierRowHoleIdx === 'number') {
        nextAtt = { kind: 'carrier-row', holeIndex: dw.snappedTarget.carrierRowHoleIdx };
      } else if (isSharedRole && isBoardCarrierActive(getActiveBoard(), state.carrierEnabled)) {
        nextAtt = { kind: 'carrier-row' };
      } else if (isSharedRole && getActiveBoard().breadboard) {
        const counts = getPinUsageCounts(inst.instanceId, dw.compPinId);
        nextAtt = (counts[newPin] || 0) >= 1 ? { kind: 'board-breadboard', forceRail: true } : null;
      }

      if (newPin !== dw.origPin || JSON.stringify(nextAtt) !== origAttJson) {
        appBus.emit('history:push');
        clearSupplyNet(inst, dw.compPinId);
        inst.pinMap[dw.compPinId] = newPin;
        if (inst.wireWaypoints) delete inst.wireWaypoints[dw.compPinId];
        if (nextAtt === null) delete inst.attachments[dw.compPinId];
        else inst.attachments[dw.compPinId] = nextAtt;
        autoConnectPendingPins();
        showToast(t('toast.rewired', { comp: getDisplayLabel(def), pin: dw.compPinId, dest: dw.snappedTarget.label }));
      }
    }
  } else if (dw.hoveredLocked) {
    const hl = dw.hoveredLocked;
    if (hl.canToggle && hl.onboardId && inst && def) {
      const targetInstId = inst.instanceId;
      const targetCompPinId = dw.compPinId;
      const targetPin = hl.boardPinId;
      const targetObId = hl.onboardId;
      showToast(
        t('toast.rewiredBlocked', { pin: targetPin, name: hl.onboardName || '' }),
        {
          actionLabel: t('toast.freeAndConnect', { name: hl.onboardName || targetPin }),
          duration: 5500,
          onAction: () => {
            const curInst = state.active.find((i) => i.instanceId === targetInstId);
            if (!curInst) return;
            appBus.emit('history:push');
            state.onboard[targetObId] = false;
            clearSupplyNet(curInst, targetCompPinId);
            curInst.pinMap[targetCompPinId] = targetPin;
            if (curInst.wireWaypoints) delete curInst.wireWaypoints[targetCompPinId];
            autoConnectPendingPins();
            showToast(t('toast.rewired', { comp: getDisplayLabel(def), pin: targetCompPinId, dest: targetPin }));
            appBus.emit('workspace:recompute');
          }
        }
      );
    } else {
      showToast(t('toast.rewiredBlocked', { pin: hl.boardPinId, name: hl.onboardName || '' }));
    }
  }

  state.dragWire = null;
  suppressNextClick();
  const overlayLayer = $('#dragOverlayLayer') as SVGGElement | null;
  if (overlayLayer) overlayLayer.innerHTML = '';
  appBus.emit('workspace:recompute');
}
