// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Single Source of Truth: which electrical net a board pin belongs to (always loaded, DOM-free)
import type { BoardPowerInput, BoardProfile, ElectricalNetKind, PowerStage } from '../types';

export interface BoardNet {
  readonly id: string;
  readonly label: string;
  readonly kind: ElectricalNetKind;
  /** Known only for fixed rails; `VIN` and the DC jack carry whatever the source delivers. */
  readonly nominalVoltageV?: number;
}

/**
 * Nets that several pins share, by the capability in `board.json`; the first match counts.
 * `DC_IN` / `DC_IN_GND` are the two contacts of a DC jack. They are capabilities of their own, so that no module is
 * ever offered a pin of the jack: only a supply is plugged in there.
 */
const SHARED_NETS = [
  { cap: '5V', net: { id: 'NET_5V', label: '+5V', kind: 'power', nominalVoltageV: 5 } },
  { cap: '3V3', net: { id: 'NET_3V3', label: '+3.3V', kind: 'power', nominalVoltageV: 3.3 } },
  { cap: 'VIN', net: { id: 'NET_VIN', label: 'VIN', kind: 'power' } },
  { cap: 'DC_IN', net: { id: 'NET_DC_IN', label: 'DC IN', kind: 'power' } },
  { cap: 'GND', net: { id: 'NET_GND', label: 'GND', kind: 'gnd', nominalVoltageV: 0 } },
  { cap: 'DC_IN_GND', net: { id: 'NET_GND', label: 'GND', kind: 'gnd', nominalVoltageV: 0 } },
  { cap: 'I2C_SDA', net: { id: 'NET_I2C_SDA', label: 'I2C_SDA', kind: 'i2c' } },
  { cap: 'I2C_SCL', net: { id: 'NET_I2C_SCL', label: 'I2C_SCL', kind: 'i2c' } },
  { cap: 'RESET', net: { id: 'NET_RESET', label: 'RESET', kind: 'reset' } }
] as const satisfies ReadonlyArray<{ readonly cap: string; readonly net: BoardNet }>;

export type SharedNetId = (typeof SHARED_NETS)[number]['net']['id'];

function findSharedNet(board: BoardProfile, pinId: string): BoardNet | undefined {
  const caps = board.pins[pinId]?.caps ?? [];
  return SHARED_NETS.find((s) => caps.includes(s.cap))?.net;
}

/** Net of a pin that shares its net with no other pin. */
function ownNetId(pinId: string): string {
  return `NET_${pinId}`;
}

/** The net of a board pin. Every pin → net translation goes through here. */
export function resolveBoardNet(board: BoardProfile, pinId: string): BoardNet {
  return findSharedNet(board, pinId) ?? { id: ownNetId(pinId), label: board.pins[pinId]?.label || pinId, kind: 'signal' };
}

export function isSharedNetId(netId: string): netId is SharedNetId {
  return SHARED_NETS.some((s) => s.net.id === netId);
}

/** True for the positive side of a supply: 5 V, 3.3 V, `VIN` and the DC jack. */
export function isSupplyNetId(netId: string): boolean {
  return SHARED_NETS.some((s) => s.net.id === netId && s.net.kind === 'power');
}

/** The nets of a board whose voltage is known: GND and the rails it makes itself. */
export function listRailVoltages(board: BoardProfile): Map<string, number> {
  const nets = Object.keys(board.pins).map((pinId) => resolveBoardNet(board, pinId));
  return new Map(nets.flatMap(({ id, nominalVoltageV }) => (nominalVoltageV === undefined ? [] : [[id, nominalVoltageV] as const])));
}

/** The rails a board makes itself, 5 V and 3.3 V. `VIN` and the DC jack only pass on what a source delivers. */
export const FIXED_RAIL_IDS: ReadonlyArray<string> = SHARED_NETS.filter(({ net }) => net.kind === 'power' && 'nominalVoltageV' in net).map(({ net }) => net.id);

/** The shared nets a circuit part can be wired to, each with the first pin that carries it, in the order of the board. */
export function listWirableSharedNets(board: BoardProfile): Array<{ readonly pinId: string; readonly net: BoardNet }> {
  const out: Array<{ pinId: string; net: BoardNet }> = [];
  for (const pinId of Object.keys(board.pins)) {
    const net = findSharedNet(board, pinId);
    if (net && net.kind !== 'reset' && !out.some((x) => x.net.id === net.id)) out.push({ pinId, net });
  }
  return out;
}

/** The signal pins a circuit part can be wired to: all but those the board keeps for itself. */
export function listWirableSignalPins(board: BoardProfile): Array<{ readonly pinId: string; readonly net: BoardNet }> {
  return Object.entries(board.pins)
    .filter(([, pin]) => pin.signalPin && !pin.blocked)
    .map(([pinId]) => ({ pinId, net: resolveBoardNet(board, pinId) }));
}

/** The supply input a pin leads to, by its net: both `VIN` pins of a board belong to the same input. */
export const findPowerInput = (board: BoardProfile, pinId: string): BoardPowerInput | undefined => findInputAt(board, resolveBoardNet(board, pinId).id);

/** The supply input on a net. */
export const findInputAt = (board: BoardProfile, netId: string): BoardPowerInput | undefined =>
  board.powerInputs?.find((i) => resolveBoardNet(board, i.plusPin).id === netId);

/** The net of an input that gets its voltage from another one, over the parts `passed` of the board. */
export interface InputBehind {
  readonly netId: string;
  readonly passed: ReadonlyArray<PowerStage>;
}

/** The inputs behind the first parts of another one: `VIN` of the K-Comp V2 gets the voltage of the jack through D2, and 5 V through D2 and IC4. */
export function listInputsBehind(board: BoardProfile, from: BoardPowerInput | undefined): InputBehind[] {
  const all = from?.stages ?? [];
  return (board.powerInputs ?? []).flatMap(({ plusPin, stages }): InputBehind[] => {
    const passed = all.slice(0, Math.max(0, all.length - stages.length));
    const hasSameRest = stages.every(({ ref }, i) => ref === all[passed.length + i]?.ref);
    return passed.length > 0 && hasSameRest ? [{ netId: resolveBoardNet(board, plusPin).id, passed }] : [];
  });
}

/**
 * Board pin at which the wire of a circuit part ends. A net can have several pins the user has wired to (`boardPinIds`).
 * The minus of a part whose plus is on a pure supply input (jack, `VIN`) stays at that input; a 5 V pin also feeds
 * modules, so nothing changes there. All other wires end at a header pin.
 */
export function pickWireBoardPin(
  board: BoardProfile,
  netId: string,
  boardPinIds: ReadonlyArray<string>,
  partNetIds: ReadonlyArray<string>
): string | null {
  const wired = boardPinIds.filter((id) => board.pins[id]);
  const input = board.powerInputs?.find((i) => {
    const plus = resolveBoardNet(board, i.plusPin);
    return plus.nominalVoltageV === undefined && wired.includes(i.minusPin) && partNetIds.includes(plus.id);
  });
  if (input) return input.minusPin;
  if (wired.length > 0) return wired.find((id) => !board.pins[id].caps.includes('DC_IN_GND')) ?? wired[0];
  const i2c = [board.defaultI2cPins?.sda, board.defaultI2cPins?.scl];
  const onNet = (id: string | undefined): id is string => Boolean(id && board.pins[id] && resolveBoardNet(board, id).id === netId);
  return i2c.find(onNet) ?? Object.keys(board.pins).find(onNet) ?? null;
}

/** The voltage at an input has to stay below this value, `null` when the board says nothing. Modules at the same pin get it as well. */
export const maxInputVoltage = (input: BoardPowerInput, hasModules: boolean): number | null => (hasModules ? input.moduleMaxV : undefined) ?? input.maxV ?? null;

/** Lowest input voltage at which the rail behind the input still has its full voltage. */
export function minInputVoltage(input: BoardPowerInput): number {
  if (input.minV !== undefined) return input.minV;
  const rail: BoardNet | undefined = SHARED_NETS.find((s) => s.cap === input.feeds)?.net;
  const needed = input.stages.reduceRight((v, stage) => {
    if (stage.kind === 'diode') return v + stage.dropV;
    if (stage.kind === 'linear-regulator') return stage.outV + stage.dropoutV;
    return v;
  }, rail?.nominalVoltageV ?? 0);
  return Math.round(needed * 100) / 100;
}
