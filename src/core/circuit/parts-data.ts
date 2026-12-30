// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Curated Electromechanical, IC/Regulator & Connector Standard Discrete Parts (kcomp-part/1, 100% DOM-Free)
import {
  PART_SCHEMA_ID,
  type DiscretePartCategory,
  type DiscretePartPinDef,
  type DiscretePartDef
} from '../../types';
import { BASIC_DISCRETE_PARTS } from './parts-data-basic';
import { LEAD_PLACE, LOAD_CURRENT, POWER_PARTS } from './power-parts';

export const DISCRETE_CATEGORY_ORDER: ReadonlyArray<DiscretePartCategory> = [
  'passive',
  'semiconductor',
  'electromech',
  'ic',
  'connector',
  'power'
];

export const LM324_PINS: ReadonlyArray<DiscretePartPinDef> = [
  { id: '1', name: '1 OUT1', electricalRole: 'out' },
  { id: '2', name: '2 IN1−', electricalRole: 'in' },
  { id: '3', name: '3 IN1+', electricalRole: 'in' },
  { id: '4', name: '4 VCC', electricalRole: 'vcc' },
  { id: '5', name: '5 IN2+', electricalRole: 'in' },
  { id: '6', name: '6 IN2−', electricalRole: 'in' },
  { id: '7', name: '7 OUT2', electricalRole: 'out' },
  { id: '8', name: '8 OUT3', electricalRole: 'out' },
  { id: '9', name: '9 IN3−', electricalRole: 'in' },
  { id: '10', name: '10 IN3+', electricalRole: 'in' },
  { id: '11', name: '11 GND', electricalRole: 'gnd' },
  { id: '12', name: '12 IN4+', electricalRole: 'in' },
  { id: '13', name: '13 IN4−', electricalRole: 'in' },
  { id: '14', name: '14 OUT4', electricalRole: 'out' }
];

export const RELAY_SPDT_PINS: ReadonlyArray<DiscretePartPinDef> = [
  { id: 'COIL1', name: 'Coil +', electricalRole: 'in' },
  { id: 'COIL2', name: 'Coil −', electricalRole: 'in' },
  { id: 'COM', name: 'COM', electricalRole: 'io' },
  { id: 'NO', name: 'NO', electricalRole: 'out' },
  { id: 'NC', name: 'NC', electricalRole: 'out' }
];

export const RELAY_DPDT_PINS: ReadonlyArray<DiscretePartPinDef> = [
  { id: 'COIL1', name: 'A1 (Coil+)', electricalRole: 'in' },
  { id: 'COIL2', name: 'A2 (Coil−)', electricalRole: 'in' },
  { id: 'COM1', name: '11 (COM1)', electricalRole: 'io' },
  { id: 'NC1', name: '12 (NC1)', electricalRole: 'out' },
  { id: 'NO1', name: '14 (NO1)', electricalRole: 'out' },
  { id: 'COM2', name: '21 (COM2)', electricalRole: 'io' },
  { id: 'NC2', name: '22 (NC2)', electricalRole: 'out' },
  { id: 'NO2', name: '24 (NO2)', electricalRole: 'out' }
];

const EXTENDED_DISCRETE_PARTS: ReadonlyArray<DiscretePartDef> = [
  // ===================== 3. ELECTROMECHANICAL =====================
  {
    schema: PART_SCHEMA_ID,
    id: 'button',
    name: 'Push Button',
    category: 'electromech',
    refPrefix: 'SW',
    modelKind: 'switch-momentary',
    graphicKind: 'button',
    pins: [
      { id: '1', name: 'Contact A', electricalRole: 'in' },
      { id: '2', name: 'Contact B', electricalRole: 'out' }
    ],
    paramsSchema: [],
    defaultParams: { activeLow: true },
    defaultValueLabel: 'Button',
    supportedPackages: ['SW_Tactile_6x6mm'],
    defaultPackageId: 'SW_Tactile_6x6mm',
    pinPadMaps: { SW_Tactile_6x6mm: { '1': '1', '2': '3' } }
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'switch',
    name: 'Switch (Slide / Toggle)',
    category: 'electromech',
    refPrefix: 'SW',
    modelKind: 'switch-spdt',
    graphicKind: 'switch',
    pins: [
      { id: '1', name: 'Pos A (1)', electricalRole: 'in' },
      { id: '2', name: 'COM (2)', electricalRole: 'io' },
      { id: '3', name: 'Pos B (3)', electricalRole: 'out' }
    ],
    paramsSchema: [
      {
        key: 'switchType',
        label: 'Type',
        kind: 'select',
        options: [
          { value: 'slide', label: 'Slide Switch SPDT (RM 2.54)' },
          { value: 'toggle', label: 'Toggle Switch SPDT (RM 4.7)' }
        ],
        defaultValue: 'slide'
      },
      LEAD_PLACE
    ],
    defaultParams: { switchType: 'slide' },
    defaultValueLabel: 'Slide SPDT',
    supportedPackages: ['SW_Slide_SPDT_RM2.54', 'SW_Toggle_SPDT_RM4.7'],
    defaultPackageId: 'SW_Slide_SPDT_RM2.54'
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'buzzer',
    name: 'Piezo Buzzer',
    category: 'electromech',
    refPrefix: 'BZ',
    modelKind: 'buzzer',
    graphicKind: 'buzzer',
    polarized: true,
    pins: [
      { id: '1', name: 'Plus (+)', electricalRole: 'anode' },
      { id: '2', name: 'Minus (−)', electricalRole: 'cathode' }
    ],
    paramsSchema: [
      {
        key: 'buzzerType',
        label: 'Mode',
        kind: 'select',
        options: [
          { value: 'passive', label: 'Passive (PWM Tone)' },
          { value: 'active', label: 'Active (5V DC)' }
        ],
        defaultValue: 'passive'
      }
    ],
    defaultParams: { buzzerType: 'passive' },
    defaultValueLabel: 'Buzzer',
    supportedPackages: ['Buzzer_12mm'],
    defaultPackageId: 'Buzzer_12mm'
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'relay',
    name: 'PCB Relay',
    category: 'electromech',
    refPrefix: 'K',
    modelKind: 'relay',
    graphicKind: 'relay',
    pins: RELAY_SPDT_PINS,
    paramsSchema: [
      {
        key: 'relayModel',
        label: 'Model',
        kind: 'select',
        options: [
          { value: 'srd05v', label: 'SRD-05V Sugar Cube (1×UM, 10A)' },
          { value: 'hk4100f', label: 'HK4100F Mini (1×UM, 3A)' },
          { value: 'finder4052', label: 'Finder 40.52 (2×UM, 8A)' }
        ],
        defaultValue: 'srd05v'
      }
    ],
    defaultParams: { relayModel: 'srd05v' },
    defaultValueLabel: 'SRD-05V',
    supportedPackages: ['Relay_SPDT_SRD05V', 'Relay_SPDT_HK4100F', 'Relay_DPDT_Finder4052'],
    defaultPackageId: 'Relay_SPDT_SRD05V'
  },

  // ===================== 4. ICs & REGULATORS =====================
  {
    schema: PART_SCHEMA_ID,
    id: 'lm324',
    name: 'LM324 Quad Op-Amp',
    category: 'ic',
    refPrefix: 'U',
    modelKind: 'opamp',
    graphicKind: 'opamp-quad',
    pins: LM324_PINS,
    paramsSchema: [],
    defaultParams: { model: 'LM324' },
    defaultValueLabel: 'LM324',
    supportedPackages: ['DIP_14_W7.62mm'],
    defaultPackageId: 'DIP_14_W7.62mm'
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'lm78xx',
    name: 'LM78xx Voltage Regulator',
    category: 'ic',
    refPrefix: 'U',
    modelKind: 'regulator',
    graphicKind: 'regulator',
    pins: [
      { id: 'IN', name: '1 IN', electricalRole: 'in' },
      { id: 'GND', name: '2 GND', electricalRole: 'gnd' },
      { id: 'OUT', name: '3 OUT', electricalRole: 'out' }
    ],
    paramsSchema: [
      {
        key: 'regModel',
        label: 'Output Voltage',
        kind: 'select',
        options: [
          { value: 'LM7805', label: 'LM7805 (+5 V)' },
          { value: 'LM7809', label: 'LM7809 (+9 V)' },
          { value: 'LM7812', label: 'LM7812 (+12 V)' }
        ],
        defaultValue: 'LM7805'
      }
    ],
    defaultParams: { regModel: 'LM7805' },
    defaultValueLabel: 'LM7805',
    supportedPackages: ['TO220_Regulator_Vert'],
    defaultPackageId: 'TO220_Regulator_Vert',
    pinPadMaps: { TO220_Regulator_Vert: { IN: '1', GND: '2', OUT: '3' } }
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'lm317',
    name: 'LM317 Adjustable Regulator',
    category: 'ic',
    refPrefix: 'U',
    modelKind: 'regulator',
    graphicKind: 'regulator',
    pins: [
      { id: 'ADJ', name: '1 ADJ', electricalRole: 'in' },
      { id: 'OUT', name: '2 OUT', electricalRole: 'out' },
      { id: 'IN', name: '3 IN', electricalRole: 'vcc' }
    ],
    paramsSchema: [],
    defaultParams: { regModel: 'LM317' },
    defaultValueLabel: 'LM317',
    supportedPackages: ['TO220_Regulator_Vert'],
    defaultPackageId: 'TO220_Regulator_Vert',
    pinPadMaps: { TO220_Regulator_Vert: { ADJ: '1', OUT: '2', IN: '3' } }
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'dip-ic',
    name: 'DIP IC (Generic)',
    category: 'ic',
    refPrefix: 'U',
    modelKind: 'ic-generic',
    graphicKind: 'generic-ic',
    pins: Array.from({ length: 8 }, (_, i) => ({ id: String(i + 1), name: `Pin ${i + 1}`, electricalRole: 'io' as const })),
    paramsSchema: [
      {
        key: 'pinCount',
        label: 'Pins',
        kind: 'select',
        options: [
          { value: '8', label: 'DIP-8 (NE555 / LM358)' },
          { value: '14', label: 'DIP-14 (74HCxx)' },
          { value: '16', label: 'DIP-16 (Shift Reg / MUX)' }
        ],
        defaultValue: '8'
      }
    ],
    defaultParams: { pinCount: 8 },
    defaultValueLabel: 'DIP-8',
    supportedPackages: ['DIP_8_W7.62mm', 'DIP_14_W7.62mm', 'DIP_16_W7.62mm'],
    defaultPackageId: 'DIP_8_W7.62mm'
  },

  // ===================== 5. CONNECTORS & TESTPOINTS =====================
  {
    schema: PART_SCHEMA_ID,
    id: 'pin-header',
    name: 'Pin Header / Socket',
    category: 'connector',
    refPrefix: 'J',
    modelKind: 'connector',
    graphicKind: 'pin-header',
    pins: Array.from({ length: 4 }, (_, i) => ({ id: String(i + 1), name: `Pin ${i + 1}`, electricalRole: 'io' as const })),
    paramsSchema: [
      {
        key: 'pinCount',
        label: 'Pin Count',
        kind: 'select',
        options: ['2', '3', '4', '5', '6', '8', '10'].map((n) => ({ value: n, label: `1×${n} Pins` })),
        defaultValue: '4'
      },
      {
        key: 'gender',
        label: 'Connector Type',
        kind: 'select',
        options: [
          { value: 'male', label: 'Pin Header (Male)' },
          { value: 'female', label: 'Pin Socket (Female)' }
        ],
        defaultValue: 'male'
      },
      {
        key: 'orientation',
        label: 'Orientation',
        kind: 'select',
        options: [
          { value: 'vertical', label: 'Straight (Vertical)' },
          { value: 'horizontal', label: '90° Angled (Horizontal)' }
        ],
        defaultValue: 'vertical'
      },
      LOAD_CURRENT
    ],
    defaultParams: { pinCount: 4, gender: 'male', orientation: 'vertical' },
    defaultValueLabel: 'Header 1×4',
    supportedPackages: ['PinHeader_1x4_P2.54mm_Vertical', 'PinHeader_1x4_P2.54mm_Horizontal', 'PinSocket_1x4_P2.54mm_Vertical', 'PinSocket_1x4_P2.54mm_Horizontal'],
    defaultPackageId: 'PinHeader_1x4_P2.54mm_Vertical'
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'terminal',
    name: 'Screw Terminal (RM 5.08)',
    category: 'connector',
    refPrefix: 'J',
    modelKind: 'connector',
    graphicKind: 'terminal',
    pins: [
      { id: '1', name: 'Pin 1', electricalRole: 'io' },
      { id: '2', name: 'Pin 2', electricalRole: 'io' }
    ],
    paramsSchema: [
      {
        key: 'pinCount',
        label: 'Poles',
        kind: 'select',
        options: ['2', '3', '4', '5', '6'].map((n) => ({ value: n, label: `${n}-Pin (RM 5.08 mm)` })),
        defaultValue: '2'
      },
      LOAD_CURRENT
    ],
    defaultParams: { pinCount: 2 },
    defaultValueLabel: 'Term 2P',
    supportedPackages: ['Terminal_5.08mm_2P', 'Terminal_5.08mm_3P', 'Terminal_5.08mm_4P', 'Terminal_5.08mm_5P', 'Terminal_5.08mm_6P'],
    defaultPackageId: 'Terminal_5.08mm_2P'
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'testpoint',
    name: 'Test Point',
    category: 'connector',
    refPrefix: 'TP',
    modelKind: 'testpoint',
    graphicKind: 'testpoint',
    pins: [{ id: '1', name: 'Probe', electricalRole: 'io' }],
    paramsSchema: [],
    defaultParams: {},
    defaultValueLabel: 'TP',
    supportedPackages: ['TestPoint_1mm'],
    defaultPackageId: 'TestPoint_1mm'
  }
];

export const CORE_DISCRETE_PARTS: ReadonlyArray<DiscretePartDef> = [
  ...BASIC_DISCRETE_PARTS,
  ...EXTENDED_DISCRETE_PARTS,
  ...POWER_PARTS
];
