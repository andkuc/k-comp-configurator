// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #271 A battery with a diode in its lead is charged all the same when another way leads past that diode: `SUP-04` names it, and the button closes it
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, listBoards } from '../boards';
import { insertLeadParts } from '../core/circuit';
import { resolveBoardNet } from '../core/board-nets';
import { computeSupplyStatuses } from '../core/power';
import { setLocale, setLocaleAsync } from '../i18n/index';
import { settingsStore } from '../store';
import type { CircuitDocument, SupplyStatus } from '../types';
import { createDice } from './design-record/dice';
import { contactsOf, netsFrom, type Contact } from './helpers/contacts';
import { battery, circuitOf, motor, relay, resistor, terminal, type Placed } from './helpers/load-circuits';
import { showSupplyCard, summaryOf, textOf, warningsOfSource } from './helpers/supply-card';
import { resetArchEnv } from './helpers/test-env';

const BOARD = BOARDS['kcomp-v2'];

const cells = (plus: string, minus = 'GND'): Placed => battery(plus, minus, { cells: 8 });
const fuse = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }];
const diode = (a: string, k: string): Placed => ['diode', { A: a, K: k }, { diodeType: '1N5819' }];
const slide = (first: string, middle: string, second?: string): Placed => ['switch', { '1': first, '2': middle, ...(second ? { '3': second } : {}) }];
const button = (a: string, b: string): Placed => ['button', { '1': a, '2': b }];
const nmos = (d: string, s: string): Placed => ['nmos', { D: d, G: 'D5', S: s }];
const lm317 = (from: string, to: string): Placed => ['lm317', { IN: from, OUT: to, ADJ: 'ADJ' }];
const lm7809 = (from: string, to: string): Placed => ['lm78xx', { IN: from, OUT: to, GND: 'GND' }, { regModel: 'LM7809' }];

const statusOf = (circuit: CircuitDocument): SupplyStatus => computeSupplyStatuses(BOARD, circuit, 45, [])[0];
/** `EXT_HEADER K1`: the input a battery is charged from, and the parts on the way. `SUP-04` stands in the report then, and only then. */
function chargedAt(circuit: CircuitDocument): string {
  const { report } = statusOf(circuit);
  const charging = report?.charging;
  expect(report?.findings.some(({ id }) => id === 'SUP-04') ?? false).toBe(charging !== undefined);
  return charging ? [charging.input?.id, ...charging.over].join(' ') : 'not charged';
}
/** What a click on *Insert the diode* makes of the circuit. */
const fix = (circuit: CircuitDocument): CircuitDocument => insertLeadParts(circuit, BOARD, circuit.parts[0].id, ['diode']);
const netBehind = (circuit: CircuitDocument, ref: string, pin: string): string | undefined => circuit.parts.find(({ refDes }) => refDes === ref)?.pinNets[pin];

beforeEach(() => {
  resetArchEnv('kcomp-v2');
  setLocale('en');
  settingsStore.applyPreset('professional', false);
});

describe('beside the diode of a battery at VIN', () => {
  it.each<[string, string, Placed[]]>([
    ['a fuse', 'EXT_HEADER F1', [fuse('BAT', 'VIN')]],
    ['two fuses in a row', 'EXT_HEADER F1, F2', [fuse('BAT', 'X'), fuse('X', 'VIN')]],
    ['a relay', 'EXT_HEADER K1', [relay('BAT', 'VIN')]],
    ['a relay at rest', 'EXT_HEADER K1', [relay('BAT', 'X', 'VIN')]],
    ['a button', 'EXT_HEADER SW1', [button('BAT', 'VIN')]],
    ['a MOSFET', 'EXT_HEADER Q1', [nmos('BAT', 'VIN')]],
    ['47 Ω, small enough for the current of the board', 'EXT_HEADER R1', [resistor('BAT', 'VIN', 47)]],
    ['an LM317', 'EXT_HEADER U1', [lm317('BAT', 'VIN')]],
    ['an LM7809', 'EXT_HEADER U1', [lm7809('BAT', 'VIN')]],
    ['a diode the wrong way round', 'EXT_HEADER D2', [diode('VIN', 'BAT')]],
    ['another diode', 'not charged', [diode('BAT', 'VIN')]],
    ['a relay with a diode behind it', 'not charged', [relay('BAT', 'X'), diode('X', 'VIN')]],
    ['a relay that leads to the jack, with the D2 of the board', 'not charged', [relay('BAT', 'DC_IN')]],
    ['1 kΩ, too much for the board', 'not charged', [resistor('BAT', 'VIN', 1000)]],
    ['a fuse that leads to a lamp only', 'not charged', [fuse('BAT', 'L'), terminal({ '1': 'L', '2': 'GND' }, 100)]],
    ['a motor with its flyback diode', 'not charged', motor('BAT', 'M', 300)]
  ])('%s: %s', (_name, expected, placed) => {
    expect(chargedAt(circuitOf(cells('BAT'), diode('BAT', 'VIN'), ...placed))).toBe(expected.replaceAll(',', ''));
    const swapped = circuitOf(cells('BAT'), ...placed, diode('BAT', 'VIN'));
    expect(chargedAt(swapped) === 'not charged').toBe(expected === 'not charged');
  });

  it('with a fuse in front of both and another one behind both, the whole way is named', () => {
    const around = (...placed: Placed[]): string => chargedAt(circuitOf(cells('BAT'), fuse('BAT', 'F'), diode('F', 'X'), ...placed, fuse('X', 'VIN')));
    expect([around(), around(relay('F', 'X'))]).toEqual(['not charged', 'EXT_HEADER F1 K1 F2']);
  });

  it('the surest of several ways is named', () => {
    expect(chargedAt(circuitOf(cells('BAT'), diode('BAT', 'VIN'), relay('BAT', 'VIN'), fuse('BAT', 'X'), fuse('X', 'VIN')))).toBe('EXT_HEADER F1 F2');
  });

  it('a slide switch that leads to the diode in one position and past it in the other one', () => {
    expect(chargedAt(circuitOf(cells('BAT'), slide('D', 'BAT', 'VIN'), diode('D', 'VIN')))).toBe('EXT_HEADER SW1');
    expect(chargedAt(circuitOf(cells('BAT'), slide('D', 'BAT'), diode('D', 'VIN')))).toBe('not charged');
  });
});

describe('elsewhere', () => {
  it.each<[string, string, Placed[]]>([
    ['no diode, and nothing else', 'EXT_HEADER', [cells('VIN')]],
    ['no diode, but fuse and switch', 'EXT_HEADER F1 SW1', [cells('BAT'), fuse('BAT', 'F'), slide('VIN', 'F')]],
    ['at the jack, where the board has its D2', 'not charged', [cells('DC_IN')]],
    ['at the jack, with a fuse from there to VIN, past D2', 'EXT_HEADER F1', [cells('DC_IN'), fuse('DC_IN', 'VIN')]],
    ['at the jack, with a diode from there to VIN', 'not charged', [cells('DC_IN'), diode('DC_IN', 'VIN')]],
    ['a diode in the minus wire', 'not charged', [cells('VIN', 'BACK'), diode('GND', 'BACK')]],
    ['a diode in the minus wire and a relay beside it', 'EXT_HEADER K1', [cells('VIN', 'BACK'), diode('GND', 'BACK'), relay('GND', 'BACK')]],
    ['two relays past the diodes of plus and minus', 'EXT_HEADER K1 K2', [cells('BAT', 'BACK'), diode('BAT', 'VIN'), diode('GND', 'BACK'), relay('BAT', 'VIN'), relay('GND', 'BACK')]],
    ['both at the two contacts of one relay', 'EXT_HEADER K1',
      [cells('BAT', 'BACK'), diode('BAT', 'VIN'), diode('GND', 'BACK'), ['relay', { COM1: 'BAT', NO1: 'VIN', COM2: 'GND', NO2: 'BACK' }, { relayModel: 'finder4052' }]]],
    ['only past the diode in the plus wire, and the one in the minus wire still holds', 'not charged', [cells('BAT', 'BACK'), diode('BAT', 'VIN'), diode('GND', 'BACK'), relay('BAT', 'VIN')]],
    ['one relay: past the diode only while the minus wire is open', 'not charged',
      [cells('BAT', 'BACK'), diode('BAT', 'VIN'), ['relay', { COM1: 'BAT', NO1: 'VIN', COM2: 'GND', NC2: 'BACK' }, { relayModel: 'finder4052' }]]],
    ['an adapter', 'not charged', [['dc-adapter', { '+': 'BAT', '-': 'GND' }, { volts: 9 }], diode('BAT', 'VIN'), fuse('BAT', 'VIN')]]
  ])('%s: %s', (_name, expected, placed) => {
    expect(chargedAt(circuitOf(...placed))).toBe(expected);
  });

  it.each(listBoards().flatMap((board) => (board.powerInputs ?? []).map((input) => [board, input] as const)))('$0.id, a battery at $1.id', (board, input) => {
    const net = resolveBoardNet(board, input.plusPin).id.replace('NET_', '');
    const overOf = (...placed: Placed[]): unknown => {
      const charging = computeSupplyStatuses(board, { ...circuitOf(...placed), boardId: board.id }, 45, [])[0].report!.charging;
      return charging && [charging.input?.id, ...charging.over];
    };
    const isProtected = input.stages?.some(({ kind }) => kind === 'diode') ?? false;
    expect(overOf(cells(net))).toEqual(isProtected ? undefined : [input.id]);
    expect(overOf(cells('BAT'), diode('BAT', net))).toBeUndefined();
    expect(overOf(cells('BAT'), diode('BAT', net), fuse('BAT', net))).toEqual(isProtected ? undefined : [input.id, 'F1']);
  });
});

describe('card and warning', () => {
  it.each<[string, string, string]>([
    ['en', 'No diode between BT1 and Pin VIN on the way over K1: a second supply (USB, adapter) would charge the battery, and that is dangerous. Insert a 1N5819 there.',
      'No diode between BT1 and 3V3 on the way over K1: as soon as the board runs on USB or an adapter, its regulator charges the battery, and that is dangerous.'],
    ['de', 'Keine Diode zwischen BT1 und Pin VIN auf dem Weg über K1: Eine zweite Versorgung (USB, Netzteil) würde die Batterie laden, und das ist gefährlich. Dort eine 1N5819 einfügen.',
      'Keine Diode zwischen BT1 und 3V3 auf dem Weg über K1: Sobald das Board über USB oder ein Netzteil läuft, lädt sein Regler die Batterie, und das ist gefährlich.'],
    ['sq', 'Nuk ka diodë mes BT1 dhe Pini VIN në rrugën përmes K1: një ushqim i dytë (USB, adapter) do ta karikonte baterinë, dhe kjo është e rrezikshme. Shto atje një 1N5819.',
      'Nuk ka diodë mes BT1 dhe 3V3 në rrugën përmes K1: sapo bordi të punojë me USB ose adapter, rregullatori i tij e karikon baterinë, dhe kjo është e rrezikshme.']
  ])('name the way without a diode, in %s', async (locale, atInput, atRail) => {
    await setLocaleAsync(locale);
    for (const [net, text, plus] of [['VIN', atInput, cells('BAT')], ['3V3', atRail, battery('BAT', 'GND', { cells: 2 })]] as const) {
      const card = showSupplyCard(circuitOf(plus, diode('BAT', net), relay('BAT', net)));
      expect([summaryOf(card).startsWith(text), card.className]).toEqual([true, 'supply-card is-bad']);
      expect(warningsOfSource().some((w) => w.critical && w.text.startsWith(text))).toBe(true);
    }
  });

  it('at the jack, with a way from there to VIN: the diode is missing at VIN, the voltage at the jack', () => {
    const textsWith = (n: number): string => textOf(showSupplyCard(circuitOf(battery('DC_IN', 'GND', { cells: n }), fuse('DC_IN', 'VIN'))));
    expect(textsWith(8)).toContain('No diode between BT1 and Pin VIN on the way over F1: ');
    expect(textsWith(4)).toMatch(/^BT1 [^.]*DC jack/);
  });

  it('the card offers the diode, and is content with one in each of the two ways', () => {
    const before = circuitOf(cells('BAT'), diode('BAT', 'VIN'), relay('BAT', 'VIN'));
    const offers = (circuit: CircuitDocument): boolean => showSupplyCard(circuit).querySelector('[data-supply-insert="diode"]') !== null;
    expect([offers(before), offers(fix(before))]).toEqual([true, false]);
  });
});

describe('the button puts the diode', () => {
  it('behind the relay, where the one that is there does not need it', () => {
    const fixed = fix(circuitOf(cells('BAT'), fuse('BAT', 'F'), diode('F', 'X'), relay('F', 'X'), fuse('X', 'VIN')));
    expect(chargedAt(fixed)).toBe('not charged');
    expect([netBehind(fixed, 'D2', 'A'), netBehind(fixed, 'D2', 'K')]).toEqual([netBehind(fixed, 'K1', 'NO'), 'NET_X']);
    expect([netBehind(fixed, 'D1', 'A'), netBehind(fixed, 'D1', 'K'), netBehind(fixed, 'F2', '1')]).toEqual(['NET_F', 'NET_X', 'NET_X']);
  });

  it('behind the last of several parts that lead past it', () => {
    const fixed = fix(circuitOf(cells('BAT'), diode('BAT', 'VIN'), fuse('BAT', 'F'), relay('F', 'VIN')));
    expect([chargedAt(fixed), netBehind(fixed, 'D2', 'A'), netBehind(fixed, 'D2', 'K')]).toEqual(['not charged', netBehind(fixed, 'K1', 'NO'), 'NET_VIN']);
  });

  it('between the jack and VIN, and on the Shield: the way past D2 has no cable', () => {
    const fixed = fix(circuitOf(cells('DC_IN'), relay('DC_IN', 'VIN')));
    expect([chargedAt(fixed), netBehind(fixed, 'D1', 'K'), netBehind(fixed, 'K1', 'COM')]).toEqual(['not charged', 'NET_VIN', 'NET_DC_IN']);
    expect(fixed.parts.at(-1)!.params.place).not.toBe('cable');
  });

  it('into the plus wire when the way past the diode is in the minus wire', () => {
    const fixed = fix(circuitOf(cells('BAT', 'BACK'), fuse('BAT', 'VIN'), diode('GND', 'BACK'), relay('GND', 'BACK')));
    expect([chargedAt(fixed), netBehind(fixed, 'D2', 'A'), netBehind(fixed, 'D2', 'K')]).toEqual(['not charged', netBehind(fixed, 'F1', '2'), 'NET_VIN']);
  });

  it('as before when there is none yet: behind the fuse, in front of a regulator', () => {
    const fixed = fix(circuitOf(cells('BAT'), fuse('BAT', 'F'), lm7809('F', 'VIN')));
    expect([chargedAt(fixed), netBehind(fixed, 'D1', 'A'), netBehind(fixed, 'D1', 'K')]).toEqual(['not charged', netBehind(fixed, 'F1', '2'), 'NET_F']);
  });

  it('a fuse still comes right behind the battery, in front of both ways', () => {
    const doc = circuitOf(cells('BAT'), diode('BAT', 'VIN'), relay('BAT', 'VIN'));
    const fused = insertLeadParts(doc, BOARD, doc.parts[0].id, ['fuse']);
    expect([netBehind(fused, 'F1', '2'), netBehind(fused, 'D1', 'A'), netBehind(fused, 'K1', 'COM')]).toEqual(['NET_BAT', 'NET_BAT', 'NET_BAT']);
  });

  it('a fuse for a motor that a transistor switches, too, when nothing leads to the board', () => {
    const doc = circuitOf(cells('BAT'), ['pnp', { E: 'BAT', B: 'B', C: 'M' }], terminal({ '1': 'M', '2': 'GND' }, 300));
    const fused = insertLeadParts(doc, BOARD, doc.parts[0].id, ['fuse']);
    expect([netBehind(fused, 'F1', '2'), netBehind(fused, 'Q1', 'E'), netBehind(fused, 'Q1', 'C')]).toEqual(['NET_BAT', 'NET_BAT', 'NET_M']);
  });
});

it('random circuits: a battery is charged exactly when some position of the switches lets a current from VIN into its plus, and the button ends that', () => {
  const NETS = ['BAT', 'BAT', 'BACK', 'GND', 'VIN', 'VIN', 'DC_IN', 'X'];
  const dice = createDice(271);
  const counts: Record<string, number> = { charged: 0, 'charged past a diode': 0, protected: 0, 'not at all': 0 };
  for (let i = 0; i < 2000; i++) {
    const net = (): string => dice.pick(NETS)!;
    const makers = [() => fuse(net(), net()), () => diode(net(), net()), () => diode(net(), net()), () => diode('BAT', 'VIN'), () => slide(net(), net(), net()), () => relay(net(), net(), net()), () => button(net(), net()), () => nmos(net(), net())];
    const circuit = circuitOf(cells('BAT', dice.pick(['GND', 'BACK'])!), ...Array.from({ length: 1 + dice.below(4) }, () => dice.pick(makers)!()));
    const { state, report } = statusOf(circuit);
    if (state === 'reversed') continue;
    const [source, ...parts] = circuit.parts;
    const moving = parts.filter((p) => p.partDefId !== 'fuse' && p.partDefId !== 'diode');
    const found = new Set<string>();
    for (let choice = 0; choice < 2 ** moving.length; choice++) {
      const closed = (isBack: boolean): Contact[] => parts.flatMap((p) => contactsOf(p, ((choice >> Math.max(0, moving.indexOf(p))) & 1) as 0 | 1)
        .map(([a, b]): Contact => (isBack && p.partDefId === 'diode' ? [b, a] : [a, b])));
      const joins = (contacts: ReadonlyArray<Contact>, ...ends: string[]): boolean =>
        ends.some((end) => netsFrom('NET_BAT', contacts).has(end)) && netsFrom('NET_GND', contacts, source.pinNets['-']).has(source.pinNets['-']);
      if (joins(closed(false), 'NET_VIN', 'NET_DC_IN')) found.add('fed');
      // The current that charges it takes a diode the other way round, and the D2 of the board keeps it away from the jack
      if (joins(closed(true), 'NET_VIN')) found.add('charged');
    }
    const expected = found.has('fed') && found.has('charged');
    expect(report?.charging !== undefined, JSON.stringify(circuit.parts)).toBe(expected);
    counts[!found.has('fed') ? 'not at all' : !expected ? 'protected' : parts.some((p) => p.partDefId === 'diode' && p.pinNets.A === 'NET_BAT' && p.pinNets.K === 'NET_VIN') ? 'charged past a diode' : 'charged']++;
    if (!expected) continue;
    // One click for each way without a diode
    let fixed = circuit;
    for (let click = 0; click < 6 && statusOf(fixed).report?.charging; click++) fixed = fix(fixed);
    expect([statusOf(fixed).state, statusOf(fixed).report?.charging], JSON.stringify(circuit.parts)).toEqual([state, undefined]);
  }
  for (const count of Object.values(counts)) expect(count, JSON.stringify(counts)).toBeGreaterThan(30);
});
