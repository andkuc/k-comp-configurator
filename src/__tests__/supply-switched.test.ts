// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #268 A relay, a transistor or a button in the plus or minus wire of a battery: the card follows it to the board, to servos and to connectors
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { canMeasureBattery, insertBatteryDivider, insertLeadParts, listLoadCurrents } from '../core/circuit';
import { getWouldBeLoad } from '../core/hardware';
import { computeSupplyStatuses, listOwnSupplyNets, pickOwnSupply } from '../core/power';
import { setLocale } from '../i18n/index';
import { settingsStore } from '../store';
import { addComponent } from '../store/project';
import type { CircuitDocument, SupplyLoad, SupplyStatus } from '../types';
import { createDice, type Dice } from './design-record/dice';
import { battery, circuitOf, relay, resistor, terminal, type Pins, type Placed } from './helpers/load-circuits';
import { state } from './helpers/project-state';
import { showSupplyCard, summaryOf, textOf } from './helpers/supply-card';
import { resetArchEnv } from './helpers/test-env';

const BOARD = BOARDS['kcomp-v2'];

const eight = (minus = 'GND'): Placed => battery('BAT', minus, { cells: 8 });
const fuse = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }];
const diode = (a: string, k: string): Placed => ['diode', { A: a, K: k }];
const slide = (a: string, b: string): Placed => ['switch', { '1': a, '2': b }];
const button = (a: string, b: string): Placed => ['button', { '1': a, '2': b }];
const lm317 = (from: string, to: string): Placed => ['lm317', { IN: from, OUT: to, ADJ: 'ADJ' }];
const lamp = (plus: string, minus = 'GND', loadMa = 300): Placed => terminal({ '1': plus, '2': minus }, loadMa);

const statusIn = (circuit: CircuitDocument, loads: ReadonlyArray<SupplyLoad> = []): SupplyStatus => computeSupplyStatuses(BOARD, circuit, 45, [], loads)[0];
const statusOf = (...placed: ReadonlyArray<Placed>): SupplyStatus => statusIn(circuitOf(...placed));
const findingsOf = ({ report }: SupplyStatus): string[] => (report?.findings ?? []).map(({ id }) => id);

/** What switches a current that flows from `a` to `b`. */
const SWITCHING: ReadonlyArray<[name: string, make: (a: string, b: string) => Placed]> = [
  ['a relay', (a, b) => relay(a, b)],
  ['a relay at rest', (a, b) => relay(a, 'OFF', b)],
  ['a relay the other way round', (a, b) => relay(b, a)],
  ['a button', button],
  ['a PNP transistor', (a, b) => ['pnp', { E: a, B: 'D5', C: b }]],
  ['an NPN transistor', (a, b) => ['npn', { C: a, B: 'D5', E: b }]],
  ['a MOSFET', (a, b) => ['nmos', { D: a, G: 'D5', S: b }]]
];

let servo: SupplyLoad;
const servoAt = (net: string, ground = 'GND'): SupplyLoad[] => [{ ...servo, netId: `NET_${net}`, groundNets: [`NET_${ground}`] }];

beforeEach(async () => {
  resetArchEnv('kcomp-v2');
  setLocale('en');
  settingsStore.applyPreset('professional', false);
  await addComponent('sg90-180');
  servo = getWouldBeLoad(state.active, state.active[0])!;
});

describe.each(SWITCHING)('%s', (_name, make) => {
  /** What the card says apart from the names of the parts: the same as with a slide switch at this place. */
  const numbersOf = ({ state: lead, report }: SupplyStatus): unknown =>
    [lead, { ...report, findings: findingsOf({ report } as SupplyStatus), switchedBy: undefined, consumers: report?.consumers.length, connectorLoads: report?.connectorLoads.length }];

  it('in the plus wire switches the board, a servo and a lamp like a slide switch', () => {
    const atBoard = (contact: Placed): SupplyStatus => statusOf(eight(), fuse('BAT', 'F'), contact, diode('X', 'VIN'));
    expect(atBoard(make('F', 'X')).report).toMatchObject({ input: { id: 'EXT_HEADER' }, loadMa: 50, missingInLead: [], findings: [], switchedBy: [expect.stringMatching(/^(K|SW|Q)1$/)] });
    expect(numbersOf(atBoard(make('F', 'X')))).toEqual(numbersOf(atBoard(slide('F', 'X'))));
    const atLoads = (contact: Placed): SupplyStatus => statusIn(circuitOf(battery('BAT'), contact, lamp('X')), servoAt('X'));
    expect(atLoads(make('BAT', 'X')).report).toMatchObject({ loadMa: 480, consumers: [{ fit: 'ok', isSwitched: true }], connectorLoads: [{ isSwitched: true }] });
    expect(numbersOf(atLoads(make('BAT', 'X')))).toEqual(numbersOf(atLoads(slide('BAT', 'X'))));
  });

  it('in the minus wire, too: GND is then no missing wire (SUP-07)', () => {
    const atBoard = (contact: Placed): SupplyStatus => statusOf(eight('BACK'), fuse('BAT', 'F'), diode('F', 'VIN'), contact);
    expect(numbersOf(atBoard(make('GND', 'BACK')))).toEqual(numbersOf(atBoard(slide('GND', 'BACK'))));
    const atLoads = (contact: Placed): SupplyStatus => statusIn(circuitOf(battery('BAT', 'BACK'), contact, lamp('BAT')), servoAt('BAT'));
    expect(atLoads(make('GND', 'BACK')).report).toMatchObject({ loadMa: 480, consumers: [{ fit: 'ok', isSwitched: true }], connectorLoads: [{ isSwitched: true }] });
    expect(numbersOf(atLoads(make('GND', 'BACK')))).toEqual(numbersOf(atLoads(slide('GND', 'BACK'))));
  });

  it('carries the current of the board on the Shield, in both wires', () => {
    const currents = listLoadCurrents(BOARD, circuitOf(eight('BACK'), make('BAT', 'X'), diode('X', 'VIN'), make('GND', 'BACK')), 500);
    expect([...currents].sort()).toEqual([['NET_BACK', 500], ['NET_BAT', 500], ['NET_VIN', 500], ['NET_X', 500]]);
  });
});

describe('what else follows from it', () => {
  it('a transistor lets the current pass one way only', () => {
    expect(statusOf(eight(), ['pnp', { E: 'VIN', B: 'D5', C: 'BAT' }]).state).toBe('open');
    expect(statusOf(eight('BACK'), diode('BAT', 'VIN'), ['nmos', { D: 'BACK', G: 'D5', S: 'GND' }]).state).toBe('no-gnd');
  });

  it('a way without a switching part comes first, and a relay in both wires has one name', () => {
    const both = statusOf(eight(), relay('BAT', 'VIN'), fuse('BAT', 'F'), diode('F', 'VIN'));
    expect([both.leadRefs, both.report!.switchedBy, both.report!.missingInLead]).toEqual([['F1', 'D1'], undefined, ['switch']]);
    const twoPoles: Placed = ['relay', { COM1: 'BAT', NO1: 'VIN', COM2: 'GND', NO2: 'BACK' }, { relayModel: 'finder4052' }];
    expect(statusOf(eight('BACK'), twoPoles).report!.switchedBy).toEqual(['K1']);
  });

  it('while the ground of a servo is missing, its card follows the surest way, too', () => {
    const atServo = (...placed: Placed[]): SupplyStatus => statusIn(circuitOf(battery('BAT', 'BACK'), ...placed), servoAt('X', 'Y'));
    const open = atServo(relay('BAT', 'X'), fuse('BAT', 'X'));
    expect([open.state, open.leadRefs, open.report!.missingInLead]).toEqual(['no-gnd', ['F1'], ['switch']]);
    // The switch on the way to GND counts, although GND does not lead to the minus
    const switched = atServo(fuse('BAT', 'X'), slide('GND', 'Y'));
    expect([switched.state, switched.leadRefs, switched.report!.missingInLead]).toEqual(['no-gnd', ['F1', 'SW1'], []]);
  });

  it('a diode in the minus wire protects against swapped wires and is a way home', () => {
    const status = statusOf(eight('BACK'), fuse('BAT', 'VIN'), diode('GND', 'BACK'));
    expect([status.state, status.leadRefs, findingsOf(status)]).toEqual(['connected', ['F1', 'D1'], ['SUP-08']]);
  });

  it('swapped wires and a short circuit are found behind a relay as well', () => {
    expect(statusOf(battery('GND', 'BAT', { cells: 8 }), relay('BAT', 'VIN')).state).toBe('reversed');
    expect(statusOf(eight('BACK'), relay('GND', 'BACK'), fuse('BAT', 'GND')).short).toEqual({ refs: ['F1', 'K1'], isClosed: false });
  });

  it('a short circuit behind two relays is named when nothing can run without it, and a motor bridge is none', () => {
    const both = [eight('BACK'), relay('BAT', 'X'), relay('GND', 'BACK'), diode('X', 'VIN')];
    expect(statusOf(...both).short).toBeUndefined();
    expect(statusOf(...both, fuse('X', 'GND')).short).toEqual({ refs: ['K1', 'F1', 'K2'], isClosed: false });
    // A button that shorts the battery behind them does so only while somebody presses it
    expect(statusOf(...both, button('X', 'GND')).short).toBeUndefined();
    const bridge: Placed[] = [['pnp', { E: 'X', B: 'D5', C: 'H' }], ['npn', { C: 'H', B: 'D6', E: 'GND' }]];
    expect(statusOf(...both, ...bridge, lamp('H'))).toMatchObject({ state: 'connected', report: { connectorLoads: [{ currentMa: 300 }] } });
    expect(statusOf(...both, ...bridge, lamp('H')).short).toBeUndefined();
    // The lamp runs without the short circuit when only the button is pressed
    const branches: Placed[] = [button('BAT', 'L'), relay('BAT', 'M'), ['relay', { COM1: 'M', NO1: 'L', COM2: 'M', NO2: 'GND' }, { relayModel: 'finder4052' }]];
    expect(statusOf(battery('BAT'), ...branches, lamp('L')).short).toBeUndefined();
    expect(statusOf(battery('BAT'), ...branches.slice(1), lamp('L')).short?.refs).toEqual(['K1', 'K2']);
    const atServo = circuitOf(battery('BAT', 'BACK'), relay('BAT', 'X'), relay('GND', 'BACK'), fuse('X', 'GND'));
    expect(statusIn(atServo, servoAt('X')).short?.refs).toEqual(['K1', 'F1', 'K2']);
    const lampOnly = [battery('BAT', 'BACK'), relay('BAT', 'X'), relay('Y', 'BACK'), lamp('X', 'Y')];
    expect([statusOf(...lampOnly).short, statusOf(...lampOnly, fuse('X', 'Y')).short?.refs]).toEqual([undefined, ['K1', 'F1', 'K2']]);
  });

  it('a battery with a diode missing is named behind a relay, and the button puts it in', () => {
    const circuit = circuitOf(eight(), fuse('BAT', 'F'), relay('F', 'VIN'));
    expect(findingsOf(statusIn(circuit))).toEqual(['SUP-04']);
    const repaired = statusIn(insertLeadParts(circuit, BOARD, circuit.parts[0].id, ['diode'], 45));
    expect([repaired.report!.input!.id, findingsOf(repaired)]).toEqual(['EXT_HEADER', []]);
  });

  it('the divider of a battery starts behind the relay, so it drains nothing while the board is off', () => {
    const circuit = circuitOf(eight(), fuse('BAT', 'F'), diode('F', 'D'), relay('D', 'VIN'));
    const id = circuit.parts[0].id;
    expect(canMeasureBattery(circuit, BOARD, id)).toBe(true);
    const measured = insertBatteryDivider(circuit, BOARD, id, 'A3');
    expect(measured.parts.filter((p) => p.partDefId === 'resistor').map((p) => p.pinNets['1'])).toEqual(['NET_VIN', 'NET_A3']);
    expect(statusIn(measured).monitor).toMatchObject({ pinId: 'A3', dropV: 0.35 });
  });

  it('a second servo joins the first one behind the relay, and the Shield knows the voltage there', () => {
    const circuit = circuitOf(battery('BAT'), relay('BAT', 'X'));
    const status = statusIn(circuit, servoAt('X'));
    expect(pickOwnSupply(circuit, [status], servo)).toEqual({ supply: status, plusNet: 'NET_X' });
    expect([...listOwnSupplyNets(BOARD, circuit, servoAt('X'))].map(([net, { nominalVoltageV }]) => [net, nominalVoltageV])).toEqual([['NET_BAT', 6], ['NET_X', 6]]);
  });

  it('without the relay pulled in nothing else gets current: only what draws the most together counts', () => {
    const { report } = statusIn(circuitOf(eight(), relay('BAT', 'VIN', 'X'), lamp('X')));
    expect([report!.loadMa, report!.takesTurns]).toEqual([305, true]);
  });
});

describe('a part behind which nobody knows the voltage', () => {
  it.each<[string, Placed]>([
    ['an LM317', lm317('BAT', 'X')], ['a coil', ['inductor', { '1': 'BAT', '2': 'X' }]], ['a small resistor', resistor('BAT', 'X', 1)]
  ])('%s: the card names it instead of saying that nothing is connected, and claims nothing', (_name, part) => {
    for (const [placed, loads] of [[[eight(), part, diode('X', 'VIN')], []], [[battery('BAT'), part], servoAt('X')]] as const) {
      const status = statusIn(circuitOf(...placed), loads);
      expect([status.state, status.report, status.unknownBehind]).toEqual(['open', undefined, [expect.stringMatching(/^(U|L|R)1$/)]]);
    }
  });

  it('is found also behind another one that leads nowhere', () => {
    expect(statusOf(eight(), fuse('BAT', 'F'), resistor('BAT', 'F', 1), lm317('BAT', '5V')).unknownBehind).toEqual(['U1']);
  });

  it('is no part of the lead of a lamp, and no place for a second servo', () => {
    expect(statusOf(battery('BAT'), resistor('BAT', 'L', 1), lamp('L'))).toMatchObject({ state: 'connected', leadRefs: [], report: { loadMa: 300 } });
    const circuit = circuitOf(battery('BAT'), lm317('BAT', 'X'));
    expect(pickOwnSupply(circuit, [statusIn(circuit, servoAt('X'))], servo)).toBeNull();
  });

  it('a pull-up or a divider is no way to the board', () => {
    expect(statusOf(eight(), resistor('BAT', 'VIN', 10_000))).not.toHaveProperty('unknownBehind');
  });

  it.each<[string, Placed[]]>([
    ['the shorter way', [resistor('BAT', 'VIN', 47), fuse('BAT', 'F'), diode('F', 'VIN')]],
    ['one of two switches', [lm317('BAT', 'VIN'), fuse('BAT', 'F'), relay('F', 'X'), diode('X', 'VIN')]]
  ])('does not matter beside a lead, also when it is %s', (_name, placed) => {
    const status = statusOf(eight(), ...placed);
    expect([status.report!.input!.id, status.leadRefs, status.unknownBehind]).toEqual(['EXT_HEADER', ['F1', 'D1'], undefined]);
  });

  it('what hangs beside it is counted, and the card says that the board is not', () => {
    const card = showSupplyCard(circuitOf(battery('BAT'), lm317('BAT', '5V'), slide('BAT', 'L'), lamp('L')));
    expect(summaryOf(card)).toMatch(/^Feeds J1, lasts about /);
    expect(textOf(card)).toContain('Leads on through U1. The app cannot calculate the voltage behind it, so it says nothing about what hangs there.');
  });
});

describe('the card', () => {
  it('says the same as with a slide switch, and what switches the board', () => {
    const card = showSupplyCard(circuitOf(eight(), fuse('BAT', 'F'), relay('F', 'X'), diode('X', 'VIN')));
    expect(summaryOf(card)).toMatch(/^IC4 gets about \d+ °C hotter than the room\./);
    expect(textOf(card)).toContain('The board runs only while the current can pass K1.');
    expect(textOf(showSupplyCard(circuitOf(eight(), fuse('BAT', 'F'), slide('F', 'X'), diode('X', 'VIN'))))).not.toContain('runs only while');
  });

  it('names an LM317 on the way instead of an open wire', () => {
    const card = showSupplyCard(circuitOf(eight(), lm317('BAT', '5V')));
    const text = 'Leads on through U1. The app cannot calculate the voltage behind it, so it says nothing about what hangs there.';
    expect([summaryOf(card), card.className, textOf(card).split(text).length - 1]).toEqual([text, 'supply-card', 1]);
    expect(summaryOf(showSupplyCard(circuitOf(eight(), fuse('BAT', 'X'))))).toBe('Not connected to the board yet.');
  });
});

describe('random circuits', () => {
  const NETS = ['BAT', 'BAT', 'BACK', 'GND', 'VIN', 'VIN', 'DC_IN', 'X', 'Y', 'Z'];
  /** On the board the jack leads to VIN. */
  const D2 = diode('DC_IN', 'VIN');
  /** What a part joins at rest and in its other position, as parts of a lead. A transistor lets the current pass one way only. */
  const CLOSED: Readonly<Record<string, (pins: Pins) => readonly [rest: Placed[], on: Placed[]]>> = {
    switch: (p) => [[fuse(p['2'], p['1'])], [fuse(p['2'], p['3'])]],
    relay: (p) => [[fuse(p.COM, p.NC)], [fuse(p.COM, p.NO)]],
    button: (p) => [[], [fuse(p['1'], p['2'])]],
    nmos: (p) => [[], [diode(p.D, p.S)]],
    pnp: (p) => [[], [diode(p.E, p.C)]]
  };
  function rollPart(dice: Dice): Placed {
    const pins = (...names: string[]): Pins => Object.fromEntries(names.map((name) => [name, dice.pick(NETS)!]));
    return dice.pick<() => Placed>([
      () => ['switch', pins('1', '2', '3')], () => ['relay', pins('COM', 'NO', 'NC')], () => ['button', pins('1', '2')], () => ['nmos', pins('D', 'S')], () => ['pnp', pins('E', 'C')],
      () => ['fuse', pins('1', '2')], () => ['diode', pins('A', 'K')]
    ])!();
  }
  interface Look { readonly lead: string; readonly fed: string[] }
  const isShorted = (wires: ReadonlyArray<Placed>): boolean => {
    const nets = new Set(['BAT']);
    for (const net of nets) for (const [id, pins] of [...wires, D2]) if ((id === 'fuse' || id === 'diode') && Object.values(pins).includes(net)) Object.values(pins).forEach((n) => nets.add(n));
    return nets.has('BACK') || nets.has('GND');
  };

  it('the card says what comes out when every position is looked at on its own', () => {
    const dice = createDice(268);
    const counts = { board: 0, servo: 0, lamp: 0, nothing: 0 };
    for (let i = 0; i < 1500; i++) {
      const placed = [battery('BAT', dice.pick(['GND', 'BACK', 'BACK'])!), ...Array.from({ length: 1 + dice.below(4) }, () => rollPart(dice)), lamp(dice.pick(NETS)!, dice.pick(NETS)!)];
      const loads = servoAt(dice.pick(['X', 'Y', 'VIN'])!, dice.pick(['GND', 'BACK', 'Z'])!);
      const look = (wires: ReadonlyArray<Placed>): Look => {
        const { state: lead, report } = statusIn(circuitOf(...wires), loads);
        return { lead, fed: [...(report?.input ? ['board'] : []), ...(report?.consumers ?? []).map(() => 'servo'), ...(report?.connectorLoads ?? []).map(() => 'lamp')] };
      };
      const moving = placed.filter(([id]) => id in CLOSED);
      const positions = Array.from({ length: 2 ** moving.length }, (_, choice) =>
        placed.flatMap((p) => (p[0] in CLOSED ? CLOSED[p[0]](p[1])[(choice >> moving.indexOf(p)) & 1] : [p])));
      const atEach = positions.map(look);
      // In a position that shorts the battery nothing runs. Swapped wires are a fault of their own
      if (positions.some(isShorted) || [look(placed), ...atEach].some(({ lead }) => lead === 'reversed')) continue;
      const expected = [...new Set(atEach.filter(({ lead }) => lead === 'connected').flatMap(({ fed }) => fed))].sort();
      const { lead, fed } = look(placed);
      const name = JSON.stringify([placed, loads[0].netId, loads[0].groundNets]);
      if (lead === 'no-gnd') {
        // Something hangs at the plus that gets home in no position
        expect(atEach.some((one) => one.lead === 'no-gnd') && !(expected.includes('board') && fed.every((kind) => expected.includes(kind))), name).toBe(true);
        continue;
      }
      expect(fed.sort(), name).toEqual(expected);
      for (const kind of expected.length > 0 ? expected : ['nothing']) counts[kind as keyof typeof counts]++;
    }
    for (const count of Object.values(counts)) expect(count, JSON.stringify(counts)).toBeGreaterThan(10);
  });
});
