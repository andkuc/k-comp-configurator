// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// "Graduate from Breadboard to Shield" Engine — Bridges All 50 External Catalog Modules Onto 2-Layer Shields
import {
  FOOTPRINT_SCHEMA_ID,
  type ActiveComponentInstance,
  type BoardProfile,
  type CatalogData,
  type ComponentDef,
  type FootprintDef,
  type FootprintPadDef,
  type IntUm,
  type ModuleShieldBridgeMode,
  type PlacedShieldPart,
  type ShieldDocument
} from '../../types';
import { cmdAddPatternBundle, cmdPlacePart, type ShieldCommand } from './commands';
import { buildParametricHeaderFootprint, getCachedFootprintDef, getFootprintDef, registerDynamicFootprint } from './footprints';
import { allocateNextRefDes, mmToUm, snapUm } from './model';
import { DEFAULT_SOCKET_MODULE_HEIGHT_MM } from './pin-headers';
import { instantiateCircuitPattern, type ShieldPatternId } from './patterns/defs';

export interface GraduatableModuleItem {
  readonly instance: ActiveComponentInstance;
  readonly def: ComponentDef;
  readonly alreadyOnShield: boolean;
  readonly defaultMode: ModuleShieldBridgeMode;
  readonly availableModes: ReadonlyArray<ModuleShieldBridgeMode>;
  readonly wiredPinCount: number;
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

export function listGraduatableModules(
  active: ReadonlyArray<ActiveComponentInstance>,
  catalog: CatalogData,
  doc: ShieldDocument
): GraduatableModuleItem[] {
  const byId = new Map(catalog.components.map((c) => [c.id, c]));
  const onShieldCompIds = new Set(doc.parts.map((p) => p.sourceModuleCompId).filter(Boolean));

  const out: GraduatableModuleItem[] = [];
  for (const inst of active) {
    const def = byId.get(inst.compId);
    if (!def) continue;
    const bridge = def.shieldBridge;
    const modes: ModuleShieldBridgeMode[] = ['socket-on-shield', 'cable-breakout'];
    if (bridge?.discretePatternId) modes.push('replace-with-discrete');
    const wiredPinCount = Object.values(inst.pinMap || {}).filter(Boolean).length;

    out.push({
      instance: inst,
      def,
      alreadyOnShield: onShieldCompIds.has(inst.compId),
      defaultMode: bridge?.defaultMode || (def.interface === 'I2C' ? 'socket-on-shield' : 'cable-breakout'),
      availableModes: modes,
      wiredPinCount
    });
  }
  return out;
}

function ensureModuleSocketFootprint(def: ComponentDef, pinNames: ReadonlyArray<string>): FootprintDef {
  const bridge = def.shieldBridge;
  if (bridge?.socketFootprintId && !bridge.physicalMm) {
    const existing = getFootprintDef(bridge.socketFootprintId);
    if (existing) return existing;
  }

  const fpId = `ModSock_${def.id}_${pinNames.length}p`;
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
  const physW = bridge?.physicalMm ? mmToUm(bridge.physicalMm.widthMm) : hdrSpanUm + 1200;
  const physH = bridge?.physicalMm ? mmToUm(bridge.physicalMm.heightMm) : 4000;
  const maxZ = mmToUm(bridge?.physicalMm ? bridge.physicalMm.maxHeightMm : DEFAULT_SOCKET_MODULE_HEIGHT_MM);
  const centerX = Math.round(((pinNames.length - 1) * pitchUm) / 2);
  const x0 = centerX - Math.round(physW / 2);
  const y0 = -Math.round(physH / 2);

  return registerDynamicFootprint({
    schema: FOOTPRINT_SCHEMA_ID,
    id: fpId,
    name: `${def.name} Breakout Socket (${pinNames.length}p)`,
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

export function buildModuleGraduationCommand(
  doc: ShieldDocument,
  board: BoardProfile,
  inst: ActiveComponentInstance,
  def: ComponentDef,
  mode: ModuleShieldBridgeMode,
  originXUm: IntUm,
  originYUm: IntUm
): ShieldCommand | null {
  const ox = snapUm(originXUm, 1270);
  const oy = snapUm(originYUm, 1270);

  if (mode === 'replace-with-discrete' && def.shieldBridge?.discretePatternId) {
    const signalPinSpec = def.pins.find((p) => {
      const role = p.role || '';
      return role !== 'GND' && role !== 'POWER_5V' && role !== 'POWER_3V3' && role !== 'I2C_VCC' && role !== 'I2C_GND' && inst.pinMap[p.id];
    });
    const bpId = signalPinSpec ? inst.pinMap[signalPinSpec.id] || undefined : undefined;
    const bundle = instantiateCircuitPattern({
      doc,
      board,
      patternId: def.shieldBridge.discretePatternId as ShieldPatternId,
      label: def.id.replace(/[^a-zA-Z0-9]+/g, '_'),
      boardPinId: bpId,
      originXUm: ox,
      originYUm: oy
    });
    const taggedParts = bundle.parts.map((p, idx) =>
      idx === 0 ? { ...p, sourceModuleCompId: def.id } : p
    );
    return cmdAddPatternBundle(bundle.instance, taggedParts, bundle.newNets);
  }

  // Wired pins in declaration order (fallback to all required pins if none assigned yet)
  const activePins = def.pins.filter((p) => Boolean(inst.pinMap[p.id]));
  const usedPins = activePins.length > 0 ? activePins : def.pins.filter((p) => p.tier !== 'optional' && p.tier !== 'unused');
  if (usedPins.length === 0) return null;

  const pinNames = usedPins.map((p) => p.id);
  const fp =
    mode === 'socket-on-shield'
      ? ensureModuleSocketFootprint(def, pinNames)
      : buildParametricHeaderFootprint(`ModCable_${def.id}_${pinNames.length}p`, pinNames.length, 2540, 'male-up', pinNames);

  const padNets: Record<string, string> = {};
  usedPins.forEach((p, idx) => {
    const bpId = inst.pinMap[p.id];
    if (!bpId) return;
    const padId = def.shieldBridge?.padPinMap?.[p.id] && mode === 'socket-on-shield' && fp.pads.some((pd) => pd.id === def.shieldBridge?.padPinMap?.[p.id])
      ? def.shieldBridge.padPinMap[p.id]
      : String(idx + 1);
    padNets[padId] = resolveBoardPinNetId(bpId, board);
  });

  const prefix = mode === 'socket-on-shield' ? 'M' : 'J';
  const refDes = allocateNextRefDes(doc, prefix);
  const part: PlacedShieldPart = {
    id: `part_mod_${def.id}_${Date.now().toString(36)}`,
    refDes,
    footprintId: fp.id,
    valueLabel: mode === 'socket-on-shield' ? def.name : `${def.name} Cable`,
    xUm: ox,
    yUm: oy,
    rotationDeg: 0,
    side: 'top',
    role: 'module-bridge',
    sourceModuleCompId: def.id,
    padNets,
    ...(def.currentMa ? { electricalParams: { estimatedCurrentMa: def.currentMa } } : {})
  };
  return cmdPlacePart(part);
}
