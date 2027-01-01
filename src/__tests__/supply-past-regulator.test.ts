// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #267 A battery at 3.3 V of a board that makes 3.3 V itself: it has no input there, and without a diode the board charges the battery (SUP-13)
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, listBoards } from '../boards';
import { findPowerInput, listWirableSharedNets } from '../core/board-nets';
import { addDiscretePart, assignPartPinNet, createEmptyCircuit } from '../core/circuit';
import { computeSupplyStatuses } from '../core/power';
import { setLocale, setLocaleAsync } from '../i18n/index';
import { settingsStore } from '../store';
import type { SupplyStatus } from '../types';
import { createDice } from './design-record/dice';
import { contactsOf, netsFrom, type Contact } from './helpers/contacts';
import { battery, circuitOf, relay, terminal, type Placed } from './helpers/load-circuits';
import { useBoard } from './helpers/project-state';
import { showSupplyCard, summaryOf, textOf, warningsOfSource } from './helpers/supply-card';
import { resetArchEnv } from './helpers/test-env';

const two = (plus: string, minus = 'GND'): Placed => battery(plus, minus, { cells: 2 });
const fuse = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }];
const diode = (a: string, k: string): Placed => ['diode', { A: a, K: k }, { forwardVoltageV: 0.3 }];
const slide = (first: string, middle: string, second?: string): Placed => ['switch', { '1': first, '2': middle, ...(second ? { '3': second } : {}) }];
const button = (a: string, b: string): Placed => ['button', { '1': a, '2': b }];
const nmos = (d: string, s: string): Placed => ['nmos', { D: d, G: 'D5', S: s }];
const lamp = (plus: string): Placed => terminal({ '1': plus, '2': 'GND' }, 100);
const lm317 = (from: string, to: string): Placed => ['lm317', { IN: from, OUT: to, ADJ: 'ADJ' }];

const statusOf = (...placed: ReadonlyArray<Placed>): SupplyStatus => computeSupplyStatuses(BOARDS['kcomp-v2'], circuitOf(...placed), 45, [])[0];
/** `connected 3V3 2.9 protected`: the state, the rail that is fed, the voltage there, and whether a diode holds the current of the board back. */
const railOf = (...placed: ReadonlyArray<Placed>): string => {
  const { state, rail } = statusOf(...placed);
  return [state, ...(rail ? [rail.net.label, rail.freshV.toFixed(1), rail.charging ? 'charged' : 'protected'] : [])].join(' ');
};
const shown = (...placed: ReadonlyArray<Placed>): { card: string; text: string; warnings: unknown[]; className: string } => {
  const card = showSupplyCard(circuitOf(...placed));
  return { card: summaryOf(card), text: textOf(card), className: card.className, warnings: warningsOfSource().map((w) => [w.critical, w.text]) };
};

const CHARGED = 'No diode between BT1 and 3V3: as soon as the board runs on USB or an adapter, its regulator charges the battery, and that is dangerous. The right input for a battery: DC jack.';
const PROTECTED = 'Leads to 3V3, past the regulator of the board, and brings at most 2.9 V there. The app does not calculate how long that is enough.';
const NO_MINUS = 'Minus of BT1 is not connected to GND, so no current flows. Connect it to GND.';

beforeEach(() => {
  resetArchEnv('kcomp-v2');
  setLocale('en');
  settingsStore.applyPreset('professional', false);
});

it.each(listBoards().flatMap((board) => listWirableSharedNets(board).filter(({ net }) => net.nominalVoltageV).map((at) => [board, at] as const)))(
  '$0.id, two cells at $1.net.label: the card always names a missing diode, and where there is no input it names one', (board, { pinId, net }) => {
    useBoard(board.id);
    const placed = addDiscretePart(createEmptyCircuit(board.id), 'battery', { params: { cellType: 'AA', cells: 2, chemistry: 'alkaline' } });
    const gnd = listWirableSharedNets(board).find((n) => n.net.kind === 'gnd')!;
    const plus = assignPartPinNet(placed.doc, board, placed.part.id, '+', { kind: 'board-pin', boardPinId: pinId });
    const card = textOf(showSupplyCard(assignPartPinNet(plus, board, placed.part.id, '-', { kind: 'board-pin', boardPinId: gnd.pinId })));
    const isInput = findPowerInput(board, pinId) !== undefined;
    expect(card).toContain(`No diode between BT1 and ${isInput ? 'Pin ' : ''}${net.label}: `);
    expect(card.includes('The right input for a battery: ')).toBe(!isInput);
    expect(warningsOfSource().some((w) => w.critical && w.text.includes('No diode between BT1'))).toBe(true);
  });

describe('a battery at 3.3 V of the K-Comp V2', () => {
  it.each<[string, string, Placed[]]>([
    ['straight', 'connected 3V3 3.2 charged', [two('3V3')]],
    ['behind switch and fuse', 'connected 3V3 3.2 charged', [two('BAT'), slide('S', 'BAT'), fuse('S', '3V3')]],
    ['behind a relay, with a MOSFET in the minus wire', 'connected 3V3 3.2 charged', [two('BAT', 'BACK'), relay('BAT', '3V3'), nmos('GND', 'BACK')]],
    ['behind a diode', 'connected 3V3 2.9 protected', [two('BAT'), fuse('BAT', 'F'), diode('F', '3V3')]],
    ['behind a diode with a relay beside it', 'connected 3V3 3.2 charged', [two('BAT'), diode('BAT', '3V3'), relay('BAT', '3V3')]],
    ['behind a diode with two fuses beside it', 'connected 3V3 3.2 charged', [two('BAT'), diode('BAT', '3V3'), fuse('BAT', 'F'), fuse('F', '3V3')]],
    ['behind a diode with another one beside it the wrong way round', 'connected 3V3 2.9 charged', [two('BAT'), diode('BAT', '3V3'), diode('3V3', 'BAT')]],
    ['with a diode in the minus wire', 'connected 3V3 2.9 protected', [two('3V3', 'BACK'), diode('GND', 'BACK')]],
    ['behind a diode, and 5 V behind a fuse', 'connected 3V3 2.9 protected', [two('BAT'), diode('BAT', '3V3'), fuse('BAT', '5V')]],
    ['without its minus wire', 'no-gnd', [two('3V3', 'BACK')]],
    ['with the two wires at contacts that are never closed together', 'open', [two('BAT', 'BACK'), ['relay', { COM1: 'BAT', NO1: '3V3', COM2: 'GND', NC2: 'BACK' }, { relayModel: 'finder4052' }]]],
    ['behind a diode the wrong way round', 'open', [two('BAT'), diode('3V3', 'BAT')]],
    ['over 5 V, where it has its input', 'connected', [two('5V'), fuse('5V', '3V3')]],
    ['with plus and minus swapped', 'reversed', [two('GND', '3V3')]]
  ])('%s', (_name, expected, placed) => {
    expect(railOf(...placed)).toBe(expected);
    expect(railOf(placed[0], ...placed.slice(1).reverse())).toBe(expected);
  });

  it('the parts on the way belong to the lead, and behind an LM317 nobody knows the voltage', () => {
    expect(statusOf(two('BAT'), slide('S', 'BAT'), fuse('S', '3V3')).leadRefs).toEqual(['SW1', 'F1']);
    const adjustable = statusOf(battery('BAT'), lm317('BAT', '3V3'));
    expect([adjustable.state, adjustable.rail, adjustable.unknownBehind]).toEqual(['open', undefined, ['U1']]);
    // A diode beside it is the way the app can calculate, but the LM317 lets the current of the board back
    const beside = statusOf(two('BAT'), lm317('BAT', '3V3'), diode('BAT', '3V3'));
    expect([beside.rail?.charging, beside.rail?.freshV.toFixed(1), beside.unknownBehind]).toEqual([{ over: ['U1'] }, '2.9', undefined]);
  });
});

describe('card and warnings', () => {
  it('without a diode it is an error in both, and the card says where the battery belongs', () => {
    expect(shown(two('3V3'))).toEqual({ card: CHARGED, text: CHARGED, className: 'supply-card is-bad', warnings: [[true, CHARGED]] });
  });

  it('with a diode the card says what it knows, without a warning', () => {
    expect(shown(two('BAT'), diode('BAT', '3V3'))).toEqual({ card: PROTECTED, text: PROTECTED, className: 'supply-card', warnings: [] });
  });

  it('a minus wire that is missing is named like at every other input', () => {
    expect(shown(two('3V3', 'BACK'))).toMatchObject({ card: NO_MINUS, text: NO_MINUS, warnings: [[true, NO_MINUS]] });
  });

  it.each([
    ['too much voltage', [battery('3V3', 'GND', { cells: 6 })], '3V3 must stay below 3.6 V'],
    ['too much voltage behind a diode', [battery('BAT', 'GND', { cells: 6 }), diode('BAT', '3V3')], '3V3 must stay below 3.6 V'],
    ['a short circuit', [two('3V3'), fuse('3V3', 'GND')], 'Short circuit through F1']
  ] satisfies ReadonlyArray<[string, Placed[], string]>)('%s is the only thing they say', (_name, placed, start) => {
    const { text, warnings } = shown(...placed);
    expect(text.startsWith(start)).toBe(true);
    expect(text).not.toMatch(/No diode|past the regulator/);
    expect(warnings).toEqual([[true, text]]);
  });

  it('a short circuit that a button closes does not hide it', () => {
    expect(shown(two('3V3'), button('3V3', 'GND')).warnings).toEqual([[true, expect.stringMatching(/^Short circuit as soon as/)], [true, CHARGED]]);
  });

  it('beside a lamp or the 5 V pin the card says it, too', () => {
    const charged = shown(two('3V3'), fuse('3V3', 'L'), diode('L', 'M'), lamp('M'), diode('3V3', '5V'));
    expect([charged.card, charged.warnings[0]]).toEqual([CHARGED, [true, CHARGED]]);
    expect(charged.text).toContain('Pin +5V needs at least');
    const calm = shown(two('BAT'), diode('BAT', '3V3'), lamp('BAT'));
    expect([calm.card, calm.text.split(PROTECTED).length, calm.warnings]).toEqual([expect.stringMatching(/^Feeds J1/), 2, []]);
  });

  it('a connector nobody has entered a current for is not what it waits for', () => {
    expect(shown(two('BAT'), diode('BAT', '3V3'), terminal({ '1': 'BAT', '2': 'GND' })).card).toBe(PROTECTED);
  });

  it.each([
    ['de', 'Keine Diode zwischen BT1 und 3V3: Sobald', 'Der richtige Eingang für eine Batterie: DC-Buchse.', 'Führt an 3V3, am Regler des Boards vorbei, und bringt dort höchstens 2,9 V hin.'],
    ['sq', 'Nuk ka diodë mes BT1 dhe 3V3: sapo', 'Hyrja e duhur për një bateri: Foleja DC.', 'Shkon te 3V3, anash rregullatorit të bordit, dhe sjell atje më së shumti 2,9 V.']
  ] as const)('in %s', async (lang, start, end, calm) => {
    await setLocaleAsync(lang);
    const charged = shown(two('3V3')).card;
    expect([charged.startsWith(start), charged.endsWith(end)]).toEqual([true, true]);
    expect(shown(two('BAT'), diode('BAT', '3V3')).card).toContain(calm);
  });
});

it('random circuits: the rail is fed, with or without a diode, exactly when some position of the switches joins it with the battery', () => {
  const NETS = ['BAT', 'BAT', 'BACK', 'GND', '3V3', '3V3', '5V', 'X'];
  const dice = createDice(267);
  const counts: Record<string, number> = { charged: 0, protected: 0, 'not at all': 0 };
  for (let i = 0; i < 2000; i++) {
    const net = (): string => dice.pick(NETS)!;
    const makers = [() => fuse(net(), net()), () => diode(net(), net()), () => diode(net(), net()), () => slide(net(), net(), net()), () => relay(net(), net(), net()), () => button(net(), net()), () => nmos(net(), net())];
    const placed = [two('BAT', dice.pick(['GND', 'BACK'])!), ...Array.from({ length: 1 + dice.below(4) }, () => dice.pick(makers)!())];
    const { state, rail } = statusOf(...placed);
    if (state === 'reversed') continue;
    const [source, ...parts] = circuitOf(...placed).parts;
    const moving = parts.filter((p) => p.partDefId !== 'fuse' && p.partDefId !== 'diode');
    const found = new Set<string>();
    for (let choice = 0; choice < 2 ** moving.length; choice++) {
      const at = (p: (typeof parts)[number]): 0 | 1 => ((choice >> Math.max(0, moving.indexOf(p))) & 1) as 0 | 1;
      // What leads on from 5 V is no way of the battery to 3.3 V
      const isFed = (closed: ReadonlyArray<Contact>) => netsFrom('NET_BAT', closed.filter(([from]) => from !== 'NET_5V')).has('NET_3V3')
        && netsFrom('NET_GND', closed, source.pinNets['-']).has(source.pinNets['-']);
      if (isFed(parts.flatMap((p) => contactsOf(p, at(p))))) found.add('fed');
      // The current that charges the battery takes a diode the other way round
      if (isFed(parts.flatMap((p) => contactsOf(p, at(p)).map(([a, b]): Contact => (p.partDefId === 'diode' ? [b, a] : [a, b]))))) found.add('charged');
    }
    const expected = !found.has('fed') ? 'not at all' : found.has('charged') ? 'charged' : 'protected';
    expect(rail ? (rail.charging ? 'charged' : 'protected') : 'not at all', JSON.stringify(placed)).toBe(expected);
    counts[expected]++;
  }
  for (const count of Object.values(counts)) expect(count, JSON.stringify(counts)).toBeGreaterThan(30);
});
