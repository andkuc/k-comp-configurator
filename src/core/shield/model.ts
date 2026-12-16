// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Shield Document Factory, Coordinate Transforms & Part Helpers (IntUm)
import {
  SHIELD_SCHEMA_ID,
  type BoardProfile,
  type ElectricalNetKind,
  type ElectricalNetlist,
  type FootprintDef,
  type IntUm,
  type MountingSide,
  type PlacedShieldPart,
  type PointUm,
  type ShieldBoardOutline,
  type ShieldDesignRules,
  type ShieldDocument,
  type ShieldNetDef,
  type ShieldOutlinePreset
} from '../../types';
import { FAB_STANDARD_RULES } from './design-rules';
import {
  ensureBaseHeaderFootprint,
  ensureMountingHoleFootprint,
  getFootprintDef
} from './footprints';
import { formatStandoffLabel, parseStandoffFootprintId } from './standoffs';

export function mmToUm(mm: number): IntUm {
  return Math.round(mm * 1000);
}

export function umToMm(um: IntUm): number {
  return um / 1000;
}

export function snapUm(valUm: IntUm, gridUm: IntUm): IntUm {
  if (gridUm <= 1) return Math.round(valUm);
  return Math.round(valUm / gridUm) * gridUm;
}

export function boardSupportsShield(board: BoardProfile): boolean {
  const mech = board.mechanical;
  if (!mech) return false;
  if (mech.supportsShield === false) return false;
  return mech.headers.length > 0;
}

function classifyBoardPinNet(bpId: string, board: BoardProfile): { id: string; label: string; kind: ElectricalNetKind; voltageV?: number } {
  const meta = board.pins[bpId];
  const caps = meta?.caps || [];
  if (caps.includes('5V')) return { id: 'NET_5V', label: '+5V', kind: 'power', voltageV: 5 };
  if (caps.includes('3V3')) return { id: 'NET_3V3', label: '+3.3V', kind: 'power', voltageV: 3.3 };
  if (caps.includes('GND')) return { id: 'NET_GND', label: 'GND', kind: 'gnd', voltageV: 0 };
  if (caps.includes('I2C_SDA')) return { id: 'NET_I2C_SDA', label: 'I2C_SDA', kind: 'i2c', voltageV: board.electrical.logicVoltage };
  if (caps.includes('I2C_SCL')) return { id: 'NET_I2C_SCL', label: 'I2C_SCL', kind: 'i2c', voltageV: board.electrical.logicVoltage };
  if (caps.includes('RESET')) return { id: 'NET_RESET', label: 'RESET', kind: 'reset', voltageV: board.electrical.logicVoltage };
  return { id: `NET_${bpId}`, label: meta?.label || bpId, kind: 'signal', voltageV: board.electrical.logicVoltage };
}

function resolveDefaultPreset(board: BoardProfile, presetId?: string): ShieldOutlinePreset {
  const mech = board.mechanical!;
  if (mech.shieldPresets?.length) {
    const match = presetId ? mech.shieldPresets.find((p) => p.id === presetId) : mech.shieldPresets[0];
    if (match) return match;
    return mech.shieldPresets[0];
  }
  return {
    id: 'board-outline',
    label: `${board.shortName} Full Outline`,
    topology: mech.defaultShieldTopology || 'top-shield',
    outlinePolygonMm: [
      [0, 0],
      [mech.widthMm, 0],
      [mech.widthMm, mech.heightMm],
      [0, mech.heightMm]
    ],
    cornerRadiusMm: mech.cornerRadiusMm ?? 1.5,
    includeHeaderIds: mech.headers.map((h) => h.id),
    includeMountingHoleIds: mech.mountingHoles.map((h) => h.id)
  };
}

function buildOutlineAndBoardParts(
  board: BoardProfile,
  preset: ShieldOutlinePreset
): {
  outline: ShieldBoardOutline;
  boardParts: PlacedShieldPart[];
  boardNets: ShieldNetDef[];
} {
  const mech = board.mechanical!;
  const outline: ShieldBoardOutline = {
    presetId: preset.id,
    topology: preset.topology,
    thicknessUm: mmToUm(mech.pcbThicknessMm ?? 1.6),
    cornerRadiusUm: mmToUm(preset.cornerRadiusMm ?? mech.cornerRadiusMm ?? 1.5),
    polygon: preset.outlinePolygonMm.map(([x, y]) => ({ xUm: mmToUm(x), yUm: mmToUm(y) })),
    cutouts: (preset.cutoutsMm || []).map((c) => ({
      id: c.id,
      ...(c.reason ? { reason: c.reason } : {}),
      polygon: c.polygonMm.map(([x, y]) => ({ xUm: mmToUm(x), yUm: mmToUm(y) }))
    }))
  };

  const boardParts: PlacedShieldPart[] = [];
  const netMap = new Map<string, { id: string; label: string; kind: ElectricalNetKind; pins: Set<string>; voltageV?: number }>();
  const includeHdrs = new Set(preset.includeHeaderIds);

  for (const hdr of mech.headers) {
    if (!includeHdrs.has(hdr.id)) continue;
    const fp = ensureBaseHeaderFootprint(board.id, hdr);
    const padNets: Record<string, string> = {};

    hdr.pins.forEach((bpId, idx) => {
      const cls = classifyBoardPinNet(bpId, board);
      padNets[String(idx + 1)] = cls.id;
      let entry = netMap.get(cls.id);
      if (!entry) {
        entry = { id: cls.id, label: cls.label, kind: cls.kind, pins: new Set<string>(), voltageV: cls.voltageV };
        netMap.set(cls.id, entry);
      }
      entry.pins.add(bpId);
    });

    const side: MountingSide = preset.topology === 'top-shield' ? 'bottom' : 'top';
    // transformLocalToWorldUm mirrors local +X -> -X on 'bottom'; rotating 180° keeps Pin 1..N aligned to CAD orientationDeg
    const rotationDeg = side === 'bottom' ? (hdr.orientationDeg + 180) % 360 : hdr.orientationDeg;
    boardParts.push({
      id: `basehdr_${hdr.id}`,
      refDes: hdr.id,
      footprintId: fp.id,
      valueLabel: `${hdr.pinCount}p`,
      xUm: mmToUm(hdr.xMm),
      yUm: mmToUm(hdr.yMm),
      rotationDeg,
      side,
      locked: true,
      role: 'base-header',
      baseHeaderId: hdr.id,
      padNets
    });
  }

  const includeHoles = new Set(preset.includeMountingHoleIds || []);
  const holes = [
    ...mech.mountingHoles.filter((h) => includeHoles.has(h.id)),
    ...(preset.extraMountingHoles || [])
  ];
  for (const hole of holes) {
    const fp = ensureMountingHoleFootprint(hole);
    boardParts.push({
      id: `basemh_${hole.id}`,
      refDes: hole.id,
      footprintId: fp.id,
      valueLabel: `M${hole.drillMm >= 3 ? '3' : '2.5'}`,
      xUm: mmToUm(hole.xMm),
      yUm: mmToUm(hole.yMm),
      rotationDeg: 0,
      side: 'top',
      locked: true,
      role: 'mounting-hole',
      padNets: {}
    });
  }

  const boardNets: ShieldNetDef[] = Array.from(netMap.values())
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((n) => ({
      id: n.id,
      label: n.label,
      kind: n.kind,
      scope: 'board',
      boardPinIds: Array.from(n.pins),
      ...(n.voltageV !== undefined ? { nominalVoltageV: n.voltageV } : {})
    }));

  return { outline, boardParts, boardNets };
}

export function createShieldFromBoard(
  board: BoardProfile,
  presetId?: string,
  _netlist?: ElectricalNetlist,
  rules: ShieldDesignRules = { ...FAB_STANDARD_RULES }
): ShieldDocument {
  const preset = resolveDefaultPreset(board, presetId);
  const { outline, boardParts, boardNets } = buildOutlineAndBoardParts(board, preset);
  return {
    schema: SHIELD_SCHEMA_ID,
    boardId: board.id,
    rules,
    outline,
    nets: boardNets,
    parts: boardParts,
    patterns: [],
    traces: [],
    vias: [],
    zones: [],
    graphics: []
  };
}

export function applyPresetToShield(doc: ShieldDocument, board: BoardProfile, presetId: string): ShieldDocument {
  const preset = resolveDefaultPreset(board, presetId);
  const { outline, boardParts, boardNets } = buildOutlineAndBoardParts(board, preset);
  const userParts = doc.parts.filter(
    (p) => p.role !== 'base-header' && !(p.role === 'mounting-hole' && p.locked)
  );
  const internalNets = doc.nets.filter((n) => n.scope === 'shield-internal');
  return {
    ...doc,
    outline,
    nets: [...boardNets, ...internalNets],
    parts: [...boardParts, ...userParts]
  };
}

/**
 * Reconciles locked `base-header` parts in a loaded `ShieldDocument` against the board's
 * canonical mechanical header coordinates & bottom-mount orientation.
 */
export function syncBoardBaseHeaders(doc: ShieldDocument, board: BoardProfile): ShieldDocument {
  const mech = board.mechanical;
  if (!mech || doc.boardId !== board.id) return doc;
  const hdrById = new Map(mech.headers.map((h) => [h.id, h]));
  const expectedSide: MountingSide = doc.outline.topology === 'top-shield' ? 'bottom' : 'top';
  let changed = false;

  const nextParts = doc.parts.map((part) => {
    if (part.role !== 'base-header') return part;
    const hdr = hdrById.get(part.baseHeaderId || part.refDes);
    if (!hdr) return part;
    ensureBaseHeaderFootprint(board.id, hdr);
    const xUm = mmToUm(hdr.xMm);
    const yUm = mmToUm(hdr.yMm);
    const rotationDeg = expectedSide === 'bottom' ? (hdr.orientationDeg + 180) % 360 : hdr.orientationDeg;
    if (
      part.xUm === xUm &&
      part.yUm === yUm &&
      part.rotationDeg === rotationDeg &&
      part.side === expectedSide
    ) {
      return part;
    }
    changed = true;
    return { ...part, xUm, yUm, rotationDeg, side: expectedSide };
  });

  return changed ? { ...doc, parts: nextParts } : doc;
}

export function transformLocalToWorldUm(
  lx: IntUm,
  ly: IntUm,
  part: Pick<PlacedShieldPart, 'xUm' | 'yUm' | 'rotationDeg' | 'side'>
): PointUm {
  const mx = part.side === 'bottom' ? -lx : lx;
  const rad = (part.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    xUm: Math.round(part.xUm + mx * cos - ly * sin),
    yUm: Math.round(part.yUm + mx * sin + ly * cos)
  };
}

export interface RectBoundsUm {
  readonly minX: IntUm;
  readonly minY: IntUm;
  readonly maxX: IntUm;
  readonly maxY: IntUm;
}

export function getPartCourtyardBoundsUm(part: PlacedShieldPart, fp?: FootprintDef | null): RectBoundsUm {
  const def = fp ?? getFootprintDef(part.footprintId);
  if (!def) {
    return { minX: part.xUm - 1500, minY: part.yUm - 1500, maxX: part.xUm + 1500, maxY: part.yUm + 1500 };
  }
  const c = def.courtyardUm;
  const corners = [
    transformLocalToWorldUm(c.xUm, c.yUm, part),
    transformLocalToWorldUm(c.xUm + c.widthUm, c.yUm, part),
    transformLocalToWorldUm(c.xUm + c.widthUm, c.yUm + c.heightUm, part),
    transformLocalToWorldUm(c.xUm, c.yUm + c.heightUm, part)
  ];
  return {
    minX: Math.min(...corners.map((p) => p.xUm)),
    minY: Math.min(...corners.map((p) => p.yUm)),
    maxX: Math.max(...corners.map((p) => p.xUm)),
    maxY: Math.max(...corners.map((p) => p.yUm))
  };
}

export function getOutlineBoundsUm(polygon: ReadonlyArray<PointUm>): RectBoundsUm {
  if (polygon.length === 0) return { minX: 0, minY: 0, maxX: 50000, maxY: 50000 };
  return {
    minX: Math.min(...polygon.map((p) => p.xUm)),
    minY: Math.min(...polygon.map((p) => p.yUm)),
    maxX: Math.max(...polygon.map((p) => p.xUm)),
    maxY: Math.max(...polygon.map((p) => p.yUm))
  };
}

export function allocateNextRefDes(doc: ShieldDocument, prefix: string): string {
  const re = new RegExp(`^${prefix}(\\d+)$`);
  let maxNum = 0;
  for (const p of doc.parts) {
    const m = p.refDes.match(re);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  return `${prefix}${maxNum + 1}`;
}

export function createPlacedPart(
  doc: ShieldDocument,
  footprintId: string,
  xUm: IntUm,
  yUm: IntUm,
  opts?: { side?: MountingSide; rotationDeg?: number; valueLabel?: string; standoff?: PlacedShieldPart['standoff'] }
): PlacedShieldPart | null {
  const fp = getFootprintDef(footprintId);
  if (!fp) return null;
  const parsedStandoff = opts?.standoff ?? parseStandoffFootprintId(fp.id);
  const refDes = allocateNextRefDes(doc, fp.refPrefix);
  const id = `part_${refDes.toLowerCase()}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;
  const role: PlacedShieldPart['role'] = parsedStandoff
    ? 'standoff'
    : fp.electrical.modelKind === 'jumper'
      ? 'jumper'
      : fp.electrical.modelKind === 'testpoint'
        ? 'testpoint'
        : fp.category === 'mechanical'
          ? 'mounting-hole'
          : 'discrete';
  return {
    id,
    refDes,
    footprintId: fp.id,
    valueLabel: opts?.valueLabel || (parsedStandoff ? formatStandoffLabel(parsedStandoff) : fp.electrical.defaultValueLabel || fp.name),
    xUm: Math.round(xUm),
    yUm: Math.round(yUm),
    rotationDeg: opts?.rotationDeg ?? 0,
    side: opts?.side ?? (parsedStandoff ? 'bottom' : 'top'),
    role,
    padNets: {},
    ...(fp.electrical.defaults ? { electricalParams: { ...fp.electrical.defaults } } : {}),
    ...(parsedStandoff ? { standoff: parsedStandoff } : {})
  };
}
