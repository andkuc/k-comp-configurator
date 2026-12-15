// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Intent-First Physics-Backed Circuit Patterns Registry (6 Core Patterns, 100% DOM-Free)
import type {
  BoardProfile,
  CircuitPatternInstance,
  IntUm,
  PlacedShieldPart,
  ShieldDocument,
  ShieldNetDef
} from '../../../types';
import { allocateNextRefDes, snapUm } from '../model';
import { calcAdcDivider, calcIpc2221MinWidthMm, calcLedSeriesResistor, formatOhm } from './e24';

export type ShieldPatternId =
  | 'status-led'
  | 'nmos-lowside'
  | 'adc-divider'
  | 'debounced-button'
  | 'i2c-bus-tap'
  | 'power-input';

export interface CircuitPatternSpec {
  readonly id: ShieldPatternId;
  readonly name: string;
  readonly category: 'output' | 'input' | 'bus' | 'power';
  readonly needsPinCap: 'DIGITAL' | 'PWM' | 'ANALOG' | null;
  readonly defaultLabel: string;
  readonly defaultParams: Readonly<Record<string, number | string | boolean>>;
  readonly previewPhysics: (board: BoardProfile, params: Readonly<Record<string, number | string | boolean>>) => string;
}

export interface InstantiatePatternInput {
  readonly doc: ShieldDocument;
  readonly board: BoardProfile;
  readonly patternId: ShieldPatternId;
  readonly label: string;
  readonly boardPinId?: string;
  readonly originXUm: IntUm;
  readonly originYUm: IntUm;
  readonly params?: Readonly<Record<string, number | string | boolean>>;
}

export interface InstantiatePatternResult {
  readonly instance: CircuitPatternInstance;
  readonly parts: ReadonlyArray<PlacedShieldPart>;
  readonly newNets: ReadonlyArray<ShieldNetDef>;
  readonly physicsSummary: string;
}

const LED_VF_BY_COLOR: Readonly<Record<string, number>> = {
  red: 2.0,
  yellow: 2.1,
  green: 2.1,
  blue: 3.0,
  white: 3.1
};

export const CIRCUIT_PATTERNS: ReadonlyArray<CircuitPatternSpec> = [
  {
    id: 'status-led',
    name: 'Status LED + E24 Resistor',
    category: 'output',
    needsPinCap: 'DIGITAL',
    defaultLabel: 'statusLed',
    defaultParams: { color: 'green', targetMa: 10 },
    previewPhysics: (board, params) => {
      const color = String(params.color || 'green');
      const vf = LED_VF_BY_COLOR[color] ?? 2.0;
      const ma = Number(params.targetMa ?? 10);
      return calcLedSeriesResistor(board.electrical.logicVoltage, vf, ma).formula;
    }
  },
  {
    id: 'nmos-lowside',
    name: 'N-MOSFET Low-Side Power Stage',
    category: 'output',
    needsPinCap: 'PWM',
    defaultLabel: 'powerLoad',
    defaultParams: { loadVoltageV: 12, loadCurrentMa: 1200, inductive: true },
    previewPhysics: (_board, params) => {
      const v = Number(params.loadVoltageV ?? 12);
      const ma = Number(params.loadCurrentMa ?? 1200);
      const ind = params.inductive !== false;
      const iA = ma / 1000;
      const pMw = Math.round(iA * iA * 0.025 * 1000);
      const minW = calcIpc2221MinWidthMm(iA, 1, 10);
      return `${v}V / ${iA.toFixed(2)}A · P_FET≈${pMw}mW · IPC-2221 ≥${minW}mm${ind ? ' · Flyback 1N5819' : ''}`;
    }
  },
  {
    id: 'adc-divider',
    name: 'Scaled ADC Voltage Divider',
    category: 'input',
    needsPinCap: 'ANALOG',
    defaultLabel: 'battVoltage',
    defaultParams: { maxInputV: 16, r2Ohm: 10000, filterCap: true },
    previewPhysics: (board, params) => {
      const maxV = Number(params.maxInputV ?? 16);
      const r2 = Number(params.r2Ohm ?? 10000);
      return calcAdcDivider(maxV, board.mcu.adcRefV, r2).formula;
    }
  },
  {
    id: 'debounced-button',
    name: 'Debounced Tactile Button (Active-Low)',
    category: 'input',
    needsPinCap: 'DIGITAL',
    defaultLabel: 'stopBtn',
    defaultParams: { pullUpOhm: 10000, rcDebounce: true },
    previewPhysics: (_board, params) => {
      const r = Number(params.pullUpOhm ?? 10000);
      const rc = params.rcDebounce !== false;
      return `Active-Low · Pull-Up ${formatOhm(r)}${rc ? ' + 100nF (τ = 1.0 ms)' : ''}`;
    }
  },
  {
    id: 'i2c-bus-tap',
    name: 'I2C 4-Pin Bus Tap (+ Pull-Ups)',
    category: 'bus',
    needsPinCap: null,
    defaultLabel: 'i2cTap',
    defaultParams: { includePullUps: false, pullUpOhm: 4700 },
    previewPhysics: (board, params) => {
      const pull = Boolean(params.includePullUps);
      const rail = board.electrical.logicVoltage === 3.3 ? '+3.3V' : '+5V';
      return pull ? `4-Pin I2C (${rail}) + 2× ${formatOhm(Number(params.pullUpOhm ?? 4700))} Pull-Ups` : `4-Pin I2C Socket (${rail}, GND, SCL, SDA)`;
    }
  },
  {
    id: 'power-input',
    name: 'Protected Power Input Stage',
    category: 'power',
    needsPinCap: null,
    defaultLabel: 'extPower',
    defaultParams: { inputVoltageV: 12, reverseProtection: true },
    previewPhysics: (_board, params) => {
      const v = Number(params.inputVoltageV ?? 12);
      const rev = params.reverseProtection !== false;
      return `${v}V Screw Terminal${rev ? ' + 1N5819 Reverse Protection' : ''} + 100µF / 100nF`;
    }
  }
];

export function getCircuitPatternSpec(id: string): CircuitPatternSpec | undefined {
  return CIRCUIT_PATTERNS.find((p) => p.id === id);
}

export function listCompatibleBoardPins(board: BoardProfile, cap: CircuitPatternSpec['needsPinCap']): string[] {
  if (!cap) return [];
  const headerPins = new Set<string>();
  for (const hdr of board.mechanical?.headers || []) {
    for (const pid of hdr.pins) headerPins.add(pid);
  }
  return Array.from(headerPins).filter((pid) => {
    const meta = board.pins[pid];
    if (!meta || meta.blocked || !meta.signalPin) return false;
    return meta.caps.includes(cap);
  });
}

function nextSubNetId(doc: ShieldDocument, extraNets: ShieldNetDef[], tag: string): string {
  const existing = new Set([...doc.nets.map((n) => n.id), ...extraNets.map((n) => n.id)]);
  let idx = 1;
  while (existing.has(`NET_S_${tag}_${idx}`)) idx++;
  return `NET_S_${tag}_${idx}`;
}

export function instantiateCircuitPattern(input: InstantiatePatternInput): InstantiatePatternResult {
  const spec = getCircuitPatternSpec(input.patternId);
  if (!spec) throw new Error(`Unknown circuit pattern "${input.patternId}"`);

  const params = { ...spec.defaultParams, ...(input.params || {}) };
  const ox = snapUm(input.originXUm, 1270);
  const oy = snapUm(input.originYUm, 1270);
  const patId = `pat_${input.patternId}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;
  const powerNet = input.board.electrical.logicVoltage === 3.3 ? 'NET_3V3' : 'NET_5V';
  const pinNet = input.boardPinId ? `NET_${input.boardPinId}` : '';

  const parts: PlacedShieldPart[] = [];
  const newNets: ShieldNetDef[] = [];
  let workDoc: ShieldDocument = input.doc;

  const pushPart = (
    footprintId: string,
    prefix: string,
    dxUm: IntUm,
    dyUm: IntUm,
    valueLabel: string,
    padNets: Record<string, string>,
    electricalParams?: Record<string, number | string | boolean>,
    rotationDeg = 0
  ): PlacedShieldPart => {
    const refDes = allocateNextRefDes(workDoc, prefix);
    const p: PlacedShieldPart = {
      id: `part_${refDes.toLowerCase()}_${patId.slice(-5)}_${parts.length}`,
      refDes,
      footprintId,
      valueLabel,
      xUm: ox + dxUm,
      yUm: oy + dyUm,
      rotationDeg,
      side: 'top',
      role: footprintId === 'TestPoint_1mm' ? 'testpoint' : 'discrete',
      patternInstanceId: patId,
      padNets,
      ...(electricalParams ? { electricalParams } : {})
    };
    parts.push(p);
    workDoc = { ...workDoc, parts: [...workDoc.parts, p] };
    return p;
  };

  let boundBoardPins: Record<string, string> = {};
  let enrichedParams: Record<string, number | string | boolean> = { ...params };

  if (input.patternId === 'status-led') {
    const color = String(params.color || 'green');
    const vf = LED_VF_BY_COLOR[color] ?? 2.0;
    const calc = calcLedSeriesResistor(input.board.electrical.logicVoltage, vf, Number(params.targetMa ?? 10));
    const subNet = nextSubNetId(workDoc, newNets, 'LED');
    newNets.push({ id: subNet, label: `${input.label}_A`, kind: 'signal', scope: 'shield-internal', boardPinIds: [], maxCurrentMa: Math.ceil(calc.actualMa) });
    pushPart('R_Axial_RM10.16', 'R', 0, 0, formatOhm(calc.e24Ohm), { '1': pinNet, '2': subNet }, { resistanceOhm: calc.e24Ohm, powerRatingW: 0.25 });
    pushPart('LED_D5mm', 'D', 10160, 0, `LED ${color}`, { A: subNet, K: 'NET_GND' }, { forwardVoltageV: vf, estimatedCurrentMa: calc.actualMa, color });
    if (input.boardPinId) boundBoardPins = { ctrl: input.boardPinId };
    enrichedParams = { ...params, e24Ohm: calc.e24Ohm, actualMa: calc.actualMa, powerMw: calc.powerMw };
  } else if (input.patternId === 'nmos-lowside') {
    const loadV = Number(params.loadVoltageV ?? 12);
    const loadMa = Number(params.loadCurrentMa ?? 1200);
    const inductive = params.inductive !== false;
    const gateNet = nextSubNetId(workDoc, newNets, 'GATE');
    const drainNet = nextSubNetId(workDoc, newNets, 'DRAIN');
    const vloadNet = nextSubNetId(workDoc, newNets, 'VLOAD');
    newNets.push(
      { id: gateNet, label: `${input.label}_G`, kind: 'signal', scope: 'shield-internal', boardPinIds: [], maxCurrentMa: 25 },
      { id: drainNet, label: `${input.label}_D`, kind: 'power', scope: 'shield-internal', boardPinIds: [], maxCurrentMa: loadMa, nominalVoltageV: loadV },
      { id: vloadNet, label: `+${loadV}V_LOAD`, kind: 'power', scope: 'shield-internal', boardPinIds: [], maxCurrentMa: loadMa, nominalVoltageV: loadV }
    );
    pushPart('R_Axial_RM10.16', 'R', 0, 0, '220 Ω', { '1': pinNet, '2': gateNet }, { resistanceOhm: 220 });
    pushPart('R_Axial_RM10.16', 'R', 0, 5080, '10 kΩ', { '1': gateNet, '2': 'NET_GND' }, { resistanceOhm: 10000 });
    pushPart('MOSFET_TO220_Vert', 'Q', 12700, 0, 'IRLZ44N', { G: gateNet, D: drainNet, S: 'NET_GND' }, { vgsThV: 1.8, rdsOnOhm: 0.025, maxCurrentMa: loadMa });
    pushPart('Terminal_5.08mm_2P', 'J', 12700, 8890, `${loadV}V Load`, { '1': vloadNet, '2': drainNet });
    if (inductive) {
      pushPart('Diode_DO41', 'D', 0, 10160, '1N5819', { A: drainNet, K: vloadNet }, { forwardVoltageV: 0.45 });
    }
    if (input.boardPinId) boundBoardPins = { ctrl: input.boardPinId };
    enrichedParams = { ...params, loadVoltageV: loadV, loadCurrentMa: loadMa, inductive, minTraceWidthMm: calcIpc2221MinWidthMm(loadMa / 1000, 1, 10) };
  } else if (input.patternId === 'adc-divider') {
    const calc = calcAdcDivider(Number(params.maxInputV ?? 16), input.board.mcu.adcRefV, Number(params.r2Ohm ?? 10000));
    const vinNet = nextSubNetId(workDoc, newNets, 'VIN');
    newNets.push({ id: vinNet, label: `${input.label}_IN`, kind: 'signal', scope: 'shield-internal', boardPinIds: [], nominalVoltageV: calc.maxSafeV });
    pushPart('R_Axial_RM10.16', 'R', 0, 0, formatOhm(calc.r1E24Ohm), { '1': vinNet, '2': pinNet }, { resistanceOhm: calc.r1E24Ohm });
    pushPart('R_Axial_RM10.16', 'R', 0, 5080, formatOhm(calc.r2E24Ohm), { '1': pinNet, '2': 'NET_GND' }, { resistanceOhm: calc.r2E24Ohm });
    if (params.filterCap !== false) {
      pushPart('C_Disc_RM2.54', 'C', 10160, 5080, '100 nF', { '1': pinNet, '2': 'NET_GND' }, { capacitanceF: 1e-7 });
    }
    pushPart('TestPoint_1mm', 'TP', -8890, 0, 'VIN', { '1': vinNet });
    if (input.boardPinId) boundBoardPins = { adc: input.boardPinId };
    enrichedParams = { ...params, r1Ohm: calc.r1E24Ohm, r2Ohm: calc.r2E24Ohm, dividerRatio: calc.ratio, maxSafeV: calc.maxSafeV };
  } else if (input.patternId === 'debounced-button') {
    const pullOhm = Number(params.pullUpOhm ?? 10000);
    pushPart('SW_Tactile_6x6mm', 'SW', 0, 0, input.label, { '1': pinNet, '2': pinNet, '3': 'NET_GND', '4': 'NET_GND' });
    pushPart('R_Axial_RM10.16', 'R', 11430, 0, formatOhm(pullOhm), { '1': powerNet, '2': pinNet }, { resistanceOhm: pullOhm });
    if (params.rcDebounce !== false) {
      pushPart('C_Disc_RM2.54', 'C', 11430, 5080, '100 nF', { '1': pinNet, '2': 'NET_GND' }, { capacitanceF: 1e-7 });
    }
    if (input.boardPinId) boundBoardPins = { btn: input.boardPinId };
  } else if (input.patternId === 'i2c-bus-tap') {
    pushPart('I2C_Socket_4P_2.54mm', 'J', 0, 0, 'I2C Tap', { '1': powerNet, '2': 'NET_GND', '3': 'NET_I2C_SCL', '4': 'NET_I2C_SDA' });
    if (params.includePullUps) {
      const pullOhm = Number(params.pullUpOhm ?? 4700);
      pushPart('R_Axial_RM10.16', 'R', 2540, 5080, formatOhm(pullOhm), { '1': powerNet, '2': 'NET_I2C_SDA' }, { resistanceOhm: pullOhm });
      pushPart('R_Axial_RM10.16', 'R', 2540, 8890, formatOhm(pullOhm), { '1': powerNet, '2': 'NET_I2C_SCL' }, { resistanceOhm: pullOhm });
    }
  } else if (input.patternId === 'power-input') {
    const vIn = Number(params.inputVoltageV ?? 12);
    const rawNet = nextSubNetId(workDoc, newNets, 'VEXT_RAW');
    const protNet = nextSubNetId(workDoc, newNets, 'VEXT');
    newNets.push(
      { id: rawNet, label: `+${vIn}V_RAW`, kind: 'power', scope: 'shield-internal', boardPinIds: [], nominalVoltageV: vIn },
      { id: protNet, label: `+${vIn}V_PROT`, kind: 'power', scope: 'shield-internal', boardPinIds: [], nominalVoltageV: vIn }
    );
    pushPart('Terminal_5.08mm_2P', 'J', 0, 0, `+${vIn}V IN`, { '1': rawNet, '2': 'NET_GND' });
    if (params.reverseProtection !== false) {
      pushPart('Diode_DO41', 'D', 11430, 0, '1N5819', { A: rawNet, K: protNet }, { forwardVoltageV: 0.45 });
    }
    const targetRail = params.reverseProtection !== false ? protNet : rawNet;
    pushPart('C_Elec_D5_RM2.0', 'C', 11430, 6350, '100 µF', { '1': targetRail, '2': 'NET_GND' }, { capacitanceF: 1e-4 });
    pushPart('C_Disc_RM2.54', 'C', 17780, 6350, '100 nF', { '1': targetRail, '2': 'NET_GND' }, { capacitanceF: 1e-7 });
  }

  const instance: CircuitPatternInstance = {
    id: patId,
    patternId: input.patternId,
    label: input.label,
    boundBoardPins,
    params: enrichedParams,
    partIds: parts.map((p) => p.id)
  };

  return {
    instance,
    parts,
    newNets,
    physicsSummary: spec.previewPhysics(input.board, enrichedParams)
  };
}
