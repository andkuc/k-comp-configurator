// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free DC Operating-Point & Logic Solver for Virtual Multimeter (Seam 1 Stage 1, < 250 LOC)
import type { BoardProfile, ShieldDocument } from '../../types';
import { resolveBoardNet } from '../board-nets';
import { sourceNetVoltages } from '../power';
import { getFootprintDef } from './footprints';

export interface DcStimulus {
  /** Override MCU signal pin output level: boolean (HIGH/LOW) or duty cycle 0..1. */
  readonly pinOutputs?: Readonly<Record<string, boolean | number>>;
  /** Override external input net voltage (e.g. battery/power input in volts). */
  readonly externalVoltages?: Readonly<Record<string, number>>;
  /** Set of momentary switch part IDs currently held pressed. */
  readonly pressedSwitches?: ReadonlySet<string>;
}

export interface NetDcResult {
  readonly netId: string;
  readonly label: string;
  readonly voltageV: number;
  readonly logicState: 'HIGH' | 'LOW' | 'ANALOG' | 'POWER' | 'GND' | 'FLOAT';
  readonly adcCount?: number;
  readonly adcMax?: number;
  readonly fixed: boolean;
}

export interface PartDcState {
  readonly partId: string;
  readonly refDes: string;
  readonly currentMa: number;
  readonly powerMw: number;
  readonly active: boolean;
  readonly summary: string;
}

export interface DcInteractiveControl {
  readonly kind: 'voltage' | 'pin-toggle' | 'switch-press';
  readonly id: string;
  readonly label: string;
  readonly value: number | boolean;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
}

export interface DcSimulationReport {
  readonly logicVoltageV: number;
  readonly adcRefV: number;
  readonly adcMax: number;
  readonly nets: ReadonlyMap<string, NetDcResult>;
  readonly parts: ReadonlyMap<string, PartDcState>;
  readonly controls: ReadonlyArray<DcInteractiveControl>;
}

interface BranchElem {
  readonly netA: string;
  readonly netB: string;
  readonly gS: number; // Conductance in Siemens (1 / Ohm)
  readonly vOffsetV: number; // Series voltage drop (e.g. diode Vf: V_A - V_B - vOffset)
}

/** Fuses and switches in a lead pass the current. A switch counts as on when only one of its two sides is wired. */
function closedContacts(kind: string, { padNets }: ShieldDocument['parts'][number]): BranchElem[] {
  const isOneSided = Boolean(padNets['1']) !== Boolean(padNets['3']);
  const [netA, netB] = kind === 'fuse' ? [padNets['1'], padNets['2']] : kind === 'switch-spdt' && isOneSided ? [padNets['2'], padNets['1'] || padNets['3']] : [];
  return netA && netB && netA !== netB ? [{ netA, netB, gS: 10, vOffsetV: 0 }] : [];
}

/**
 * Solves steady-state DC node voltages, LED/MOSFET/resistor currents, and scaled MCU ADC counts
 * directly from the canonical single-graph `ShieldDocument`.
 */
export function solveShieldDcOperatingPoint(
  doc: ShieldDocument,
  board: BoardProfile,
  stimulus: DcStimulus = {}
): DcSimulationReport {
  const vLogic = board.electrical.logicVoltage;
  const adcRefV = board.mcu.adcRefV || vLogic;
  const adcMax = (1 << (board.mcu.adcBits || 10)) - 1;
  const pressed = stimulus.pressedSwitches ?? new Set<string>();
  const pinOutputs = stimulus.pinOutputs ?? {};
  const extVolts = stimulus.externalVoltages ?? {};

  // The rails of the board come last: a source on a rail does not change the voltage the rail is meant to have.
  // On the Shield there is no battery to read, so the plus net of a second supply carries its voltage with it.
  const secondSupply = doc.nets.flatMap((n): Array<[string, number]> => (n.ownSupply === 'source' && n.nominalVoltageV ? [[n.id, n.nominalVoltageV]] : []));
  const fixedVoltages = new Map<string, number>([...secondSupply, ...sourceNetVoltages(doc.parts), ['NET_GND', 0], ['NET_5V', 5.0], ['NET_3V3', 3.3]]);

  const controls: DcInteractiveControl[] = [];
  const controlledNetIds = new Set<string>();

  // 1. Identify pattern-driven interactive controls & fixed sources
  for (const pat of doc.patterns) {
    if (pat.patternId === 'adc-divider') {
      const tp = doc.parts.find((p) => p.patternInstanceId === pat.id && p.role === 'testpoint');
      const vinNet = tp?.padNets['1'];
      if (vinNet && !controlledNetIds.has(vinNet)) {
        controlledNetIds.add(vinNet);
        const maxV = Number(pat.params.maxSafeV ?? pat.params.maxInputV ?? 16);
        const defV = Math.min(maxV, Number((maxV * 0.75).toFixed(1)));
        const val = extVolts[vinNet] ?? defV;
        fixedVoltages.set(vinNet, val);
        controls.push({
          kind: 'voltage',
          id: vinNet,
          label: `${pat.label} V_in`,
          value: val,
          min: 0,
          max: Math.ceil(maxV),
          step: 0.1
        });
      }
    } else if (pat.patternId === 'status-led' || pat.patternId === 'nmos-lowside') {
      const pinId = pat.boundBoardPins.ctrl;
      if (pinId) {
        const nid = resolveBoardNet(board, pinId).id;
        const rawOut = pinOutputs[pinId] ?? true;
        const duty = typeof rawOut === 'number' ? Math.max(0, Math.min(1, rawOut)) : (rawOut ? 1 : 0);
        fixedVoltages.set(nid, Number((duty * vLogic).toFixed(3)));
        controls.push({
          kind: 'pin-toggle',
          id: pinId,
          label: `${pat.label} (${pinId})`,
          value: duty > 0.5
        });
      }
      if (pat.patternId === 'nmos-lowside') {
        const loadV = Number(pat.params.loadVoltageV ?? 12);
        const term = doc.parts.find((p) => p.patternInstanceId === pat.id && p.footprintId.startsWith('Terminal_'));
        const vloadNet = term?.padNets['1'];
        if (vloadNet) fixedVoltages.set(vloadNet, extVolts[vloadNet] ?? loadV);
      }
    } else if (pat.patternId === 'power-input') {
      const vIn = Number(pat.params.inputVoltageV ?? 12);
      const term = doc.parts.find((p) => p.patternInstanceId === pat.id && p.footprintId.startsWith('Terminal_'));
      const rawNet = term?.padNets['1'];
      if (rawNet && !controlledNetIds.has(rawNet)) {
        controlledNetIds.add(rawNet);
        const val = extVolts[rawNet] ?? vIn;
        fixedVoltages.set(rawNet, val);
        controls.push({ kind: 'voltage', id: rawNet, label: `${pat.label} V_in`, value: val, min: 0, max: 24, step: 0.5 });
      }
    }
  }

  // Apply explicit external voltage overrides & switch controls
  for (const [nid, v] of Object.entries(extVolts)) {
    if (Number.isFinite(v)) fixedVoltages.set(nid, v);
  }
  for (const [pinId, raw] of Object.entries(pinOutputs)) {
    const duty = typeof raw === 'number' ? Math.max(0, Math.min(1, raw)) : (raw ? 1 : 0);
    fixedVoltages.set(resolveBoardNet(board, pinId).id, Number((duty * vLogic).toFixed(3)));
  }
  for (const part of doc.parts) {
    const fp = getFootprintDef(part.footprintId);
    if (fp?.electrical.modelKind === 'switch-momentary') {
      controls.push({
        kind: 'switch-press',
        id: part.id,
        label: `${part.refDes} (${part.valueLabel})`,
        value: pressed.has(part.id)
      });
    }
  }

  // 2. Collect all active nets & initialize node voltages
  const voltages = new Map<string, number>();
  for (const net of doc.nets) {
    voltages.set(net.id, fixedVoltages.get(net.id) ?? 0);
  }
  for (const [nid, v] of fixedVoltages.entries()) voltages.set(nid, v);

  // 3. Gauss-Seidel nodal relaxation (60 iterations handles linear dividers, pull-ups, LEDs, diodes & MOSFETs cleanly)
  for (let iter = 0; iter < 60; iter++) {
    const branches: BranchElem[] = [];

    for (const part of doc.parts) {
      if (part.role === 'base-header' || part.role === 'mounting-hole' || part.role === 'standoff' || part.role === 'jumper') continue;
      const fp = getFootprintDef(part.footprintId);
      if (!fp) continue;
      const kind = fp.electrical.modelKind;
      branches.push(...closedContacts(kind, part));

      if (kind === 'resistor') {
        const n1 = part.padNets['1'];
        const n2 = part.padNets['2'];
        const r = Math.max(1, Number(part.electricalParams?.resistanceOhm ?? fp.electrical.defaults?.resistanceOhm ?? 10000));
        if (n1 && n2 && n1 !== n2) branches.push({ netA: n1, netB: n2, gS: 1 / r, vOffsetV: 0 });
      } else if (kind === 'switch-momentary') {
        const nIn = part.padNets['1'] || part.padNets['2'];
        const nOut = part.padNets['3'] || part.padNets['4'];
        if (nIn && nOut && nIn !== nOut) {
          branches.push({ netA: nIn, netB: nOut, gS: pressed.has(part.id) ? 10 : 1e-7, vOffsetV: 0 });
        }
      } else if (kind === 'led' || kind === 'diode') {
        const na = part.padNets.A || part.padNets['1'];
        const nk = part.padNets.K || part.padNets['2'];
        const vf = Number(part.electricalParams?.forwardVoltageV ?? fp.electrical.defaults?.forwardVoltageV ?? (kind === 'led' ? 2.0 : 0.6));
        if (na && nk && na !== nk) {
          const va = voltages.get(na) ?? 0;
          const vk = voltages.get(nk) ?? 0;
          if (va - vk > vf * 0.85) {
            branches.push({ netA: na, netB: nk, gS: 1 / 12, vOffsetV: vf }); // ~12 Ω dynamic forward resistance
          } else {
            branches.push({ netA: na, netB: nk, gS: 1e-7, vOffsetV: 0 });
          }
        }
      } else if (kind === 'nmos') {
        const ng = part.padNets.G;
        const nd = part.padNets.D;
        const ns = part.padNets.S;
        if (ng && nd && ns && nd !== ns) {
          const vgs = (voltages.get(ng) ?? 0) - (voltages.get(ns) ?? 0);
          const vth = Number(part.electricalParams?.vgsThV ?? fp.electrical.defaults?.vgsThV ?? 1.8);
          const rds = Math.max(0.01, Number(part.electricalParams?.rdsOnOhm ?? fp.electrical.defaults?.rdsOnOhm ?? 0.05));
          branches.push({ netA: nd, netB: ns, gS: vgs >= vth ? 1 / rds : 1e-7, vOffsetV: 0 });
        }
      }
    }

    const num = new Map<string, number>();
    const den = new Map<string, number>();
    for (const br of branches) {
      const va = voltages.get(br.netA) ?? 0;
      const vb = voltages.get(br.netB) ?? 0;
      num.set(br.netA, (num.get(br.netA) ?? 0) + br.gS * (vb + br.vOffsetV));
      den.set(br.netA, (den.get(br.netA) ?? 0) + br.gS);
      num.set(br.netB, (num.get(br.netB) ?? 0) + br.gS * (va - br.vOffsetV));
      den.set(br.netB, (den.get(br.netB) ?? 0) + br.gS);
    }

    for (const [nid, gSum] of den.entries()) {
      if (fixedVoltages.has(nid) || gSum <= 1e-12) continue;
      voltages.set(nid, (num.get(nid) ?? 0) / gSum);
    }
  }

  // 4. Build clean NetDcResult & PartDcState summaries
  const netResults = new Map<string, NetDcResult>();
  for (const net of doc.nets) {
    const v = Number((voltages.get(net.id) ?? 0).toFixed(3));
    const fixed = fixedVoltages.has(net.id);
    const isAnalogPin = net.boardPinIds.some((bp) => board.pins[bp]?.caps.includes('ANALOG'));
    const adcCount = isAnalogPin
      ? Math.max(0, Math.min(adcMax, Math.round((v / adcRefV) * adcMax)))
      : undefined;

    let logicState: NetDcResult['logicState'] = 'FLOAT';
    if (net.id === 'NET_GND') logicState = 'GND';
    else if (net.kind === 'power') logicState = 'POWER';
    else if (isAnalogPin && v > 0.25 && v < vLogic - 0.25) logicState = 'ANALOG';
    else if (v >= vLogic * 0.6) logicState = 'HIGH';
    else if (v <= vLogic * 0.3) logicState = 'LOW';
    else logicState = 'ANALOG';

    netResults.set(net.id, {
      netId: net.id,
      label: net.label,
      voltageV: v,
      logicState,
      ...(adcCount !== undefined ? { adcCount, adcMax } : {}),
      fixed
    });
  }

  const partStates = new Map<string, PartDcState>();
  for (const part of doc.parts) {
    if (part.role === 'base-header' || part.role === 'mounting-hole' || part.role === 'standoff' || part.role === 'jumper') continue;
    const fp = getFootprintDef(part.footprintId);
    if (!fp) continue;
    const kind = fp.electrical.modelKind;

    if (kind === 'resistor') {
      const r = Math.max(1, Number(part.electricalParams?.resistanceOhm ?? fp.electrical.defaults?.resistanceOhm ?? 10000));
      const dv = Math.abs((voltages.get(part.padNets['1']) ?? 0) - (voltages.get(part.padNets['2']) ?? 0));
      const ma = (dv / r) * 1000;
      const mw = dv * ma;
      partStates.set(part.id, {
        partId: part.id,
        refDes: part.refDes,
        currentMa: Number(ma.toFixed(2)),
        powerMw: Number(mw.toFixed(1)),
        active: ma > 0.05,
        summary: `${dv.toFixed(2)} V · ${ma.toFixed(1)} mA`
      });
    } else if (kind === 'led' || kind === 'diode') {
      const va = voltages.get(part.padNets.A || part.padNets['1']) ?? 0;
      const vk = voltages.get(part.padNets.K || part.padNets['2']) ?? 0;
      const vf = Number(part.electricalParams?.forwardVoltageV ?? fp.electrical.defaults?.forwardVoltageV ?? (kind === 'led' ? 2.0 : 0.6));
      const forward = va - vk >= vf * 0.9;
      const ma = forward ? Math.max(0, ((va - vk - vf) / 12) * 1000) : 0;
      partStates.set(part.id, {
        partId: part.id,
        refDes: part.refDes,
        currentMa: Number(ma.toFixed(1)),
        powerMw: Number((vf * ma).toFixed(1)),
        active: forward,
        summary: forward ? (kind === 'led' ? `LIT (${ma.toFixed(1)} mA)` : `ON (${(va - vk).toFixed(2)} V)`) : 'OFF'
      });
    } else if (kind === 'nmos') {
      const vgs = (voltages.get(part.padNets.G) ?? 0) - (voltages.get(part.padNets.S) ?? 0);
      const vth = Number(part.electricalParams?.vgsThV ?? fp.electrical.defaults?.vgsThV ?? 1.8);
      const on = vgs >= vth;
      const maxMa = Number(part.electricalParams?.maxCurrentMa ?? 0);
      const rds = Number(part.electricalParams?.rdsOnOhm ?? 0.025);
      const ma = on ? maxMa : 0;
      const mw = on ? (ma / 1000) ** 2 * rds * 1000 : 0;
      partStates.set(part.id, {
        partId: part.id,
        refDes: part.refDes,
        currentMa: ma,
        powerMw: Number(mw.toFixed(1)),
        active: on,
        summary: on ? `ON (Vgs=${vgs.toFixed(1)}V)` : `OFF (Vgs=${vgs.toFixed(1)}V)`
      });
    } else if (kind === 'switch-momentary') {
      const isDown = pressed.has(part.id);
      partStates.set(part.id, {
        partId: part.id,
        refDes: part.refDes,
        currentMa: 0,
        powerMw: 0,
        active: isDown,
        summary: isDown ? 'PRESSED' : 'OPEN'
      });
    }
  }

  return {
    logicVoltageV: vLogic,
    adcRefV,
    adcMax,
    nets: netResults,
    parts: partStates,
    controls
  };
}
