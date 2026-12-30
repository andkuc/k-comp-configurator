// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Curated Passive & Semiconductor Standard Discrete Parts (kcomp-part/1, 100% DOM-Free)
import { PART_SCHEMA_ID, type DiscretePartDef } from '../../types';
import { LEAD_PLACE } from './power-parts';

export const BASIC_DISCRETE_PARTS: ReadonlyArray<DiscretePartDef> = [
  // ===================== 1. PASSIVE =====================
  {
    schema: PART_SCHEMA_ID,
    id: 'resistor',
    name: 'Resistor',
    category: 'passive',
    refPrefix: 'R',
    modelKind: 'resistor',
    graphicKind: 'resistor-axial',
    pins: [
      { id: '1', name: 'Pin 1', electricalRole: 'passive' },
      { id: '2', name: 'Pin 2', electricalRole: 'passive' }
    ],
    paramsSchema: [
      { key: 'resistanceOhm', label: 'Resistance', kind: 'ohm', unit: 'Ω', min: 1, max: 10_000_000, defaultValue: 330 },
      {
        key: 'tolerancePct',
        label: 'Tolerance',
        kind: 'select',
        options: [
          { value: '1', label: '±1% Metal Film (Brown)' },
          { value: '0.1', label: '±0.1% Precision (Violet)' },
          { value: '0.25', label: '±0.25% Precision (Blue)' },
          { value: '0.5', label: '±0.5% Metal Film (Green)' },
          { value: '2', label: '±2% Metal Film (Red)' },
          { value: '5', label: '±5% Carbon Film (Gold)' }
        ],
        defaultValue: '1'
      }
    ],
    defaultParams: { resistanceOhm: 330, tolerancePct: 1, powerRatingW: 0.25 },
    defaultValueLabel: '330 Ω 1%',
    supportedPackages: ['R_Axial_RM10.16', 'R_SMD_0805'],
    defaultPackageId: 'R_Axial_RM10.16'
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'capacitor-ceramic',
    name: 'Ceramic Capacitor',
    category: 'passive',
    refPrefix: 'C',
    modelKind: 'capacitor',
    graphicKind: 'capacitor-ceramic',
    pins: [
      { id: '1', name: 'Pin 1', electricalRole: 'passive' },
      { id: '2', name: 'Pin 2', electricalRole: 'passive' }
    ],
    paramsSchema: [
      { key: 'capacitanceNf', label: 'Capacitance', kind: 'number', unit: 'nF', min: 0.01, max: 10000, step: 10, defaultValue: 100 }
    ],
    defaultParams: { capacitanceNf: 100, capKind: 'ceramic' },
    defaultValueLabel: '100 nF',
    supportedPackages: ['C_Disc_RM2.54', 'C_SMD_0805'],
    defaultPackageId: 'C_Disc_RM2.54'
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'capacitor-electrolytic',
    name: 'Electrolytic Capacitor',
    category: 'passive',
    refPrefix: 'C',
    modelKind: 'capacitor',
    graphicKind: 'capacitor-elec',
    polarized: true,
    pins: [
      { id: '1', name: 'Anode (+)', electricalRole: 'anode' },
      { id: '2', name: 'Cathode (−)', electricalRole: 'cathode' }
    ],
    paramsSchema: [
      { key: 'capacitanceUf', label: 'Capacitance', kind: 'number', unit: 'µF', min: 1, max: 4700, step: 10, defaultValue: 100 }
    ],
    defaultParams: { capacitanceUf: 100, capacitanceNf: 100000, capKind: 'electrolytic' },
    defaultValueLabel: '100 µF',
    supportedPackages: ['C_Elec_D5_RM2.0'],
    defaultPackageId: 'C_Elec_D5_RM2.0'
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'inductor',
    name: 'Inductor / Choke',
    category: 'passive',
    refPrefix: 'L',
    modelKind: 'inductor',
    graphicKind: 'inductor',
    pins: [
      { id: '1', name: 'Pin 1', electricalRole: 'passive' },
      { id: '2', name: 'Pin 2', electricalRole: 'passive' }
    ],
    paramsSchema: [
      { key: 'inductanceUh', label: 'Inductance', kind: 'number', unit: 'µH', min: 0.1, max: 100000, step: 10, defaultValue: 100 }
    ],
    defaultParams: { inductanceUh: 100 },
    defaultValueLabel: '100 µH',
    supportedPackages: ['L_Axial_RM10.16', 'L_Radial_D6_RM2.54'],
    defaultPackageId: 'L_Axial_RM10.16'
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'potentiometer',
    name: 'Trimmer Potentiometer',
    category: 'passive',
    refPrefix: 'RV',
    modelKind: 'potentiometer',
    graphicKind: 'potentiometer',
    pins: [
      { id: '1', name: 'End A', electricalRole: 'vcc' },
      { id: '2', name: 'Wiper', electricalRole: 'wiper' },
      { id: '3', name: 'End B', electricalRole: 'gnd' }
    ],
    paramsSchema: [
      { key: 'resistanceOhm', label: 'Total Resistance', kind: 'ohm', unit: 'Ω', min: 100, max: 1_000_000, defaultValue: 10000 }
    ],
    defaultParams: { resistanceOhm: 10000 },
    defaultValueLabel: '10 kΩ',
    supportedPackages: ['Pot_Trimmer_RM2.54'],
    defaultPackageId: 'Pot_Trimmer_RM2.54'
  },

  // ===================== 2. SEMICONDUCTORS =====================
  {
    schema: PART_SCHEMA_ID,
    id: 'led',
    name: 'LED',
    category: 'semiconductor',
    refPrefix: 'D',
    modelKind: 'led',
    graphicKind: 'led',
    polarized: true,
    pins: [
      { id: 'A', name: 'Anode (+)', electricalRole: 'anode' },
      { id: 'K', name: 'Cathode (−)', electricalRole: 'cathode' }
    ],
    paramsSchema: [
      {
        key: 'color',
        label: 'Color',
        kind: 'select',
        options: [
          { value: 'green', label: 'Green (2.1 V)' },
          { value: 'red', label: 'Red (2.0 V)' },
          { value: 'yellow', label: 'Yellow (2.1 V)' },
          { value: 'blue', label: 'Blue (3.0 V)' },
          { value: 'white', label: 'White (3.1 V)' }
        ],
        defaultValue: 'green'
      }
    ],
    defaultParams: { color: 'green', forwardVoltageV: 2.1, maxCurrentMa: 20 },
    defaultValueLabel: 'LED green',
    supportedPackages: ['LED_D5mm', 'LED_D3mm', 'LED_SMD_0805'],
    defaultPackageId: 'LED_D5mm'
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'rgb-led',
    name: 'RGB LED (4-Pin)',
    category: 'semiconductor',
    refPrefix: 'D',
    modelKind: 'led',
    graphicKind: 'rgb-led',
    polarized: true,
    pins: [
      { id: 'R', name: 'Red (R)', electricalRole: 'anode' },
      { id: 'COM', name: 'Common (−)', electricalRole: 'cathode' },
      { id: 'G', name: 'Green (G)', electricalRole: 'anode' },
      { id: 'B', name: 'Blue (B)', electricalRole: 'anode' }
    ],
    paramsSchema: [
      {
        key: 'commonType',
        label: 'Wiring',
        kind: 'select',
        options: [
          { value: 'cathode', label: 'Common Cathode (−)' },
          { value: 'anode', label: 'Common Anode (+)' }
        ],
        defaultValue: 'cathode'
      }
    ],
    defaultParams: { commonType: 'cathode' },
    defaultValueLabel: 'RGB (CC)',
    supportedPackages: ['LED_RGB_5mm_4P'],
    defaultPackageId: 'LED_RGB_5mm_4P'
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'diode',
    name: 'Diode / Schottky / Zener',
    category: 'semiconductor',
    refPrefix: 'D',
    modelKind: 'diode',
    graphicKind: 'diode',
    polarized: true,
    pins: [
      { id: 'A', name: 'Anode (+)', electricalRole: 'anode' },
      { id: 'K', name: 'Cathode (Bar)', electricalRole: 'cathode' }
    ],
    paramsSchema: [
      {
        key: 'diodeType',
        label: 'Model',
        kind: 'select',
        options: [
          { value: '1N4148', label: '1N4148 Signal (0.7 V)' },
          { value: '1N4007', label: '1N4007 Rectifier (0.7 V)' },
          { value: '1N5819', label: '1N5819 Schottky (0.35 V)' },
          { value: 'Z3V3', label: 'Zener 3.3 V' },
          { value: 'Z5V1', label: 'Zener 5.1 V' }
        ],
        defaultValue: '1N5819'
      },
      LEAD_PLACE
    ],
    defaultParams: { diodeType: '1N5819', forwardVoltageV: 0.35 },
    defaultValueLabel: '1N5819',
    supportedPackages: ['Diode_DO41'],
    defaultPackageId: 'Diode_DO41'
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'npn',
    name: 'NPN Transistor',
    category: 'semiconductor',
    refPrefix: 'Q',
    modelKind: 'npn',
    graphicKind: 'bjt-npn',
    pins: [
      { id: 'C', name: 'Collector (C)', electricalRole: 'collector' },
      { id: 'B', name: 'Base (B)', electricalRole: 'base' },
      { id: 'E', name: 'Emitter (E)', electricalRole: 'emitter' }
    ],
    paramsSchema: [
      {
        key: 'model',
        label: 'Model',
        kind: 'select',
        options: [
          { value: 'BC547', label: 'BC547 (TO-92, 100 mA)' },
          { value: '2N2222', label: '2N2222 (TO-92, 600 mA)' }
        ],
        defaultValue: 'BC547'
      }
    ],
    defaultParams: { model: 'BC547' },
    defaultValueLabel: 'BC547',
    supportedPackages: ['Transistor_TO92'],
    defaultPackageId: 'Transistor_TO92',
    pinPadMaps: { Transistor_TO92: { C: '1', B: '2', E: '3' } }
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'pnp',
    name: 'PNP Transistor',
    category: 'semiconductor',
    refPrefix: 'Q',
    modelKind: 'pnp',
    graphicKind: 'bjt-pnp',
    pins: [
      { id: 'C', name: 'Collector (C)', electricalRole: 'collector' },
      { id: 'B', name: 'Base (B)', electricalRole: 'base' },
      { id: 'E', name: 'Emitter (E)', electricalRole: 'emitter' }
    ],
    paramsSchema: [
      {
        key: 'model',
        label: 'Model',
        kind: 'select',
        options: [
          { value: 'BC557', label: 'BC557 (TO-92, 100 mA)' },
          { value: '2N2907', label: '2N2907 (TO-92, 600 mA)' }
        ],
        defaultValue: 'BC557'
      }
    ],
    defaultParams: { model: 'BC557' },
    defaultValueLabel: 'BC557',
    supportedPackages: ['Transistor_TO92'],
    defaultPackageId: 'Transistor_TO92',
    pinPadMaps: { Transistor_TO92: { C: '1', B: '2', E: '3' } }
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'nmos',
    name: 'N-MOSFET (Logic-Level)',
    category: 'semiconductor',
    refPrefix: 'Q',
    modelKind: 'nmos',
    graphicKind: 'nmos',
    pins: [
      { id: 'G', name: 'Gate (G)', electricalRole: 'gate' },
      { id: 'D', name: 'Drain (D)', electricalRole: 'drain' },
      { id: 'S', name: 'Source (S)', electricalRole: 'source' }
    ],
    paramsSchema: [
      {
        key: 'model',
        label: 'Model',
        kind: 'select',
        options: [
          { value: 'IRLZ44N', label: 'IRLZ44N (TO-220, Power)' },
          { value: '2N7000', label: '2N7000 (TO-92, Small Signal)' }
        ],
        defaultValue: 'IRLZ44N'
      }
    ],
    defaultParams: { model: 'IRLZ44N', vgsThV: 1.8, rdsOnOhm: 0.025 },
    defaultValueLabel: 'IRLZ44N',
    supportedPackages: ['MOSFET_TO220_Vert', 'Transistor_TO92'],
    defaultPackageId: 'MOSFET_TO220_Vert',
    pinPadMaps: { Transistor_TO92: { S: '1', G: '2', D: '3' } }
  }
];
