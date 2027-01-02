// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #265 A battery or an adapter with swapped wires, or without its minus wire: found behind every lead, and a warning as well as a card
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { addDiscretePart, connectToJack, connectToShield, createEmptyCircuit, insertLeadParts, listShieldConnectors, resolvePartChoice } from '../core/circuit';
import { getWouldBeLoad } from '../core/hardware';
import { computeSupplyStatuses } from '../core/power';
import { setLocale, setLocaleAsync } from '../i18n/index';
import { settingsStore } from '../store';
import { addComponent } from '../store/project';
import type { CircuitDocument, SupplyLoad, SupplyStatus } from '../types';
import { battery, circuitOf, diode, fuse, relay, slide, to5V, type Placed } from './helpers/load-circuits';
import { state } from './helpers/project-state';
import { showSupplyCard, summaryOf, warningsOfSource, wireFirstModule } from './helpers/supply-card';
import { resetArchEnv } from './helpers/test-env';

const BOARD = BOARDS['kcomp-v2'];

const statusOf = (circuit: CircuitDocument, loads: ReadonlyArray<SupplyLoad> = []): SupplyStatus => computeSupplyStatuses(BOARD, circuit, 100, [], loads)[0];
/** The same circuit with the two wires of its first part changed over. */
const swapped = (circuit: CircuitDocument): CircuitDocument => ({
  ...circuit,
  parts: circuit.parts.map((p, i) => (i === 0 ? { ...p, pinNets: { '+': p.pinNets['-'], '-': p.pinNets['+'] } } : p))
});

const SWAPPED = 'Plus and minus of BT1 are swapped. Change the two wires over before you plug in BT1.';
const NO_MINUS = 'Minus of BT1 is not connected to GND, so no current flows. Connect it to GND.';

beforeEach(() => { resetArchEnv('kcomp-v2'); setLocale('en'); settingsStore.applyPreset('professional', false); });

describe('swapped wires', () => {
  it('are found in everything the app wires itself, behind switch, fuse and diode, too', () => {
    let found = 0;
    for (const board of Object.values(BOARDS)) {
      for (const choice of ['battery:8xAA', 'dc-adapter']) {
        const { partDefId, params } = resolvePartChoice(choice);
        const { doc, part } = addDiscretePart(createEmptyCircuit(board.id), partDefId, { params });
        const wired = [connectToJack(doc, board, part.id), ...listShieldConnectors(doc, board, part.id).map((c) => connectToShield(doc, board, part.id, c, 100))];
        for (const circuit of wired.filter((c) => c !== doc).flatMap((c) => [c, insertLeadParts(c, board, part.id, ['switch', 'fuse', 'diode'], 100)])) {
          const states = [circuit, swapped(circuit)].map((c) => computeSupplyStatuses(board, c, 100, [])[0].state);
          expect(states, `${board.id} ${choice} ${circuit.parts.map((p) => p.refDes)}`).toEqual(['connected', 'reversed']);
          found++;
        }
      }
    }
    expect(found).toBeGreaterThan(15);
  });

  it.each<[string, Placed[]]>([
    ['behind a regulator', [battery('BAT', 'GND', { cells: 8 }), to5V('BAT', '5V')]],
    ['with a fuse in the minus wire', [battery('VIN', 'BACK'), fuse('BACK', 'GND')]],
    ['at 3.3 V', [battery('BAT', 'GND', { cells: 2 }), diode('BAT', '3V3')]]
  ])('%s', (_name, placed) => {
    expect([circuitOf(...placed), swapped(circuitOf(...placed))].map((c) => statusOf(c).state)).toEqual(['connected', 'reversed']);
  });

  it('at a servo with a supply of its own', async () => {
    await addComponent('sg90-180');
    const servo = { ...getWouldBeLoad(state.active, state.active[0])!, netId: 'NET_VMOT', groundNets: ['NET_GND'] };
    const circuit = circuitOf(battery('BAT'), slide('OUT', 'BAT'), diode('OUT', 'VMOT'));
    expect([circuit, swapped(circuit)].map((c) => statusOf(c, [servo]).state)).toEqual(['connected', 'reversed']);
    // Its ground pin leads to the battery only: then plus is there, not at the GND of the board
    expect(statusOf(circuitOf(battery('BACK', 'VMOT')), [{ ...servo, groundNets: ['NET_BACK'] }]).state).toBe('reversed');
  });

  it.each<[string, Placed[]]>([
    ['plus at GND, and minus not wired yet', [['battery', { '+': 'GND' }]]],
    ['plus at GND, and minus leading nowhere', [battery('GND', 'BAT'), fuse('BAT', 'X')]],
    ['plus at GND, and minus at a relay', [battery('GND', 'BAT'), relay('BAT', 'VIN')]]
  ])('are not what is wrong with %s', (_name, placed) => {
    expect(statusOf(circuitOf(...placed)).state).toBe('open');
  });
});

describe('card and warnings', () => {
  const shown = (...placed: ReadonlyArray<Placed>): unknown => {
    const card = showSupplyCard(circuitOf(...placed));
    return [summaryOf(card), card.className, warningsOfSource().map((w) => [w.critical, w.text])];
  };

  it('say it with the name of the source and what to do', () => {
    expect(shown(battery('GND', 'DC_IN', { cells: 8 }))).toEqual([SWAPPED, 'supply-card is-bad', [[true, SWAPPED]]]);
    expect(shown(battery('GND', 'BAT', { cells: 8 }), slide('F', 'BAT'), fuse('F', 'D'), diode('D', 'VIN'))).toEqual([SWAPPED, 'supply-card is-bad', [[true, SWAPPED]]]);
  });

  it('the same for a minus wire that is missing or leads elsewhere', () => {
    expect(shown(['battery', { '+': 'DC_IN' }, { cells: 8 }])).toEqual([NO_MINUS, 'supply-card is-bad', [[true, NO_MINUS]]]);
    expect(shown(battery('DC_IN', 'BACK', { cells: 8 }))).toEqual([NO_MINUS, 'supply-card is-bad', [[true, NO_MINUS]]]);
  });

  it('with a servo there is only one sentence about the missing GND, the one with its name (SUP-07)', async () => {
    await addComponent('sg90-180');
    wireFirstModule({ '5V': 'VMOT' });
    const [summary, , warnings] = shown(battery('VMOT', 'BACK', { cells: 4, chemistry: 'nimh' })) as [string, string, unknown[]];
    expect([summary, warnings]).toEqual([expect.stringMatching(/^Angle Servo Motor \(0–180°\) and the board have no common GND/), [[true, summary]]]);
  });

  it('a short circuit comes first', () => {
    expect(shown(battery('GND', '5V'), fuse('5V', 'GND'))).toEqual([expect.stringMatching(/^Short circuit through F1/), 'supply-card is-bad', [[true, expect.stringMatching(/^Short circuit/)]]]);
  });

  it.each([
    ['de', 'Plus und Minus von BT1 sind vertauscht. Tausche', 'Minus von BT1 ist nicht mit GND verbunden'],
    ['sq', 'Plusi dhe minusi i BT1 janë ndërruar. Ndërroji', 'Minusi i BT1 nuk është i lidhur me GND']
  ] as const)('in %s', async (lang, wrongWay, noMinus) => {
    await setLocaleAsync(lang);
    expect(summaryOf(showSupplyCard(circuitOf(battery('GND', 'VIN'))))).toContain(wrongWay);
    expect(summaryOf(showSupplyCard(circuitOf(battery('VIN', 'BACK'))))).toContain(noMinus);
  });
});
