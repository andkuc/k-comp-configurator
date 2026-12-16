// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless ISO/DIN Metric Hardware Tables (M2..M5) & Parametric Hex-Standoff / Round-Spacer Footprint Synthesizer
import {
  FOOTPRINT_SCHEMA_ID,
  type Body3dPrimitive,
  type FootprintDef,
  type MetricThreadSize,
  type ShieldStandoffParams,
  type StandoffForm,
  type StandoffMaterial,
  type StandoffThreadGender
} from '../../types';

export interface MetricHardwareSpec {
  readonly thread: MetricThreadSize;
  readonly nominalMm: number;
  readonly drillMm: number;
  readonly hexAcrossFlatsMm: number;
  readonly hexAcrossCornersMm: number;
  readonly roundOdMm: number;
  readonly keepOutDiamMm: number;
  readonly studLengthMm: number;
  readonly nutHeightMm: number;
  readonly screwHeadDiamMm: number;
  readonly screwHeadHeightMm: number;
  readonly defaultScrewLenMm: number;
}

export const METRIC_THREAD_SIZES: ReadonlyArray<MetricThreadSize> = ['M2', 'M2.5', 'M3', 'M4', 'M5'];
export const STANDOFF_LENGTH_PRESETS_MM: ReadonlyArray<number> = [6, 8.5, 10, 11, 12, 15, 20, 25];

export const METRIC_HARDWARE_TABLE: Readonly<Record<MetricThreadSize, MetricHardwareSpec>> = {
  M2: {
    thread: 'M2',
    nominalMm: 2.0,
    drillMm: 2.2,
    hexAcrossFlatsMm: 4.0,
    hexAcrossCornersMm: 4.62,
    roundOdMm: 4.0,
    keepOutDiamMm: 5.2,
    studLengthMm: 4.0,
    nutHeightMm: 1.6,
    screwHeadDiamMm: 3.8,
    screwHeadHeightMm: 1.6,
    defaultScrewLenMm: 5
  },
  'M2.5': {
    thread: 'M2.5',
    nominalMm: 2.5,
    drillMm: 2.7,
    hexAcrossFlatsMm: 4.5,
    hexAcrossCornersMm: 5.2,
    roundOdMm: 4.5,
    keepOutDiamMm: 5.8,
    studLengthMm: 5.0,
    nutHeightMm: 2.0,
    screwHeadDiamMm: 4.5,
    screwHeadHeightMm: 2.0,
    defaultScrewLenMm: 6
  },
  M3: {
    thread: 'M3',
    nominalMm: 3.0,
    drillMm: 3.2,
    hexAcrossFlatsMm: 5.5,
    hexAcrossCornersMm: 6.35,
    roundOdMm: 5.5,
    keepOutDiamMm: 6.8,
    studLengthMm: 6.0,
    nutHeightMm: 2.4,
    screwHeadDiamMm: 5.5,
    screwHeadHeightMm: 2.4,
    defaultScrewLenMm: 6
  },
  M4: {
    thread: 'M4',
    nominalMm: 4.0,
    drillMm: 4.3,
    hexAcrossFlatsMm: 7.0,
    hexAcrossCornersMm: 8.08,
    roundOdMm: 7.0,
    keepOutDiamMm: 8.6,
    studLengthMm: 8.0,
    nutHeightMm: 3.2,
    screwHeadDiamMm: 7.0,
    screwHeadHeightMm: 3.1,
    defaultScrewLenMm: 8
  },
  M5: {
    thread: 'M5',
    nominalMm: 5.0,
    drillMm: 5.3,
    hexAcrossFlatsMm: 8.0,
    hexAcrossCornersMm: 9.24,
    roundOdMm: 8.0,
    keepOutDiamMm: 9.8,
    studLengthMm: 10.0,
    nutHeightMm: 4.0,
    screwHeadDiamMm: 8.5,
    screwHeadHeightMm: 3.8,
    defaultScrewLenMm: 10
  }
};

export const STANDOFF_MATERIAL_COLORS: Readonly<Record<StandoffMaterial, string>> = {
  brass: '#d4a63a',
  'nylon-black': '#1e293b',
  'nylon-white': '#e2e8f0',
  steel: '#cbd5e1'
};

export function getMetricHardwareSpec(thread: MetricThreadSize): MetricHardwareSpec {
  return METRIC_HARDWARE_TABLE[thread] || METRIC_HARDWARE_TABLE.M3;
}

export function inferThreadFromDrillMm(drillMm: number): MetricThreadSize {
  if (drillMm <= 2.4) return 'M2';
  if (drillMm <= 2.95) return 'M2.5';
  if (drillMm <= 3.7) return 'M3';
  if (drillMm <= 4.7) return 'M4';
  return 'M5';
}

export function clampStandoffLengthMm(len: number): number {
  if (!Number.isFinite(len)) return 11;
  return Math.round(Math.max(3, Math.min(40, len)) * 10) / 10;
}

export function normalizeStandoffParams(p: ShieldStandoffParams): ShieldStandoffParams {
  const form: StandoffForm = p.form === 'round' ? 'round' : 'hex';
  const gender: StandoffThreadGender =
    form === 'round' ? 'through' : p.gender === 'mf' || p.gender === 'mm' ? p.gender : 'ff';
  return {
    thread: METRIC_HARDWARE_TABLE[p.thread] ? p.thread : 'M3',
    form,
    gender,
    lengthMm: clampStandoffLengthMm(p.lengthMm),
    material: STANDOFF_MATERIAL_COLORS[p.material] ? p.material : 'brass',
    ...(gender === 'mf' && p.flipStud ? { flipStud: true } : {}),
    includeFasteners: p.includeFasteners !== false
  };
}

export function makeDefaultStandoffParams(stackHeightMm = 11, thread: MetricThreadSize = 'M3'): ShieldStandoffParams {
  return normalizeStandoffParams({
    thread,
    form: 'hex',
    gender: 'ff',
    lengthMm: clampStandoffLengthMm(stackHeightMm),
    material: 'brass',
    includeFasteners: true
  });
}

function formatLenToken(lenMm: number): string {
  return Number.isInteger(lenMm) ? String(lenMm) : lenMm.toFixed(1).replace(/\.0$/, '');
}

export function buildMountingHoleFootprintId(thread: MetricThreadSize): string {
  return `MountingHole_${thread}`;
}

export function buildStandoffFootprintId(raw: ShieldStandoffParams): string {
  const p = normalizeStandoffParams(raw);
  const lenTok = formatLenToken(p.lengthMm);
  if (p.form === 'round') {
    return `Spacer_Round_${p.thread}_L${lenTok}mm`;
  }
  const gTok = p.gender.toUpperCase();
  return `Standoff_Hex_${gTok}_${p.thread}_L${lenTok}mm`;
}

export function parseStandoffFootprintId(id: string): ShieldStandoffParams | null {
  const hexMatch = id.match(/^Standoff_Hex_(FF|MF|MM)_(M2\.5|M[2345])_L(\d+(?:\.\d+)?)mm$/);
  if (hexMatch) {
    return normalizeStandoffParams({
      form: 'hex',
      gender: hexMatch[1].toLowerCase() as StandoffThreadGender,
      thread: hexMatch[2] as MetricThreadSize,
      lengthMm: Number(hexMatch[3]),
      material: 'brass',
      includeFasteners: true
    });
  }
  const spcMatch = id.match(/^Spacer_Round_(M2\.5|M[2345])_L(\d+(?:\.\d+)?)mm$/);
  if (spcMatch) {
    return normalizeStandoffParams({
      form: 'round',
      gender: 'through',
      thread: spcMatch[1] as MetricThreadSize,
      lengthMm: Number(spcMatch[2]),
      material: 'nylon-black',
      includeFasteners: true
    });
  }
  return null;
}

const MATERIAL_SHORT: Readonly<Record<StandoffMaterial, string>> = {
  brass: 'Brass',
  'nylon-black': 'Nylon',
  'nylon-white': 'Nylon White',
  steel: 'Steel'
};

export function formatStandoffLabel(raw: ShieldStandoffParams): string {
  const p = normalizeStandoffParams(raw);
  const lenTok = formatLenToken(p.lengthMm);
  const mat = MATERIAL_SHORT[p.material];
  if (p.form === 'round') {
    return `Round Spacer ${p.thread} × ${lenTok} mm (${mat})`;
  }
  const gLabel = p.gender === 'mf' ? 'M/F' : p.gender === 'mm' ? 'M/M' : 'F/F';
  return `Hex Standoff ${p.thread} × ${lenTok} mm ${gLabel} (${mat})`;
}

export interface StandoffFastenerItem {
  readonly comment: string;
  readonly footprintId: string;
  readonly quantity: number;
}

/**
 * Derives the exact screws and hex nuts physically required for a given standoff/spacer configuration.
 */
export function deriveStandoffFasteners(raw: ShieldStandoffParams, pcbThickMm = 1.6): StandoffFastenerItem[] {
  const p = normalizeStandoffParams(raw);
  if (p.includeFasteners === false) return [];
  const spec = getMetricHardwareSpec(p.thread);
  const matTag = p.material.startsWith('nylon') ? 'Nylon' : 'Steel';

  if (p.form === 'round' || p.gender === 'through') {
    const screwLen = Math.ceil(p.lengthMm + pcbThickMm * 2 + spec.nutHeightMm + 1.5);
    return [
      {
        comment: `Pan-Head Screw ${p.thread} × ${screwLen} mm (${matTag})`,
        footprintId: `Fastener_Screw_${p.thread}x${screwLen}`,
        quantity: 1
      },
      {
        comment: `Hex Nut ${p.thread} (${matTag})`,
        footprintId: `Fastener_Nut_${p.thread}`,
        quantity: 1
      }
    ];
  }
  if (p.gender === 'ff') {
    return [
      {
        comment: `Pan-Head Screw ${p.thread} × ${spec.defaultScrewLenMm} mm (${matTag})`,
        footprintId: `Fastener_Screw_${p.thread}x${spec.defaultScrewLenMm}`,
        quantity: 2
      }
    ];
  }
  if (p.gender === 'mf') {
    return [
      {
        comment: `Pan-Head Screw ${p.thread} × ${spec.defaultScrewLenMm} mm (${matTag})`,
        footprintId: `Fastener_Screw_${p.thread}x${spec.defaultScrewLenMm}`,
        quantity: 1
      },
      {
        comment: `Hex Nut ${p.thread} (${matTag})`,
        footprintId: `Fastener_Nut_${p.thread}`,
        quantity: 1
      }
    ];
  }
  // M/M
  return [
    {
      comment: `Hex Nut ${p.thread} (${matTag})`,
      footprintId: `Fastener_Nut_${p.thread}`,
      quantity: 2
    }
  ];
}

export function buildStandoffBody3d(raw: ShieldStandoffParams): ReadonlyArray<Body3dPrimitive> {
  const p = normalizeStandoffParams(raw);
  const spec = getMetricHardwareSpec(p.thread);
  const diamUm = Math.round((p.form === 'hex' ? spec.hexAcrossCornersMm : spec.roundOdMm) * 1000);
  const heightUm = Math.round(p.lengthMm * 1000);
  return [
    {
      shape: 'cylinder',
      xUm: 0,
      yUm: 0,
      zUm: 0,
      diameterUm: diamUm,
      heightUm,
      axis: 'z',
      label: formatStandoffLabel(p),
      colorHex: STANDOFF_MATERIAL_COLORS[p.material]
    }
  ];
}

function buildHexSilkscreen(radiusUm: number): FootprintDef['silkscreen'] {
  const segs: Array<FootprintDef['silkscreen'][number]> = [];
  for (let i = 0; i < 6; i++) {
    const a1 = (i * Math.PI) / 3;
    const a2 = ((i + 1) * Math.PI) / 3;
    segs.push({
      kind: 'line',
      x1Um: Math.round(Math.cos(a1) * radiusUm),
      y1Um: Math.round(Math.sin(a1) * radiusUm),
      x2Um: Math.round(Math.cos(a2) * radiusUm),
      y2Um: Math.round(Math.sin(a2) * radiusUm)
    });
  }
  return segs;
}

/**
 * Deterministically synthesizes parametric Mounting Hole (`MountingHole_M2..M5`) and
 * Standoff / Spacer (`Standoff_Hex_*` / `Spacer_Round_*`) footprints.
 */
export function synthesizeMechanicalFootprint(id: string): FootprintDef | null {
  const mhMatch = id.match(/^MountingHole_(M2\.5|M[2345])$/);
  if (mhMatch) {
    const thread = mhMatch[1] as MetricThreadSize;
    const spec = getMetricHardwareSpec(thread);
    const drillUm = Math.round(spec.drillMm * 1000);
    const keepOutUm = Math.round(spec.keepOutDiamMm * 1000);
    const half = Math.round(keepOutUm / 2);
    return {
      schema: FOOTPRINT_SCHEMA_ID,
      id,
      name: `Mounting Hole ${thread} (Ø${spec.drillMm.toFixed(1)} mm)`,
      category: 'mechanical',
      mountType: 'mechanical',
      refPrefix: 'H',
      pads: [
        {
          id: '1',
          kind: 'npth',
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
      electrical: { modelKind: 'mechanical', defaultValueLabel: thread },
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
          label: `${thread} Mounting Hole`
        }
      ]
    };
  }

  const parsed = parseStandoffFootprintId(id);
  if (!parsed) return null;
  const spec = getMetricHardwareSpec(parsed.thread);
  const drillUm = Math.round(spec.drillMm * 1000);
  const keepOutUm = Math.round(spec.keepOutDiamMm * 1000);
  const half = Math.round(keepOutUm / 2);
  const hexRUm = Math.round((spec.hexAcrossCornersMm / 2) * 1000);
  const odRUm = Math.round((spec.roundOdMm / 2) * 1000);

  return {
    schema: FOOTPRINT_SCHEMA_ID,
    id,
    name: formatStandoffLabel(parsed),
    category: 'mechanical',
    mountType: 'mechanical',
    refPrefix: 'MP',
    pads: [
      {
        id: '1',
        kind: 'npth',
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
    courtyardUm: { xUm: -half - 300, yUm: -half - 300, widthUm: keepOutUm + 600, heightUm: keepOutUm + 600 },
    silkscreen:
      parsed.form === 'hex'
        ? [...buildHexSilkscreen(hexRUm), { kind: 'circle', cxUm: 0, cyUm: 0, rUm: half }]
        : [
            { kind: 'circle', cxUm: 0, cyUm: 0, rUm: odRUm },
            { kind: 'circle', cxUm: 0, cyUm: 0, rUm: half }
          ],
    electrical: { modelKind: 'mechanical', defaultValueLabel: formatStandoffLabel(parsed) },
    body3d: buildStandoffBody3d(parsed),
    enclosureFeatures: [
      {
        id: 'standoff_boss',
        kind: 'mount-boss',
        accessFace: 'bottom',
        xUm: -half,
        yUm: -half,
        zUm: 0,
        widthUm: keepOutUm,
        heightUm: keepOutUm,
        label: formatStandoffLabel(parsed)
      }
    ]
  };
}
