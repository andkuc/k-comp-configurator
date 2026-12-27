// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Footprint Registry & Parametric 1xN Header / Mounting-Hole Synthesizer
import {
  FOOTPRINT_SCHEMA_ID,
  type BoardConnectorKind,
  type FootprintDef,
  type FootprintPadDef,
  type IntUm,
  type MechanicalHeaderSpec,
  type MechanicalHoleSpec
} from '../../types';
import { CORE_FOOTPRINTS } from './footprints-data';
import { EXTRA_FOOTPRINTS } from './footprints-extra';
import { POWER_FOOTPRINTS } from './footprints-power';
import { buildCableBreakoutFootprint, synthesizeParametricConnectorFootprint } from './parametric-footprints';
import { synthesizeBatteryHolderFootprint } from './holder-footprint';
import { synthesizeMechanicalFootprint } from './standoffs';

const ALL_STATIC_FOOTPRINTS: ReadonlyArray<FootprintDef> = [...CORE_FOOTPRINTS, ...EXTRA_FOOTPRINTS, ...POWER_FOOTPRINTS];
const coreMap = new Map<string, FootprintDef>(ALL_STATIC_FOOTPRINTS.map((f) => [f.id, f]));
const dynamicCache = new Map<string, FootprintDef>();

const SKILL_RANK: Readonly<Record<string, number>> = {
  beginner: 0,
  intermediate: 1,
  professional: 2,
  custom: 2
};

export function buildParametricHeaderFootprint(
  id: string,
  pinCount: number,
  pitchUm: IntUm = 2540,
  connectorKind: BoardConnectorKind = 'female-up',
  pinNames?: ReadonlyArray<string>
): FootprintDef {
  const existing = dynamicCache.get(id);
  if (existing) return existing;

  const pads: FootprintPadDef[] = [];
  for (let i = 0; i < pinCount; i++) {
    pads.push({
      id: String(i + 1),
      name: pinNames?.[i] || String(i + 1),
      kind: 'tht',
      shape: i === 0 ? 'rect' : 'circle',
      xUm: Math.round(i * pitchUm),
      yUm: 0,
      widthUm: 1750,
      heightUm: 1750,
      drillUm: 1000,
      layers: ['F.Cu', 'B.Cu'],
      ...(i === 0 ? { pin1: true } : {}),
      electricalRole: 'io'
    });
  }

  const totalLen = Math.max(pitchUm, pinCount * pitchUm);
  const bodyHeightUm = connectorKind === 'male-down' ? 8500 : 2500;

  const def: FootprintDef = {
    schema: FOOTPRINT_SCHEMA_ID,
    id,
    name: `Header 1×${pinCount} (${(pitchUm / 1000).toFixed(2)} mm)`,
    category: 'connector',
    mountType: 'tht',
    refPrefix: 'J',
    pads,
    courtyardUm: {
      xUm: -Math.round(pitchUm / 2) - 300,
      yUm: -1600,
      widthUm: totalLen + 600,
      heightUm: 3200
    },
    silkscreen: [
      {
        kind: 'rect',
        xUm: -Math.round(pitchUm / 2),
        yUm: -1270,
        widthUm: totalLen,
        heightUm: 2540
      }
    ],
    electrical: { modelKind: 'connector', defaultValueLabel: `1×${pinCount}` },
    body3d: [
      {
        shape: 'box',
        xUm: -Math.round(pitchUm / 2),
        yUm: -1270,
        zUm: 0,
        widthUm: totalLen,
        depthUm: 2540,
        heightUm: bodyHeightUm,
        colorHex: '#0f172a'
      }
    ]
  };
  dynamicCache.set(id, def);
  return def;
}

export function getBaseHeaderFootprintId(boardId: string, hdr: MechanicalHeaderSpec): string {
  return `BaseHeader_${boardId}_${hdr.id}_${hdr.pinCount}p`;
}

export function ensureBaseHeaderFootprint(boardId: string, hdr: MechanicalHeaderSpec): FootprintDef {
  const fpId = getBaseHeaderFootprintId(boardId, hdr);
  return buildParametricHeaderFootprint(
    fpId,
    hdr.pinCount,
    Math.round(hdr.pitchMm * 1000),
    hdr.boardConnectorKind || 'female-up',
    hdr.pins
  );
}

export function ensureMountingHoleFootprint(hole: MechanicalHoleSpec): FootprintDef {
  const drillUm = Math.round(hole.drillMm * 1000);
  const keepOutUm = Math.round((hole.keepOutDiamMm || hole.drillMm * 2) * 1000);
  const id = `MountingHole_D${drillUm}_K${keepOutUm}_${hole.plated ? 'PTH' : 'NPTH'}`;
  const existing = dynamicCache.get(id);
  if (existing) return existing;

  const half = Math.round(keepOutUm / 2);
  const def: FootprintDef = {
    schema: FOOTPRINT_SCHEMA_ID,
    id,
    name: `Mounting Hole Ø${hole.drillMm.toFixed(1)} mm`,
    category: 'mechanical',
    mountType: 'mechanical',
    refPrefix: 'H',
    pads: [
      {
        id: '1',
        kind: hole.plated ? 'tht' : 'npth',
        shape: 'circle',
        xUm: 0,
        yUm: 0,
        widthUm: keepOutUm,
        heightUm: keepOutUm,
        drillUm,
        layers: ['F.Cu', 'B.Cu'],
        electricalRole: 'mech'
      }
    ],
    courtyardUm: { xUm: -half - 200, yUm: -half - 200, widthUm: keepOutUm + 400, heightUm: keepOutUm + 400 },
    silkscreen: [{ kind: 'circle', cxUm: 0, cyUm: 0, rUm: half }],
    electrical: { modelKind: 'mechanical', defaultValueLabel: `Ø${hole.drillMm.toFixed(1)}mm` },
    body3d: [],
    enclosureFeatures: [
      {
        id: 'mount_boss',
        kind: 'mount-boss',
        accessFace: 'bottom',
        xUm: -half,
        yUm: -half,
        zUm: 0,
        widthUm: keepOutUm,
        heightUm: keepOutUm,
        label: hole.id
      }
    ]
  };
  dynamicCache.set(id, def);
  return def;
}

export function registerDynamicFootprint(def: FootprintDef): FootprintDef {
  dynamicCache.set(def.id, def);
  return def;
}

export function getCachedFootprintDef(id: string): FootprintDef | null {
  return coreMap.get(id) || dynamicCache.get(id) || null;
}

/** Rebuilds a footprint from its ID alone, or says `null` when the ID is not one of its kind. */
type FootprintBuilder = (id: string) => FootprintDef | null;

function cableBreakoutFromId(id: string): FootprintDef | null {
  const m = id.match(/^ModCable_(.+)_(\d+)p$/);
  if (!m) return null;
  const names = Array.from({ length: Number(m[2]) }, (_, i) => String(i + 1));
  return buildCableBreakoutFootprint(id, m[1], names);
}

function headerFromId(id: string): FootprintDef | null {
  const m = id.match(/^(?:BaseHeader|ModSock|ModSolder)_(.+)_(\d+)p$/);
  return m && buildParametricHeaderFootprint(id, Number(m[2]), 2540);
}

function boardHoleFromId(id: string): FootprintDef | null {
  const m = id.match(/^MountingHole_D(\d+)_K(\d+)_(PTH|NPTH)$/);
  return (
    m &&
    ensureMountingHoleFootprint({
      id: 'MH',
      xMm: 0,
      yMm: 0,
      drillMm: Number(m[1]) / 1000,
      keepOutDiamMm: Number(m[2]) / 1000,
      plated: m[3] === 'PTH'
    })
  );
}

/**
 * One entry per family of IDs that carry their own measures. The first builder that knows the ID wins, so saved projects
 * and share links get their footprints back without anything being registered beforehand. Every builder needs sample IDs in
 * `shield-footprint-spacing.test.ts`, which holds their pads against the manufacturing rules.
 */
export const FOOTPRINT_BUILDERS: ReadonlyArray<FootprintBuilder> = [
  cableBreakoutFromId,
  headerFromId,
  boardHoleFromId,
  synthesizeMechanicalFootprint,
  synthesizeParametricConnectorFootprint,
  synthesizeBatteryHolderFootprint
];

export function getFootprintDef(id: string): FootprintDef | null {
  const known = getCachedFootprintDef(id);
  if (known) return known;
  for (const build of FOOTPRINT_BUILDERS) {
    const def = build(id);
    if (def) {
      dynamicCache.set(id, def);
      return def;
    }
  }
  return null;
}

export function listPlaceableFootprints(skillPreset: string = 'professional'): ReadonlyArray<FootprintDef> {
  const maxRank = SKILL_RANK[skillPreset] ?? 2;
  return ALL_STATIC_FOOTPRINTS.filter((f) => {
    const req = SKILL_RANK[f.minSkillLevel || 'beginner'] ?? 0;
    return req <= maxRank;
  });
}
