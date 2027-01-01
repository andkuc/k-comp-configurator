// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Deterministic Hardware + CircuitDocument -> ShieldDocument Live-Sync Engine (100% DOM-Free)
import {
  type ActiveComponentInstance,
  type BoardProfile,
  type CatalogData,
  type CircuitDocument,
  type CircuitPartInstance,
  type ComponentDef,
  type FootprintDef,
  type PlacedShieldPart,
  type ShieldDocument,
  type ShieldModuleMountMode,
  type ShieldNetDef
} from '../../types';
import { resolveBoardNet } from '../board-nets';
import { keepParts } from './circuit-nets';
import { listLoadCurrents } from './load-currents';
import { isRequiredPin } from '../pin-tiers';
import { listModuleLoads, listOwnSupplyNets, type OwnSupplyNet } from '../power';
import {
  allocateNextRefDes,
  buildCableBreakoutFootprint,
  createShieldFromBoard,
  ensurePhysicalModuleFootprint,
  ensurePinRowModuleFootprint,
  getCachedFootprintDef,
  getFootprintDef,
  isMechanicalRole,
  mmToUm,
  moduleMountModes,
  registerDynamicFootprint,
  resolveEffectiveOutline,
  resolveMountMode,
  syncBoardBaseHeaders
} from '../shield';
import {
  getDiscretePartDef,
  isOffBoardPart,
  mapLogicalPinsToFootprintPads,
  resolvePartPackageId
} from './parts-registry';
import { createPlacementArea, placeNewParts, type PlacementBoxUm } from './shield-placement';

export interface ShieldSyncInput {
  readonly board: BoardProfile;
  readonly catalog: CatalogData;
  readonly activeModules: ReadonlyArray<ActiveComponentInstance>;
  readonly circuit?: CircuitDocument | null;
  readonly existingShield?: ShieldDocument | null;
  /** What the board draws, with all that hangs on it: the nets between a battery and the board carry it. Without it only the loads count that hang on the circuit. */
  readonly boardMa?: number;
  /** Keep batteries, adapters and modules in a slot of the board: only for the schematic, which draws the whole circuit. */
  readonly includeOffBoard?: boolean;
}

function ensureSyncedModuleFootprint(
  def: ComponentDef,
  pinNames: ReadonlyArray<string>,
  mode: ShieldModuleMountMode
): FootprintDef {
  if (mode === 'cable-breakout') {
    const sig = pinNames.map((p) => p.replace(/[^A-Za-z0-9]/g, '')).join('-');
    const fpId = `ModCable_${def.id}_${sig}_${pinNames.length}p`;
    const cable = getCachedFootprintDef(fpId);
    return cable || registerDynamicFootprint({ ...buildCableBreakoutFootprint(fpId, def.name, pinNames), mountModes: moduleMountModes(def) });
  }
  const isDirectSolder = mode === 'solder-on-shield';
  const bridge = def.shieldBridge;
  const phys = bridge?.physicalMm;
  if (!isDirectSolder && bridge?.socketFootprintId && !phys) {
    const existing = getFootprintDef(bridge.socketFootprintId);
    if (existing) return existing;
  }

  // Exact physical breakout footprint when module.json defines real physical pin coordinates (flat or upright)
  if (phys?.pins && phys.pins.length > 0) return ensurePhysicalModuleFootprint(def, phys, isDirectSolder);
  return ensurePinRowModuleFootprint(def, pinNames, isDirectSolder);
}

/** Whether a part belongs to the Shield itself and stays, whatever the Hardware view has. */
function isOwnPart(part: PlacedShieldPart): boolean {
  return !part.sourceCircuitPartId && !part.sourceModuleInstanceId && isMechanicalRole(part.role);
}

/**
 * A connector for a battery and the plug of a servo are both a `J`. The name in the circuit is the one that parts list and
 * wiring use, so the plug gives way when such a part is new. Names that were there before stay.
 */
function renameModules(parts: PlacedShieldPart[], newParts: Set<PlacedShieldPart>, doc: ShieldDocument): void {
  const taken = new Set([...newParts].filter((p) => p.sourceCircuitPartId).map((p) => p.refDes));
  parts.forEach((part, i) => {
    if (part.role !== 'module-bridge' || !taken.has(part.refDes)) return;
    const renamed = { ...part, refDes: allocateNextRefDes({ ...doc, parts }, part.refDes.replace(/\d+$/, '')) };
    if (newParts.delete(part)) newParts.add(renamed);
    parts[i] = renamed;
  });
}

/** The net of a module pin: that of its board pin, or for a servo or motor with a supply of its own one of the circuit. */
function netOfModulePin(board: BoardProfile, own: CircuitDocument | null, inst: ActiveComponentInstance, pinId: string): string | null {
  const netId = inst.supplyNets?.[pinId];
  if (netId) return own?.nets.some((n) => n.id === netId) ? netId : null;
  const boardPin = inst.pinMap[pinId];
  return boardPin ? resolveBoardNet(board, boardPin).id : null;
}

function toShieldNet(cn: CircuitDocument['nets'][number], prev: ShieldNetDef | undefined, supply: OwnSupplyNet | undefined, maxCurrentMa = 0): ShieldNetDef {
  return {
    id: cn.id,
    label: cn.label,
    kind: supply ? 'power' : cn.kind,
    scope: cn.scope === 'board' ? 'board' : 'shield-internal',
    boardPinIds: [...cn.boardPinIds],
    ...(cn.nominalVoltageV !== undefined ? { nominalVoltageV: cn.nominalVoltageV } : {}),
    ...supply,
    ...(maxCurrentMa > 0 ? { maxCurrentMa } : {}),
    ...(prev?.traceWidthOverrideUm !== undefined ? { traceWidthOverrideUm: prev.traceWidthOverrideUm } : {})
  };
}

/** A new part has no place yet: it gets one when it is known which parts keep theirs (#166). */
const NO_PLACE_YET = { xUm: 0, yUm: 0, rotationDeg: 0, side: 'top' } as const;

/**
 * The part of a module on the Shield, with footprint, name and nets of today: `existing` keeps its place, its side and its
 * mount mode, without one it is new. `null` for a module that is not on the Shield.
 */
function toModulePart(
  input: ShieldSyncInput,
  def: ComponentDef,
  inst: ActiveComponentInstance,
  own: CircuitDocument | null,
  existing: PlacedShieldPart | undefined,
  nextRefDes: (prefix: string) => string
): PlacedShieldPart | null {
  const netOfPin = (pinId: string): string | null => netOfModulePin(input.board, own, inst, pinId);
  const wiredPins = def.pins.filter((p) => netOfPin(p.id) !== null);
  const usedPins = wiredPins.length > 0 ? wiredPins : def.pins.filter((p) => p.tier === 'config' || isRequiredPin(p));
  // A mode that the module does not have becomes its default one (#175)
  const mode = resolveMountMode(def, existing?.moduleBridgeMode) ?? (input.includeOffBoard ? 'cable-breakout' : null);
  if (usedPins.length === 0 || !mode) return null;

  // A cable has the order of the pins on the module, when that is known: a straight 1:1 ribbon.
  const physPins = def.shieldBridge?.physicalMm?.pins ?? [];
  const rank = (pinId: string): number => {
    const at = physPins.findIndex((p) => p.id === pinId);
    return at === -1 ? physPins.length : at;
  };
  const pinIds = usedPins.map((p) => p.id);
  if (mode === 'cable-breakout') pinIds.sort((a, b) => rank(a) - rank(b));
  const fp = ensureSyncedModuleFootprint(def, pinIds, mode);

  const hasPinTable = mode !== 'cable-breakout' && physPins.length > 0;
  const padIds = new Set(fp.pads.map((pad) => pad.id));
  const padNets: Record<string, string> = {};
  pinIds.forEach((pinId, i) => {
    const netId = netOfPin(pinId);
    if (netId && (!hasPinTable || padIds.has(pinId))) padNets[hasPinTable ? pinId : String(i + 1)] = netId;
  });

  const synced = {
    footprintId: fp.id,
    valueLabel: def.name,
    sourceModuleCompId: def.id,
    sourceModuleInstanceId: inst.instanceId,
    moduleBridgeMode: mode,
    padNets
  };
  return existing
    ? { ...existing, ...synced }
    : { id: `mod_${inst.instanceId}`, refDes: nextRefDes(fp.refPrefix), ...NO_PLACE_YET, role: 'module-bridge', ...synced };
}

/** The part of a circuit part on the Shield: `existing` keeps its place, its side and the package chosen there, without one it is new. */
function toCircuitPart(circuit: CircuitDocument, cPart: CircuitPartInstance, existing: PlacedShieldPart | undefined): PlacedShieldPart {
  const { partDefId, params } = cPart;
  const footprintId = resolvePartPackageId(
    { partDefId, preferredPackageId: existing?.footprintId || cPart.preferredPackageId, params },
    circuit.customParts,
    circuit.customFootprints
  );
  const synced = {
    refDes: cPart.refDes,
    footprintId,
    valueLabel: cPart.valueLabel,
    partDefId,
    sourceCircuitPartId: cPart.id,
    padNets: mapLogicalPinsToFootprintPads(getDiscretePartDef(partDefId, circuit.customParts), footprintId, cPart.pinNets),
    electricalParams: { ...params }
  };
  return existing
    ? { ...existing, ...synced }
    : { id: cPart.id, ...NO_PLACE_YET, role: footprintId === 'TestPoint_1mm' ? 'testpoint' : 'discrete', ...synced };
}

/** The nets of the Shield with those of the circuit as they are today. A trace width that was set by hand stays. */
function mergeNets(
  before: ReadonlyArray<ShieldNetDef>,
  parts: ReadonlyArray<PlacedShieldPart>,
  own: CircuitDocument | null,
  circuit: CircuitDocument | null,
  supplied: ReadonlyMap<string, OwnSupplyNet>,
  currents: ReadonlyMap<string, number>
): ShieldNetDef[] {
  const netMap = new Map(before.map((n) => [n.id, n]));
  const onPads = new Set(parts.flatMap((p) => Object.values(p.padNets)));
  const onShield = new Set(circuit?.nets.map((n) => n.id));
  for (const n of own?.nets ?? []) {
    // A net that only a servo and its battery share is not in the circuit of the Shield, but its pad is.
    if (onShield.has(n.id) || (n.scope !== 'board' && onPads.has(n.id))) netMap.set(n.id, toShieldNet(n, netMap.get(n.id), supplied.get(n.id), currents.get(n.id)));
  }
  return [...netMap.values()];
}

/**
 * Deterministically synchronizes wired Hardware external modules and `CircuitDocument` discrete parts
 * into a `ShieldDocument` while preserving all existing positions, rotations, sides, chosen packages,
 * mount modes, mechanical parts, traces, vias, copper zones, and silkscreen graphics. An electrical part that is
 * in neither of the two goes: the Shield is a layout and has no parts of its own but mechanical ones (#222).
 */
export function syncHardwareAndCircuitToShield(input: ShieldSyncInput): { readonly doc: ShieldDocument } {
  const { board, catalog, activeModules } = input;
  /** The whole circuit with its sources: module pins can hang on a net that no part on the Shield uses. */
  const own = input.circuit?.boardId === board.id ? input.circuit : null;
  const circuit = own && !input.includeOffBoard ? keepParts(own, (p) => !isOffBoardPart(p, own.customParts)) : own;

  // Register project-embedded custom footprints seam before layout resolution
  for (const cfp of circuit?.customFootprints || []) {
    registerDynamicFootprint(cfp);
  }

  const baseDoc =
    input.existingShield && input.existingShield.boardId === board.id
      ? syncBoardBaseHeaders(input.existingShield, board)
      : createShieldFromBoard(board);

  const keepOuts: PlacementBoxUm[] = (board.mechanical?.keepOutZones || [])
    .filter((z) => z.kind === 'copper' || z.kind === 'height' || z.kind === 'all')
    .map((z) => ({
      minX: mmToUm(z.xMm),
      minY: mmToUm(z.yMm),
      maxX: mmToUm(z.xMm + z.widthMm),
      maxY: mmToUm(z.yMm + z.heightMm)
    }));
  // New parts land on the real board edge (notches, cutout windows and drawn Edge.Cuts included)
  const placementArea = createPlacementArea(resolveEffectiveOutline(baseDoc).outline, keepOuts);

  const takenIds = new Set<string>();
  const nextParts = baseDoc.parts.filter(isOwnPart);
  /** Still without a place. */
  const newParts = new Set<PlacedShieldPart>();
  const fromSources = baseDoc.parts.filter((p) => !isOwnPart(p));
  const find = (matches: (p: PlacedShieldPart) => boolean): PlacedShieldPart | undefined => fromSources.find((p) => matches(p) && !takenIds.has(p.id));
  const take = (part: PlacedShieldPart, existing: PlacedShieldPart | undefined): void => {
    nextParts.push(part);
    if (existing) takenIds.add(existing.id);
    else newParts.add(part);
  };

  const compById = new Map(catalog.components.map((c) => [c.id, c]));
  const nextRefDes = (prefix: string): string => allocateNextRefDes({ ...baseDoc, parts: nextParts }, prefix);
  for (const inst of activeModules) {
    const def = compById.get(inst.compId);
    if (!def) continue;
    const existing = find((p) => p.sourceModuleInstanceId === inst.instanceId) ?? find((p) => p.sourceModuleCompId === inst.compId);
    const part = toModulePart(input, def, inst, own, existing, nextRefDes);
    if (part) take(part, existing);
  }
  if (circuit) {
    for (const cPart of circuit.parts) {
      const existing = find((p) => p.sourceCircuitPartId === cPart.id);
      take(toCircuitPart(circuit, cPart, existing), existing);
    }
  }
  renameModules(nextParts, newParts, baseDoc);

  const moduleLoads = listModuleLoads(activeModules, (id) => compById.get(id));
  const supplied = own ? listOwnSupplyNets(board, own, moduleLoads) : new Map<string, OwnSupplyNet>();
  const currents = own ? listLoadCurrents(board, own, input.boardMa ?? 0, moduleLoads) : new Map<string, number>();
  return {
    doc: {
      ...baseDoc,
      parts: placeNewParts(nextParts, newParts, { board, doc: baseDoc, area: placementArea }),
      nets: mergeNets(baseDoc.nets, nextParts, own, circuit, supplied, currents)
    }
  };
}
