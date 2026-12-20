// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Target Registry (#70): what a placement session places. One declarative adapter per kind
// (`module` now; `discrete` follows in #71), so the session itself has no per-kind branches.
import {
  addComponent,
  getAddBlockedReason,
  getCompDef,
  getDisplayLabel,
  placePlannedComponent,
  planModulePlacement,
  prepareModulePlacement
} from '../../../core/hardware';
import { getActiveBoard } from '../../../boards';
import { boardToMaster } from '../../../core/routing';
import type { ActiveComponentInstance, ComponentDef } from '../../../types';
import { renderGhostCard } from '../component-cards';
import { computeSuggestedSlot } from '../layout';
import type { GhostPlacement, PlacementPoint, PlacementRect } from './geometry';

export type PlacementKind = 'module';

/** A preview wire from a card pin (local, unrotated card coordinates) to its planned board pin. */
export interface PreviewWire {
  local: PlacementPoint;
  /** Board pin in SVG master coordinates; `null` = no free pin (drawn as a red stub). */
  to: PlacementPoint | null;
  color: string;
}

/** A ready-to-show placement: ghost graphic, preview wires and the commit for one planned item. */
export interface PreparedPlacement {
  readonly kind: PlacementKind;
  readonly id: string;
  readonly label: string;
  readonly size: { w: number; h: number };
  /** Suggested auto-dock slot (SVG master coordinates). */
  readonly slot: PlacementRect | null;
  /** Ghost graphic in local coordinates (card at 0,0, unrotated). */
  renderGhost(): SVGGElement;
  readonly wires: readonly PreviewWire[];
  /** Commits at `placement` (one undo step); returns the new instance id, or `null` if the design no longer allows it. */
  commit(placement: GhostPlacement, rotation: number): string | null;
}

export interface PlacementTarget {
  readonly kind: PlacementKind;
  /** Loads what the ghost needs; `false` = no ghost for this id (add immediately, which also shows the usual toasts). */
  load(id: string): Promise<boolean>;
  /** Builds the placement from the current design (called again after every design change). */
  build(id: string): PreparedPlacement | null;
  /** Today's immediate add (quick add, touch, modules without a card, blocked ids for their toast). */
  addImmediately(id: string): Promise<void>;
}

const GHOST_INSTANCE_ID = 'placement-ghost';

/** Settings stay in the inspector: scroll the new (focused) module card into view and flash it. */
function revealInspectorCard(instanceId: string): void {
  window.setTimeout(() => {
    const card = document.querySelector<HTMLElement>(`.comp-card[data-card-hover="${instanceId}"]`);
    if (!card) return;
    card.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    card.classList.add('placement-flash');
    window.setTimeout(() => card.classList.remove('placement-flash'), 1400);
  }, 40);
}

function wireColorFor(pinRole: string | undefined, pinColor: string | undefined, boardPinCaps: readonly string[]): string {
  const isPowerPin = pinRole === 'POWER_5V' || pinRole === 'POWER_3V3' || pinRole === 'I2C_VCC';
  if (isPowerPin) return boardPinCaps.includes('3V3') ? '#fb923c' : '#ef4444';
  return pinColor || '#94a3b8';
}

function collectPreviewWires(def: ComponentDef, draft: ActiveComponentInstance, drawX: number, drawY: number, scale: number): PreviewWire[] {
  const board = getActiveBoard();
  const out: PreviewWire[] = [];
  for (const p of def.pins) {
    if (!(p.id in draft.pinMap)) continue;
    const anc = def.pinAnchors?.[p.id];
    if (!anc) continue;
    const [ax, ay] = Array.isArray(anc) ? anc : [anc.x, anc.y];
    const bpId = draft.pinMap[p.id];
    const bp = bpId ? board.pins[bpId] : null;
    const to = bp ? boardToMaster(bp.x, bp.y) : null;
    out.push({ local: { x: drawX + ax * scale, y: drawY + ay * scale }, to, color: wireColorFor(p.role, p.color, bp?.caps || []) });
  }
  return out;
}

function buildModulePlacement(compId: string): PreparedPlacement | null {
  const def = getCompDef(compId);
  if (!def) return null;
  const plan = planModulePlacement(compId);
  if (plan.blockedReason) return null;
  const slotBox = computeSuggestedSlot(plan.draft);
  if (!slotBox) return null;
  const size = { w: slotBox.w, h: slotBox.h };
  const ghostBox = { inst: { ...plan.draft, instanceId: GHOST_INSTANCE_ID, rotation: 0 }, side: slotBox.side, x: 0, y: 0, ...size };
  const probe = renderGhostCard(ghostBox, def);
  return {
    kind: 'module',
    id: compId,
    label: getDisplayLabel(def),
    size,
    slot: { x: slotBox.x, y: slotBox.y, ...size },
    renderGhost: () => renderGhostCard(ghostBox, def).cardG,
    wires: collectPreviewWires(def, plan.draft, probe.drawX, probe.drawY, probe.scale),
    commit(placement: GhostPlacement, rotation: number): string | null {
      // Re-plan at commit: the design may have changed while the ghost was on screen.
      const fresh = planModulePlacement(compId);
      if (fresh.blockedReason) return null;
      const inst = placePlannedComponent(fresh, { customPos: placement.customPos, rotation });
      if (inst) revealInspectorCard(inst.instanceId);
      return inst ? inst.instanceId : null;
    }
  };
}

export const MODULE_PLACEMENT_TARGET: PlacementTarget = {
  kind: 'module',
  async load(compId: string): Promise<boolean> {
    const def = getCompDef(compId);
    if (!def || def.onboardWirelessSlot || getAddBlockedReason(compId)) return false;
    const plan = await prepareModulePlacement(compId);
    return !plan.blockedReason;
  },
  build: buildModulePlacement,
  addImmediately: (compId: string) => addComponent(compId)
};

export const PLACEMENT_TARGETS: Readonly<Record<PlacementKind, PlacementTarget>> = {
  module: MODULE_PLACEMENT_TARGET
};
