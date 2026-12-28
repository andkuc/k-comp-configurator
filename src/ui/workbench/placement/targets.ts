// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Target Registry (#70–#72): what a placement session places. One declarative adapter per kind
// (`module` here, `discrete` in target-discrete.ts), so the session itself has no per-kind branches.
import { getAddBlockedReason, getCompDef, getDisplayLabel } from '../../../core/hardware';
import { getActiveBoard } from '../../../boards';
import { state } from '../../../core/state';
import { t } from '../../../i18n/index';
import { appBus } from '../../../store/bus';
import { addComponent, placePlannedComponent, planModulePlacement, prepareModulePlacement } from '../../../store/project';
import { boardToMaster } from '../../../core/routing';
import type { ActiveComponentInstance, ComponentDef } from '../../../types';
import { renderGhostCard } from '../component-cards';
import { computeSuggestedSlot } from '../layout';
import { focusElement } from './focus';
import type { GhostPlacement } from './geometry';
import { DISCRETE_PLACEMENT_TARGET } from './target-discrete';
import type { PlacementCommitOptions, PlacementKind, PlacementTarget, PreparedPlacement, PreviewWire } from './types';

export type { PlacementBuildContext, PlacementKind, PlacementTarget, PreparedPlacement, PreviewWire } from './types';

const GHOST_INSTANCE_ID = 'placement-ghost';

/**
 * Settings stay in the inspector: scroll the new (focused) module card into view and flash it; after a keyboard
 * placement (#72) the card also takes the focus.
 */
function revealInspectorCard(instanceId: string, focus = false): void {
  window.setTimeout(() => {
    const card = document.querySelector<HTMLElement>(`.comp-card[data-card-hover="${instanceId}"]`);
    if (!card) return;
    card.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    card.classList.add('placement-flash');
    window.setTimeout(() => card.classList.remove('placement-flash'), 1400);
    if (focus) focusElement(card);
  }, 40);
}

/** Mobile (§3.2): the view stays on the board; the toast offers a jump to the inspector card. */
function offerInspectorJump(instanceId: string, name: string, focus: boolean): void {
  appBus.emit('ui:toast', {
    msg: t('placement.placedMobile', { name }),
    opts: {
      actionLabel: t('placement.openSettings'),
      onAction: () => {
        appBus.emit('ui:setMobileView', { view: 'wiring' });
        revealInspectorCard(instanceId, focus);
      }
    }
  });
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
    placedCount: 0,
    commit(placement: GhostPlacement, rotation: number, opts: PlacementCommitOptions = {}): string | null {
      // Re-plan at commit: the design may have changed while the ghost was on screen.
      const fresh = planModulePlacement(compId);
      if (fresh.blockedReason) return null;
      const inst = placePlannedComponent(fresh, { customPos: placement.customPos, rotation });
      if (!inst) return null;
      // A missing pin keeps its own toast (it names the pins); otherwise mobile gets the jump to the inspector.
      if (opts.mobile && !fresh.unassignedPins.length) offerInspectorJump(inst.instanceId, getDisplayLabel(def), Boolean(opts.focus));
      else revealInspectorCard(inst.instanceId, Boolean(opts.focus));
      return inst.instanceId;
    }
  };
}

export const MODULE_PLACEMENT_TARGET: PlacementTarget = {
  kind: 'module',
  repeat: false,
  sourceSelector: '.cat-item[data-add]',
  sourceAttr: 'data-add',
  async load(compId: string): Promise<boolean> {
    const def = getCompDef(compId);
    if (!def || def.onboardWirelessSlot || getAddBlockedReason(state, compId)) return false;
    const plan = await prepareModulePlacement(compId);
    return !plan.blockedReason;
  },
  build: buildModulePlacement,
  addImmediately: (compId: string) => addComponent(compId)
};

export const PLACEMENT_TARGETS: Readonly<Record<PlacementKind, PlacementTarget>> = {
  module: MODULE_PLACEMENT_TARGET,
  discrete: DISCRETE_PLACEMENT_TARGET
};
