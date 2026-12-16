// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Deterministic Hardware + CircuitDocument -> ShieldDocument Live-Sync Engine (100% DOM-Free)
import {
  FOOTPRINT_SCHEMA_ID,
  type ActiveComponentInstance,
  type BoardProfile,
  type CatalogData,
  type CircuitDocument,
  type ComponentDef,
  type FootprintDef,
  type FootprintPadDef,
  type IntUm,
  type PlacedShieldPart,
  type ShieldDocument,
  type ShieldModuleMountMode,
  type ShieldNetDef
} from '../../types';
import {
  allocateNextRefDes,
  buildCableBreakoutFootprint,
  createShieldFromBoard,
  getCachedFootprintDef,
  getFootprintDef,
  getOutlineBoundsUm,
  getPartCourtyardBoundsUm,
  mmToUm,
  registerDynamicFootprint,
  snapUm,
  syncBoardBaseHeaders
} from '../shield';
import {
  getDiscretePartDef,
  mapLogicalPinsToFootprintPads,
  resolvePartPackageId
} from './parts-registry';

export interface ShieldSyncInput {
  readonly board: BoardProfile;
  readonly catalog: CatalogData;
  readonly activeModules: ReadonlyArray<ActiveComponentInstance>;
  readonly circuit?: CircuitDocument | null;
  readonly existingShield?: ShieldDocument | null;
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

interface BoxUm {
  readonly minX: IntUm;
  readonly minY: IntUm;
  readonly maxX: IntUm;
  readonly maxY: IntUm;
}

function boxesOverlap(a: BoxUm, b: BoxUm, padUm = 600): boolean {
  return !(
    a.maxX + padUm <= b.minX ||
    a.minX - padUm >= b.maxX ||
    a.maxY + padUm <= b.minY ||
    a.minY - padUm >= b.maxY
  );
}

function resolveBoardPinNetId(bpId: string, board: BoardProfile): string {
  const caps = board.pins[bpId]?.caps || [];
  if (caps.includes('5V')) return 'NET_5V';
  if (caps.includes('3V3')) return 'NET_3V3';
  if (caps.includes('GND')) return 'NET_GND';
  if (caps.includes('I2C_SDA')) return 'NET_I2C_SDA';
  if (caps.includes('I2C_SCL')) return 'NET_I2C_SCL';
  if (caps.includes('RESET')) return 'NET_RESET';
  return `NET_${bpId}`;
}

function ensureSyncedModuleFootprint(
  def: ComponentDef,
  pinNames: ReadonlyArray<string>,
  mode: ShieldModuleMountMode
): FootprintDef {
  if (mode === 'cable-breakout') {
    const sig = pinNames.map((p) => p.replace(/[^A-Za-z0-9]/g, '')).join('-');
    const fpId = `ModCable_${def.id}_${sig}_${pinNames.length}p`;
    return getCachedFootprintDef(fpId) || registerDynamicFootprint(buildCableBreakoutFootprint(fpId, def.name, pinNames));
  }
  const isDirectSolder = mode === 'solder-on-shield';
  const idPrefix = isDirectSolder ? 'ModSolder' : 'ModSock';
  const bridge = def.shieldBridge;
  const phys = bridge?.physicalMm;
  if (!isDirectSolder && bridge?.socketFootprintId && !phys) {
    const existing = getFootprintDef(bridge.socketFootprintId);
    if (existing) return existing;
  }

  // Exact physical breakout footprint when module.json defines real physical pin coordinates (e.g. GY-BMI160)
  if (phys?.pins && phys.pins.length > 0) {
    const fpId = `${idPrefix}_${def.id}_${phys.pins.length}p`;
    const cached = getCachedFootprintDef(fpId);
    if (cached) return cached;

    const pads: FootprintPadDef[] = phys.pins.map((p, idx) => ({
      id: p.id,
      name: p.id,
      kind: 'tht',
      shape: p.pin1 || idx === 0 ? 'rect' : 'circle',
      xUm: mmToUm(p.xMm),
      yUm: mmToUm(p.yMm),
      widthUm: 1750,
      heightUm: 1750,
      drillUm: mmToUm(p.drillMm ?? 1.0),
      layers: ['F.Cu', 'B.Cu'],
      ...(p.pin1 || idx === 0 ? { pin1: true } : {}),
      electricalRole: p.role || (p.id === 'GND' ? 'gnd' : (p.id === 'VCC' || p.id === 'VIN' || p.id === '3V3' ? 'vcc' : 'io'))
    }));

    const physW = mmToUm(phys.widthMm);
    const physH = mmToUm(phys.heightMm);
    const x0 = -Math.round(physW / 2);
    const y0 = -Math.round(physH / 2);
    const standoffUm = isDirectSolder ? 2540 : mmToUm(phys.standoffHeightMm ?? 8.5);
    const thickUm = mmToUm(phys.thicknessMm ?? 1.6);
    const pcbTopZ = standoffUm + thickUm;

    const silkscreen: Array<FootprintDef['silkscreen'][number]> = [
      { kind: 'rect', xUm: x0, yUm: y0, widthUm: physW, heightUm: physH },
      ...(phys.mountingHoles || []).map((mh) => ({
        kind: 'circle' as const,
        cxUm: mmToUm(mh.xMm),
        cyUm: mmToUm(mh.yMm),
        rUm: Math.round(mmToUm(mh.drillMm) / 2)
      }))
    ];

    const body3d = [
      {
        shape: 'box' as const,
        xUm: x0,
        yUm: y0,
        zUm: standoffUm,
        widthUm: physW,
        depthUm: physH,
        heightUm: thickUm,
        label: def.name,
        colorHex: phys.pcbColorHex || '#0ea5e9'
      },
      ...(phys.topBodies3d || []).map((b) => ({ ...b, zUm: pcbTopZ + b.zUm }))
    ];

    return registerDynamicFootprint({
      schema: FOOTPRINT_SCHEMA_ID,
      id: fpId,
      name: `${def.name} ${isDirectSolder ? 'Direct Solder' : 'Socket'} (${phys.pins.length}p)`,
      category: 'connector',
      mountType: 'tht',
      refPrefix: 'M',
      pads,
      courtyardUm: { xUm: x0 - 400, yUm: y0 - 400, widthUm: physW + 800, heightUm: physH + 800 },
      silkscreen,
      electrical: { modelKind: 'connector', defaultValueLabel: def.name },
      body3d,
      ...(bridge?.enclosureFeatures ? { enclosureFeatures: bridge.enclosureFeatures } : {})
    });
  }

  const fpId = `${idPrefix}_${def.id}_${pinNames.length}p`;
  const cached = getCachedFootprintDef(fpId);
  if (cached) return cached;

  const pitchUm = 2540;
  const pads: FootprintPadDef[] = pinNames.map((name, i) => ({
    id: String(i + 1),
    name,
    kind: 'tht',
    shape: i === 0 ? 'rect' : 'circle',
    xUm: i * pitchUm,
    yUm: 0,
    widthUm: 1750,
    heightUm: 1750,
    drillUm: 1000,
    layers: ['F.Cu', 'B.Cu'],
    ...(i === 0 ? { pin1: true } : {}),
    electricalRole: name === 'GND' ? 'gnd' : (name === 'VCC' || name === 'VIN' ? 'vcc' : 'io')
  }));

  const hdrSpanUm = Math.max(pitchUm, pinNames.length * pitchUm);
  const physW = phys ? mmToUm(phys.widthMm) : hdrSpanUm + 1200;
  const physH = phys ? mmToUm(phys.heightMm) : 4000;
  const maxZ = isDirectSolder ? 5200 : (phys ? mmToUm(phys.maxHeightMm) : 9500);
  const centerX = Math.round(((pinNames.length - 1) * pitchUm) / 2);
  const x0 = centerX - Math.round(physW / 2);
  const y0 = -Math.round(physH / 2);

  return registerDynamicFootprint({
    schema: FOOTPRINT_SCHEMA_ID,
    id: fpId,
    name: `${def.name} ${isDirectSolder ? 'Direct Solder' : 'Breakout Socket'} (${pinNames.length}p)`,
    category: 'connector',
    mountType: 'tht',
    refPrefix: 'M',
    pads,
    courtyardUm: { xUm: x0 - 400, yUm: y0 - 400, widthUm: physW + 800, heightUm: physH + 800 },
    silkscreen: [{ kind: 'rect', xUm: x0, yUm: y0, widthUm: physW, heightUm: physH }],
    electrical: { modelKind: 'connector', defaultValueLabel: def.name },
    body3d: [
      {
        shape: 'box',
        xUm: x0,
        yUm: y0,
        zUm: 0,
        widthUm: physW,
        depthUm: physH,
        heightUm: maxZ,
        label: def.name,
        colorHex: '#0ea5e9'
      }
    ],
    ...(bridge?.enclosureFeatures ? { enclosureFeatures: bridge.enclosureFeatures } : {})
  });
}

function findCollisionFreeSpot(
  outlineBounds: BoxUm,
  fp: FootprintDef | undefined,
  occupied: ReadonlyArray<BoxUm>,
  keepOuts: ReadonlyArray<BoxUm>,
  fallbackIdx: number
): { readonly xUm: IntUm; readonly yUm: IntUm } {
  const c = fp?.courtyardUm || { xUm: -3000, yUm: -2000, widthUm: 6000, heightUm: 4000 };
  const margin = 3500;
  const step = 2540;
  const startX = snapUm(outlineBounds.minX + margin - c.xUm, step);
  const endX = outlineBounds.maxX - margin - (c.xUm + c.widthUm);
  const startY = snapUm(outlineBounds.minY + margin - c.yUm, step);
  const endY = outlineBounds.maxY - margin - (c.yUm + c.heightUm);

  for (let y = startY; y <= endY; y += step) {
    for (let x = startX; x <= endX; x += step) {
      const cand: BoxUm = {
        minX: x + c.xUm,
        minY: y + c.yUm,
        maxX: x + c.xUm + c.widthUm,
        maxY: y + c.yUm + c.heightUm
      };
      if (keepOuts.some((ko) => boxesOverlap(cand, ko, 400))) continue;
      if (occupied.some((ob) => boxesOverlap(cand, ob, 600))) continue;
      return { xUm: x, yUm: y };
    }
  }

  // Fallback neatly offset near the board center
  const cx = snapUm(Math.round((outlineBounds.minX + outlineBounds.maxX) / 2) + ((fallbackIdx % 4) - 1) * 5080, 1270);
  const cy = snapUm(Math.round((outlineBounds.minY + outlineBounds.maxY) / 2) + Math.floor(fallbackIdx / 4) * 5080, 1270);
  return { xUm: cx, yUm: cy };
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
 * Deterministically synchronizes wired Hardware external modules and `CircuitDocument` discrete parts
 * into a `ShieldDocument` while preserving all existing positions, rotations, sides, chosen packages,
 * mount modes, mechanical parts, traces, vias, copper zones, and silkscreen graphics.
 */
export function syncHardwareAndCircuitToShield(input: ShieldSyncInput): ShieldSyncResult {
  const { board, catalog, activeModules } = input;
  const circuit = input.circuit && input.circuit.boardId === board.id ? input.circuit : null;

  // Register project-embedded custom footprints seam before layout resolution
  for (const cfp of circuit?.customFootprints || []) {
    registerDynamicFootprint(cfp);
  }

  const baseDoc =
    input.existingShield && input.existingShield.boardId === board.id
      ? syncBoardBaseHeaders(input.existingShield, board)
      : createShieldFromBoard(board);

  const ob = getOutlineBoundsUm(baseDoc.outline.polygon);
  const keepOuts: BoxUm[] = (board.mechanical?.keepOutZones || [])
    .filter((z) => z.kind === 'copper' || z.kind === 'height')
    .map((z) => ({
      minX: mmToUm(z.xMm),
      minY: mmToUm(z.yMm),
      maxX: mmToUm(z.xMm + z.widthMm),
      maxY: mmToUm(z.yMm + z.heightMm)
    }));

  const preservedMech = baseDoc.parts.filter(isMechanicalRole);
  const existingModules = baseDoc.parts.filter((p) => p.role === 'module-bridge');
  const existingDiscretes = baseDoc.parts.filter((p) => !isMechanicalRole(p) && p.role !== 'module-bridge');

  const occupied: BoxUm[] = preservedMech.map((p) => getPartCourtyardBoundsUm(p, getFootprintDef(p.footprintId)));
  const nextParts: PlacedShieldPart[] = [...preservedMech];
  const matchedExistingIds = new Set<string>();

  let addedCount = 0;
  let updatedCount = 0;

  // 1. Sync Hardware External Modules (preserving position, side, rotation & socket/cable mode)
  const compById = new Map(catalog.components.map((c) => [c.id, c]));
  for (const inst of activeModules) {
    const def = compById.get(inst.compId);
    if (!def) continue;

    const activePins = def.pins.filter((p) => Boolean(inst.pinMap[p.id]));
    const usedPins = activePins.length > 0
      ? activePins
      : def.pins.filter((p) => p.tier !== 'optional' && p.tier !== 'unused');
    if (usedPins.length === 0) continue;

    const existing =
      existingModules.find((p) => p.sourceModuleInstanceId === inst.instanceId && !matchedExistingIds.has(p.id)) ||
      existingModules.find((p) => p.sourceModuleCompId === inst.compId && !matchedExistingIds.has(p.id));

    const defaultMode: ShieldModuleMountMode =
      def.shieldBridge?.defaultMode === 'solder-on-shield'
        ? 'solder-on-shield'
        : def.shieldBridge?.defaultMode === 'socket-on-shield' || def.interface === 'I2C'
          ? 'socket-on-shield'
          : 'cable-breakout';
    const mode = existing?.moduleBridgeMode || defaultMode;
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
        const bpId = inst.pinMap[p.id];
        if (bpId && validPadIds.has(p.id)) {
          padNets[p.id] = resolveBoardPinNetId(bpId, board);
        }
      }
    } else {
      orderedPins.forEach((p, idx) => {
        const bpId = inst.pinMap[p.id];
        if (bpId) padNets[String(idx + 1)] = resolveBoardPinNetId(bpId, board);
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
      occupied.push(getPartCourtyardBoundsUm(syncedPart, fp));
    } else {
      const spot = findCollisionFreeSpot(ob, fp, occupied, keepOuts, nextParts.length);
      const refDes = allocateNextRefDes({ ...baseDoc, parts: nextParts }, fp.refPrefix);
      const created: PlacedShieldPart = {
        id: `mod_${inst.instanceId}`,
        refDes,
        footprintId: fp.id,
        valueLabel: def.name,
        xUm: spot.xUm,
        yUm: spot.yUm,
        rotationDeg: 0,
        side: 'top',
        role: 'module-bridge',
        sourceModuleCompId: def.id,
        sourceModuleInstanceId: inst.instanceId,
        moduleBridgeMode: mode,
        padNets
      };
      addedCount++;
      nextParts.push(created);
      occupied.push(getPartCourtyardBoundsUm(created, fp));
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
      const fp = getFootprintDef(resolvedFpId) || undefined;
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
        occupied.push(getPartCourtyardBoundsUm(syncedPart, fp));
      } else {
        const spot = findCollisionFreeSpot(ob, fp, occupied, keepOuts, nextParts.length);
        const created: PlacedShieldPart = {
          id: cPart.id,
          refDes: cPart.refDes,
          footprintId: resolvedFpId,
          valueLabel: cPart.valueLabel,
          xUm: spot.xUm,
          yUm: spot.yUm,
          rotationDeg: 0,
          side: 'top',
          role: resolvedFpId === 'TestPoint_1mm' ? 'testpoint' : 'discrete',
          partDefId: cPart.partDefId,
          sourceCircuitPartId: cPart.id,
          ...(cPart.patternInstanceId ? { patternInstanceId: cPart.patternInstanceId } : {}),
          padNets,
          electricalParams: { ...cPart.params }
        };
        addedCount++;
        nextParts.push(created);
        occupied.push(getPartCourtyardBoundsUm(created, fp));
      }
    }
  } else {
    // Legacy compatibility: when no CircuitDocument exists yet, preserve standalone discrete Shield parts
    for (const dp of existingDiscretes) {
      matchedExistingIds.add(dp.id);
      nextParts.push(dp);
    }
  }

  const prevElectricalCount = existingModules.length + existingDiscretes.length;
  const removedCount = Math.max(0, prevElectricalCount - matchedExistingIds.size);

  // 3. Merge Nets cleanly (preserve user traceWidthOverrideUm on existing nets)
  const netMap = new Map<string, ShieldNetDef>(baseDoc.nets.map((n) => [n.id, n]));
  if (circuit) {
    for (const cn of circuit.nets) {
      const prev = netMap.get(cn.id);
      netMap.set(cn.id, {
        id: cn.id,
        label: cn.label,
        kind: cn.kind,
        scope: cn.scope === 'board' ? 'board' : 'shield-internal',
        boardPinIds: [...cn.boardPinIds],
        ...(cn.maxCurrentMa !== undefined ? { maxCurrentMa: cn.maxCurrentMa } : {}),
        ...(cn.nominalVoltageV !== undefined ? { nominalVoltageV: cn.nominalVoltageV } : {}),
        ...(prev?.traceWidthOverrideUm !== undefined ? { traceWidthOverrideUm: prev.traceWidthOverrideUm } : {})
      });
    }
  }

  // Ensure every pad net referenced by active parts exists in netMap
  const activePartNetIds = new Set<string>();
  for (const p of nextParts) {
    for (const nid of Object.values(p.padNets)) {
      if (nid) activePartNetIds.add(nid);
    }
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
      parts: nextParts,
      nets: Array.from(netMap.values()),
      patterns: nextPatterns
    },
    summary: {
      addedCount,
      updatedCount,
      removedCount,
      orphanedTraceCount
    }
  };
}
