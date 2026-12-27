// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Footprints of parts in the lead of a battery: fuses and connectors, with the measures of their data sheets (read on 2026-12-27)
import { FOOTPRINT_SCHEMA_ID, type FootprintDef, type FootprintPadDef } from '../../types';

const BOTH: ReadonlyArray<'F.Cu' | 'B.Cu'> = ['F.Cu', 'B.Cu'];
/** Room around a body, as for the other parts of the library. */
const COURTYARD_UM = 250;

/** Largest width (A), height above the board (B) and thickness (E) from Bourns MF-R, page 3. */
const FUSE_BODIES_MM = {
  'MF-R050': { width: 7.9, height: 13.7, depth: 3.1 },
  'MF-R090': { width: 11.7, height: 16.7, depth: 3.1 },
  'MF-R110': { width: 8.9, height: 14.0, depth: 3.0 }
} as const;

export function fuseFootprintId(modelId: string): string {
  return `Fuse_PPTC_${modelId}`;
}

/**
 * Leads 0.51 mm at 5.1 ± 0.7 mm (they bend easily). IPC-2222 level A: hole 0.51 + 0.25 = 0.76, taken as 0.80 mm. The
 * data sheet gives the envelope of the body only, so the space below the disc counts as filled.
 */
function buildFuseFootprint(modelId: keyof typeof FUSE_BODIES_MM): FootprintDef {
  const { width, height, depth } = FUSE_BODIES_MM[modelId];
  const [w, h, d] = [width, height, depth].map((mm) => Math.round(mm * 1000));
  const pad = (id: string, xUm: number): FootprintPadDef => ({
    id, kind: 'tht', shape: 'circle', xUm, yUm: 0, widthUm: 1700, heightUm: 1700, drillUm: 800, layers: BOTH, electricalRole: 'passive'
  });
  return {
    schema: FOOTPRINT_SCHEMA_ID,
    id: fuseFootprintId(modelId),
    name: `Resettable Fuse ${modelId} (RM 5.1 mm)`,
    category: 'passive',
    mountType: 'tht',
    refPrefix: 'F',
    minSkillLevel: 'intermediate',
    pads: [pad('1', -2550), pad('2', 2550)],
    courtyardUm: { xUm: -w / 2 - COURTYARD_UM, yUm: -d / 2 - COURTYARD_UM, widthUm: w + 2 * COURTYARD_UM, heightUm: d + 2 * COURTYARD_UM },
    silkscreen: [{ kind: 'rect', xUm: -w / 2, yUm: -d / 2, widthUm: w, heightUm: d }],
    electrical: { modelKind: 'fuse', defaultValueLabel: 'PPTC' },
    openLeads: true,
    body3d: [{ shape: 'box', xUm: -w / 2, yUm: -d / 2, zUm: 0, widthUm: w, depthUm: d, heightUm: h, colorHex: '#f59e0b' }]
  };
}

export type XhPinCount = 2 | 3 | 4;

export function xhFootprintId(pinCount: XhPinCount): string {
  return `JST_XH_B${pinCount}B-XH-A`;
}

/**
 * JST XH, top entry (data sheet eXH): pins 0.64 mm square every 2.5 mm, the first 2.45 mm from the end; body 5.75 mm deep
 * with the pins 2.35 mm from one side, 7 mm high, 9.8 mm with the plug. Hole 1.0 mm: allowed for every number of pins
 * (1.0 ± 0.05 for two, 0.9 + 0.1 from three on). The wires above the plug have no measure there, so they are not modelled.
 */
function buildXhFootprint(pinCount: XhPinCount): FootprintDef {
  const span = (pinCount - 1) * 2500;
  const [w, d, back] = [span + 4900, 5750, -2350];
  const pads = Array.from({ length: pinCount }, (_, i): FootprintPadDef => ({
    id: String(i + 1), kind: 'tht', shape: i === 0 ? 'rect' : 'circle', xUm: i * 2500 - span / 2, yUm: 0,
    widthUm: 1700, heightUm: 1700, drillUm: 1000, layers: BOTH, electricalRole: 'io'
  }));
  const box = { shape: 'box', xUm: -w / 2, yUm: back, widthUm: w, depthUm: d } as const;
  return {
    schema: FOOTPRINT_SCHEMA_ID,
    id: xhFootprintId(pinCount),
    name: `JST XH ${pinCount}-Pin (B${pinCount}B-XH-A, RM 2.5 mm)`,
    category: 'connector',
    mountType: 'tht',
    refPrefix: 'J',
    minSkillLevel: 'intermediate',
    pads,
    courtyardUm: { xUm: -w / 2 - COURTYARD_UM, yUm: back - COURTYARD_UM, widthUm: w + 2 * COURTYARD_UM, heightUm: d + 2 * COURTYARD_UM },
    silkscreen: [{ kind: 'rect', xUm: -w / 2, yUm: back, widthUm: w, heightUm: d }],
    electrical: { modelKind: 'connector', defaultValueLabel: `XH ${pinCount}P` },
    body3d: [
      { ...box, zUm: 0, heightUm: 7000, colorHex: '#f1f5f9' },
      { ...box, zUm: 7000, heightUm: 2800, label: 'Plug', colorHex: '#cbd5e1' }
    ]
  };
}

export const DC_JACK_FOOTPRINT_ID = 'DC_Jack_5.5x2.1mm_DCJ0202';

/**
 * DC jack like the one on the K-Comp V2, sizes from its drawing (concept §2.4), opening to the south. Which side the
 * third terminal is on comes from the package of the board. The terminals are 1.0 × 3.0 mm; a round hole has to take
 * the diagonal of 3.16 mm. The third one opens when a plug goes in and stays free here.
 */
const DC_JACK: FootprintDef = {
  schema: FOOTPRINT_SCHEMA_ID,
  id: DC_JACK_FOOTPRINT_ID,
  name: 'DC Jack 5.5 × 2.1 mm',
  category: 'connector',
  mountType: 'tht',
  refPrefix: 'J',
  minSkillLevel: 'intermediate',
  pads: ([['+', 0, -6800, 'vcc'], ['-', 0, -600, 'gnd'], ['3', 4700, -3800, 'nc']] as const).map(([id, xUm, yUm, electricalRole]): FootprintPadDef => ({
    id, kind: 'tht', shape: 'circle', xUm, yUm, widthUm: 4400, heightUm: 4400, drillUm: 3200, layers: BOTH, electricalRole
  })),
  courtyardUm: { xUm: -4750, yUm: -9250, widthUm: 11_900, heightUm: 16_600 },
  silkscreen: [
    { kind: 'rect', xUm: -4500, yUm: -7100, widthUm: 9000, heightUm: 14_200 },
    { kind: 'line', x1Um: -4500, y1Um: 3700, x2Um: 4500, y2Um: 3700 }
  ],
  electrical: { modelKind: 'connector', defaultValueLabel: 'DC 5.5/2.1' },
  body3d: [
    { shape: 'box', xUm: -4500, yUm: -7100, zUm: 0, widthUm: 9000, depthUm: 14_200, heightUm: 11_000, colorHex: '#1e293b' }
  ],
  enclosureFeatures: [
    { id: 'dc_port', kind: 'side-port', accessFace: 'south', xUm: -3150, yUm: 7100, zUm: 3350, widthUm: 6300, heightUm: 6300, label: 'DC 5.5 × 2.1' }
  ]
};

export const POWER_FOOTPRINTS: ReadonlyArray<FootprintDef> = [
  buildFuseFootprint('MF-R050'),
  buildFuseFootprint('MF-R090'),
  buildFuseFootprint('MF-R110'),
  buildXhFootprint(2),
  buildXhFootprint(3),
  buildXhFootprint(4),
  DC_JACK
];
