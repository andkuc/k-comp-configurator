// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Deterministic Hardware + CircuitDocument -> ShieldDocument Live-Sync Engine (100% DOM-Free)
import {
  type ActiveComponentInstance,
  type BoardProfile,
  type CatalogData,
  type CircuitDocument,
  type ComponentDef,
  type FootprintDef,
  type PlacedShieldPart,
  type ShieldDocument,
  type ShieldModuleMountMode,
  type ShieldNetDef
} from '../../types';
import { resolveBoardNet } from '../board-nets';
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
import { withoutOffBoardParts } from './power-parts';
import { createPlacementArea, placeNewParts, type PlacementBoxUm } from './shield-placement';

export interface ShieldSyncInput {
  readonly board: BoardProfile;
  readonly catalog: CatalogData;
  readonly activeModules: ReadonlyArray<ActiveComponentInstance>;
  readonly circuit?: CircuitDocument | null;
  readonly existingShield?: ShieldDocument | null;
  /** Keep batteries, adapters and modules in a slot of the board: only for the schematic, which draws the whole circuit. */
  readonly includeOffBoard?: boolean;
}

export interface ShieldSyncSummary {
  readonly addedCount: number;
  readonly updatedCount: number;
  readonly removedCount: number;
  readonly orphanedTraceCount: number;
}

export interface ShieldSyncResult {
  readonly doc: ShieldDocument;
  readonly summary: ShieldSyncSummary;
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

/**
 * The part of the circuit that belongs on the Shield; `null` when there is none. A battery beside the board changes
 * nothing for parts that were placed on the Shield without a circuit, so `staysWithoutCircuit` keeps exactly those.
 */
function circuitForShield(input: ShieldSyncInput): {
  readonly circuit: CircuitDocument | null;
  /** The whole circuit with its sources: module pins can hang on a net that no part on the Shield uses. */
  readonly own: CircuitDocument | null;
  readonly staysWithoutCircuit: (part: PlacedShieldPart) => boolean;
} {
  const own = input.circuit?.boardId === input.board.id ? input.circuit : null;
  if (!own || input.includeOffBoard) return { circuit: own, own, staysWithoutCircuit: () => true };
  const circuit = withoutOffBoardParts(own, (p) => isOffBoardPart(p, own.customParts));
  const onlySources = own.parts.length > 0 && circuit.parts.length === 0;
  return { circuit: onlySources ? null : circuit, own, staysWithoutCircuit: (part) => !onlySources || !part.sourceCircuitPartId };
}

const MECH_ROLES = new Set(['base-header', 'mounting-hole', 'standoff', 'jumper', 'testpoint']);
function isMechanicalRole(part: PlacedShieldPart): boolean {
  return !part.sourceCircuitPartId && !part.sourceModuleInstanceId && !part.patternInstanceId && Boolean(part.role && MECH_ROLES.has(part.role));
}

function samePadNets(a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => a[k] === b[k]);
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

function toShieldNet(cn: CircuitDocument['nets'][number], prev: ShieldNetDef | undefined, supply: OwnSupplyNet | undefined): ShieldNetDef {
  return {
    id: cn.id,
    label: cn.label,
    kind: supply ? 'power' : cn.kind,
    scope: cn.scope === 'board' ? 'board' : 'shield-internal',
    boardPinIds: [...cn.boardPinIds],
    ...(cn.maxCurrentMa !== undefined ? { maxCurrentMa: cn.maxCurrentMa } : {}),
    ...(cn.nominalVoltageV !== undefined ? { nominalVoltageV: cn.nominalVoltageV } : {}),
    ...supply,
    ...(prev?.traceWidthOverrideUm !== undefined ? { traceWidthOverrideUm: prev.traceWidthOverrideUm } : {})
  };
}

/**
 * Deterministically synchronizes wired Hardware external modules and `CircuitDocument` discrete parts
 * into a `ShieldDocument` while preserving all existing positions, rotations, sides, chosen packages,
 * mount modes, mechanical parts, traces, vias, copper zones, and silkscreen graphics.
 */
export function syncHardwareAndCircuitToShield(input: ShieldSyncInput): ShieldSyncResult {
  const { board, catalog, activeModules } = input;
  const { circuit, own, staysWithoutCircuit } = circuitForShield(input);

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

  const preservedMech = baseDoc.parts.filter(isMechanicalRole);
  const existingModules = baseDoc.parts.filter((p) => p.role === 'module-bridge');
  const existingDiscretes = baseDoc.parts.filter((p) => !isMechanicalRole(p) && p.role !== 'module-bridge');

  const nextParts: PlacedShieldPart[] = [...preservedMech];
  /** Still without a place: they get one when it is known which parts keep theirs (#166). */
  const newParts = new Set<PlacedShieldPart>();
  const matchedExistingIds = new Set<string>();

  let updatedCount = 0;

  // 1. Sync Hardware External Modules (preserving position, side, rotation & mount mode)
  const compById = new Map(catalog.components.map((c) => [c.id, c]));
  for (const inst of activeModules) {
    const def = compById.get(inst.compId);
    if (!def) continue;

    const netOfPin = (pinId: string): string | null => netOfModulePin(board, own, inst, pinId);
    const activePins = def.pins.filter((p) => netOfPin(p.id) !== null);
    const usedPins = activePins.length > 0 ? activePins : def.pins.filter((p) => p.tier === 'config' || isRequiredPin(p));
    if (usedPins.length === 0) continue;

    const existing =
      existingModules.find((p) => p.sourceModuleInstanceId === inst.instanceId && !matchedExistingIds.has(p.id)) ||
      existingModules.find((p) => p.sourceModuleCompId === inst.compId && !matchedExistingIds.has(p.id));

    // A mode that the module does not have becomes its default one (#175)
    const mode = resolveMountMode(def, existing?.moduleBridgeMode) ?? (input.includeOffBoard ? 'cable-breakout' : null);
    if (!mode) continue;
    // For cable headers, match the real physical breakout header order when known (straight 1:1 Dupont ribbon!)
    const physPins = def.shieldBridge?.physicalMm?.pins;
    const orderedPins =
      mode === 'cable-breakout' && physPins && physPins.length > 0
        ? [...usedPins].sort((a, b) => {
            const ia = physPins.findIndex((p) => p.id === a.id);
            const ib = physPins.findIndex((p) => p.id === b.id);
            return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
          })
        : usedPins;
    const pinNames = orderedPins.map((p) => p.id);
    const fp = ensureSyncedModuleFootprint(def, pinNames, mode);

    const padNets: Record<string, string> = {};
    const hasPhysicalPins = mode !== 'cable-breakout' && Boolean(physPins?.length);
    if (hasPhysicalPins) {
      const validPadIds = new Set(fp.pads.map((pad) => pad.id));
      for (const p of orderedPins) {
        const netId = netOfPin(p.id);
        if (netId && validPadIds.has(p.id)) padNets[p.id] = netId;
      }
    } else {
      orderedPins.forEach((p, idx) => {
        const netId = netOfPin(p.id);
        if (netId) padNets[String(idx + 1)] = netId;
      });
    }

    if (existing) {
      matchedExistingIds.add(existing.id);
      const changed =
        existing.footprintId !== fp.id ||
        existing.valueLabel !== def.name ||
        existing.sourceModuleInstanceId !== inst.instanceId ||
        existing.moduleBridgeMode !== mode ||
        !samePadNets(existing.padNets, padNets);
      const syncedPart: PlacedShieldPart = {
        ...existing,
        footprintId: fp.id,
        valueLabel: def.name,
        sourceModuleCompId: def.id,
        sourceModuleInstanceId: inst.instanceId,
        moduleBridgeMode: mode,
        padNets
      };
      if (changed) updatedCount++;
      nextParts.push(syncedPart);
    } else {
      const refDes = allocateNextRefDes({ ...baseDoc, parts: nextParts }, fp.refPrefix);
      const created: PlacedShieldPart = {
        id: `mod_${inst.instanceId}`,
        refDes,
        footprintId: fp.id,
        valueLabel: def.name,
        xUm: 0,
        yUm: 0,
        rotationDeg: 0,
        side: 'top',
        role: 'module-bridge',
        sourceModuleCompId: def.id,
        sourceModuleInstanceId: inst.instanceId,
        moduleBridgeMode: mode,
        padNets
      };
      newParts.add(created);
      nextParts.push(created);
    }
  }

  // 2. Sync Discrete CircuitDocument Parts (preserving position, side, rotation & chosen package)
  const hasCircuitParts = Boolean(circuit && circuit.parts.length > 0);
  if (circuit) {
    for (const cPart of circuit.parts) {
      const partDef = getDiscretePartDef(cPart.partDefId, circuit.customParts);
      const existing = existingDiscretes.find(
        (p) => (p.sourceCircuitPartId === cPart.id || p.id === cPart.id) && !matchedExistingIds.has(p.id)
      );

      const resolvedFpId = resolvePartPackageId(
        {
          partDefId: cPart.partDefId,
          preferredPackageId: existing?.footprintId || cPart.preferredPackageId,
          params: cPart.params
        },
        circuit.customParts,
        circuit.customFootprints
      );
      const padNets = mapLogicalPinsToFootprintPads(partDef, resolvedFpId, cPart.pinNets);

      if (existing) {
        matchedExistingIds.add(existing.id);
        const changed =
          existing.refDes !== cPart.refDes ||
          existing.footprintId !== resolvedFpId ||
          existing.valueLabel !== cPart.valueLabel ||
          existing.patternInstanceId !== cPart.patternInstanceId ||
          !samePadNets(existing.padNets, padNets);
        const syncedPart: PlacedShieldPart = {
          ...existing,
          refDes: cPart.refDes,
          footprintId: resolvedFpId,
          valueLabel: cPart.valueLabel,
          partDefId: cPart.partDefId,
          sourceCircuitPartId: cPart.id,
          ...(cPart.patternInstanceId ? { patternInstanceId: cPart.patternInstanceId } : {}),
          padNets,
          electricalParams: { ...cPart.params }
        };
        if (changed) updatedCount++;
        nextParts.push(syncedPart);
      } else {
        const created: PlacedShieldPart = {
          id: cPart.id,
          refDes: cPart.refDes,
          footprintId: resolvedFpId,
          valueLabel: cPart.valueLabel,
          xUm: 0,
          yUm: 0,
          rotationDeg: 0,
          side: 'top',
          role: resolvedFpId === 'TestPoint_1mm' ? 'testpoint' : 'discrete',
          partDefId: cPart.partDefId,
          sourceCircuitPartId: cPart.id,
          ...(cPart.patternInstanceId ? { patternInstanceId: cPart.patternInstanceId } : {}),
          padNets,
          electricalParams: { ...cPart.params }
        };
        newParts.add(created);
        nextParts.push(created);
      }
    }
  } else {
    // Legacy compatibility: when no CircuitDocument exists yet, preserve standalone discrete Shield parts
    for (const dp of existingDiscretes.filter(staysWithoutCircuit)) {
      matchedExistingIds.add(dp.id);
      nextParts.push(dp);
    }
  }

  renameModules(nextParts, newParts, baseDoc);

  const prevElectricalCount = existingModules.length + existingDiscretes.length;
  const removedCount = Math.max(0, prevElectricalCount - matchedExistingIds.size);

  // 3. Merge Nets cleanly (preserve user traceWidthOverrideUm on existing nets)
  const netMap = new Map<string, ShieldNetDef>(baseDoc.nets.map((n) => [n.id, n]));
  // Ensure every pad net referenced by active parts exists in netMap
  const activePartNetIds = new Set<string>();
  for (const p of nextParts) {
    for (const nid of Object.values(p.padNets)) {
      if (nid) activePartNetIds.add(nid);
    }
  }
  if (own) {
    const supplied = listOwnSupplyNets(board, own, listModuleLoads(activeModules, (id) => compById.get(id)));
    const onShield = new Set(circuit?.nets.map((n) => n.id));
    // A net that only a servo and its battery share is not in the circuit of the Shield, but its pad is.
    const nets = own.nets.filter((n) => onShield.has(n.id) || (n.scope !== 'board' && activePartNetIds.has(n.id)));
    for (const n of nets) netMap.set(n.id, toShieldNet(n, netMap.get(n.id), supplied.get(n.id)));
  }

  const orphanedTraceCount = baseDoc.traces.filter((tr) => !activePartNetIds.has(tr.netId)).length;

  const nextPatterns = hasCircuitParts && circuit
    ? circuit.patterns.map((p) => ({
        id: p.id,
        patternId: p.patternId,
        label: p.label,
        boundBoardPins: { ...p.boundBoardPins },
        params: { ...p.params },
        partIds: [...p.partIds]
      }))
    : baseDoc.patterns;

  return {
    doc: {
      ...baseDoc,
      parts: placeNewParts(nextParts, newParts, { board, doc: baseDoc, area: placementArea }),
      nets: Array.from(netMap.values()),
      patterns: nextPatterns
    },
    summary: {
      addedCount: newParts.size,
      updatedCount,
      removedCount,
      orphanedTraceCount
    }
  };
}
