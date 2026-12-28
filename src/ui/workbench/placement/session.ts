// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Session (#70–#72): the single entry point for placing a new item on the workbench.
// State machine idle → positioning → idle; the ghost follows the pointer until a click places it. Targets with
// `repeat` (discrete parts, §4.1) stay positioning after each click until Esc / ✕ Done / same item.
// A right-click (like `R`) rotates the ghost by 90°.
// Touch and keyboard (#72, §5) start the ghost at the suggested slot (or the middle of the view); one finger drags
// it, arrow keys move it by grid steps, ✓ / Enter place it.
import { getActiveBoard, getBoardGeometry } from '../../../boards';
import { GRID_SNAP } from '../../../core/constants';
import { appBus, type AppEventMap } from '../../../store/bus';
import { getCardGridSnap, getPlacedCardBounds, getVisibleCanvasCentre, panToBounds } from '../layout';
import { focusPlacementHint, type RestorePlacementFocus } from './focus';
import {
  freeStartPoint, nextRepeatPoint, resolveGhostPlacement, rotatedRectBounds, stepOffBoard,
  type GhostPlacement, type PlacementBounds, type PlacementPoint
} from './geometry';
import { clearPlacementGhost, getGhostVisualState, mountPlacementGhost, updatePlacementGhost, type GhostVisualState } from './ghost';
import { bindPlacementHint, hidePlacementHint, showPlacementHint } from './hint-bar';
import { trackPlacementInput, type PlacementInput } from './input';
import { PLACEMENT_TARGETS } from './targets';
import type { PlacementKind, PreparedPlacement } from './types';

export type { PlacementInput } from './input';

export interface PlacementRequest {
  kind?: PlacementKind;
  id: string;
  /** Today's immediate add (`Shift`+click / `Shift`+`Enter`). */
  quick?: boolean;
  /** Repeating the request for the item being positioned places it (search `Enter`) instead of cancelling. */
  repeatConfirms?: boolean;
  /** What started it (#72): mouse / pen follow the pointer; touch and keyboard start at the slot or view centre. */
  input?: PlacementInput;
  /** Mobile viewport: switch to the board view before the ghost appears. */
  mobile?: boolean;
}

/** Extra reach (SVG units) around the ghost that still grabs it with a finger. */
export const GHOST_TOUCH_PAD = 16;
/** Arrow keys with `Shift` move this many grid steps. */
export const NUDGE_BIG_STEPS = 5;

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
  /** Current input (#72); a mouse move, a finger or an arrow key switches it. */
  input: PlacementInput;
  /** Keyboard position: the suggested slot only snaps when the ghost is exactly on it (12-unit steps < 40 radius). */
  precise: boolean;
  /** Finger drag: offset from the finger to the ghost centre, so the ghost does not jump under the finger. */
  grab: PlacementPoint | null;
  mobile: boolean;
  /** Hands keyboard focus back to the source item (keyboard start only). */
  restoreFocus: RestorePlacementFocus | null;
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
  input: PlacementInput;
} | null {
  if (!session) return null;
  return {
    kind: session.kind,
    id: session.id,
    label: session.prepared.label,
    rotation: session.rotation,
    visible: session.visible,
    placed: [...session.placed],
    placement: resolveCurrent(session),
    input: session.input
  };
}

function boardBounds(): PlacementBounds {
  const geom = getBoardGeometry();
  return { minX: geom.left, minY: geom.top, maxX: geom.right, maxY: geom.bottom };
}

function resolveCurrent(s: PlacementSession): GhostPlacement {
  return resolveGhostPlacement({
    pointer: s.pointer,
    size: s.prepared.size,
    rotation: s.rotation,
    slot: s.prepared.slot,
    board: boardBounds(),
    others: [...getPlacedCardBounds(), ...(s.prepared.obstacles || [])],
    gridSnap: s.altKey ? null : getCardGridSnap(),
    snapRadius: s.precise ? 0.5 : undefined
  });
}

function boxCentre(placement: GhostPlacement): PlacementPoint {
  return { x: placement.box.x + placement.box.w / 2, y: placement.box.y + placement.box.h / 2 };
}

function render(): void {
  if (!session) return;
  const placement = session.visible ? resolveCurrent(session) : null;
  updatePlacementGhost(placement, session.rotation);
  if (placement) session.tone = getGhostVisualState(placement);
  const repeat = PLACEMENT_TARGETS[session.kind].repeat ? { placed: session.prepared.placedCount } : null;
  showPlacementHint(session.tone, session.prepared.label, repeat, session.input);
}

/** Touch / keyboard: keep the ghost on screen (it does not follow a pointer the user could move there). */
function keepGhostInView(s: PlacementSession): void {
  if (session !== s || s.input === 'pointer') return;
  panToBounds(rotatedRectBounds(resolveCurrent(s).box, s.rotation));
}

/** Without a pointer the ghost starts at the suggested slot, or — without one — in the middle of the view. */
function placeWithoutPointer(s: PlacementSession): void {
  s.pointer = s.prepared.slot ? null : freeStartPoint(getVisibleCanvasCentre(), s.prepared.size, s.rotation, boardBounds());
  s.visible = true;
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

/** Ends the session; with `restoreFocus` a keyboard session hands focus back to its source item. */
function endSession(restoreFocus = true): PlacementSession | null {
  const ended = session;
  session = null;
  clearPlacementGhost();
  hidePlacementHint();
  markPlacementSource();
  if (ended && restoreFocus) ended.restoreFocus?.();
  return ended;
}

/**
 * Cancels the open session (or a pending start) without changing the design; in repeat mode it ends the mode
 * (parts already placed stay, the last one is selected). Returns whether one was open.
 */
export function cancelPlacement(): boolean {
  requestToken++;
  const ended = endSession(false);
  if (!ended) return false;
  if (ended.placed.length) PLACEMENT_TARGETS[ended.kind].selectLast?.(ended.placed);
  // After the selection: it may re-render the palette, and focus must land on the new source item.
  ended.restoreFocus?.();
  return true;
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
  if (req.quick) {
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
  const input = req.input || 'pointer';
  // §7: on mobile the board comes first, so the ghost starts in the view the user will see.
  if (req.mobile) appBus.emit('ui:showBoard');
  const s: PlacementSession = {
    kind, id: req.id, prepared, boardId: getActiveBoard().id, rotation: prepared.startRotation ?? 0, pointer: null, visible: true, altKey: false,
    placed: [], tone: 'free', reselect: false, input, precise: input === 'keyboard', grab: null,
    mobile: Boolean(req.mobile), restoreFocus: null
  };
  session = s;
  if (input !== 'pointer') placeWithoutPointer(s);
  mountPlacementGhost(prepared);
  markPlacementSource();
  appBus.emit('tooltip:hide');
  render();
  // After render(): the hint bar is visible (focusable) only now.
  if (input === 'keyboard') s.restoreFocus = focusPlacementHint({ selector: target.sourceSelector, attr: target.sourceAttr, id: req.id });
  keepGhostInView(s);
}

/**
 * Moves the ghost to `pt` (SVG master coordinates; mouse / pen), or hides it with `null` (pointer left the canvas).
 * A touch or keyboard ghost has no pointer to follow back, so it stays visible.
 */
export function movePlacement(pt: PlacementPoint | null, altKey = false): void {
  if (!session) return;
  if (pt) {
    session.pointer = pt;
    session.visible = true;
    session.input = 'pointer';
    session.precise = false;
    session.grab = null;
  } else if (session.input === 'pointer') {
    session.visible = false;
  } else {
    return;
  }
  session.altKey = altKey;
  render();
}

/** A finger touched the canvas: a mouse ghost (maybe hidden off-canvas) becomes a touch ghost with ✓ / ✕. */
export function notePlacementTouch(): void {
  const s = session;
  if (!s || s.input === 'touch') return;
  const wasHidden = !s.visible;
  s.input = 'touch';
  s.precise = false;
  if (wasHidden) placeWithoutPointer(s);
  render();
  if (wasHidden) keepGhostInView(s);
}

/** Whether `pt` (SVG master coordinates) is on the visible ghost, with some extra reach for a finger. */
export function hitsPlacementGhost(pt: PlacementPoint, pad = GHOST_TOUCH_PAD): boolean {
  if (!session || !session.visible) return false;
  const b = rotatedRectBounds(resolveCurrent(session).box, session.rotation);
  return pt.x >= b.minX - pad && pt.x <= b.maxX + pad && pt.y >= b.minY - pad && pt.y <= b.maxY + pad;
}

/** One-finger drag (#72): starts when `pt` is on the ghost; returns whether it did (otherwise the finger pans). */
export function beginPlacementDrag(pt: PlacementPoint): boolean {
  const s = session;
  if (!s || !hitsPlacementGhost(pt)) return false;
  const centre = boxCentre(resolveCurrent(s));
  s.grab = { x: centre.x - pt.x, y: centre.y - pt.y };
  s.input = 'touch';
  s.precise = false;
  render();
  return true;
}

export function dragPlacement(pt: PlacementPoint): void {
  const s = session;
  if (!s || !s.grab) return;
  s.pointer = { x: pt.x + s.grab.x, y: pt.y + s.grab.y };
  s.visible = true;
  render();
}

export function endPlacementDrag(): void {
  if (session) session.grab = null;
}

/** Arrow keys (#72): move the ghost by `dx` / `dy` grid steps (`big` = 5 steps); the view follows. */
export function nudgePlacement(dx: number, dy: number, big = false): void {
  const s = session;
  if (!s) return;
  const step = getCardGridSnap() ?? GRID_SNAP;
  const k = (big ? NUDGE_BIG_STEPS : 1) * step;
  // From the slot centre (or the pointer) rather than the snapped box, so stepping back lands exactly on the slot.
  const base = s.pointer ?? (s.prepared.slot
    ? { x: s.prepared.slot.x + s.prepared.slot.w / 2, y: s.prepared.slot.y + s.prepared.slot.h / 2 }
    : boxCentre(resolveCurrent(s)));
  s.pointer = { x: base.x + dx * k, y: base.y + dy * k };
  s.input = 'keyboard';
  s.precise = true;
  s.visible = true;
  s.altKey = false;
  render();
  keepGhostInView(s);
}

export function rotatePlacement(deltaDeg = 90): void {
  if (!session) return;
  const wasFree = !resolveCurrent(session).blocked;
  session.rotation = (((Math.round((session.rotation + deltaDeg) / 90) * 90) % 360) + 360) % 360;
  if (wasFree && session.input === 'touch') {
    // Nothing follows a finger that is up: a turn into the board would leave ✓ disabled (#95)
    const turned = resolveCurrent(session);
    if (turned.blocked) {
      session.pointer = stepOffBoard(turned.box, session.rotation, boardBounds());
      keepGhostInView(session);
    }
  }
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
  const focus = session.input === 'keyboard';
  // A keyboard placement hands focus to the new inspector card instead of back to the catalog item.
  const ended = endSession(!focus);
  if (!ended) return 'idle';
  requestToken++;
  const instanceId = ended.prepared.commit(placement, ended.rotation, { focus, mobile: ended.mobile });
  // The design changed so that it is no longer allowed (e.g. maximum reached): the immediate add shows why.
  if (!instanceId) {
    ended.restoreFocus?.();
    void PLACEMENT_TARGETS[ended.kind].addImmediately(ended.id);
  }
  return 'placed';
}

function placeAndRepeat(s: PlacementSession, placement: GhostPlacement): PlaceResult {
  const placedId = s.prepared.commit(placement, s.rotation, { mobile: s.mobile });
  if (session !== s) return placedId ? 'placed' : 'idle'; // the commit ended the session (design replaced)
  if (!placedId) {
    cancelPlacement();
    return 'idle';
  }
  s.placed.push(placedId);
  // Touch ✓ / keyboard Enter: the next ghost waits on the next grid position instead of on top of this part.
  if (s.input !== 'pointer') {
    s.pointer = nextRepeatPoint(placement.box, s.rotation, getCardGridSnap() ?? GRID_SNAP, boardBounds());
    s.visible = true;
  }
  refreshPlacement();
  keepGhostInView(s);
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
function onDesignReplaced(reason: AppEventMap['design:replaced']['reason']): void {
  if (reason === 'history' && session && PLACEMENT_TARGETS[session.kind].repeat) {
    session.reselect = true;
    return;
  }
  cancelPlacement();
}

/** Subscribes the session to the app bus (idempotent); returns the unsubscribe for tests. */
export function bindPlacementSession(): () => void {
  if (unbind) return unbind;
  trackPlacementInput();
  bindPlacementHint(() => { cancelPlacement(); }, () => { placeGhost(null); }, () => rotatePlacement(90));
  const offs = [
    appBus.on('placement:request', (req) => { void requestPlacement(req); }),
    appBus.on('design:replaced', ({ reason }) => onDesignReplaced(reason)),
    appBus.on('workspace:changed', () => { cancelPlacement(); }),
    appBus.on('workspace:recompute', () => refreshPlacement())
  ];
  unbind = () => {
    offs.forEach((off) => off());
    unbind = null;
  };
  return unbind;
}
