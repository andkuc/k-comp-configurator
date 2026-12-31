// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #256 Random circuits: the most a signal pin and the board carry, against a calculation of every position of pins and switches on its own
import { expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { listBoardLoads, listPinLoads, loadMaOf } from '../core/power';
import { createDice } from './design-record/dice';
import { circuitOf, terminal, type Placed } from './helpers/load-circuits';

const BOARD = BOARDS['kcomp-v2'];
const ENDS = ['5V', 'GND', 'D5', 'D6'];
const PINS = ['D5', 'D6'];
/** What is joined at rest, and what in the other position. */
const CONTACTS: Readonly<Record<string, readonly [string[], string[]]>> = {
  button: [[], ['1 2']], switch: [['2 1'], ['2 3']], relay: [['COM NC'], ['COM NO']], fuse: [['1 2'], ['1 2']]
};
const choicesOf = (count: number): boolean[][] => Array.from({ length: 2 ** count }, (_, choice) => Array.from({ length: count }, (_x, i) => Boolean(choice & (1 << i))));

/** Which of `ENDS` each net leads to while the switches stand like this, `null` when two of them are joined. */
function endsAt(placed: ReadonlyArray<Placed>, position: ReadonlyArray<boolean>): Map<string, string> | null {
  const switches = placed.filter(([id]) => CONTACTS[id]);
  const joined = switches.flatMap(([id, pins], i) => CONTACTS[id][position[i] ? 1 : 0].map((contact) => contact.split(' ').map((pin) => pins[pin])));
  const ends = new Map(ENDS.map((end) => [end, end]));
  for (let size = 0; size !== ends.size;) {
    size = ends.size;
    for (const [a, b] of joined) {
      const end = ends.get(a) ?? ends.get(b);
      if (end) [a, b].forEach((net) => ends.has(net) || ends.set(net, end));
    }
  }
  return joined.every(([a, b]) => ends.get(a) === ends.get(b)) ? ends : null;
}

/** The most that flows through each pin, and the most the board delivers. `null` when a position joins two of `ENDS`. */
function calculate(placed: ReadonlyArray<Placed>): Record<string, number> | null {
  const loads = placed.filter(([id]) => id === 'terminal');
  const settings = choicesOf(placed.filter(([id]) => CONTACTS[id]).length).map((position) => endsAt(placed, position));
  if (settings.includes(null)) return null;
  const polesOf = (ends: Map<string, string>): string[][] => loads.map(([, pins]) => [ends.get(pins['1']) ?? '', ends.get(pins['2']) ?? '']);
  const poles = settings.map((ends) => polesOf(ends!));
  // At such a load a pin only controls or measures
  const runsAlone = loads.map((_, i) => poles.some((ofAll) => ofAll[i].includes('5V') && ofAll[i].includes('GND')));
  const most: Record<string, number> = { D5: 0, D6: 0, board: 0 };
  for (const ofAll of poles) {
    for (const levels of choicesOf(PINS.length)) {
      const isPlus = (end: string): boolean => end === '5V' || levels[PINS.indexOf(end)] === true;
      const isHome = (end: string): boolean => end === 'GND' || levels[PINS.indexOf(end)] === false;
      const running = loads.map(([, , params], i) => ({ i, ma: Number(params!.loadMa) })).filter(({ i }) => ofAll[i].some(isPlus) && ofAll[i].some(isHome));
      const sum = (some: typeof running): number => some.reduce((total, { ma }) => total + ma, 0);
      for (const pin of PINS) most[pin] = Math.max(most[pin], sum(running.filter(({ i }) => !runsAlone[i] && ofAll[i].includes(pin))));
      most.board = Math.max(most.board, sum(running));
    }
  }
  return most;
}

it('a pin and the board carry what runs at the same time, not less and not more', () => {
  const dice = createDice(256);
  const net = (): string => dice.pick(['D5', 'D5', 'D6', '5V', 'GND', 'X', 'Y', 'Z'])!;
  const SWITCHES: ReadonlyArray<() => Placed> = [
    () => ['button', { '1': net(), '2': net() }], () => ['switch', { '1': net(), '2': net(), '3': net() }],
    () => ['relay', { COM: net(), NO: net(), NC: net() }], () => ['fuse', { '1': net(), '2': net() }]
  ];
  let compared = 0;
  let below = 0;
  for (let i = 0; i < 1500; i++) {
    const loads = Array.from({ length: 2 + dice.below(4) }, () => terminal({ '1': net(), '2': net() }, dice.pick([10, 15, 20, 30])));
    const placed = [...loads, ...Array.from({ length: dice.below(4) }, () => dice.pick(SWITCHES)!())];
    const most = calculate(placed);
    if (!most) continue;
    compared++;
    const circuit = circuitOf(...placed);
    const atPins = new Map(listPinLoads(BOARD, circuit).map(({ net: { label }, currentMa }) => [label, currentMa]));
    const board = listBoardLoads(BOARD, circuit, []).reduce((sum, part) => sum + loadMaOf(part), 0);
    expect({ D5: atPins.get('D5') ?? 0, D6: atPins.get('D6') ?? 0, board }, JSON.stringify(placed)).toEqual(most);
    if (most.board < loads.reduce((sum, [, , params]) => sum + Number(params!.loadMa), 0)) below++;
  }
  expect(compared).toBeGreaterThan(500);
  expect(below).toBeGreaterThan(200);
});
