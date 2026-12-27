// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Parametric PCB Footprint Synthesizers (PinHeader, PinSocket, Screw Terminal 2..6P & DIP-8/14/16)
import {
  FOOTPRINT_SCHEMA_ID,
  type Body3dPrimitive,
  type EnclosureFeatureHint,
  type FootprintDef,
  type FootprintPadDef
} from '../../types';
import { buildMountingHoleFootprintId, METRIC_HARDWARE_TABLE, METRIC_THREAD_SIZES } from './standoffs';

export const JUMPER_PITCH_PRESETS_MM: ReadonlyArray<number> = [5.08, 7.62, 10.16, 12.7, 15.24, 20.32];

export function clampCustomHoleDiameterMm(mm: number): number {
  if (!Number.isFinite(mm)) return 3.2;
  return Math.round(Math.max(1.0, Math.min(15.0, mm)) * 10) / 10;
}

export function buildCustomMountingHoleFootprintId(drillMm: number): string {
  const clamped = clampCustomHoleDiameterMm(drillMm);
  const exactMetric = METRIC_THREAD_SIZES.find((th) => Math.abs(METRIC_HARDWARE_TABLE[th].drillMm - clamped) < 0.04);
  if (exactMetric) return buildMountingHoleFootprintId(exactMetric);
  return `MountingHole_Custom_D${Math.round(clamped * 1000)}`;
}

export function buildJumperFootprintId(pitchMm = 10.16): string {
  const clamped = Math.round(Math.max(2.54, Math.min(30.48, pitchMm)) * 100) / 100;
  return `Jumper_Wire_RM${clamped.toFixed(2).replace(/\.?0+$/, '')}mm`;
}

export function parseJumperPitchMm(id: string): number | null {
  const m = id.match(/^Jumper_Wire_RM(\d+(?:\.\d+)?)mm$/);
  return m ? Number(m[1]) : null;
}

const BOTH: ReadonlyArray<'F.Cu' | 'B.Cu'> = ['F.Cu', 'B.Cu'];

function makeThtPad(
  id: string,
  xUm: number,
  yUm: number,
  diamUm: number,
  drillUm: number,
  pin1 = false
): FootprintPadDef {
  return {
    id,
    kind: 'tht',
    shape: pin1 ? 'rect' : 'circle',
    xUm,
    yUm,
    widthUm: diamUm,
    heightUm: diamUm,
    drillUm,
    layers: BOTH,
    ...(pin1 ? { pin1: true } : {}),
    electricalRole: 'io'
  };
}

export function synthesizeParametricConnectorFootprint(id: string): FootprintDef | null {
  // 1. Configurable PinHeader / PinSocket (1x2 .. 1x16, Vertical or Horizontal 90-deg)
  const hdrMatch = id.match(/^(PinHeader|PinSocket)_1x(\d+)_P2\.54mm_(Vertical|Horizontal)$/);
  if (hdrMatch) {
    const isSocket = hdrMatch[1] === 'PinSocket';
    const count = Math.max(2, Math.min(16, Number(hdrMatch[2])));
    const isHoriz = hdrMatch[3] === 'Horizontal';
    const pitchUm = 2540;
    const totalW = count * pitchUm;
    const startX = -Math.round(((count - 1) * pitchUm) / 2);

    const pads: FootprintPadDef[] = [];
    for (let i = 0; i < count; i++) {
      pads.push(makeThtPad(String(i + 1), startX + i * pitchUm, 0, 1750, 1000, i === 0));
    }

    const bodyX0 = startX - 1270;
    const bodyY0 = isHoriz ? -1270 : -1270;
    const bodyD = isHoriz ? (isSocket ? 9200 : 7500) : 2540;
    const bodyH = isHoriz ? 2540 : (isSocket ? 8500 : 11200);
    const body3d: Body3dPrimitive[] = isHoriz
      ? [
          {
            shape: 'box',
            xUm: bodyX0,
            yUm: bodyY0,
            zUm: 0,
            widthUm: totalW,
            depthUm: isSocket ? 8500 : 2540,
            heightUm: 2540,
            colorHex: '#1e293b'
          },
          ...(!isSocket
            ? [
                {
                  shape: 'box' as const,
                  xUm: bodyX0 + 400,
                  yUm: 1270,
                  zUm: 950,
                  widthUm: totalW - 800,
                  depthUm: 6000,
                  heightUm: 640,
                  colorHex: '#eab308'
                }
              ]
            : [])
        ]
      : [
          {
            shape: 'box',
            xUm: bodyX0,
            yUm: -1270,
            zUm: 0,
            widthUm: totalW,
            depthUm: 2540,
            heightUm: isSocket ? 8500 : 2540,
            colorHex: '#1e293b'
          }
        ];

    const enclosureFeatures: EnclosureFeatureHint[] = isHoriz
      ? [
          {
            id: 'hdr_side',
            kind: 'side-port',
            accessFace: 'south',
            xUm: bodyX0,
            yUm: bodyY0,
            zUm: 0,
            widthUm: totalW,
            heightUm: bodyH,
            clearanceUm: 600,
            label: `${isSocket ? 'Socket' : 'Header'} 1x${count} 90°`
          }
        ]
      : [];

    return {
      schema: FOOTPRINT_SCHEMA_ID,
      id,
      name: `${isSocket ? 'Pin Socket' : 'Pin Header'} 1×${count} (${isHoriz ? '90° Angled' : 'Vertical'})`,
      category: 'connector',
      mountType: 'tht',
      refPrefix: 'J',
      pads,
      courtyardUm: {
        xUm: bodyX0 - 350,
        yUm: bodyY0 - 350,
        widthUm: totalW + 700,
        heightUm: bodyD + 700
      },
      silkscreen: [
        { kind: 'rect', xUm: bodyX0, yUm: bodyY0, widthUm: totalW, heightUm: bodyD }
      ],
      electrical: { modelKind: 'connector', defaultValueLabel: `${isSocket ? 'Socket' : 'Header'} 1×${count}` },
      body3d,
      // A plug goes onto lying pins, so there is no room for another part below or above them
      ...(isHoriz && !isSocket ? { fillsEnvelope: true as const } : {}),
      ...(enclosureFeatures.length ? { enclosureFeatures } : {})
    };
  }

  // 2. Configurable Screw Terminal (2P .. 6P, RM 5.08 mm)
  const termMatch = id.match(/^Terminal_5\.08mm_(\d+)P$/);
  if (termMatch) {
    const count = Math.max(2, Math.min(6, Number(termMatch[1])));
    const pitchUm = 5080;
    const totalW = count * pitchUm;
    const startX = -Math.round(((count - 1) * pitchUm) / 2);

    const pads: FootprintPadDef[] = [];
    for (let i = 0; i < count; i++) {
      pads.push(makeThtPad(String(i + 1), startX + i * pitchUm, 0, 2600, 1300, i === 0));
    }

    const x0 = -Math.round(totalW / 2);
    return {
      schema: FOOTPRINT_SCHEMA_ID,
      id,
      name: `Screw Terminal ${count}-Pin (RM 5.08 mm)`,
      category: 'connector',
      mountType: 'tht',
      refPrefix: 'J',
      pads,
      courtyardUm: { xUm: x0 - 400, yUm: -4200, widthUm: totalW + 800, heightUm: 8400 },
      silkscreen: [{ kind: 'rect', xUm: x0, yUm: -3800, widthUm: totalW, heightUm: 7600 }],
      electrical: { modelKind: 'connector', defaultValueLabel: `Term ${count}P` },
      body3d: [
        { shape: 'box', xUm: x0, yUm: -3800, zUm: 0, widthUm: totalW, depthUm: 7600, heightUm: 10000, colorHex: '#16a34a' }
      ],
      enclosureFeatures: [
        {
          id: 'term_port',
          kind: 'side-port',
          accessFace: 'south',
          xUm: x0,
          yUm: -3800,
          zUm: 0,
          widthUm: totalW,
          heightUm: 10000,
          clearanceUm: 600,
          label: `Terminal ${count}P`
        }
      ]
    };
  }

  // 3. Parametric DIP IC Socket (DIP_8_W7.62mm, DIP_14_W7.62mm, DIP_16_W7.62mm)
  const dipMatch = id.match(/^DIP_(\d+)_W7\.62mm$/);
  if (dipMatch) {
    const pinCount = Math.max(8, Math.min(24, Number(dipMatch[1])));
    const half = Math.floor(pinCount / 2);
    const rowSpacingUm = 7620;
    const startY = -Math.round(((half - 1) * 2540) / 2);
    const pads: FootprintPadDef[] = [];
    for (let i = 0; i < half; i++) {
      pads.push(makeThtPad(String(i + 1), -rowSpacingUm / 2, startY + i * 2540, 1600, 800, i === 0));
    }
    for (let i = 0; i < half; i++) {
      pads.push(makeThtPad(String(pinCount - i), rowSpacingUm / 2, startY + i * 2540, 1600, 800, false));
    }
    const bodyH = half * 2540 + 400;
    const y0 = -Math.round(bodyH / 2);
    return {
      schema: FOOTPRINT_SCHEMA_ID,
      id,
      name: `IC Socket DIP-${pinCount} (7.62 mm)`,
      category: 'ic',
      mountType: 'tht',
      refPrefix: 'U',
      pads,
      courtyardUm: { xUm: -5100, yUm: y0 - 500, widthUm: 10200, heightUm: bodyH + 1000 },
      silkscreen: [{ kind: 'rect', xUm: -3300, yUm: y0, widthUm: 6600, heightUm: bodyH }],
      electrical: { modelKind: 'ic-generic', defaultValueLabel: `DIP-${pinCount}` },
      body3d: [{ shape: 'box', xUm: -3400, yUm: y0, zUm: 0, widthUm: 6800, depthUm: bodyH, heightUm: 7200, colorHex: '#1e293b' }]
    };
  }

  // 4. Parametric Wire Jumper (0 Ohm single-sided PCB bridge)
  const jumperPitchMm = parseJumperPitchMm(id);
  if (jumperPitchMm !== null) {
    const pitchUm = Math.round(jumperPitchMm * 1000);
    const halfPitch = Math.round(pitchUm / 2);
    return {
      schema: FOOTPRINT_SCHEMA_ID,
      id,
      name: `Wire Jumper RM${jumperPitchMm.toFixed(2).replace(/\.?0+$/, '')} mm (0 Ω)`,
      category: 'connector',
      mountType: 'tht',
      refPrefix: 'JP',
      pads: [
        { id: '1', name: 'A', kind: 'tht', shape: 'circle', xUm: -halfPitch, yUm: 0, widthUm: 1850, heightUm: 1850, drillUm: 950, layers: BOTH, pin1: true, electricalRole: 'io' },
        { id: '2', name: 'B', kind: 'tht', shape: 'circle', xUm: halfPitch, yUm: 0, widthUm: 1850, heightUm: 1850, drillUm: 950, layers: BOTH, electricalRole: 'io' }
      ],
      courtyardUm: { xUm: -halfPitch - 1350, yUm: -1400, widthUm: pitchUm + 2700, heightUm: 2800 },
      silkscreen: [
        { kind: 'line', x1Um: -halfPitch + 1050, y1Um: 0, x2Um: halfPitch - 1050, y2Um: 0 },
        { kind: 'line', x1Um: -halfPitch + 1350, y1Um: -550, x2Um: halfPitch - 1350, y2Um: -550 },
        { kind: 'line', x1Um: -halfPitch + 1350, y1Um: 550, x2Um: halfPitch - 1350, y2Um: 550 }
      ],
      electrical: { modelKind: 'jumper', defaultValueLabel: `0 Ω (RM ${jumperPitchMm.toFixed(2).replace(/\.?0+$/, '')})` },
      openLeads: true,
      body3d: [{ shape: 'box', xUm: -halfPitch, yUm: -450, zUm: 0, widthUm: pitchUm, depthUm: 900, heightUm: 3200, label: `Jumper RM${jumperPitchMm}`, colorHex: '#f97316' }]
    };
  }

  // 5. Custom-Diameter Mounting Hole (1.0 .. 15.0 mm)
  const customMhMatch = id.match(/^MountingHole_Custom_D(\d+)$/);
  if (customMhMatch) {
    const drillUm = Math.max(1000, Math.min(15000, Number(customMhMatch[1])));
    const drillMm = drillUm / 1000;
    const keepOutUm = Math.round(Math.max(drillMm + 2.4, drillMm * 1.45) * 1000);
    const half = Math.round(keepOutUm / 2);
    return {
      schema: FOOTPRINT_SCHEMA_ID,
      id,
      name: `Mounting Hole Ø${drillMm.toFixed(1)} mm`,
      category: 'mechanical',
      mountType: 'mechanical',
      refPrefix: 'H',
      pads: [{ id: '1', kind: 'npth', shape: 'circle', xUm: 0, yUm: 0, widthUm: keepOutUm, heightUm: keepOutUm, drillUm, layers: BOTH, electricalRole: 'mech' }],
      courtyardUm: { xUm: -half - 200, yUm: -half - 200, widthUm: keepOutUm + 400, heightUm: keepOutUm + 400 },
      silkscreen: [{ kind: 'circle', cxUm: 0, cyUm: 0, rUm: half }],
      electrical: { modelKind: 'mechanical', defaultValueLabel: `Ø${drillMm.toFixed(1)} mm` },
      body3d: [],
      enclosureFeatures: [{ id: 'mount_boss', kind: 'mount-boss', accessFace: 'bottom', xUm: -half, yUm: -half, zUm: 0, widthUm: keepOutUm, heightUm: keepOutUm, label: `Hole Ø${drillMm.toFixed(1)} mm` }]
    };
  }

  return null;
}

/**
 * Builds a centered 1xN 2.54 mm cable-breakout pin header footprint with realistic Dupont plug
 * mechanical clearance (14 mm total height), Pin-1 silkscreen indicator, and electrical pin roles.
 */
export function buildCableBreakoutFootprint(
  id: string,
  moduleName: string,
  pinNames: ReadonlyArray<string>
): FootprintDef {
  const count = Math.max(1, pinNames.length);
  const pitchUm = 2540;
  const totalW = count * pitchUm;
  const startX = -Math.round(((count - 1) * pitchUm) / 2);
  const bodyX0 = startX - 1270;

  const pads: FootprintPadDef[] = pinNames.map((name, i) => ({
    id: String(i + 1),
    name,
    kind: 'tht',
    shape: i === 0 ? 'rect' : 'circle',
    xUm: startX + i * pitchUm,
    yUm: 0,
    widthUm: 1750,
    heightUm: 1750,
    drillUm: 1000,
    layers: BOTH,
    ...(i === 0 ? { pin1: true } : {}),
    electricalRole:
      name === 'GND'
        ? 'gnd'
        : name === 'VCC' || name === 'VIN' || name === '5V' || name === '3V3'
          ? 'vcc'
          : 'io'
  }));

  return {
    schema: FOOTPRINT_SCHEMA_ID,
    id,
    name: `${moduleName} Cable Header (1×${count})`,
    category: 'connector',
    mountType: 'tht',
    refPrefix: 'J',
    pads,
    courtyardUm: {
      xUm: bodyX0 - 400,
      yUm: -1900,
      widthUm: totalW + 800,
      heightUm: 3800
    },
    silkscreen: [
      { kind: 'rect', xUm: bodyX0, yUm: -1270, widthUm: totalW, heightUm: 2540 },
      // Pin-1 triangle/chamfer indicator on silkscreen
      { kind: 'line', x1Um: bodyX0 - 300, y1Um: -1550, x2Um: bodyX0 + 700, y2Um: -1550 },
      { kind: 'line', x1Um: bodyX0 - 300, y1Um: -1550, x2Um: bodyX0 - 300, y2Um: -550 },
      // Small cable-exit chevron on top edge to distinguish cable header from bare header
      { kind: 'line', x1Um: -600, y1Um: -1450, x2Um: 0, y2Um: -1950 },
      { kind: 'line', x1Um: 600, y1Um: -1450, x2Um: 0, y2Um: -1950 }
    ],
    electrical: { modelKind: 'connector', defaultValueLabel: `${moduleName} (Cable)` },
    body3d: [
      {
        shape: 'box',
        xUm: bodyX0,
        yUm: -1270,
        zUm: 0,
        widthUm: totalW,
        depthUm: 2540,
        heightUm: 2540,
        label: `${moduleName} Header`,
        colorHex: '#0f172a'
      },
      {
        shape: 'box',
        xUm: bodyX0,
        yUm: -1270,
        zUm: 2540,
        widthUm: totalW,
        depthUm: 2540,
        heightUm: 11500,
        label: `${moduleName} Dupont Cable`,
        colorHex: '#1e293b'
      }
    ]
  };
}
