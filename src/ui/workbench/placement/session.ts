// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Session (#70/#71): the single entry point for placing a new item on the workbench.
// State machine idle → positioning → idle; the ghost follows the pointer until a click places it. Targets with
// `repeat` (discrete parts, §4.1) stay positioning after each click until Esc / right-click / ✕ Done / same item.
import { getActiveBoard, getBoardGeometry } from '../../../boards';
import { appBus } from '../../../store/bus';
import { getCardGridSnap, getPlacedCardBounds } from '../layout';
import { resolveGhostPlacement, type GhostPlacement, type PlacementPoint } from './geometry';
import { clearPlacementGhost, getGhostVisualState, mountPlacementGhost, updatePlacementGhost, type GhostVisualState } from './ghost';
import { bindPlacementHint, hidePlacementHint, showPlacementHint } from './hint-bar';
import { PLACEMENT_TARGETS } from './targets';
import type { PlacementKind, PreparedPlacement } from './types';

export interface PlacementRequest {
  kind?: PlacementKind;
  id: string;
  /** Today's immediate add (`Shift`+click, touch-only devices, mobile viewports). */
  quick?: boolean;
  /** Repeating the request for the item being positioned places it (search `Enter`) instead of cancelling. */
  repeatConfirms?: boolean;
}

interface PlacementSession {
  kind: PlacementKind;
  id: string;
  prepared: PreparedPlacement;
  boardId: string;
  rotation: number;
  /** Last pointer position on the canvas (SVG master coordinates); `null` until the pointer enters it. */
  pointer: PlacementPoint | null;
  /** Ghost shown (hidden while the pointer is off the canvas or the window lost focus). */
  visible: boolean;
  /** `Alt` held: free position without grid snap. */
  altKey: boolean;
  /** Ids placed so far (repeat mode). */
  placed: string[];
  /** Hint tone of the last visible ghost: kept while the ghost is hidden, so the bar (and its ✕) does not jump. */
  tone: GhostVisualState;
  /** Undo / redo restored the design: select the last placed part again after the next re-plan. */
  reselect: boolean;
}

export type PlaceResult = 'placed' | 'blocked' | 'idle';

let session: PlacementSession | null = null;
let requestToken = 0;
let unbind: (() => void) | null = null;

export function isPlacementActive(): boolean {
  return session !== null;
}

/** Snapshot of the open session (tests, hint and pointer routing). */
export function getPlacementSnapshot(): {
  kind: PlacementKind;
  id: string;
  label: string;
  rotation: number;
  visible: boolean;
  placed: readonly string[];
  placement: GhostPlacement;
} | null {
  if (!session) return null;
  return {
    kind: session.kind,
    id: session.id,
    label: session.prepared.label,
    rotation: session.rotation,
    visible: session.visible,
    placed: [...session.placed],
    placement: resolveCurrent(session)
  };
}

/** Pointer placement needs a fine pointer (mouse, pen, trackpad); touch-only devices keep the immediate add (#72). */
function supportsPointerPlacement(): boolean {
  return typeof window.matchMedia !== 'function' || window.matchMedia('(any-pointer: fine)').matches;
}

function resolveCurrent(s: PlacementSession): GhostPlacement {
  const geom = getBoardGeometry();
  return resolveGhostPlacement({
    pointer: s.pointer,
    size: s.prepared.size,
    rotation: s.rotation,
    slot: s.prepared.slot,
    board: { minX: geom.left, minY: geom.top, maxX: geom.right, maxY: geom.bottom },
    others: [...getPlacedCardBounds(), ...(s.prepared.obstacles || [])],
    gridSnap: s.altKey ? null : getCardGridSnap()
  });
}

function render(): void {
  if (!session) return;
  const placement = session.visible ? resolveCurrent(session) : null;
  updatePlacementGhost(placement, session.rotation);
  if (placement) session.tone = getGhostVisualState(placement);
  const repeat = PLACEMENT_TARGETS[session.kind].repeat ? { placed: session.prepared.placedCount } : null;
  showPlacementHint(session.tone, session.prepared.label, repeat);
}

/** Highlights the source item (catalog item or palette part) of the open session, or clears it when idle. */
export function markPlacementSource(): void {
  const s = session;
  document.body.classList.toggle('is-placing', Boolean(s));
  if (s) document.body.dataset.placingId = s.id;
  else delete document.body.dataset.placingId;
  for (const target of Object.values(PLACEMENT_TARGETS)) {
    document.querySelectorAll<HTMLElement>(target.sourceSelector).forEach((el) => {
      const on = Boolean(s) && s!.kind === target.kind && el.getAttribute(target.sourceAttr) === s!.id;
      el.classList.toggle('is-placing', on);
      if (target.repeat) el.setAttribute('aria-pressed', String(on));
    });
  }
}

function endSession(): PlacementSession | null {
  const ended = session;
  session = null;
  clearPlacementGhost();
  hidePlacementHint();
  markPlacementSource();
  return ended;
}

/**
 * Cancels the open session (or a pending start) without changing the design; in repeat mode it ends the mode
 * (parts already placed stay, the last one is selected). Returns whether one was open.
 */
export function cancelPlacement(): boolean {
  requestToken++;
  const ended = endSession();
  if (ended && ended.placed.length) PLACEMENT_TARGETS[ended.kind].selectLast?.(ended.placed);
  return ended !== null;
}

/** Starts, switches, toggles off or (quick) bypasses a placement for `req.id`. */
export async function requestPlacement(req: PlacementRequest): Promise<void> {
  const kind = req.kind || 'module';
  const target = PLACEMENT_TARGETS[kind];
  if (session && session.kind === kind && session.id === req.id) {
    if (req.repeatConfirms) placeGhost(null);
    else cancelPlacement();
    return;
  }
  cancelPlacement();
  const token = requestToken;
  if (req.quick || !supportsPointerPlacement()) {
    await target.addImmediately(req.id);
    return;
  }
  const ok = await target.load(req.id);
  if (token !== requestToken) return; // cancelled or superseded while loading
  const prepared = ok ? target.build(req.id, { placed: [] }) : null;
  if (!prepared) {
    await target.addImmediately(req.id);
    return;
  }
  session = { kind, id: req.id, prepared, boardId: getActiveBoard().id, rotation: 0, pointer: null, visible: true, altKey: false, placed: [], tone: 'free', reselect: false };
  mountPlacementGhost(prepared);
  markPlacementSource();
  appBus.emit('tooltip:hide');
  render();
}

/** Moves the ghost to `pt` (SVG master coordinates), or hides it with `null` (pointer left the canvas). */
export function movePlacement(pt: PlacementPoint | null, altKey = false): void {
  if (!session) return;
  if (pt) {
    session.pointer = pt;
    session.visible = true;
  } else {
    session.visible = false;
  }
  session.altKey = altKey;
  render();
}

export function rotatePlacement(deltaDeg = 90): void {
  if (!session) return;
  session.rotation = (((Math.round((session.rotation + deltaDeg) / 90) * 90) % 360) + 360) % 360;
  render();
}

/**
 * Places the ghost at `pt` (a click), or where it is now with `null` (`Enter`; the suggested slot before the
 * pointer entered the canvas). On the board nothing happens (`'blocked'`). In repeat mode the session stays open
 * and the next ghost (next reference designator, parameters of this part) follows the pointer.
 */
export function placeGhost(pt: PlacementPoint | null, altKey = false): PlaceResult {
  if (!session) return 'idle';
  if (pt) {
    session.pointer = pt;
    session.visible = true;
    session.altKey = altKey;
  }
  const placement = resolveCurrent(session);
  if (placement.blocked) {
    render();
    return 'blocked';
  }
  if (PLACEMENT_TARGETS[session.kind].repeat) return placeAndRepeat(session, placement);
  const ended = endSession();
  if (!ended) return 'idle';
  requestToken++;
  const instanceId = ended.prepared.commit(placement, ended.rotation);
  // The design changed so that it is no longer allowed (e.g. maximum reached): the immediate add shows why.
  if (!instanceId) void PLACEMENT_TARGETS[ended.kind].addImmediately(ended.id);
  return 'placed';
}

function placeAndRepeat(s: PlacementSession, placement: GhostPlacement): PlaceResult {
  const placedId = s.prepared.commit(placement, s.rotation);
  if (session !== s) return placedId ? 'placed' : 'idle'; // the commit ended the session (design replaced)
  if (!placedId) {
    cancelPlacement();
    return 'idle';
  }
  s.placed.push(placedId);
  refreshPlacement();
  return 'placed';
}

/** Re-plans after a design change (pins, slot, preview wires); cancels when the item can no longer be placed. */
export function refreshPlacement(): void {
  if (!session) return;
  if (getActiveBoard().id !== session.boardId) {
    cancelPlacement();
    return;
  }
  const prepared = PLACEMENT_TARGETS[session.kind].build(session.id, { placed: session.placed });
  if (!prepared) {
    cancelPlacement();
    return;
  }
  session.prepared = prepared;
  mountPlacementGhost(prepared);
  markPlacementSource();
  render();
  if (session.reselect) {
    session.reselect = false;
    PLACEMENT_TARGETS[session.kind].selectLast?.(session.placed);
  }
}

/** Undo / redo keep a repeat session open (§7: they remove / restore the last part); everything else cancels. */
function onDesignReplaced(reason: 'history' | undefined): void {
  if (reason === 'history' && session && PLACEMENT_TARGETS[session.kind].repeat) {
    session.reselect = true;
    return;
  }
  cancelPlacement();
}

/** Subscribes the session to the app bus (idempotent); returns the unsubscribe for tests. */
export function bindPlacementSession(): () => void {
  if (unbind) return unbind;
  bindPlacementHint(() => { cancelPlacement(); });
  const offs = [
    appBus.on('placement:request', (req) => { void requestPlacement(req); }),
    appBus.on('design:replaced', (e) => onDesignReplaced(e?.reason)),
    appBus.on('workspace:changed', () => { cancelPlacement(); }),
    appBus.on('workspace:recompute', () => refreshPlacement())
  ];
  unbind = () => {
    offs.forEach((off) => off());
    unbind = null;
  };
  return unbind;
}
