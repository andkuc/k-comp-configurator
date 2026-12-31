// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The virtual multimeter: voltages, currents and ADC values of a circuit once all has settled (direct current, 100% DOM-free)
import type { BoardProfile, CircuitDocument } from '../../../types';
import { resolveBoardNet } from '../../board-nets';
import { currentMaOf, solveNetwork } from '../../power';
import { listButtonControls, listPinControls, type MeterControl, type PinState } from './controls';
import { listMeterParts, type PartReading } from './part-models';

export { PIN_STATES, type MeterControl, type PinControl, type PinState } from './controls';
export type { PartReading } from './part-models';

/** What is set at the multimeter. */
export interface MeterSettings {
  /** What the program does with a pin of the board; a pin that is not listed is an `INPUT`. */
  readonly pinStates?: Readonly<Record<string, PinState>>;
  /** The IDs of the buttons that are held down. */
  readonly pressedSwitches?: ReadonlySet<string>;
}

export interface NetReading {
  readonly netId: string;
  readonly label: string;
  readonly voltageV: number;
  /** What `analogRead()` gives; only for nets at a pin with a converter. */
  readonly adcCount?: number;
}

export interface MeterReport {
  /**
   * The name of a MOSFET that is neither fully on nor fully off in this circuit. The multimeter knows it only as a switch and
   * has no values then, for no net and no part.
   */
  readonly undecided?: string;
  /** The rails of the board and every net a part is wired to. */
  readonly nets: ReadonlyMap<string, NetReading>;
  /** By the ID of the part in the circuit. Parts the multimeter has no model for are missing. */
  readonly parts: ReadonlyMap<string, PartReading>;
  readonly controls: ReadonlyArray<MeterControl>;
}

interface MeterNet {
  readonly id: string;
  readonly label: string;
  readonly nominalVoltageV?: number;
  readonly hasAdc: boolean;
}

function listMeterNets(board: BoardProfile, circuit: CircuitDocument): MeterNet[] {
  const wired = new Set(circuit.parts.flatMap((p) => Object.values(p.pinNets)));
  const nets = new Map<string, MeterNet>();
  for (const [pinId, { caps }] of Object.entries(board.pins)) {
    const net = resolveBoardNet(board, pinId);
    if (net.nominalVoltageV === undefined && !wired.has(net.id)) continue;
    nets.set(net.id, { ...net, hasAdc: caps.includes('ANALOG') || Boolean(nets.get(net.id)?.hasAdc) });
  }
  for (const { id, label } of circuit.nets) if (wired.has(id) && !nets.has(id)) nets.set(id, { id, label, hasAdc: false });
  return [...nets.values()].sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
}

export function measureCircuit(board: BoardProfile, circuit: CircuitDocument, { pinStates = {}, pressedSwitches = new Set() }: MeterSettings = {}): MeterReport {
  const nets = listMeterNets(board, circuit);
  const parts = listMeterParts(circuit, pressedSwitches);
  const pins = listPinControls(board, circuit, pinStates);
  const controls = [...pins, ...listButtonControls(circuit, pressedSwitches)];

  const fixed = new Map(nets.flatMap(({ id, nominalVoltageV }): Array<[string, number]> => (nominalVoltageV === undefined ? [] : [[id, nominalVoltageV]])));
  for (const { netId, state } of pins) if (state !== 'INPUT') fixed.set(netId, state === 'HIGH' ? board.electrical.logicVoltage : 0);

  const solution = solveNetwork(parts.flatMap((p) => p.path ?? []), fixed);
  if ('undecided' in solution) {
    const { id } = parts.find((p) => p.path === solution.undecided)!;
    return { undecided: circuit.parts.find((p) => p.id === id)!.refDes, nets: new Map(), parts: new Map(), controls };
  }
  const voltageOf = (netId: string): number => solution.voltages.get(netId) ?? 0;
  const { adcRefV, adcBits } = board.mcu;
  const adcMax = 2 ** adcBits - 1;

  return {
    nets: new Map(nets.map(({ id, label, hasAdc }) => {
      const volts = voltageOf(id);
      const adcCount = Math.max(0, Math.min(adcMax, Math.round((volts / adcRefV) * adcMax)));
      return [id, { netId: id, label, voltageV: Number(volts.toFixed(3)), ...(hasAdc ? { adcCount } : {}) }];
    })),
    parts: new Map(parts.flatMap(({ id, path, read }): Array<[string, PartReading]> => {
      const reading = read(voltageOf, path ? currentMaOf(path, solution) : 0);
      return reading ? [[id, reading]] : [];
    })),
    controls
  };
}
