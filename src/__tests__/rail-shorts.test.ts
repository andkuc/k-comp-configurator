// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #264 A rail of the board that is joined with GND or with a lower rail, also while the board runs on USB: which parts do it, and what the warnings say
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, listBoards } from '../boards';
import { listWirableSharedNets } from '../core/board-nets';
import { addDiscretePart, assignPartPinNet, connectToJack, connectToShield, createEmptyCircuit, insertLeadParts, listShieldConnectors, QUICK_SOURCES, resolvePartChoice } from '../core/circuit';
import { deriveWorkspace } from '../core/derive-workspace';
import { listRailShorts } from '../core/power';
import { setLocale, setLocaleAsync } from '../i18n/index';
import type { BoardProfile, CircuitDocument, WarningItem } from '../types';
import { createDice, type Dice } from './design-record/dice';
import { contactsOf, fixedContacts, netsFrom, slideSettings, type Contact } from './helpers/contacts';
import { designWith } from './helpers/design';
import { battery, circuitOf, motor, relay, resistor, terminal, type Placed } from './helpers/load-circuits';

const KCOMP = BOARDS['kcomp-v2'];

const fuse = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }];
const diode = (a: string, k: string): Placed => ['diode', { A: a, K: k }];
const button = (a: string, b: string): Placed => ['button', { '1': a, '2': b }];
const nmos = (d: string, s: string): Placed => ['nmos', { G: 'D5', D: d, S: s }];
const pnp = (e: string, c: string): Placed => ['pnp', { B: 'D6', E: e, C: c }];
const npn = (c: string, e: string): Placed => ['npn', { B: 'D6', C: c, E: e }];
/** Its middle contact is joined with `first` or with `second`. */
const slide = (first: string, middle: string, second?: string): Placed => ['switch', { '1': first, '2': middle, ...(second ? { '3': second } : {}) }];
const regulator = (from: string, to: string): Placed => ['lm78xx', { IN: from, OUT: to, GND: 'GND' }, { regModel: 'LM7805' }];
const adjustable = (from: string, to: string): Placed => ['lm317', { IN: from, OUT: to, ADJ: 'ADJ' }];

/** `NET_5V > NET_GND F1`, with a `?` when it takes something that closes. */
const shortsIn = (circuit: CircuitDocument, board: BoardProfile = KCOMP): string[] =>
  listRailShorts(board, circuit).map(({ from, to, refs, isClosed }) => `${from.id} > ${to.id} ${refs.join(' ')}${isClosed ? '' : '?'}`.replaceAll('NET_', ''));
const shortsOf = (...placed: ReadonlyArray<Placed>): string[] => shortsIn(circuitOf(...placed));

const shortWarnings = (circuit: CircuitDocument): WarningItem[] =>
  deriveWorkspace(designWith(circuit.boardId, { circuit })).warnings.filter(({ text }) => /Short circuit|reaches|Kurzschluss|gelangt|Lidhje e shkurtër|arrin te/.test(text));
const textsOf = (...placed: ReadonlyArray<Placed>): string[] => shortWarnings(circuitOf(...placed)).map(({ text }) => text);

beforeEach(() => setLocale('en'));

describe('a rail is shorted', () => {
  it.each<[string, string[], Placed[]]>([
    ['a fuse from 5 V to GND', ['5V > GND F1'], [fuse('5V', 'GND')]],
    ['a fuse from 3.3 V to GND', ['3V3 > GND F1'], [fuse('GND', '3V3')]],
    ['a diode', ['5V > GND D1'], [diode('5V', 'GND')]],
    ['a flyback diode the wrong way round', ['5V > GND D1 Q1?'], [terminal({ '1': '5V', '2': 'M' }, 300), diode('5V', 'M'), nmos('M', 'GND')]],
    ['a button', ['5V > GND SW1?'], [button('5V', 'GND')]],
    ['a button behind a fuse', ['3V3 > GND F1 SW1?'], [fuse('3V3', 'X'), button('X', 'GND')]],
    ['a transistor without its motor', ['5V > GND Q1?'], [nmos('5V', 'GND')]],
    ['a relay at rest', ['5V > GND K1?'], [relay('5V', 'X', 'GND')]],
    ['a slide switch', ['5V > GND SW1?'], [slide('5V', 'GND')]],
    ['two slide switches at one wire', ['5V > GND SW1 SW2?'], [slide('5V', 'X', 'GND'), slide('X', 'GND')]],
    ['a regulator with its output at GND', ['5V > GND U1'], [adjustable('5V', 'GND')]],
    ['a fuse at VIN', ['VIN > GND F1'], [fuse('VIN', 'GND')]],
    ['a fuse at the jack', ['DC_IN > GND F1'], [fuse('DC_IN', 'GND')]],
    ['two rails, each through a part of its own', ['5V > GND F1', '3V3 > GND F2'], [fuse('5V', 'GND'), fuse('3V3', 'GND')]],
    ['the same with a longer way for one of them', ['5V > GND F1 F2', '3V3 > GND F3'], [fuse('5V', 'X'), fuse('X', 'GND'), fuse('3V3', 'GND')]],
    ['a switch that joins GND with one of two rails', ['5V > GND SW1?', '3V3 > GND SW1?'], [slide('5V', 'GND', '3V3')]]
  ])('%s', (_name, expected, placed) => {
    expect(shortsOf(...placed)).toEqual(expected);
  });

  it('by the way that is closed all the time, when there are several', () => {
    expect(shortsOf(button('5V', 'GND'), fuse('5V', 'X'), fuse('X', 'GND'))).toEqual(['5V > GND F1 F2']);
  });
});

describe('5 V reaches 3.3 V', () => {
  it.each<[string, string[], Placed[]]>([
    ['through a fuse', ['5V > 3V3 F1'], [fuse('3V3', '5V')]],
    ['through a diode, which still leaves too much', ['5V > 3V3 D1'], [diode('5V', '3V3')]],
    ['through a button', ['5V > 3V3 SW1?'], [button('5V', '3V3')]],
    ['through a transistor', ['5V > 3V3 Q1?'], [pnp('5V', '3V3')]],
    ['through a relay', ['5V > 3V3 K1?'], [relay('5V', '3V3')]]
  ])('%s', (_name, expected, placed) => {
    expect(shortsOf(...placed)).toEqual(expected);
  });

  it('but not through a regulator, and not against a diode', () => {
    expect(shortsOf(adjustable('5V', '3V3'))).toEqual([]);
    expect(shortsOf(regulator('5V', '3V3'))).toEqual([]);
    expect(shortsOf(adjustable('5V', 'X'), fuse('X', '3V3'))).toEqual([]);
    expect(shortsOf(diode('3V3', '5V'))).toEqual([]);
  });
});

describe('the same mistake stands there once', () => {
  it.each<[string, string[], Placed[]]>([
    ['5 V at 3.3 V, and that at GND', ['5V > 3V3 F1', '3V3 > GND F2'], [fuse('5V', '3V3'), fuse('3V3', 'GND')]],
    ['VIN feeds 5 V, and that is at GND', ['5V > GND F1'], [regulator('VIN', '5V'), fuse('5V', 'GND')]],
    ['the jack at VIN, and 5 V at GND', ['5V > GND F2'], [fuse('DC_IN', 'VIN'), regulator('VIN', '5V'), fuse('5V', 'GND')]]
  ])('%s', (_name, expected, placed) => {
    expect(shortsOf(...placed)).toEqual(expected);
  });

  it('a battery whose current takes this way says it, and nobody else', () => {
    const pack = battery('DC_IN', 'GND', { cells: 6 });
    expect(textsOf(pack, fuse('5V', 'GND'))).toEqual([expect.stringMatching(/^Short circuit through F1: nothing between plus and minus of BT1/)]);
    expect(textsOf(pack, button('5V', 'GND'))).toEqual([expect.stringMatching(/^Short circuit as soon as the way through SW1 is closed: then nothing between plus and minus of BT1/)]);
    expect(textsOf(battery('BAT', 'GND', { cells: 6 }), fuse('BAT', 'VIN'), fuse('VIN', 'GND'))).toEqual([expect.stringMatching(/^Short circuit through F1, F2: nothing between plus and minus of BT1/)]);
  });

  it('but both say it when the battery has a switch and USB has none, or when another part does it', () => {
    const behindSwitch = textsOf(battery('BAT', 'GND', { cells: 6 }), slide('VIN', 'BAT'), fuse('5V', 'GND'));
    expect(behindSwitch).toEqual([expect.stringMatching(/^Short circuit through F1: nothing between 5V and GND/), expect.stringMatching(/through SW1, F1 is closed: then nothing between plus and minus of BT1/)]);
    const twoParts = textsOf(battery('BAT', 'GND', { cells: 6 }), fuse('BAT', 'GND'), fuse('5V', 'GND'));
    expect(twoParts).toEqual([expect.stringMatching(/^Short circuit through F2: nothing between 5V and GND/), expect.stringMatching(/^Short circuit through F1: nothing between plus and minus of BT1/)]);
  });
});

describe('this is no short circuit', () => {
  it.each<[string, Placed[]]>([
    ['a motor at 5 V with its MOSFET and its flyback diode', motor('5V', 'M', 300)],
    ['a motor bridge of transistors', [pnp('5V', 'M1'), npn('M1', 'GND'), pnp('5V', 'M2'), npn('M2', 'GND'), terminal({ '1': 'M1', '2': 'M2' }, 300)]],
    ['a motor bridge of two relays', [relay('M1', '5V', 'GND'), relay('M2', '5V', 'GND'), terminal({ '1': 'M1', '2': 'M2' }, 300)]],
    ['a switch that gives a signal pin HIGH or LOW', [slide('5V', 'D5', 'GND')]],
    ['a switch that gives a load 5 V or 3.3 V', [slide('5V', 'X', '3V3'), terminal({ '1': 'X', '2': 'GND' }, 100)]],
    ['a boost converter', [['inductor', { '1': '5V', '2': 'L' }], nmos('L', 'GND'), diode('L', 'OUT'), terminal({ '1': 'OUT', '2': 'GND' }, 100)]],
    ['an LED, a resistor and a relay coil', [['led', { A: '5V', K: 'GND' }], resistor('3V3', 'GND', 10), resistor('5V', '3V3', 100), ['relay', { COIL1: '5V', COIL2: 'GND' }]]],
    ['a level shifter', [['nmos', { G: '3V3', S: 'D5', D: 'D6' }], resistor('3V3', 'D5', 10_000), resistor('5V', 'D6', 10_000)]],
    ['a button with a pull-up', [resistor('5V', 'D5', 10_000), button('D5', 'GND')]],
    ['a diode against swapped wires', [diode('GND', '5V'), diode('GND', 'VIN')]],
    ['a source at the rail', [battery('5V', 'GND', { cells: 4, chemistry: 'nimh' })]],
    ['a part with both wires at the same rail', [fuse('5V', '5V'), fuse('GND', 'GND')]],
    ['VIN at 5 V: nobody knows what an adapter there would have', [fuse('VIN', '5V')]]
  ])('%s', (_name, placed) => {
    expect(shortsOf(...placed)).toEqual([]);
  });

  it('without a circuit, or with the circuit of another board', () => {
    expect([listRailShorts(KCOMP, null), listRailShorts(BOARDS['esp32-s3-devkit'], circuitOf(fuse('5V', 'GND')))]).toEqual([[], []]);
  });

  it('nothing the app wires itself: every source at the jack and at every connector, with all that belongs into its lead', () => {
    for (const board of Object.values(BOARDS)) {
      for (const choice of ['battery:4xAA', ...QUICK_SOURCES]) {
        const { partDefId, params } = resolvePartChoice(choice);
        const { doc, part } = addDiscretePart(createEmptyCircuit(board.id), partDefId, { params });
        const wired = [connectToJack(doc, board, part.id), ...listShieldConnectors(doc, board, part.id).map((c) => connectToShield(doc, board, part.id, c, 100))];
        for (const circuit of wired.flatMap((c) => [c, insertLeadParts(c, board, part.id, ['switch', 'fuse', 'diode'], 100)])) {
          expect(shortsIn(circuit, board), `${board.id} ${choice}`).toEqual([]);
        }
      }
    }
  });
});

describe('every board', () => {
  it.each(listBoards().map((board) => [board.id, board] as const))('%s: a fuse from each of its supply pins to GND, and the warning leads there', (_id, board) => {
    const shared = listWirableSharedNets(board);
    const ground = shared.find(({ net }) => net.kind === 'gnd')!;
    const supplies = shared.filter(({ net }) => net.kind === 'power');
    expect(supplies.length).toBeGreaterThan(0);
    for (const { pinId, net } of supplies) {
      const { doc, part } = addDiscretePart(createEmptyCircuit(board.id), 'fuse');
      const wires = [['1', pinId], ['2', ground.pinId]] as const;
      const circuit = wires.reduce((d, [partPin, boardPinId]) => assignPartPinNet(d, board, part.id, partPin, { kind: 'board-pin', boardPinId }), doc);
      expect(shortWarnings(circuit)).toEqual([{
        critical: true,
        text: `Short circuit through F1: nothing between ${net.label} and GND draws current. Take this connection out before the board gets power.`,
        target: { pinId, circuitPartId: part.id, panIfOffscreen: true }
      }]);
    }
  });
});

describe('a random circuit', () => {
  const NETS = ['5V', '3V3', 'GND', 'X', 'Y'];
  const PAIRS = [['5V', 'GND'], ['5V', '3V3'], ['3V3', 'GND']] as const;

  /** Tries every position of the slide switches, and one other moving part at a time. */
  function expected({ parts }: CircuitDocument): Map<string, boolean> {
    const fixed = fixedContacts(parts, 'fuse', 'diode');
    const others = parts.filter((p) => ['button', 'nmos', 'relay'].includes(p.partDefId));
    const alone: ReadonlyArray<Contact>[] = [[], ...others.flatMap((p) => [contactsOf(p, 0), contactsOf(p, 1)])];
    const joins = (from: string, to: string, contacts: ReadonlyArray<Contact>): boolean => netsFrom(`NET_${from}`, contacts).has(`NET_${to}`);
    return new Map(PAIRS
      .filter(([from, to]) => slideSettings(parts).some((slid) => alone.some((moved) => joins(from, to, [...fixed, ...slid, ...moved]))))
      .map(([from, to]) => [`${from} > ${to}`, joins(from, to, fixed)]));
  }

  function randomParts(dice: Dice): Placed[] {
    const net = (): string => dice.pick(NETS)!;
    const makers: ReadonlyArray<(a: string, b: string, c: string) => Placed> = [fuse, diode, button, nmos, slide, slide, relay];
    return Array.from({ length: 1 + dice.below(5) }, () => dice.pick(makers)!(net(), net(), net()));
  }

  it('has exactly the short circuits a second search finds, and whoever takes out the named parts one by one gets rid of all', () => {
    const counts = { closed: 0, sometimes: 0, never: 0 };
    for (let seed = 1; seed <= 1500; seed++) {
      let circuit = circuitOf(...randomParts(createDice(seed)));
      if (listRailShorts(KCOMP, circuit).length === 0) counts.never++;
      for (let shorts = listRailShorts(KCOMP, circuit); ; shorts = listRailShorts(KCOMP, circuit)) {
        const wanted = expected(circuit);
        if (shorts.length === 0) {
          expect([...wanted.keys()], `seed ${seed}`).toEqual([]);
          break;
        }
        for (const { from, to, refs, isClosed } of shorts) {
          const pair = `${from.label} > ${to.label}`;
          expect(wanted.get(pair), `seed ${seed} ${pair}`).toBe(isClosed);
          const named = { ...circuit, parts: circuit.parts.filter((p) => refs.includes(p.refDes)) };
          expect(expected(named).get(pair), `seed ${seed} ${pair}`).toBe(isClosed);
          counts[isClosed ? 'closed' : 'sometimes']++;
        }
        const { id } = shorts[0].via;
        circuit = { ...circuit, parts: circuit.parts.filter((p) => p.id !== id) };
      }
    }
    for (const count of Object.values(counts)) expect(count).toBeGreaterThan(100);
  });
});

describe('the warning', () => {
  it('leads to the first part on the way, seen from the rail', () => {
    const circuit = circuitOf(diode('X', 'GND'), fuse('5V', 'X'));
    expect(shortWarnings(circuit).map(({ target }) => target?.circuitPartId)).toEqual([circuit.parts[1].id]);
  });

  it('says what is wrong and what to do', () => {
    expect(textsOf(fuse('5V', 'X'), diode('X', 'GND'))).toEqual(['Short circuit through F1, D1: nothing between 5V and GND draws current. Take this connection out before the board gets power.']);
    expect(textsOf(button('3V3', 'GND'))).toEqual(['Short circuit as soon as the way through SW1 is closed: then nothing between 3V3 and GND draws current. Change the wiring before the board gets power.']);
    expect(textsOf(fuse('5V', '3V3'))).toEqual(['5V reaches 3V3 through F1: the voltage there is then too high and can damage everything connected to it. Take this connection out before the board gets power.']);
    expect(textsOf(button('5V', '3V3'))).toEqual(['5V reaches 3V3 as soon as the way through SW1 is closed: the voltage there is then too high and can damage everything connected to it. Change the wiring before the board gets power.']);
  });

  it.each([
    ['de', 'Kurzschluss über F1: Zwischen 5V und GND', 'Kurzschluss, sobald der Weg über SW1 geschlossen ist: Zwischen 5V und GND', '5V gelangt über F1 auf 3V3', '5V gelangt auf 3V3, sobald der Weg über SW1'],
    ['sq', 'Lidhje e shkurtër përmes F1: mes 5V dhe GND', 'Lidhje e shkurtër sapo të mbyllet rruga përmes SW1: atëherë mes 5V dhe GND', '5V arrin te 3V3 përmes F1', '5V arrin te 3V3 sapo të mbyllet rruga përmes SW1']
  ] as const)('in %s', async (lang, always, sometimes, joined, joinedSometimes) => {
    await setLocaleAsync(lang);
    const placed = [fuse('5V', 'GND'), button('5V', 'GND'), fuse('5V', '3V3'), button('5V', '3V3')];
    expect(placed.map((p) => textsOf(p))).toEqual([always, sometimes, joined, joinedSometimes].map((text) => [expect.stringContaining(text)]));
  });
});
