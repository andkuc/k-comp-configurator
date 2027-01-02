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
import { battery, circuitOf, fuse, slide, type Placed } from './helpers/load-circuits';
import { useBoard } from './helpers/project-state';
import { showSupplyCard, summaryOf, textOf, warningsOfSource } from './helpers/supply-card';
import { resetArchEnv } from './helpers/test-env';

const two = (plus: string, minus = 'GND'): Placed => battery(plus, minus, { cells: 2 });
const diode = (a: string, k: string): Placed => ['diode', { A: a, K: k }, { forwardVoltageV: 0.3 }];

const statusOf = (...placed: ReadonlyArray<Placed>): SupplyStatus => computeSupplyStatuses(BOARDS['kcomp-v2'], circuitOf(...placed), 45, [])[0];
/** `connected 3V3 2.9 protected`: the state, the rail that is fed, the voltage there, and whether a diode holds the current of the board back. */
const railOf = (...placed: ReadonlyArray<Placed>): string => {
  const { state, rail } = statusOf(...placed);
  return [state, ...(rail ? [rail.net.label, rail.freshV.toFixed(1), rail.isCharging ? 'charged' : 'protected'] : [])].join(' ');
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

it.each<[string, string, Placed[]]>([
  ['straight', 'connected 3V3 3.2 charged', [two('3V3')]],
  ['behind switch and fuse', 'connected 3V3 3.2 charged', [two('BAT'), slide('S', 'BAT'), fuse('S', '3V3')]],
  ['behind a diode', 'connected 3V3 2.9 protected', [two('BAT'), fuse('BAT', 'F'), diode('F', '3V3')]],
  ['without its minus wire', 'no-gnd', [two('3V3', 'BACK')]],
  ['behind a diode the wrong way round', 'open', [two('BAT'), diode('3V3', 'BAT')]],
  ['over 5 V, where it has its input', 'connected', [two('5V'), fuse('5V', '3V3')]],
  ['with plus and minus swapped', 'reversed', [two('GND', '3V3')]]
])('a battery at 3.3 V of the K-Comp V2, %s', (_name, expected, placed) => {
  expect(railOf(...placed)).toBe(expected);
  expect(railOf(placed[0], ...placed.slice(1).reverse())).toBe(expected);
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

  it('a short circuit is the only thing they say', () => {
    const { text, warnings } = shown(two('3V3'), fuse('3V3', 'GND'));
    expect(text).toMatch(/^Short circuit through F1/);
    expect(text).not.toMatch(/No diode|past the regulator/);
    expect(warnings).toEqual([[true, text]]);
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
