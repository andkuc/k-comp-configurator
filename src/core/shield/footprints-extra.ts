// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Extended Standard Classroom PCB Footprints (Inductors, RGB LED, Slide/Toggle Switches, Relays & TO-220 Regulators)
import { FOOTPRINT_SCHEMA_ID, type FootprintDef, type FootprintPadDef } from '../../types';

const BOTH: ReadonlyArray<'F.Cu' | 'B.Cu'> = ['F.Cu', 'B.Cu'];

function pad(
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

export const EXTRA_FOOTPRINTS: ReadonlyArray<FootprintDef> = [
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'L_Axial_RM10.16',
    name: 'Inductor Axial (RM 10.16 mm)',
    category: 'passive',
    mountType: 'tht',
    refPrefix: 'L',
    minSkillLevel: 'beginner',
    pads: [pad('1', -5080, 0, 1750, 900, 'passive'), pad('2', 5080, 0, 1750, 900, 'passive')],
    courtyardUm: { xUm: -6200, yUm: -1800, widthUm: 12400, heightUm: 3600 },
    silkscreen: [
      { kind: 'rect', xUm: -3200, yUm: -1350, widthUm: 6400, heightUm: 2700 },
      { kind: 'line', x1Um: -4100, y1Um: 0, x2Um: -3200, y2Um: 0 },
      { kind: 'line', x1Um: 3200, y1Um: 0, x2Um: 4100, y2Um: 0 }
    ],
    electrical: { modelKind: 'inductor', defaultValueLabel: '100 µH' },
    openLeads: true,
    body3d: [{ shape: 'box', xUm: -3200, yUm: -1350, zUm: 0, widthUm: 6400, depthUm: 2700, heightUm: 2900, colorHex: '#15803d' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'L_Radial_D6_RM2.54',
    name: 'Inductor Radial Choke Ø6 mm (RM 2.54 mm)',
    category: 'passive',
    mountType: 'tht',
    refPrefix: 'L',
    minSkillLevel: 'beginner',
    pads: [pad('1', -1270, 0, 1800, 900, 'passive'), pad('2', 1270, 0, 1800, 900, 'passive')],
    courtyardUm: { xUm: -3400, yUm: -3400, widthUm: 6800, heightUm: 6800 },
    silkscreen: [{ kind: 'circle', cxUm: 0, cyUm: 0, rUm: 3000 }],
    electrical: { modelKind: 'inductor', defaultValueLabel: '100 µH' },
    body3d: [{ shape: 'cylinder', xUm: 0, yUm: 0, zUm: 0, diameterUm: 6000, heightUm: 8000, colorHex: '#1e293b' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'LED_RGB_5mm_4P',
    name: 'RGB LED 5 mm (4-Pin THT)',
    category: 'semiconductor',
    mountType: 'tht',
    refPrefix: 'D',
    minSkillLevel: 'beginner',
    pads: [
      pad('R', -3810, 0, 1650, 850, 'anode', { name: 'R' }),
      pad('COM', -1270, 0, 1650, 850, 'cathode', { pin1: true, name: 'COM' }),
      pad('G', 1270, 0, 1650, 850, 'anode', { name: 'G' }),
      pad('B', 3810, 0, 1650, 850, 'anode', { name: 'B' })
    ],
    courtyardUm: { xUm: -5000, yUm: -3200, widthUm: 10000, heightUm: 6400 },
    silkscreen: [{ kind: 'circle', cxUm: 0, cyUm: 0, rUm: 2700 }],
    electrical: { modelKind: 'led', polarized: true, defaultValueLabel: 'RGB LED' },
    openLeads: true,
    body3d: [{ shape: 'cylinder', xUm: 0, yUm: 0, zUm: 0, diameterUm: 5000, heightUm: 8600, colorHex: '#f8fafc' }],
    enclosureFeatures: [{ id: 'rgb_win', kind: 'top-window', accessFace: 'top', xUm: -2600, yUm: -2600, zUm: 8600, widthUm: 5200, heightUm: 5200, clearanceUm: 300, label: 'RGB LED' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'SW_Slide_SPDT_RM2.54',
    name: 'Slide Switch SPDT (RM 2.54 mm)',
    category: 'electromech',
    mountType: 'tht',
    refPrefix: 'SW',
    minSkillLevel: 'beginner',
    pads: [
      pad('1', -2540, 0, 1750, 950, 'in', { pin1: true, name: 'A' }),
      pad('2', 0, 0, 1750, 950, 'io', { name: 'COM' }),
      pad('3', 2540, 0, 1750, 950, 'out', { name: 'B' })
    ],
    courtyardUm: { xUm: -4800, yUm: -2600, widthUm: 9600, heightUm: 5200 },
    silkscreen: [{ kind: 'rect', xUm: -4400, yUm: -2200, widthUm: 8800, heightUm: 4400 }],
    electrical: { modelKind: 'switch-spdt', defaultValueLabel: 'Slide SPDT' },
    body3d: [{ shape: 'box', xUm: -4400, yUm: -2200, zUm: 0, widthUm: 8800, depthUm: 4400, heightUm: 4500, colorHex: '#334155' }],
    enclosureFeatures: [{ id: 'slide_act', kind: 'top-actuator', accessFace: 'top', xUm: -3000, yUm: -1500, zUm: 4500, widthUm: 6000, heightUm: 3000, clearanceUm: 400, label: 'Slide Switch' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'SW_Toggle_SPDT_RM4.7',
    name: 'Toggle Switch SPDT (RM 4.7 mm)',
    category: 'electromech',
    mountType: 'tht',
    refPrefix: 'SW',
    minSkillLevel: 'beginner',
    pads: [
      pad('1', -4700, 0, 2100, 1200, 'in', { pin1: true, name: 'A' }),
      pad('2', 0, 0, 2100, 1200, 'io', { name: 'COM' }),
      pad('3', 4700, 0, 2100, 1200, 'out', { name: 'B' })
    ],
    courtyardUm: { xUm: -6900, yUm: -4000, widthUm: 13800, heightUm: 8000 },
    silkscreen: [{ kind: 'rect', xUm: -6500, yUm: -3500, widthUm: 13000, heightUm: 7000 }],
    electrical: { modelKind: 'switch-spdt', defaultValueLabel: 'Toggle SPDT' },
    body3d: [{ shape: 'box', xUm: -6500, yUm: -3500, zUm: 0, widthUm: 13000, depthUm: 7000, heightUm: 10500, colorHex: '#1d4ed8' }],
    enclosureFeatures: [{ id: 'toggle_act', kind: 'top-actuator', accessFace: 'top', xUm: -3000, yUm: -3000, zUm: 10500, widthUm: 6000, heightUm: 6000, clearanceUm: 500, label: 'Toggle Switch' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'Relay_SPDT_SRD05V',
    name: 'Relay SRD-05V Sugar Cube (SPDT 10A)',
    category: 'electromech',
    mountType: 'tht',
    refPrefix: 'K',
    minSkillLevel: 'beginner',
    pads: [
      pad('COIL1', -6100, -6000, 2200, 1200, 'in', { pin1: true, name: 'COIL+' }),
      pad('COIL2', -6100, 6000, 2200, 1200, 'in', { name: 'COIL-' }),
      pad('COM', -8100, 0, 2400, 1300, 'io', { name: 'COM' }),
      pad('NO', 6100, -6000, 2400, 1300, 'out', { name: 'NO' }),
      pad('NC', 6100, 6000, 2400, 1300, 'out', { name: 'NC' })
    ],
    courtyardUm: { xUm: -9900, yUm: -8100, widthUm: 19800, heightUm: 16200 },
    silkscreen: [{ kind: 'rect', xUm: -9500, yUm: -7750, widthUm: 19000, heightUm: 15500 }],
    electrical: { modelKind: 'relay', defaultValueLabel: 'SRD-05V' },
    body3d: [{ shape: 'box', xUm: -9500, yUm: -7750, zUm: 0, widthUm: 19000, depthUm: 15500, heightUm: 15200, colorHex: '#2563eb' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'Relay_SPDT_HK4100F',
    name: 'Mini Relay HK4100F (SPDT 3A)',
    category: 'electromech',
    mountType: 'tht',
    refPrefix: 'K',
    minSkillLevel: 'beginner',
    pads: [
      pad('COIL1', -5080, -3810, 1900, 1000, 'in', { pin1: true, name: 'COIL+' }),
      pad('COIL2', -5080, 3810, 1900, 1000, 'in', { name: 'COIL-' }),
      pad('COM', 0, -3810, 2000, 1100, 'io', { name: 'COM' }),
      pad('NO', 5080, -3810, 2000, 1100, 'out', { name: 'NO' }),
      pad('NC', 5080, 3810, 2000, 1100, 'out', { name: 'NC' })
    ],
    courtyardUm: { xUm: -8200, yUm: -5600, widthUm: 16400, heightUm: 11200 },
    silkscreen: [{ kind: 'rect', xUm: -7750, yUm: -5250, widthUm: 15500, heightUm: 10500 }],
    electrical: { modelKind: 'relay', defaultValueLabel: 'HK4100F' },
    body3d: [{ shape: 'box', xUm: -7750, yUm: -5250, zUm: 0, widthUm: 15500, depthUm: 10500, heightUm: 11500, colorHex: '#eab308' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'Relay_DPDT_Finder4052',
    name: 'Power Relay Finder 40.52 (DPDT 8A)',
    category: 'electromech',
    mountType: 'tht',
    refPrefix: 'K',
    minSkillLevel: 'intermediate',
    pads: [
      pad('COIL1', -11000, -3750, 2200, 1200, 'in', { pin1: true, name: 'A1' }),
      pad('COIL2', -11000, 3750, 2200, 1200, 'in', { name: 'A2' }),
      pad('COM1', 1500, -3750, 2400, 1300, 'io', { name: '11' }),
      pad('NC1', 6500, -3750, 2400, 1300, 'out', { name: '12' }),
      pad('NO1', 11500, -3750, 2400, 1300, 'out', { name: '14' }),
      pad('COM2', 1500, 3750, 2400, 1300, 'io', { name: '21' }),
      pad('NC2', 6500, 3750, 2400, 1300, 'out', { name: '22' }),
      pad('NO2', 11500, 3750, 2400, 1300, 'out', { name: '24' })
    ],
    courtyardUm: { xUm: -15000, yUm: -6800, widthUm: 30000, heightUm: 13600 },
    silkscreen: [{ kind: 'rect', xUm: -14500, yUm: -6200, widthUm: 29000, heightUm: 12400 }],
    electrical: { modelKind: 'relay', defaultValueLabel: 'Finder 40.52' },
    body3d: [{ shape: 'box', xUm: -14500, yUm: -6200, zUm: 0, widthUm: 29000, depthUm: 12400, heightUm: 25000, colorHex: '#f97316' }]
  },
  {
    schema: FOOTPRINT_SCHEMA_ID,
    id: 'TO220_Regulator_Vert',
    name: 'Voltage Regulator TO-220 (LM78xx / LM317)',
    category: 'ic',
    mountType: 'tht',
    refPrefix: 'U',
    minSkillLevel: 'beginner',
    pads: [
      pad('1', -2540, 0, 1900, 1100, 'in', { pin1: true, name: '1' }),
      pad('2', 0, 0, 1900, 1100, 'gnd', { name: '2' }),
      pad('3', 2540, 0, 1900, 1100, 'out', { name: '3' })
    ],
    courtyardUm: { xUm: -5400, yUm: -2600, widthUm: 10800, heightUm: 5200 },
    silkscreen: [{ kind: 'rect', xUm: -5000, yUm: -2200, widthUm: 10000, heightUm: 4400 }],
    electrical: { modelKind: 'regulator', defaultValueLabel: 'LM7805' },
    openLeads: true,
    body3d: [{ shape: 'box', xUm: -5000, yUm: -2200, zUm: 0, widthUm: 10000, depthUm: 4400, heightUm: 19500, colorHex: '#1e293b' }]
  }
];
