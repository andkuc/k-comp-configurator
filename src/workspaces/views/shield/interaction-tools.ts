// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Pointer & Shortcut Handlers for v1b Tools (Group, Ripup, Rotate, Name/Value, Ruler/MARK)
import type { IntUm } from '../../../types';
import { mmToUm, snapUm } from '../../../core/shield';
import { formatKeepOutLabel } from './canvas-renderer';
import type { ShieldSessionStore, ShieldToolId } from './session-store';

export interface ShieldV1bTransientState {
  groupBox: { x1Um: IntUm; y1Um: IntUm; x2Um: IntUm; y2Um: IntUm; toggle: boolean } | null;
  groupDrag: { startXUm: IntUm; startYUm: IntUm; dxUm: IntUm; dyUm: IntUm } | null;
  rulerDrag: { x1Um: IntUm; y1Um: IntUm; x2Um: IntUm; y2Um: IntUm } | null;
}

/** What the tools read from a press: click count and Shift (a PointerEvent fits, the touch host makes its own). */
export interface ShieldToolPress {
  readonly detail: number;
  readonly shiftKey: boolean;
}

export interface ShieldV1bToolCallbacks {
  drawCanvas: () => void;
  refreshPanels: () => void;
  refreshHeader: () => void;
  canUseTool: (id: ShieldToolId) => boolean;
  focusMetaInput: () => void;
}

export function createV1bTransientState(): ShieldV1bTransientState {
  return { groupBox: null, groupDrag: null, rulerDrag: null };
}

export function resetV1bTransientState(st: ShieldV1bTransientState): void {
  st.groupBox = null;
  st.groupDrag = null;
  st.rulerDrag = null;
}

function snapToPadOrGrid(store: ShieldSessionStore, xUm: IntUm, yUm: IntUm): { xUm: IntUm; yUm: IntUm } {
  const pad = store.hitTestPad(xUm, yUm);
  if (pad) return { xUm: pad.xUm, yUm: pad.yUm };
  return { xUm: snapUm(xUm, store.gridUm), yUm: snapUm(yUm, store.gridUm) };
}

export function handleV1bToolPointerDown(
  store: ShieldSessionStore,
  world: { xUm: IntUm; yUm: IntUm },
  ev: ShieldToolPress,
  st: ShieldV1bTransientState,
  cb: ShieldV1bToolCallbacks
): boolean {
  if (store.toolMode === 'rotate') {
    const hitRotPart = store.hitTestPart(world.xUm, world.yUm);
    if (hitRotPart) {
      store.selectedPartId = hitRotPart.id;
      store.selectedTraceId = null;
      store.selectedViaId = null;
      if (!hitRotPart.locked) store.rotatePart(hitRotPart.id, store.screenRotationDeg(store.rotateStepDeg));
      cb.refreshPanels();
    }
    return true;
  }

  if (store.toolMode === 'ripup') {
    const isDbl = ev.detail >= 2;
    const mode = isDbl
      ? (store.ripupMode === 'segment' ? 'path' : store.ripupMode === 'path' ? 'net' : store.ripupMode)
      : store.ripupMode;
    if (store.ripupAtPoint(world.xUm, world.yUm, mode)) {
      cb.refreshPanels();
    }
    return true;
  }

  if (store.toolMode === 'name' || store.toolMode === 'value') {
    const hitPart = store.hitTestPart(world.xUm, world.yUm);
    if (hitPart) {
      store.selectedPartId = hitPart.id;
      store.selectedTraceId = null;
      store.selectedViaId = null;
      cb.refreshPanels();
      cb.focusMetaInput();
    }
    return true;
  }

  if (store.toolMode === 'group') {
    const hitPart = store.hitTestPart(world.xUm, world.yUm);
    if (hitPart && !hitPart.locked && !ev.shiftKey && store.groupSelection.partIds.includes(hitPart.id)) {
      st.groupDrag = { startXUm: world.xUm, startYUm: world.yUm, dxUm: 0, dyUm: 0 };
      cb.drawCanvas();
      return true;
    }
    st.groupBox = {
      x1Um: world.xUm,
      y1Um: world.yUm,
      x2Um: world.xUm,
      y2Um: world.yUm,
      toggle: ev.shiftKey
    };
    cb.drawCanvas();
    return true;
  }

  if (store.toolMode === 'ruler') {
    const pt = snapToPadOrGrid(store, world.xUm, world.yUm);
    if (store.rulerMode === 'mark') {
      store.markOriginUm = pt;
      store.statusMessage = 'MARK origin updated';
      cb.refreshHeader();
      return true;
    }
    st.rulerDrag = { x1Um: pt.xUm, y1Um: pt.yUm, x2Um: pt.xUm, y2Um: pt.yUm };
    cb.drawCanvas();
    return true;
  }

  return false;
}

export function handleV1bToolPointerMove(
  store: ShieldSessionStore,
  world: { xUm: IntUm; yUm: IntUm },
  st: ShieldV1bTransientState,
  cb: ShieldV1bToolCallbacks
): boolean {
  if (st.groupDrag) {
    st.groupDrag.dxUm = snapUm(world.xUm - st.groupDrag.startXUm, store.gridUm);
    st.groupDrag.dyUm = snapUm(world.yUm - st.groupDrag.startYUm, store.gridUm);
    cb.drawCanvas();
    return true;
  }
  if (st.groupBox) {
    st.groupBox.x2Um = world.xUm;
    st.groupBox.y2Um = world.yUm;
    cb.drawCanvas();
    return true;
  }
  if (st.rulerDrag) {
    const pt = snapToPadOrGrid(store, world.xUm, world.yUm);
    st.rulerDrag.x2Um = pt.xUm;
    st.rulerDrag.y2Um = pt.yUm;
    cb.drawCanvas();
    return true;
  }
  return false;
}

export function finishV1bToolDrag(
  store: ShieldSessionStore,
  st: ShieldV1bTransientState,
  cb: ShieldV1bToolCallbacks
): boolean {
  if (st.groupDrag) {
    const gd = st.groupDrag;
    st.groupDrag = null;
    if (gd.dxUm !== 0 || gd.dyUm !== 0) {
      store.moveGroup(gd.dxUm, gd.dyUm);
    }
    cb.refreshPanels();
    return true;
  }
  if (st.groupBox) {
    const gb = st.groupBox;
    st.groupBox = null;
    store.selectGroupRect(gb.x1Um, gb.y1Um, gb.x2Um, gb.y2Um, gb.toggle);
    cb.refreshPanels();
    return true;
  }
  if (st.rulerDrag) {
    const rd = st.rulerDrag;
    st.rulerDrag = null;
    store.lastRuler = rd;
    cb.refreshHeader();
    return true;
  }
  return false;
}

/** `pointercancel` or a second finger (#96): the group stays put, box and ruler vanish. Returns whether a drag was running. */
export function cancelV1bToolDrag(st: ShieldV1bTransientState): boolean {
  const active = Boolean(st.groupDrag || st.groupBox || st.rulerDrag);
  resetV1bTransientState(st);
  return active;
}

export function handleV1bToolShortcut(
  ev: KeyboardEvent,
  store: ShieldSessionStore,
  cb: ShieldV1bToolCallbacks
): boolean {
  if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return false;
  const k = ev.key.toLowerCase();
  const map: Partial<Record<string, ShieldToolId>> = {
    b: 'group',
    n: 'name',
    u: 'value',
    x: 'ripup',
    d: 'ruler'
  };
  const target = map[k];
  if (!target || !cb.canUseTool(target)) return false;

  const next = store.toolMode === target ? 'select' : target;
  store.setToolMode(next);
  store.viewMode = '2d';
  cb.refreshPanels();
  if (next === 'name' || next === 'value') cb.focusMetaInput();
  return true;
}

export function resolveShieldHoverTooltip(
  store: ShieldSessionStore,
  world: { xUm: IntUm; yUm: IntUm }
): { readonly tooltip: string | null; readonly changed: boolean } {
  const prevNet = store.hoveredNetId;
  const prevPart = store.hoveredPartId;
  let tooltip: string | null = null;

  const hitPad = store.hitTestPad(world.xUm, world.yUm);
  if (hitPad) {
    store.hoveredPad = hitPad;
    store.hoveredNetId = hitPad.netId || null;
    const netLbl = hitPad.netId
      ? store.doc?.nets.find((n) => n.id === hitPad.netId)?.label || hitPad.netId.replace(/^NET_/, '')
      : 'Unconnected';
    tooltip = `${hitPad.refDes} · Pin ${hitPad.padName || hitPad.padId} → ${netLbl}`;
  } else {
    store.hoveredPad = null;
    const hitCopper = store.hitTestCopper(world.xUm, world.yUm);
    if (hitCopper) {
      const nid = hitCopper.kind === 'trace' ? hitCopper.trace.netId : hitCopper.via.netId;
      store.hoveredNetId = nid;
      const netLbl = store.doc?.nets.find((n) => n.id === nid)?.label || nid.replace(/^NET_/, '');
      const detail =
        hitCopper.kind === 'trace'
          ? `${hitCopper.trace.layer} · ${(hitCopper.trace.widthUm / 1000).toFixed(2)} mm`
          : 'Via';
      tooltip = `${netLbl} (${detail})`;
    } else {
      store.hoveredNetId = null;
      const ko = store.showKeepOuts && store.canvasStyle === 'cad'
        ? (store.board?.mechanical?.keepOutZones || []).find(
            (z) =>
              world.xUm >= mmToUm(z.xMm) &&
              world.xUm <= mmToUm(z.xMm + z.widthMm) &&
              world.yUm >= mmToUm(z.yMm) &&
              world.yUm <= mmToUm(z.yMm + z.heightMm)
          )
        : null;
      if (ko) tooltip = `Keep-Out: ${formatKeepOutLabel(ko.id)}`;
    }
  }

  const hover = store.hitTestPart(world.xUm, world.yUm);
  store.hoveredPartId = hover ? hover.id : null;
  return { tooltip, changed: store.hoveredNetId !== prevNet || store.hoveredPartId !== prevPart };
}
