// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Battery measurement: where a source can be measured, and the divider the user has put there (100% DOM-Free)
import type { BoardPowerInput, BoardProfile, CircuitDocument, CircuitPartInstance, MonitorDivider, SupplyStage } from '../../types';
import { listWirableSignalPins, resolveBoardNet } from '../board-nets';
import { canSwitchOff } from './connector-loads';
import { traceSupplyLead } from './supply-path';

const GND = 'NET_GND';

/** A net that carries the voltage of the source, seen from the source on. */
export interface MonitorTap {
  readonly netId: string;
  /** What the diodes before it take away. The small drop of a fuse is left out. */
  readonly dropV: number;
  /** Behind the last fuse and the last part that switches: only here the divider does not drain a battery that is switched off. */
  readonly isProtected: boolean;
}

/** Highest voltage the converter of the board can measure. */
export function adcLimitV(board: BoardProfile): number {
  return board.mcu.adcMaxV ?? board.mcu.adcRefV;
}

/** Pins a divider may go to: with a converter, and not taken by the board. */
export function listAdcPins(board: BoardProfile): string[] {
  return listWirableSignalPins(board)
    .map(({ pinId }) => pinId)
    .filter((id) => board.pins[id].caps.includes('ANALOG'));
}

/**
 * The header pin behind a jack, reached through the diodes of the board: the plug of a jack has no pin of its own, but
 * `VIN` lies right behind its diode. Found by the parts both inputs have in common.
 */
export function findPinBehindJack(board: BoardProfile, jack: BoardPowerInput): { readonly netId: string; readonly dropV: number } | null {
  const rest = (stages: ReadonlyArray<SupplyStage>): string => stages.map((s) => s.ref).join(' ');
  for (let n = 1; n < jack.stages.length; n++) {
    const passed = jack.stages.slice(0, n);
    if (passed.some((s) => s.kind !== 'diode')) return null;
    const pin = board.powerInputs?.find((i) => i.connector === 'pin-header' && rest(i.stages) === rest(jack.stages.slice(n)));
    if (pin) return { netId: resolveBoardNet(board, pin.plusPin).id, dropV: passed.reduce((v, s) => v + (s.kind === 'diode' ? s.dropV : 0), 0) };
  }
  return null;
}

/**
 * All nets on which the voltage of a source can be measured. None when the source feeds the rail without a regulator
 * and the rail is the reference of the converter: then the reading would be the same whatever the battery does.
 */
export function listMonitorTaps(board: BoardProfile, circuit: CircuitDocument, source: CircuitPartInstance): MonitorTap[] {
  const { input, stages, plusWay } = traceSupplyLead(board, circuit, source);
  const plus = source.pinNets['+'];
  if (!input || !plus) return [];
  if (board.mcu.adcMaxV === undefined && ![...stages, ...input.stages].some((s) => s.kind === 'linear-regulator')) return [];

  const lastGuard = plusWay.reduce((last, { stage }, i) => (canSwitchOff([stage]) || stage.kind === 'fuse' ? i : last), -1);
  const taps: MonitorTap[] = [{ netId: plus, dropV: 0, isProtected: lastGuard < 0 }];
  let dropV = 0;
  for (const [i, { stage, net }] of plusWay.entries()) {
    if (stage.kind === 'linear-regulator') return taps;
    if (stage.kind === 'diode') dropV += stage.dropV;
    taps.push({ netId: net, dropV, isProtected: i >= lastGuard });
  }
  const behind = findPinBehindJack(board, input);
  return behind ? [...taps, { netId: behind.netId, dropV: dropV + behind.dropV, isProtected: true }] : taps;
}

function resistorsBetween(circuit: CircuitDocument, a: string, b: string): { readonly ohm: number; readonly partIds: string[] } | null {
  const found = circuit.parts.filter((p) => {
    const { '1': n1, '2': n2 } = p.pinNets;
    return p.partDefId === 'resistor' && ((n1 === a && n2 === b) || (n1 === b && n2 === a));
  });
  if (found.length === 0) return null;
  const siemens = found.reduce((sum, p) => sum + 1 / Math.max(1, Number(p.params.resistanceOhm) || 1), 0);
  return { ohm: 1 / siemens, partIds: found.map((p) => p.id) };
}

/** The divider between a source and an analog pin, however it got there: inserted by the app or wired by hand. */
export function findMonitorDivider(board: BoardProfile, circuit: CircuitDocument, source: CircuitPartInstance): MonitorDivider | null {
  if (!circuit.parts.some((p) => p.partDefId === 'resistor')) return null;
  const taps = listMonitorTaps(board, circuit, source);
  for (const pinId of taps.length ? listAdcPins(board) : []) {
    const pinNet = resolveBoardNet(board, pinId).id;
    const lower = resistorsBetween(circuit, pinNet, GND);
    if (!lower) continue;
    for (const tap of taps) {
      const upper = resistorsBetween(circuit, tap.netId, pinNet);
      if (!upper) continue;
      const caps = circuit.parts.filter((p) => p.partDefId.startsWith('capacitor') && Object.values(p.pinNets).includes(pinNet));
      return {
        pinId,
        r1Ohm: upper.ohm,
        r2Ohm: lower.ohm,
        ratio: (upper.ohm + lower.ohm) / lower.ohm,
        dropV: tap.dropV,
        r1PartIds: upper.partIds,
        partIds: [...upper.partIds, ...lower.partIds, ...caps.map((p) => p.id)]
      };
    }
  }
  return null;
}
