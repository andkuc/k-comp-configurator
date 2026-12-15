// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Curated v1 Core Electronic & Mechanical Footprints (IntUm, Structured Electrical Models, 3D Bodies & Enclosure Hints)
import { FOOTPRINT_SCHEMA_ID, type FootprintDef, type FootprintPadDef } from '../../types';

const BOTH: ReadonlyArray<'F.Cu' | 'B.Cu'> = ['F.Cu', 'B.Cu'];
const TOP: ReadonlyArray<'F.Cu' | 'B.Cu'> = ['F.Cu'];

function thtPad(
  id: string,
  xUm: number,
  yUm: number,
  diamUm: number,
  drillUm: number,
  electricalRole: FootprintPadDef['electricalRole'],
  opts?: { shape?: FootprintPadDef['shape']; pin1?: boolean; name?: string }
): FootprintPadDef {
  return {
    id,
    ...(opts?.name ? { name: opts.name } : {}),
    kind: 'tht',
    shape: opts?.shape || (opts?.pin1 ? 'rect' : 'circle'),
    xUm,
    yUm,
    widthUm: diamUm,
    heightUm: diamUm,
    drillUm,
    layers: BOTH,
    ...(opts?.pin1 ? { pin1: true } : {}),
    electricalRole
  };
}

function smdPad(
  id: string,
  xUm: number,
  yUm: number,
  widthUm: number,
  heightUm: number,
  electricalRole: FootprintPadDef['electricalRole'],
  pin1 = false
): FootprintPadDef {
  return {
    id,
    kind: 'smd',
    shape: 'roundrect',
    xUm,
    yUm,
    widthUm,
    heightUm,
    cornerRatio: 0.2,
    layers: TOP,
    ...(pin1 ? { pin1: true } : {}),
    electricalRole
  };
}

function dipPads(pinCount: number, rowSpacingUm = 7620): FootprintPadDef[] {
  const half = pinCount / 2;
  const pads: FootprintPadDef[] = [];
  const startY = -((half - 1) * 2540) / 2;
  for (let i = 0; i < half; i++) {
    pads.push(thtPad(String(i + 1), -rowSpacingUm / 2, Math.round(startY + i * 2540), 1600, 800, 'io', { pin1: i === 0 }));
  }
  for (let i = 0; i < half; i++) {
    pads.push(thtPad(String(pinCount - i), rowSpacingUm / 2, Math.round(startY + i * 2540), 1600, 800, 'io'));
  }
  return pads;
}

export const CORE_FOOTPRINTS: ReadonlyArray<FootprintDef> = [
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'R_Axial_RM10.16',
    name: 'Resistor Axial 0.25W (RM 10.16 mm)',
    category: 'passive',
    mountType: 'tht',
    refPrefix: 'R',
    minSkillLevel: 'beginner',
    pads: [thtPad('1', -5080, 0, 1700, 800, 'passive'), thtPad('2', 5080, 0, 1700, 800, 'passive')],
    courtyardUm: { xUm: -6200, yUm: -1600, widthUm: 12400, heightUm: 3200 },
    silkscreen: [
      { kind: 'rect', xUm: -3200, yUm: -1200, widthUm: 6400, heightUm: 2400 },
      { kind: 'line', x1Um: -4100, y1Um: 0, x2Um: -3200, y2Um: 0 },
      { kind: 'line', x1Um: 3200, y1Um: 0, x2Um: 4100, y2Um: 0 }
    ],
    electrical: { modelKind: 'resistor', defaultValueLabel: '10k Ω', defaults: { resistanceOhm: 10000, powerRatingW: 0.25 } },
    body3d: [{ shape: 'box', xUm: -3200, yUm: -1200, zUm: 0, widthUm: 6400, depthUm: 2400, heightUm: 2600, colorHex: '#d97706' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'R_Axial_Vert_RM2.54',
    name: 'Resistor Vertical (RM 2.54 mm)',
    category: 'passive',
    mountType: 'tht',
    refPrefix: 'R',
    minSkillLevel: 'beginner',
    pads: [thtPad('1', -1270, 0, 1700, 800, 'passive'), thtPad('2', 1270, 0, 1700, 800, 'passive')],
    courtyardUm: { xUm: -2600, yUm: -1800, widthUm: 5200, heightUm: 3600 },
    silkscreen: [{ kind: 'circle', cxUm: -1270, cyUm: 0, rUm: 1350 }],
    electrical: { modelKind: 'resistor', defaultValueLabel: '330 Ω', defaults: { resistanceOhm: 330, powerRatingW: 0.25 } },
    body3d: [{ shape: 'cylinder', xUm: -1270, yUm: 0, zUm: 0, diameterUm: 2500, heightUm: 8000, colorHex: '#d97706' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'R_SMD_0805',
    name: 'Resistor SMD 0805',
    category: 'passive',
    mountType: 'smd',
    refPrefix: 'R',
    minSkillLevel: 'intermediate',
    pads: [smdPad('1', -950, 0, 1000, 1300, 'passive'), smdPad('2', 950, 0, 1000, 1300, 'passive')],
    courtyardUm: { xUm: -1750, yUm: -950, widthUm: 3500, heightUm: 1900 },
    silkscreen: [{ kind: 'rect', xUm: -1000, yUm: -620, widthUm: 2000, heightUm: 1240 }],
    electrical: { modelKind: 'resistor', defaultValueLabel: '10k Ω', defaults: { resistanceOhm: 10000, powerRatingW: 0.125 } },
    body3d: [{ shape: 'box', xUm: -1000, yUm: -620, zUm: 0, widthUm: 2000, depthUm: 1240, heightUm: 600, colorHex: '#334155' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'C_Disc_RM2.54',
    name: 'Ceramic Capacitor (RM 2.54 mm)',
    category: 'passive',
    mountType: 'tht',
    refPrefix: 'C',
    minSkillLevel: 'beginner',
    pads: [thtPad('1', -1270, 0, 1700, 800, 'passive'), thtPad('2', 1270, 0, 1700, 800, 'passive')],
    courtyardUm: { xUm: -2600, yUm: -1500, widthUm: 5200, heightUm: 3000 },
    silkscreen: [{ kind: 'rect', xUm: -2200, yUm: -1100, widthUm: 4400, heightUm: 2200 }],
    electrical: { modelKind: 'capacitor', defaultValueLabel: '100 nF', defaults: { capacitanceF: 1e-7 } },
    body3d: [{ shape: 'box', xUm: -2200, yUm: -1100, zUm: 0, widthUm: 4400, depthUm: 2200, heightUm: 5000, colorHex: '#f59e0b' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'C_Elec_D5_RM2.0',
    name: 'Electrolytic Capacitor Ø5 mm',
    category: 'passive',
    mountType: 'tht',
    refPrefix: 'C',
    minSkillLevel: 'beginner',
    pads: [
      thtPad('1', -1000, 0, 1700, 800, 'anode', { pin1: true, name: '+' }),
      thtPad('2', 1000, 0, 1700, 800, 'cathode', { name: '-' })
    ],
    courtyardUm: { xUm: -2800, yUm: -2800, widthUm: 5600, heightUm: 5600 },
    silkscreen: [{ kind: 'circle', cxUm: 0, cyUm: 0, rUm: 2500 }],
    electrical: { modelKind: 'capacitor', polarized: true, defaultValueLabel: '100 µF', defaults: { capacitanceF: 1e-4, maxVoltageV: 25 } },
    body3d: [{ shape: 'cylinder', xUm: 0, yUm: 0, zUm: 0, diameterUm: 5000, heightUm: 11000, colorHex: '#1e3a8a' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'C_SMD_0805',
    name: 'Capacitor SMD 0805',
    category: 'passive',
    mountType: 'smd',
    refPrefix: 'C',
    minSkillLevel: 'intermediate',
    pads: [smdPad('1', -950, 0, 1000, 1300, 'passive'), smdPad('2', 950, 0, 1000, 1300, 'passive')],
    courtyardUm: { xUm: -1750, yUm: -950, widthUm: 3500, heightUm: 1900 },
    silkscreen: [{ kind: 'rect', xUm: -1000, yUm: -620, widthUm: 2000, heightUm: 1240 }],
    electrical: { modelKind: 'capacitor', defaultValueLabel: '100 nF', defaults: { capacitanceF: 1e-7 } },
    body3d: [{ shape: 'box', xUm: -1000, yUm: -620, zUm: 0, widthUm: 2000, depthUm: 1240, heightUm: 900, colorHex: '#b45309' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'Pot_Trimmer_RM2.54',
    name: 'Trimmer Potentiometer (3-Pin)',
    category: 'passive',
    mountType: 'tht',
    refPrefix: 'RV',
    minSkillLevel: 'beginner',
    pads: [
      thtPad('1', -2540, 1270, 1700, 900, 'passive', { pin1: true }),
      thtPad('2', 0, -1270, 1700, 900, 'wiper', { name: 'Wiper' }),
      thtPad('3', 2540, 1270, 1700, 900, 'passive')
    ],
    courtyardUm: { xUm: -3800, yUm: -3800, widthUm: 7600, heightUm: 7600 },
    silkscreen: [{ kind: 'rect', xUm: -3300, yUm: -3300, widthUm: 6600, heightUm: 6600 }],
    electrical: { modelKind: 'potentiometer', defaultValueLabel: '10k Ω', defaults: { resistanceOhm: 10000 } },
    body3d: [{ shape: 'box', xUm: -3300, yUm: -3300, zUm: 0, widthUm: 6600, depthUm: 6600, heightUm: 5000, colorHex: '#2563eb' }],
    enclosureFeatures: [{ id: 'trimmer', kind: 'top-actuator', accessFace: 'top', xUm: -2000, yUm: -2000, zUm: 5000, widthUm: 4000, heightUm: 4000, label: 'Trimmer' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'LED_D5mm',
    name: 'LED 5 mm THT',
    category: 'semiconductor',
    mountType: 'tht',
    refPrefix: 'D',
    minSkillLevel: 'beginner',
    pads: [
      thtPad('A', -1270, 0, 1800, 900, 'anode', { name: 'Anode' }),
      thtPad('K', 1270, 0, 1800, 900, 'cathode', { shape: 'rect', pin1: true, name: 'Cathode' })
    ],
    courtyardUm: { xUm: -3200, yUm: -3200, widthUm: 6400, heightUm: 6400 },
    silkscreen: [
      { kind: 'circle', cxUm: 0, cyUm: 0, rUm: 2700 },
      { kind: 'line', x1Um: 2400, y1Um: -1600, x2Um: 2400, y2Um: 1600 }
    ],
    electrical: { modelKind: 'led', polarized: true, defaultValueLabel: 'LED Red', defaults: { forwardVoltageV: 2.0, maxCurrentMa: 20, color: 'red' } },
    body3d: [{ shape: 'cylinder', xUm: 0, yUm: 0, zUm: 0, diameterUm: 5000, heightUm: 8600, colorHex: '#ef4444' }],
    enclosureFeatures: [{ id: 'led_window', kind: 'top-window', accessFace: 'top', xUm: -2600, yUm: -2600, zUm: 8600, widthUm: 5200, heightUm: 5200, clearanceUm: 300, label: 'LED 5mm' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'LED_D3mm',
    name: 'LED 3 mm THT',
    category: 'semiconductor',
    mountType: 'tht',
    refPrefix: 'D',
    minSkillLevel: 'beginner',
    pads: [
      thtPad('A', -1270, 0, 1650, 800, 'anode', { name: 'Anode' }),
      thtPad('K', 1270, 0, 1650, 800, 'cathode', { shape: 'rect', pin1: true, name: 'Cathode' })
    ],
    courtyardUm: { xUm: -2400, yUm: -2100, widthUm: 4800, heightUm: 4200 },
    silkscreen: [{ kind: 'circle', cxUm: 0, cyUm: 0, rUm: 1800 }],
    electrical: { modelKind: 'led', polarized: true, defaultValueLabel: 'LED Green', defaults: { forwardVoltageV: 2.1, maxCurrentMa: 20, color: 'green' } },
    body3d: [{ shape: 'cylinder', xUm: 0, yUm: 0, zUm: 0, diameterUm: 3000, heightUm: 5400, colorHex: '#22c55e' }],
    enclosureFeatures: [{ id: 'led3_window', kind: 'top-window', accessFace: 'top', xUm: -1600, yUm: -1600, zUm: 5400, widthUm: 3200, heightUm: 3200, clearanceUm: 300, label: 'LED 3mm' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'LED_SMD_0805',
    name: 'LED SMD 0805',
    category: 'semiconductor',
    mountType: 'smd',
    refPrefix: 'D',
    minSkillLevel: 'intermediate',
    pads: [smdPad('A', -1000, 0, 1000, 1300, 'anode'), smdPad('K', 1000, 0, 1000, 1300, 'cathode', true)],
    courtyardUm: { xUm: -1800, yUm: -1000, widthUm: 3600, heightUm: 2000 },
    silkscreen: [{ kind: 'rect', xUm: -1000, yUm: -620, widthUm: 2000, heightUm: 1240 }],
    electrical: { modelKind: 'led', polarized: true, defaultValueLabel: 'LED 0805', defaults: { forwardVoltageV: 2.0, maxCurrentMa: 20, color: 'red' } },
    body3d: [{ shape: 'box', xUm: -1000, yUm: -620, zUm: 0, widthUm: 2000, depthUm: 1240, heightUm: 800, colorHex: '#ef4444' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'Diode_DO41',
    name: 'Diode DO-41 (1N4007 / 1N5819)',
    category: 'semiconductor',
    mountType: 'tht',
    refPrefix: 'D',
    minSkillLevel: 'beginner',
    pads: [
      thtPad('A', -5080, 0, 1900, 1000, 'anode', { name: 'Anode' }),
      thtPad('K', 5080, 0, 1900, 1000, 'cathode', { shape: 'rect', pin1: true, name: 'Cathode' })
    ],
    courtyardUm: { xUm: -6300, yUm: -1800, widthUm: 12600, heightUm: 3600 },
    silkscreen: [
      { kind: 'rect', xUm: -2600, yUm: -1350, widthUm: 5200, heightUm: 2700 },
      { kind: 'line', x1Um: 1600, y1Um: -1350, x2Um: 1600, y2Um: 1350 }
    ],
    electrical: { modelKind: 'diode', polarized: true, defaultValueLabel: '1N5819', defaults: { forwardVoltageV: 0.45, maxCurrentMa: 1000 } },
    body3d: [{ shape: 'box', xUm: -2600, yUm: -1350, zUm: 0, widthUm: 5200, depthUm: 2700, heightUm: 2700, colorHex: '#1e293b' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'Transistor_TO92',
    name: 'Transistor TO-92 (BC547 / 2N2222)',
    category: 'semiconductor',
    mountType: 'tht',
    refPrefix: 'Q',
    minSkillLevel: 'beginner',
    pads: [
      thtPad('1', -2540, 0, 1600, 800, 'collector', { pin1: true, name: 'C' }),
      thtPad('2', 0, 0, 1600, 800, 'base', { name: 'B' }),
      thtPad('3', 2540, 0, 1600, 800, 'emitter', { name: 'E' })
    ],
    courtyardUm: { xUm: -3600, yUm: -2400, widthUm: 7200, heightUm: 4800 },
    silkscreen: [{ kind: 'circle', cxUm: 0, cyUm: 0, rUm: 2300 }],
    electrical: { modelKind: 'npn', defaultValueLabel: 'BC547', defaults: { maxCurrentMa: 100 } },
    body3d: [{ shape: 'cylinder', xUm: 0, yUm: 0, zUm: 0, diameterUm: 4600, heightUm: 4800, colorHex: '#0f172a' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'MOSFET_TO220_Vert',
    name: 'Power MOSFET TO-220 (IRLZ44N)',
    category: 'semiconductor',
    mountType: 'tht',
    refPrefix: 'Q',
    minSkillLevel: 'beginner',
    pads: [
      thtPad('G', -2540, 0, 1900, 1100, 'gate', { pin1: true, name: 'Gate' }),
      thtPad('D', 0, 0, 1900, 1100, 'drain', { name: 'Drain' }),
      thtPad('S', 2540, 0, 1900, 1100, 'source', { name: 'Source' })
    ],
    courtyardUm: { xUm: -5400, yUm: -2600, widthUm: 10800, heightUm: 5200 },
    silkscreen: [{ kind: 'rect', xUm: -5000, yUm: -2200, widthUm: 10000, heightUm: 4400 }],
    electrical: { modelKind: 'nmos', defaultValueLabel: 'IRLZ44N', defaults: { vgsThV: 1.8, rdsOnOhm: 0.025, maxCurrentMa: 10000 } },
    body3d: [{ shape: 'box', xUm: -5000, yUm: -2200, zUm: 0, widthUm: 10000, depthUm: 4400, heightUm: 19500, colorHex: '#334155' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'DIP8_Socket',
    name: 'IC Socket DIP-8 (LM358 / NE555)',
    category: 'ic',
    mountType: 'tht',
    refPrefix: 'U',
    minSkillLevel: 'intermediate',
    pads: dipPads(8, 7620),
    courtyardUm: { xUm: -5100, yUm: -5200, widthUm: 10200, heightUm: 10400 },
    silkscreen: [{ kind: 'rect', xUm: -3300, yUm: -4700, widthUm: 6600, heightUm: 9400 }],
    electrical: { modelKind: 'ic-generic', defaultValueLabel: 'DIP-8' },
    body3d: [{ shape: 'box', xUm: -3800, yUm: -4800, zUm: 0, widthUm: 7600, depthUm: 9600, heightUm: 7500, colorHex: '#1e293b' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'SW_Tactile_6x6mm',
    name: 'Tactile Push Button 6×6 mm',
    category: 'electromech',
    mountType: 'tht',
    refPrefix: 'SW',
    minSkillLevel: 'beginner',
    pads: [
      thtPad('1', -3250, -2250, 1800, 1000, 'in', { pin1: true }),
      thtPad('2', 3250, -2250, 1800, 1000, 'in'),
      thtPad('3', -3250, 2250, 1800, 1000, 'out'),
      thtPad('4', 3250, 2250, 1800, 1000, 'out')
    ],
    courtyardUm: { xUm: -4400, yUm: -3500, widthUm: 8800, heightUm: 7000 },
    silkscreen: [
      { kind: 'rect', xUm: -3000, yUm: -3000, widthUm: 6000, heightUm: 6000 },
      { kind: 'circle', cxUm: 0, cyUm: 0, rUm: 1700 }
    ],
    electrical: { modelKind: 'switch-momentary', defaultValueLabel: 'Button' },
    body3d: [{ shape: 'box', xUm: -3000, yUm: -3000, zUm: 0, widthUm: 6000, depthUm: 6000, heightUm: 5000, colorHex: '#475569' }],
    enclosureFeatures: [{ id: 'btn_act', kind: 'top-actuator', accessFace: 'top', xUm: -2000, yUm: -2000, zUm: 5000, widthUm: 4000, heightUm: 4000, clearanceUm: 400, label: 'Push Button' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'Buzzer_12mm',
    name: 'Piezo Buzzer Ø12 mm (RM 7.62 mm)',
    category: 'electromech',
    mountType: 'tht',
    refPrefix: 'BZ',
    minSkillLevel: 'beginner',
    pads: [
      thtPad('1', -3810, 0, 1800, 900, 'anode', { pin1: true, name: '+' }),
      thtPad('2', 3810, 0, 1800, 900, 'cathode', { name: '-' })
    ],
    courtyardUm: { xUm: -6400, yUm: -6400, widthUm: 12800, heightUm: 12800 },
    silkscreen: [{ kind: 'circle', cxUm: 0, cyUm: 0, rUm: 6000 }],
    electrical: { modelKind: 'buzzer', polarized: true, defaultValueLabel: 'Buzzer 5V' },
    body3d: [{ shape: 'cylinder', xUm: 0, yUm: 0, zUm: 0, diameterUm: 12000, heightUm: 9500, colorHex: '#1e293b' }],
    enclosureFeatures: [{ id: 'bz_vent', kind: 'acoustic', accessFace: 'top', xUm: -4000, yUm: -4000, zUm: 9500, widthUm: 8000, heightUm: 8000, clearanceUm: 400, label: 'Buzzer' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'Terminal_5.08mm_2P',
    name: 'Screw Terminal 2-Pin (RM 5.08 mm)',
    category: 'connector',
    mountType: 'tht',
    refPrefix: 'J',
    minSkillLevel: 'beginner',
    pads: [
      thtPad('1', -2540, 0, 2600, 1300, 'io', { pin1: true }),
      thtPad('2', 2540, 0, 2600, 1300, 'io')
    ],
    courtyardUm: { xUm: -5400, yUm: -4200, widthUm: 10800, heightUm: 8400 },
    silkscreen: [{ kind: 'rect', xUm: -5080, yUm: -3800, widthUm: 10160, heightUm: 7600 }],
    electrical: { modelKind: 'connector', defaultValueLabel: 'Term 2P' },
    body3d: [{ shape: 'box', xUm: -5080, yUm: -3800, zUm: 0, widthUm: 10160, depthUm: 7600, heightUm: 10000, colorHex: '#16a34a' }],
    enclosureFeatures: [{ id: 'term_port', kind: 'side-port', accessFace: 'west', xUm: -5080, yUm: -3800, zUm: 0, widthUm: 10160, heightUm: 10000, clearanceUm: 600, label: 'Screw Terminal' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'I2C_Socket_4P_2.54mm',
    name: 'I2C 4-Pin Socket (RM 2.54 mm)',
    category: 'connector',
    mountType: 'tht',
    refPrefix: 'J',
    minSkillLevel: 'beginner',
    pads: [
      thtPad('1', 0, 0, 1750, 1000, 'vcc', { pin1: true, name: 'VCC' }),
      thtPad('2', 2540, 0, 1750, 1000, 'gnd', { name: 'GND' }),
      thtPad('3', 5080, 0, 1750, 1000, 'io', { name: 'SCL' }),
      thtPad('4', 7620, 0, 1750, 1000, 'io', { name: 'SDA' })
    ],
    courtyardUm: { xUm: -1600, yUm: -1700, widthUm: 10820, heightUm: 3400 },
    silkscreen: [{ kind: 'rect', xUm: -1270, yUm: -1270, widthUm: 10160, heightUm: 2540 }],
    electrical: { modelKind: 'connector', defaultValueLabel: 'I2C 4P' },
    body3d: [{ shape: 'box', xUm: -1270, yUm: -1270, zUm: 0, widthUm: 10160, depthUm: 2540, heightUm: 8500, colorHex: '#0f172a' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'TestPoint_1mm',
    name: 'Test Point (Ø1.0 mm Loop)',
    category: 'connector',
    mountType: 'tht',
    refPrefix: 'TP',
    minSkillLevel: 'beginner',
    pads: [thtPad('1', 0, 0, 2200, 1000, 'io', { name: 'TP' })],
    courtyardUm: { xUm: -1600, yUm: -1600, widthUm: 3200, heightUm: 3200 },
    silkscreen: [{ kind: 'circle', cxUm: 0, cyUm: 0, rUm: 1300 }],
    electrical: { modelKind: 'testpoint', defaultValueLabel: 'TP' },
    body3d: [{ shape: 'cylinder', xUm: 0, yUm: 0, zUm: 0, diameterUm: 2200, heightUm: 3000, colorHex: '#eab308' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'MountingHole_M3',
    name: 'Mounting Hole M3 (Ø3.2 mm NPTH)',
    category: 'mechanical',
    mountType: 'mechanical',
    refPrefix: 'H',
    minSkillLevel: 'beginner',
    pads: [
      {
        id: '1',
        kind: 'npth',
        shape: 'circle',
        xUm: 0,
        yUm: 0,
        widthUm: 6200,
        heightUm: 6200,
        drillUm: 3200,
        layers: BOTH,
        electricalRole: 'mech'
      }
    ],
    courtyardUm: { xUm: -3300, yUm: -3300, widthUm: 6600, heightUm: 6600 },
    silkscreen: [{ kind: 'circle', cxUm: 0, cyUm: 0, rUm: 3100 }],
    electrical: { modelKind: 'mechanical', defaultValueLabel: 'M3' },
    body3d: [],
    enclosureFeatures: [{ id: 'mh_m3', kind: 'mount-boss', accessFace: 'bottom', xUm: -3100, yUm: -3100, zUm: 0, widthUm: 6200, heightUm: 6200, label: 'M3 Mount' }]
  }
];
