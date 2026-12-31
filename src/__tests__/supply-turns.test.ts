// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #262 Loads that need a switch in different positions never run at the same time: a source and its fuses carry only what flows together
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { computeSupplyStatuses } from '../core/power';
import { setLocale } from '../i18n/index';
import type { SupplyLoad, SupplyReport } from '../types';
import { renderModuleLoadsHtml } from '../ui/circuit/module-supply-card';
import { createDice } from './design-record/dice';
import { battery, circuitOf, motor, relay, terminal, type Pins, type Placed } from './helpers/load-circuits';

const BOARD = BOARDS['kcomp-v2'];
const BOARD_MA = 100;

const slide = (first: string, middle: string, second: string): Placed => ['switch', { '1': first, '2': middle, '3': second }];
const fuse = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }];
const lamp = (plus: string, loadMa: number, minus = 'GND'): Placed => terminal({ '1': plus, '2': minus }, loadMa);
/** Its cells deliver more than any fuse here carries. */
const strong = (params: Placed[2] = {}): Placed => battery('BAT', 'GND', { cells: 4, chemistry: 'nimh', ...params });
const servo = (net: string, currentMa: number, ground?: string): SupplyLoad => ({
  instanceId: net, compId: 'sg90-180', pinId: 'VCC', netId: `NET_${net}`, groundNets: ground ? [`NET_${ground}`] : [], currentMa, stallMa: 4 * currentMa, motors: null,
  needs: { groundPin: 'GND', minV: 4.8, maxV: 6, peakV: 6.6, source: '' }
});

const reportOf = (placed: ReadonlyArray<Placed>, loads: ReadonlyArray<SupplyLoad> = []): SupplyReport =>
  computeSupplyStatuses(BOARD, circuitOf(...placed), BOARD_MA, [], loads)[0].report!;
const findingsOf = ({ findings }: SupplyReport): string[] => findings.filter((f) => f.severity !== 'hint').map((f) => f.id);

describe('a relay between two lamps, behind a fuse', () => {
  const lead = [strong(), fuse('BAT', 'F'), relay('F', 'A', 'B')];

  it('battery and fuse carry one of them, and the battery lasts as long as with that one alone', () => {
    const [both, one] = [reportOf([...lead, lamp('A', 300), lamp('B', 300)]), reportOf([...lead, lamp('A', 300)])];
    expect([both.loadMa, both.limitedMa, both.loadLimitRef, findingsOf(both)]).toEqual([300, 300, 'F1', []]);
    expect(both.runtime).toEqual(one.runtime);
    expect([both.takesTurns, one.takesTurns]).toEqual([true, false]);
    expect(both.connectorLoads.map((l) => l.currentMa)).toEqual([300, 300]);
  });

  it('the larger one counts, whichever side it is on, and what always runs is added', () => {
    expect([[200, 300], [300, 200]].map(([a, b]) => reportOf([...lead, lamp('A', a), lamp('B', b), lamp('F', 50)]).loadMa)).toEqual([350, 350]);
    expect(findingsOf(reportOf([...lead, lamp('A', 300), lamp('B', 600)]))).toEqual(['SUP-05']);
  });

  it('two lamps on the same side, or each at a transistor of its own, run together', () => {
    expect(reportOf([...lead, lamp('A', 300), lamp('A', 300)])).toMatchObject({ loadMa: 600, limitedMa: 600, takesTurns: false });
    const motors = reportOf([strong(), fuse('BAT', 'F'), ...motor('F', 'M1', 300), ...motor('F', 'M2', 300)]);
    expect(motors).toMatchObject({ loadMa: 600, limitedMa: 600, takesTurns: false });
  });

  it('a lamp that runs on either side counts with both', () => {
    expect(reportOf([...lead, lamp('A', 300), lamp('B', 200), terminal({ '1': 'A', '2': 'B', '3': 'GND' }, 100)]).loadMa).toBe(400);
  });

  it('a fuse behind the relay gets all of a measured current while its lamp runs', () => {
    const measured = [strong({ measuredMa: 250 }), relay('BAT', 'A', 'B'), fuse('A', 'FA'), lamp('FA', 300), lamp('B', 300)];
    expect(reportOf(measured)).toMatchObject({ loadMa: 250, limitedMa: 250, loadLimitRef: 'F1' });
  });
});

describe('servos and the board at a slide switch', () => {
  it('two servos take turns, also while they start', () => {
    const report = reportOf([battery('BAT'), slide('A', 'BAT', 'B')], [servo('A', 200, 'GND'), servo('B', 150, 'GND')]);
    expect(report).toMatchObject({ loadMa: 200, stallMa: 800, takesTurns: true });
    expect(reportOf([battery('BAT')], [servo('BAT', 200, 'GND'), servo('BAT', 150, 'GND')])).toMatchObject({ loadMa: 350, stallMa: 1400, takesTurns: false });
  });

  it('a servo without a ground wire counts always, because nobody knows when it will run', () => {
    expect(reportOf([battery('BAT'), slide('A', 'BAT', 'B')], [servo('A', 200, 'GND'), servo('B', 150)]).loadMa).toBe(350);
    expect(reportOf([battery('BAT'), slide('A', 'BAT', 'B')], [servo('A', 200, 'GND'), servo('B', 150, 'X')]).loadMa).toBe(350);
  });

  it('the battery feeds either the board or a motor', () => {
    const at = (net: string, loadMa: number): SupplyReport => reportOf([battery('BAT', 'GND', { cells: 8 }), slide('DC_IN', 'BAT', 'M'), lamp(net, loadMa)]);
    const own = at('M', 20).ownMa;
    expect([at('M', 20).loadMa, at('M', 400).loadMa, at('BAT', 400).loadMa]).toEqual([BOARD_MA + own, 400 + own, BOARD_MA + 400 + own]);
    // The regulator of the board gets nothing of the motor on the other side
    expect(at('M', 80).heat).toEqual(at('M', 20).heat);
  });

  it('a motor behind the jack of the board runs with it', () => {
    const report = reportOf([battery('BAT', 'GND', { cells: 8 }), slide('DC_IN', 'BAT', 'M'), lamp('VIN', 50), lamp('M', 60)]);
    expect(report.loadMa).toBe(BOARD_MA + 50 + report.ownMa);
  });
});

describe('the card', () => {
  beforeEach(() => setLocale('en'));
  const textOf = (report: SupplyReport): string => String(renderModuleLoadsHtml(report));
  const NOTE = 'Not everything here runs at the same time.';

  it('lists every load, and says so when they take turns', () => {
    const lead = [battery('BAT'), relay('BAT', 'A', 'B')];
    const text = textOf(reportOf([...lead, lamp('A', 300), lamp('B', 200)]));
    expect([text.includes('300 mA'), text.includes('200 mA'), text.includes(NOTE)]).toEqual([true, true, true]);
    expect(textOf(reportOf([...lead, lamp('A', 300), lamp('A', 200)]))).not.toContain(NOTE);
  });

  it('a measured current needs no such note', () => {
    expect(textOf(reportOf([strong({ measuredMa: 250 }), relay('BAT', 'A', 'B'), lamp('A', 300), lamp('B', 200)]))).not.toContain(NOTE);
  });

  it('names what the servos draw together while they start', () => {
    expect(textOf(reportOf([battery('BAT'), slide('A', 'BAT', 'B')], [servo('A', 200, 'GND'), servo('B', 150, 'GND')]))).toContain('up to 0.8 A');
  });
});

it('the current of a source is the most that flows in any position, in random circuits', () => {
  /** What is joined at rest, and what in the other position. */
  const CONTACTS: Readonly<Record<string, readonly [string[], string[]]>> = {
    button: [[], ['1 2']], switch: [['2 1'], ['2 3']], relay: [['COM NC'], ['COM NO']], fuse: [['1 2'], ['1 2']]
  };
  const dice = createDice(262);
  const net = (): string => dice.pick(['A', 'X', 'X', 'X', 'Y', 'Y', 'Y', 'Z'])!;
  const home = (): string => (dice.onceIn(4) ? net() : 'GND');
  /** The first pin often hangs at the battery, or most parts would have nothing to switch. */
  const pins = (first: string, ...others: string[]): Pins =>
    Object.fromEntries([[first, dice.onceIn(2) ? 'A' : net()], ...others.map((name) => [name, dice.onceIn(12) ? 'GND' : net()])]);
  const PARTS: ReadonlyArray<() => Placed> = [
    () => ['switch', pins('2', '1', '3')], () => ['switch', pins('2', '1', '3')], () => ['relay', pins('COM', 'NO', 'NC')], () => ['button', pins('1', '2')], () => ['fuse', pins('1', '2')]
  ];
  /** The nets that hang together with `start` while the parts stand like this. */
  const joinedTo = (start: string, parts: ReadonlyArray<Placed>, position: number): Set<string> => {
    const nets = new Set([start]);
    for (const at of nets) {
      parts.forEach(([id, own], i) => CONTACTS[id][(position >> i) & 1].map((c) => c.split(' ').map((pin) => own[pin])).filter((c) => c.includes(at)).flat().forEach((n) => nets.add(n)));
    }
    return nets;
  };
  let [compared, withTurns] = [0, 0];
  for (let i = 0; i < 4000; i++) {
    const parts = Array.from({ length: 1 + dice.below(3) }, () => dice.pick(PARTS)!());
    const settings = Array.from({ length: 2 ** parts.length }, (_, position) => ({ plus: joinedTo('A', parts, position), home: joinedTo('GND', parts, position) }));
    if (settings.some(({ plus }) => plus.has('GND'))) continue;
    const lamps = Array.from({ length: 2 + dice.below(4) }, () => lamp(net(), dice.pick([10, 20, 30, 50])!, home()));
    const servos = Array.from({ length: dice.below(3) }, (_, n) => ({ ...servo(net(), dice.pick([100, 200])!, home()), instanceId: `s${n}` }));
    const runs = { lamp: (own: Pins, at: typeof settings[number]) => [[own['1'], own['2']], [own['2'], own['1']]].some(([a, b]) => at.plus.has(a) && at.home.has(b)),
      servo: ({ netId, groundNets }: SupplyLoad, at: typeof settings[number]) => at.plus.has(netId.slice(4)) && at.home.has(groundNets[0].slice(4)) };
    // The ground of a servo that never runs is not wired up
    if (servos.some((s) => !settings.some((at) => runs.servo(s, at)))) continue;
    const { report } = computeSupplyStatuses(BOARD, circuitOf(battery('A'), ...parts, ...lamps), BOARD_MA, [], servos)[0];
    // A servo behind a relay or a button is not in the card
    const inCard = servos.filter((s) => report?.consumers.some((c) => c.instanceId === s.instanceId));
    const sums = settings.map((at) => lamps.filter(([, own]) => runs.lamp(own, at)).reduce((sum, [, , params]) => sum + Number(params!.loadMa), 0)
      + inCard.filter((s) => runs.servo(s, at)).reduce((sum, s) => sum + s.currentMa, 0));
    expect(report?.loadMa ?? 0, JSON.stringify([parts, lamps, servos.map((s) => [s.netId, s.groundNets, s.currentMa])])).toBe(Math.max(...sums));
    compared++;
    if (report?.takesTurns) withTurns++;
  }
  expect([compared > 500, withTurns > 50], `${compared} ${withTurns}`).toEqual([true, true]);
});
