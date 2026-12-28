// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Instance Planner (#69): plans a module instance (I2C header & address, power and signal pins)
// without touching the design, and applies a finished plan. No toasts, no bus events, no undo snapshots.
import { boardOf } from '../../boards';
import type {
  ActiveComponentInstance, ComponentDef, ComponentPinSpec, DeepReadonly, Design, EditableDesign, EditableInstance
} from '../../types';
import { canAddComponent, getCompDef, getInstanceAddress, isOptionalPin } from './catalog-queries';
import { applyI2CHeaderMapping, connectWithoutAsking } from './pin-allocator';
import { pickBestSharedPin, pickDefaultI2CHeader } from './pin-choice';

export interface PlanComponentOptions {
  i2cHeader?: string | null;
  i2cAddrOverride?: string | null;
  pinOverrides?: Record<string, string>;
}

/** The planner also says which number the new module gets. */
type PlannerDesign = Design & { readonly nextInst: number };

export type PlanBlockedReason = 'unknown-component' | 'max-per-design' | 'slot-unsupported';

/** A pin of an already placed instance that the plan moves (borrowed I2C header GND/VCC handed back). */
export interface PlannedPinRelocation {
  instanceId: string;
  compPinId: string;
  from: string | null;
  to: string | null;
}

export interface PlannedComponentInstance {
  draft: EditableInstance;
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
  customPos?: EditableInstance['customPos'];
  rotation?: number;
}

/** Why `compId` cannot be added to the design right now, or `null` when it can. */
export function getAddBlockedReason(design: Design, compId: string): PlanBlockedReason | null {
  const def = getCompDef(compId);
  if (!def) return 'unknown-component';
  if (!canAddComponent(design, compId)) return 'max-per-design';
  if (def.onboardWirelessSlot && !boardOf(design).capabilities.hasWirelessSlot) return 'slot-unsupported';
  return null;
}

/** Wires (or frees) the I2C address config pin of `inst` for the chosen address option. Mutates `inst` only. */
export function applyI2cConfigPinForAddress(design: Design, inst: EditableInstance, addr: string): void {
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

  const vccRole = boardOf(design).electrical.logicVoltage < 5 ? 'POWER_3V3' : 'POWER_5V';
  const best = pickBestSharedPin(design, opt.tieTo === 'VCC' ? vccRole : 'GND', { pin: { instanceId: inst.instanceId, compPinId: cfgPinId } });
  if (best) {
    inst.pinMap[cfgPinId] = best;
    if (inst.attachments) delete inst.attachments[cfgPinId];
  }
}

/** The read-only types protect the design; a copy of it may be changed. */
const copyToEdit = <T extends object>(original: DeepReadonly<T>): T => structuredClone(original) as T;

/** Adds the module to `design` first: its own wires count like those of the others, so no two of them share a pin without need. */
function allocateDraft(
  design: EditableDesign & PlannerDesign,
  def: ComponentDef,
  opts: PlanComponentOptions
): { draft: EditableInstance; unassignedPins: ComponentPinSpec[] } {
  const board = boardOf(design);
  const inst: EditableInstance = {
    instanceId: 'inst_' + design.nextInst,
    compId: def.id,
    i2cHeader: null,
    i2cAddrOverride: opts.i2cAddrOverride || null,
    pinMap: {},
    attachments: {},
    customPos: null,
    rotation: 0
  };
  const others = [...design.active];
  design.active.push(inst);

  if (def.i2cHeaderSelectable) {
    const chosenHdr = (opts.i2cHeader && board.i2cHeaders?.[opts.i2cHeader])
      ? opts.i2cHeader
      : pickDefaultI2CHeader(design);
    if (chosenHdr) applyI2CHeaderMapping(design, inst, def, chosenHdr);
  }

  // A 2nd configurable I2C module whose default address is already used gets a free alternative address.
  if (!inst.i2cAddrOverride && def.i2cAddrOptions && def.i2cAddrOptions.length > 1) {
    const usedAddrs = new Set(
      others.map((a) => getInstanceAddress(design, a)).filter((x): x is string => Boolean(x))
    );
    if (def.i2cAddr && usedAddrs.has(def.i2cAddr)) {
      const freeOpt = def.i2cAddrOptions.find((o) => !usedAddrs.has(o.addr));
      if (freeOpt) inst.i2cAddrOverride = freeOpt.addr;
    }
  }

  const unassignedPins: ComponentPinSpec[] = [];
  for (const spec of def.pins) {
    if (inst.pinMap[spec.id]) continue;
    // Explicit pin overrides win even for optional/config pins (e.g. presets).
    const override = opts.pinOverrides?.[spec.id];
    if (override && board.pins[override]) {
      inst.pinMap[spec.id] = override;
      continue;
    }
    // Optional & config pins stay un-wired by default for clean, clutter-free boards.
    if (isOptionalPin(spec)) continue;

    if (!connectWithoutAsking(design, inst, def, spec) && spec.selectable) {
      inst.pinMap[spec.id] = null;
      unassignedPins.push(spec);
    }
  }

  // Wire the config pin if an alternative I2C address was chosen.
  if (inst.i2cAddrOverride && def.i2cAddrOptions?.length) {
    applyI2cConfigPinForAddress(design, inst, inst.i2cAddrOverride);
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
 * Plans a new instance of `compId`: header, address, power and signal pins exactly as `addComponent()` assigns them. The I2C
 * header mapping may hand borrowed GND/VCC pins of other instances back to the power rail, so it works on a list of its own and
 * returns those moves as `relocations`; `design` stays as it is.
 */
export function planComponentInstance(
  design: PlannerDesign,
  compId: string,
  opts: PlanComponentOptions = {}
): ComponentInstancePlan {
  const blockedReason = getAddBlockedReason(design, compId);
  const def = getCompDef(compId);
  if (blockedReason || !def) {
    return { draft: null, unassignedPins: [], relocations: [], blockedReason: blockedReason || 'unknown-component' };
  }

  const active = copyToEdit<EditableInstance[]>(design.active);
  const { draft, unassignedPins } = allocateDraft({ ...design, active }, def, opts);
  return { draft, unassignedPins, relocations: diffRelocations(design.active, active) };
}

/**
 * Applies a plan to `design`: moves the relocated pins, appends the instance with the next instance id and the
 * given placement. Plain data mutation for an edit of `changeProject()`; focus and bus events stay with the caller.
 * A relocation whose pin changed since planning is skipped (re-plan when the design changed in between).
 */
export function applyPlannedInstance(
  design: EditableDesign & { nextInst: number },
  planned: PlannedComponentInstance,
  placement: PlacementOptions = {}
): EditableInstance {
  for (const r of planned.relocations) {
    const other = design.active.find((a) => a.instanceId === r.instanceId);
    if (other && (other.pinMap[r.compPinId] ?? null) === r.from) other.pinMap[r.compPinId] = r.to;
  }
  const { draft } = planned;
  const attachments = Object.fromEntries(
    Object.entries(draft.attachments || {}).map(([pinId, att]) => [pinId, { ...att }])
  );
  const inst: EditableInstance = {
    ...draft,
    instanceId: 'inst_' + design.nextInst++,
    pinMap: { ...draft.pinMap },
    attachments,
    customPos: placement.customPos ?? draft.customPos,
    rotation: placement.rotation ?? draft.rotation
  };
  design.active.push(inst);
  return inst;
}
