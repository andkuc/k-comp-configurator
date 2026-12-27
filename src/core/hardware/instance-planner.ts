// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Instance Planner (#69): plans a module instance (I2C header & address, power and signal pins)
// without touching the design, and applies a finished plan. No toasts, no bus events, no undo snapshots.
import { getActiveBoard } from '../../boards';
import type { ActiveComponentInstance, ComponentDef, ComponentPinSpec, WorkbenchState } from '../../types';
import { canAddComponent, getCompDef, getInstanceAddress, isOptionalPin, moduleSupports3v3 } from './catalog-queries';
import { isFreePin } from './circuit-pins';
import { applyI2CHeaderMapping, getSuitableBoardPins, pickBestSharedPin, pickDefaultI2CHeader } from './pin-allocator';

export interface PlanComponentOptions {
  i2cHeader?: string | null;
  i2cAddrOverride?: string | null;
  pinOverrides?: Record<string, string>;
}

/**
 * The design slice the planner reads and `applyPlannedInstance()` writes. Pass the `core/state` singleton:
 * the pin allocator reads the same live design, so any other object would give inconsistent plans.
 */
export type PlannerDesign = Pick<WorkbenchState, 'active' | 'nextInst' | 'focusedId' | 'powerRailMode'>;

export type PlanBlockedReason = 'unknown-component' | 'max-per-design' | 'slot-unsupported';

/** A pin of an already placed instance that the plan moves (borrowed I2C header GND/VCC handed back). */
export interface PlannedPinRelocation {
  instanceId: string;
  compPinId: string;
  from: string | null;
  to: string | null;
}

export interface PlannedComponentInstance {
  draft: ActiveComponentInstance;
  /** Required selectable pins without a free board pin (left `null` in `draft.pinMap`). */
  unassignedPins: ComponentPinSpec[];
  relocations: PlannedPinRelocation[];
  blockedReason?: undefined;
}

export interface BlockedComponentPlan {
  draft: null;
  unassignedPins: [];
  relocations: [];
  blockedReason: PlanBlockedReason;
}

export type ComponentInstancePlan = PlannedComponentInstance | BlockedComponentPlan;

export interface PlacementOptions {
  customPos?: ActiveComponentInstance['customPos'];
  rotation?: number;
}

/** Why `compId` cannot be added to the current design right now, or `null` when it can. */
export function getAddBlockedReason(compId: string): PlanBlockedReason | null {
  const def = getCompDef(compId);
  if (!def) return 'unknown-component';
  if (!canAddComponent(compId)) return 'max-per-design';
  if (def.onboardWirelessSlot && !getActiveBoard().capabilities.hasWirelessSlot) return 'slot-unsupported';
  return null;
}

/** Wires (or frees) the I2C address config pin of `inst` for the chosen address option. Mutates `inst` only. */
export function applyI2cConfigPinForAddress(inst: ActiveComponentInstance, addr: string): void {
  const def = getCompDef(inst.compId);
  if (!def || !def.i2cAddrOptions?.length) return;
  const opt = def.i2cAddrOptions.find((o) => o.addr.toLowerCase() === addr.toLowerCase());
  if (!opt || !opt.configPin) return;
  const cfgPinId = opt.configPin;

  if (!opt.tieTo || opt.tieTo === 'NONE') {
    delete inst.pinMap[cfgPinId];
    if (inst.attachments) delete inst.attachments[cfgPinId];
    return;
  }

  const board = getActiveBoard();
  let targetRole: 'GND' | 'POWER_3V3' | 'POWER_5V' = 'GND';
  if (opt.tieTo === 'VCC') {
    targetRole = board.electrical.logicVoltage < 5 ? 'POWER_3V3' : 'POWER_5V';
  }
  const best = pickBestSharedPin(targetRole, null, null, inst.instanceId, cfgPinId);
  if (best) {
    inst.pinMap[cfgPinId] = best;
    if (inst.attachments) delete inst.attachments[cfgPinId];
  }
}

function isSharedPowerRole(role: string | undefined): role is 'GND' | 'POWER_5V' | 'POWER_3V3' | 'RESET' {
  return role === 'GND' || role === 'POWER_5V' || role === 'POWER_3V3' || role === 'RESET';
}

function allocateDraft(
  design: PlannerDesign,
  compId: string,
  def: ComponentDef,
  opts: PlanComponentOptions
): { draft: ActiveComponentInstance; unassignedPins: ComponentPinSpec[] } {
  const board = getActiveBoard();
  const inst: ActiveComponentInstance = {
    instanceId: 'inst_' + design.nextInst,
    compId,
    i2cHeader: null,
    i2cAddrOverride: opts.i2cAddrOverride || null,
    pinMap: {},
    attachments: {},
    customPos: null,
    rotation: 0
  };

  if (def.i2cHeaderSelectable) {
    const chosenHdr = (opts.i2cHeader && board.i2cHeaders?.[opts.i2cHeader])
      ? opts.i2cHeader
      : pickDefaultI2CHeader();
    if (chosenHdr) applyI2CHeaderMapping(inst, def, chosenHdr);
  }

  // A 2nd configurable I2C module whose default address is already used gets a free alternative address.
  if (!inst.i2cAddrOverride && def.i2cAddrOptions && def.i2cAddrOptions.length > 1) {
    const usedAddrs = new Set(
      design.active.map((a) => getInstanceAddress(a)).filter((x): x is string => Boolean(x))
    );
    if (def.i2cAddr && usedAddrs.has(def.i2cAddr)) {
      const freeOpt = def.i2cAddrOptions.find((o) => !usedAddrs.has(o.addr));
      if (freeOpt) inst.i2cAddrOverride = freeOpt.addr;
    }
  }

  const unassignedPins: ComponentPinSpec[] = [];
  const pickedThisInst = new Set<string>();
  const is3v3Board = board.electrical.logicVoltage < 5;

  for (const p of def.pins) {
    if (inst.pinMap[p.id]) continue;
    // Explicit pin overrides win even for optional/config pins (e.g. presets).
    const override = opts.pinOverrides?.[p.id];
    if (override && board.pins[override]) {
      inst.pinMap[p.id] = override;
      pickedThisInst.add(override);
      continue;
    }
    // Optional & config pins stay un-wired by default for clean, clutter-free boards.
    if (isOptionalPin(p)) continue;

    if (p.fixedPin && board.pins[p.fixedPin]) {
      inst.pinMap[p.id] = p.fixedPin;
      continue;
    }
    if (p.defaultPin || isSharedPowerRole(p.role)) {
      let targetRole = p.role;
      if (is3v3Board && p.role === 'POWER_5V' && moduleSupports3v3(def)) {
        targetRole = 'POWER_3V3';
      }
      if (isSharedPowerRole(targetRole)) {
        const best = pickBestSharedPin(targetRole, p.defaultPin || null, pickedThisInst, inst.instanceId, p.id);
        inst.pinMap[p.id] = best;
        if (design.powerRailMode === 'rail' && board.breadboard && inst.attachments) {
          inst.attachments[p.id] = { kind: 'board-breadboard', forceRail: true };
        }
        if (best) pickedThisInst.add(best);
        continue;
      }
      if (p.defaultPin && board.pins[p.defaultPin]) {
        inst.pinMap[p.id] = p.defaultPin;
        continue;
      }
    }
    if (p.selectable) {
      const cands = getSuitableBoardPins(p, inst.instanceId, p.id, def).filter((c) => c.shared || !pickedThisInst.has(c.id));
      const trulyFree = cands.find(isFreePin);
      if (trulyFree) {
        inst.pinMap[p.id] = trulyFree.id;
        if (!trulyFree.shared) pickedThisInst.add(trulyFree.id);
      } else {
        inst.pinMap[p.id] = null;
        unassignedPins.push(p);
      }
    }
  }

  // Wire the config pin if an alternative I2C address was chosen.
  if (inst.i2cAddrOverride && def.i2cAddrOptions?.length) {
    applyI2cConfigPinForAddress(inst, inst.i2cAddrOverride);
  }
  return { draft: inst, unassignedPins };
}

function diffRelocations(
  live: readonly ActiveComponentInstance[],
  sandbox: readonly ActiveComponentInstance[]
): PlannedPinRelocation[] {
  const out: PlannedPinRelocation[] = [];
  live.forEach((inst, i) => {
    const next = sandbox[i].pinMap;
    for (const compPinId of Object.keys(next)) {
      const from = inst.pinMap[compPinId] ?? null;
      const to = next[compPinId] ?? null;
      if (from !== to) out.push({ instanceId: inst.instanceId, compPinId, from, to });
    }
  });
  return out;
}

/**
 * Plans a new instance of `compId` for the current design: header, address, power and signal pins exactly as
 * `addComponent()` assigns them. Leaves `design` unchanged: the I2C header mapping may hand borrowed GND/VCC pins
 * of other instances back to the power rail, so allocation runs against `pinMap` copies (swapped into
 * `design.active` synchronously and always restored) and those moves are returned as `relocations`.
 */
export function planComponentInstance(
  design: PlannerDesign,
  compId: string,
  opts: PlanComponentOptions = {}
): ComponentInstancePlan {
  const blockedReason = getAddBlockedReason(compId);
  const def = getCompDef(compId);
  if (blockedReason || !def) {
    return { draft: null, unassignedPins: [], relocations: [], blockedReason: blockedReason || 'unknown-component' };
  }

  const live = design.active;
  const sandbox = live.map((inst) => ({ ...inst, pinMap: { ...inst.pinMap } }));
  design.active = sandbox;
  try {
    const { draft, unassignedPins } = allocateDraft(design, compId, def, opts);
    return { draft, unassignedPins, relocations: diffRelocations(live, sandbox) };
  } finally {
    design.active = live;
  }
}

/**
 * Applies a plan to `design`: moves the relocated pins, appends the instance with the next instance id and the
 * given placement, and focuses it. Plain data mutation; undo snapshots and bus events stay with the caller.
 * A relocation whose pin changed since planning is skipped (re-plan when the design changed in between).
 */
export function applyPlannedInstance(
  design: PlannerDesign,
  planned: PlannedComponentInstance,
  placement: PlacementOptions = {}
): ActiveComponentInstance {
  for (const r of planned.relocations) {
    const other = design.active.find((a) => a.instanceId === r.instanceId);
    if (other && (other.pinMap[r.compPinId] ?? null) === r.from) other.pinMap[r.compPinId] = r.to;
  }
  const { draft } = planned;
  const attachments = Object.fromEntries(
    Object.entries(draft.attachments || {}).map(([pinId, att]) => [pinId, { ...att }])
  );
  const inst: ActiveComponentInstance = {
    ...draft,
    instanceId: 'inst_' + design.nextInst++,
    pinMap: { ...draft.pinMap },
    attachments,
    customPos: placement.customPos ?? draft.customPos,
    rotation: placement.rotation ?? draft.rotation
  };
  design.active.push(inst);
  design.focusedId = inst.instanceId;
  return inst;
}
