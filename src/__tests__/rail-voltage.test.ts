// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #266 More voltage at 5 V or 3.3 V of the board than it takes: from a battery, an adapter, a regulator or the other rail
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, listBoards } from '../boards';
import { listWirableSharedNets } from '../core/board-nets';
import { addDiscretePart, assignPartPinNet, connectToJack, connectToShield, createEmptyCircuit, insertLeadParts, listShieldConnectors, measureCircuit, QUICK_SOURCES, resolvePartChoice } from '../core/circuit';
import { deriveWorkspace } from '../core/derive-workspace';
import { computeSupplies, getCompDef, railVoltageRule } from '../core/hardware';
import { computeSupplyStatuses, listModuleLoads, listRaisedRails } from '../core/power';
import { setLocale, setLocaleAsync } from '../i18n/index';
import { settingsStore } from '../store';
import type { BoardProfile, CircuitDocument } from '../types';
import { createDice, type Dice } from './design-record/dice';
import { designWith, warningsOf } from './helpers/design';
import { battery, circuitOf, motor, relay, resistor, terminal, type Placed } from './helpers/load-circuits';
import { showSupplyCard, summaryOf, textOf, warningsOfSource } from './helpers/supply-card';
import { resetArchEnv } from './helpers/test-env';

const KCOMP = BOARDS['kcomp-v2'];
const ESP32 = BOARDS['esp32-s3-devkit'];
const TINY = BOARDS.tinyarcbuddy;

/** 6 AA cells: 9 V, and 9.6 V when they are new. */
const nineVolts = (plus: string, minus = 'GND'): Placed => battery(plus, minus, { cells: 6 });
const adapter = (plus: string, volts: number): Placed => ['dc-adapter', { '+': plus, '-': 'GND' }, { volts }];
const fuse = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }];
const diode = (a: string, k: string): Placed => ['diode', { A: a, K: k }, { diodeType: '1N4007', forwardVoltageV: 0.7 }];
const button = (a: string, b: string): Placed => ['button', { '1': a, '2': b }];
const slide = (first: string, middle: string, second?: string): Placed => ['switch', { '1': first, '2': middle, ...(second ? { '3': second } : {}) }];
const regulator = (regModel: string, from: string, to: string): Placed => ['lm78xx', { IN: from, OUT: to, GND: 'GND' }, { regModel }];

const on = (board: BoardProfile, ...placed: ReadonlyArray<Placed>): CircuitDocument => ({ ...circuitOf(...placed), boardId: board.id });
/** `3V3 9.6 BT1 F1`: the rail, the voltage, where it comes from, and the parts on the way. */
const raisedIn = (board: BoardProfile, circuit: CircuitDocument, modulePinIds: ReadonlyArray<string> = []): string[] =>
  listRaisedRails(board, circuit, modulePinIds).map(({ net, volts, from, refs }) =>
    [net.id.replace('NET_', ''), volts.toFixed(1), 'part' in from ? from.part.refDes : from.rail.id.replace('NET_', ''), ...refs].join(' '));
const raised = (...placed: ReadonlyArray<Placed>): string[] => raisedIn(KCOMP, circuitOf(...placed));

beforeEach(() => { resetArchEnv('kcomp-v2'); setLocale('en'); settingsStore.applyPreset('professional', false); });

describe('too much voltage at a rail', () => {
  it.each<[string, string[], Placed[]]>([
    ['a battery straight at 3.3 V', ['3V3 9.6 BT1'], [nineVolts('3V3')]],
    ['an adapter', ['3V3 12.0 PS1'], [adapter('3V3', 12)]],
    ['three cells, also behind a fuse', ['3V3 4.8 BT1 F1'], [battery('BAT', 'GND', { cells: 3 }), fuse('BAT', '3V3')]],
    ['switch, fuse and diode, in this order', ['3V3 8.9 BT1 SW1 F1 D1'], [nineVolts('BAT'), slide('S', 'BAT'), fuse('S', 'F'), diode('F', '3V3')]],
    ['the jack at 5 V, and VIN at 5 V', ['5V 9.6 BT1 F1'], [nineVolts('DC_IN'), fuse('DC_IN', '5V')]],
    ['the jack, whose diode leads to VIN, and that at 5 V', ['5V 8.8 BT1 F1'], [nineVolts('DC_IN'), fuse('VIN', '5V')]],
    ['a battery at both rails', ['5V 9.6 BT1 F1', '3V3 9.6 BT1 F2'], [nineVolts('BAT'), fuse('BAT', '5V'), fuse('BAT', '3V3')]],
    ['two batteries in a row', ['3V3 6.4 BT2'], [battery('MID', 'GND', { cells: 2 }), battery('3V3', 'MID', { cells: 2 })]],
    ['a second battery the wrong way round in the lead', ['3V3 6.4 BT1 BT2'], [nineVolts('BAT'), battery('BAT', '3V3', { cells: 2 })]],
    ['a battery at 5 V, and that at 3.3 V', ['5V 9.6 BT1', '3V3 9.6 BT1 F1'], [nineVolts('5V'), fuse('5V', '3V3')]],
    ['a weak battery beside 5 V, which is stronger', ['3V3 4.3 5V D2 F1'], [battery('BAT', 'GND', { cells: 3 }), diode('BAT', 'X'), diode('5V', 'X'), fuse('X', '3V3')]],
    ['four cells behind a diode, which a button leads around', ['5V 6.4 BT1 SW1'], [battery('BAT'), diode('BAT', '5V'), button('BAT', '5V')]],
    ['a battery with its switch in the minus wire', ['3V3 9.6 BT1 F1'], [nineVolts('BAT', 'BACK'), slide('GND', 'BACK'), fuse('BAT', '3V3')]],
    ['two weak cells that stay there and hold the voltage of a stronger battery down', ['3V3 5.3 BT2 SW1'], [battery('3V3', 'GND', { cells: 2 }), nineVolts('BAT'), button('BAT', '3V3')]],
    ['a battery on top of the other rail', ['5V 6.5 BT1'], [battery('5V', '3V3', { cells: 2 })]],
    ['a button', ['3V3 9.6 BT1 SW1'], [nineVolts('BAT'), button('BAT', '3V3')]],
    ['a button beside a pull-up', ['3V3 9.6 BT1 SW1'], [nineVolts('BAT'), resistor('BAT', '3V3', 10_000), button('BAT', '3V3')]],
    ['a relay', ['3V3 9.6 BT1 K1'], [nineVolts('BAT'), relay('BAT', '3V3')]],
    ['the two contacts of one relay in a row', ['3V3 9.6 BT1 K1'], [nineVolts('BAT'), ['relay', { COM1: 'BAT', NO1: 'X', COM2: 'X', NO2: '3V3' }, { relayModel: 'finder4052' }]]],
    ['a PNP transistor', ['3V3 9.6 BT1 Q1'], [nineVolts('BAT'), ['pnp', { E: 'BAT', B: 'D6', C: '3V3' }]]],
    ['a resistor somebody took for enough', ['3V3 9.6 BT1 R1'], [nineVolts('BAT'), resistor('BAT', '3V3', 220)]],
    ['a MOSFET whose gate gets its voltage over a resistor', ['3V3 9.6 BT1 Q1'], [nineVolts('BAT'), battery('HIGH', 'BAT'), resistor('HIGH', 'G', 1000), ['nmos', { G: 'G', D: 'BAT', S: '3V3' }]]],
    ['a MOSFET in the minus wire whose gate hangs on 5 V over a resistor', ['3V3 9.6 BT1'], [nineVolts('3V3', 'BACK'), ['nmos', { G: 'G', D: 'BACK', S: 'GND' }], resistor('5V', 'G', 1000)]],
    ['a button beside a load that only another button switches on', ['3V3 9.6 BT1 SW1'], [nineVolts('BAT'), button('BAT', '3V3'), button('3V3', 'X'), resistor('X', 'GND', 47)]],
    ['a motor in between', ['3V3 9.6 BT1 J1'], [nineVolts('BAT'), terminal({ '1': 'BAT', '2': '3V3' }, 300)]]
  ])('%s', (_name, expected, placed) => {
    expect(raised(...placed)).toEqual(expected);
  });

  it.each<[string, string[], Placed[]]>([
    ['through a fuse', ['3V3 5.0 5V F1'], [fuse('3V3', '5V')]],
    ['through a diode, which still leaves too much', ['3V3 4.3 5V D1'], [diode('5V', '3V3')]],
    ['through a button', ['3V3 5.0 5V SW1'], [button('5V', '3V3')]],
    ['through a relay', ['3V3 5.0 5V K1'], [relay('5V', '3V3')]],
    ['while a button leads on to GND', ['3V3 5.0 5V F1'], [fuse('5V', '3V3'), button('3V3', 'GND')]]
  ])('5 V at 3.3 V %s', (_name, expected, placed) => {
    expect(raised(...placed)).toEqual(expected);
    expect(raisedIn(ESP32, on(ESP32, ...placed))).toEqual(expected);
  });

  it.each<[string, string[], Placed[]]>([
    ['behind a battery', ['3V3 5.0 U1'], [nineVolts('BAT'), regulator('LM7805', 'BAT', '3V3')]],
    ['at VIN, where nobody drew a source', ['3V3 5.0 U1'], [regulator('LM7805', 'VIN', '3V3')]],
    ['that makes 9 V, at 5 V', ['5V 9.0 U1 F1'], [regulator('LM7809', 'VIN', 'X'), fuse('X', '5V')]]
  ])('a regulator %s', (_name, expected, placed) => {
    expect(raised(...placed)).toEqual(expected);
  });
});

describe('this is not too much', () => {
  it.each<[string, Placed[]]>([
    ['two AA cells at 3.3 V', [battery('3V3', 'GND', { cells: 2 })]],
    ['four cells behind a diode at 5 V, beside a pull-up to 9 V', [battery('BAT'), diode('BAT', '5V'), nineVolts('HIGH'), resistor('HIGH', '5V', 10_000)]],
    ['four rechargeable cells at 5 V', [battery('5V', 'GND', { cells: 4, chemistry: 'nimh' })]],
    ['a battery at the jack', [nineVolts('DC_IN')]],
    ['a regulator for 5 V', [nineVolts('BAT'), regulator('LM7805', 'BAT', '5V')]],
    ['a regulator from 5 V to 3.3 V: too little arrives', [regulator('LM7805', '5V', '3V3')]],
    ['an adjustable regulator, which nobody knows the voltage of', [['lm317', { IN: '5V', OUT: '3V3', ADJ: 'ADJ' }]]],
    ['a diode from 3.3 V to 5 V', [diode('3V3', '5V')]],
    ['a diode the other way round', [nineVolts('BAT'), diode('3V3', 'BAT')]],
    ['a battery whose minus leads nowhere', [nineVolts('3V3', 'BACK')]],
    ['a switch that gives a load 5 V or 3.3 V', [slide('5V', 'X', '3V3'), terminal({ '1': 'X', '2': 'GND' }, 100)]],
    ['a pull-up, which the rail does not even notice', [nineVolts('BAT'), resistor('BAT', '3V3', 4700)]],
    ['a divider that somebody makes 3.3 V with', [nineVolts('BAT'), resistor('BAT', '3V3', 220), resistor('3V3', 'GND', 100)]],
    ['the same with one of two lamps, which a slide switch chooses', [nineVolts('BAT'), resistor('BAT', '3V3', 220), slide('X', '3V3', 'Y'), resistor('X', 'GND', 47), resistor('Y', 'GND', 47)]],
    ['a level shifter', [['nmos', { G: '3V3', S: 'D5', D: 'D6' }], resistor('3V3', 'D5', 1000), resistor('5V', 'D6', 1000), button('D5', 'D6')]],
    ['a divider that both rails hang on', [resistor('5V', 'M', 1000), resistor('M', '3V3', 1000), resistor('M', 'GND', 1000)]],
    ['a motor with its own battery and its MOSFET', [nineVolts('BAT'), ...motor('BAT', 'M', 300)]],
    ['VIN at 5 V: nobody knows what an adapter there would have', [fuse('VIN', '5V')]]
  ])('%s', (_name, placed) => {
    expect(raised(...placed)).toEqual([]);
  });

  it('without a circuit, or with the circuit of another board', () => {
    expect([listRaisedRails(KCOMP, null, []), listRaisedRails(ESP32, circuitOf(nineVolts('3V3')), [])]).toEqual([[], []]);
  });

  it('nothing the app wires itself: what suits the board stays silent, and what does not says SUP-03 already', () => {
    for (const board of Object.values(BOARDS)) {
      for (const choice of ['battery:4xAA', ...QUICK_SOURCES]) {
        const { partDefId, params } = resolvePartChoice(choice);
        const { doc, part } = addDiscretePart(createEmptyCircuit(board.id), partDefId, { params });
        const wired = [connectToJack(doc, board, part.id), ...listShieldConnectors(doc, board, part.id).map((c) => connectToShield(doc, board, part.id, c, 100))];
        for (const circuit of wired.flatMap((c) => [c, insertLeadParts(c, board, part.id, ['switch', 'fuse', 'diode'], 100)])) {
          const { supplies } = deriveWorkspace(designWith(board.id, { circuit }));
          expect(supplies.map((s) => s.raises), `${board.id} ${choice}`).toEqual([undefined]);
        }
      }
    }
  });
});

describe('the limit', () => {
  const limitsWith = (board: BoardProfile, sourceAt: (rail: string) => Placed[], modulePinIds: ReadonlyArray<string> = []): string[] =>
    ['5V', '3V3'].flatMap((rail) => listRaisedRails(board, on(board, ...sourceAt(rail)), modulePinIds).map(({ limitV }) => `${rail} ${limitV.toFixed(1)}`));
  const limitsAt = (board: BoardProfile, volts: number, modulePinIds: ReadonlyArray<string> = []): string[] => limitsWith(board, (rail) => [adapter(rail, volts)], modulePinIds);
  /** Two adapters with 12 V in a row. */
  const twice = (rail: string): Placed[] => [adapter('X', 12), ['dc-adapter', { '+': rail, '-': 'X' }, { volts: 12 }]];

  it('is that of the input at this rail, and 0.3 V above a rail that has none', () => {
    expect(limitsAt(KCOMP, 12)).toEqual(['5V 6.0', '3V3 3.6']);
    expect(limitsWith(ESP32, twice)).toEqual(['5V 20.0', '3V3 3.6']);
    expect(limitsAt(TINY, 12)).toEqual(['3V3 5.5']);
    expect([limitsAt(KCOMP, 5), limitsAt(KCOMP, 6), limitsAt(ESP32, 12), limitsAt(TINY, 5)]).toEqual([['3V3 3.6'], ['5V 6.0', '3V3 3.6'], ['3V3 3.6'], []]);
  });

  it('is lower at 5 V of the ESP32-S3 when a module hangs there, too', () => {
    expect(limitsAt(ESP32, 12, ['5V_L'])).toEqual(['5V 5.5', '3V3 3.6']);
    expect(limitsAt(ESP32, 12, ['3V3_L1'])).toEqual(['3V3 3.6']);
  });
});

describe('every board', () => {
  const RAISED = 'V, but up to 12.0 V arrive there from PS1 (12 V DC) through SW1. That can destroy the board and everything connected to it. Change the wiring before the board gets power.';
  // At an input of the board the lead ends, so there it is the report that says it (SUP-03)
  const RAILS: ReadonlyArray<[boardId: string, pinId: string, text: string]> = [
    ['kcomp-v2', 'PWR_5V', 'PS1 (12 V DC) delivers up to 12.0 V, but Pin +5V must stay below 6.0 V (ATmega328P). Use the DC jack.'],
    ['kcomp-v2', 'PWR_3V3', `+3.3V must stay below 3.6 ${RAISED}`],
    ['esp32-s3-devkit', '3V3_L1', `+3.3V must stay below 3.6 ${RAISED}`],
    ['tinyarcbuddy', 'VCC', 'PS1 (12 V DC) delivers up to 12.0 V, but Pin +3.3V must stay below 5.5 V (ATtiny85).']
  ];

  it('has a rail in the list below', () => {
    expect([...new Set(RAILS.map(([boardId]) => boardId))].sort()).toEqual(listBoards().map(({ id }) => id).sort());
  });

  it.each(RAILS)('%s: 12 V behind a button at %s, wired in the editor', (boardId, railPinId, text) => {
    const board = BOARDS[boardId];
    const ground = listWirableSharedNets(board).find(({ net }) => net.kind === 'gnd')!;
    const source = addDiscretePart(createEmptyCircuit(board.id), 'dc-adapter', { params: { volts: 12 } });
    const closing = addDiscretePart(source.doc, 'button');
    const atGnd = assignPartPinNet(closing.doc, board, source.part.id, '-', { kind: 'board-pin', boardPinId: ground.pinId });
    const atRail = assignPartPinNet(atGnd, board, closing.part.id, '2', { kind: 'board-pin', boardPinId: railPinId });
    const fromPlus = assignPartPinNet(atRail, board, source.part.id, '+', { kind: 'new-node' });
    const netId = fromPlus.parts.find((p) => p.id === source.part.id)!.pinNets['+'];
    const circuit = assignPartPinNet(fromPlus, board, closing.part.id, '1', { kind: 'net', netId });
    const [warning, ...others] = deriveWorkspace(designWith(board.id, { circuit })).warnings.filter((w) => w.text.includes('must stay below'));
    expect(warning).toMatchObject({ critical: true, text, target: { circuitPartId: source.part.id, panIfOffscreen: true } });
    expect(others).toEqual([]);
  });
});

describe('a random circuit', () => {
  const NETS = ['BAT', 'BAT', 'GND', '3V3', '3V3', 'A', 'B', 'C'];
  const makers: ReadonlyArray<(net: () => string) => Placed> = [
    (net) => fuse(net(), net()), (net) => diode(net(), net()), (net) => resistor(net(), net(), 10), (net) => resistor(net(), net(), 330), (net) => resistor(net(), net(), 10_000),
    (net) => button(net(), net()), (net) => slide(net(), net(), net()), (net) => battery(net(), net(), { cells: 2 })
  ];
  const randomParts = (dice: Dice): Placed[] => Array.from({ length: 1 + dice.below(5) }, () => dice.pick(makers)!(() => dice.pick(NETS)!));

  /** What the multimeter shows at the net in the worst position of all switches, with a load of 330 Ω there. */
  function measured(placed: ReadonlyArray<Placed>): number {
    // The multimeter takes 3.3 V as given, so the rail is a net like any other here
    const loose = [...placed, resistor('3V3', 'GND', 330)].map(([id, pins, params]): Placed =>
      [id, Object.fromEntries(Object.entries(pins).map(([pin, net]) => [pin, net === '3V3' ? 'RAIL' : net])), params]);
    const switches = loose.filter(([id]) => id === 'button' || id === 'switch');
    return Math.max(...Array.from({ length: 2 ** switches.length }, (_, choice) => {
      const isTurned = (p: Placed): boolean => Boolean(choice & (1 << switches.indexOf(p)));
      const wires = loose.flatMap((p): Placed[] => (p[0] === 'button' ? (isTurned(p) ? [fuse(p[1]['1'], p[1]['2'])] : [])
        : p[0] === 'switch' ? [fuse(p[1]['2'], p[1][isTurned(p) ? '3' : '1'])] : [p]));
      return measureCircuit(KCOMP, circuitOf(...wires.filter(([, pins]) => new Set(Object.values(pins)).size > 1))).nets.get('NET_RAIL')?.voltageV ?? 0;
    }));
  }

  it('is warned of exactly when the multimeter shows 3.6 V or more at the rail', () => {
    const counts = { raised: 0, fine: 0 };
    for (let seed = 1; seed <= 500; seed++) {
      const placed = [adapter('BAT', 9), ...randomParts(createDice(seed))];
      const highest = measured(placed);
      const isRaised = listRaisedRails(KCOMP, circuitOf(...placed), []).some(({ net }) => net.id === 'NET_3V3');
      expect(isRaised, `seed ${seed}: ${highest} V`).toBe(highest >= 3.6);
      counts[isRaised ? 'raised' : 'fine']++;
    }
    for (const count of Object.values(counts)) expect(count).toBeGreaterThan(100);
  });
});

describe('card and warnings', () => {
  const shown = (...placed: ReadonlyArray<Placed>): { card: HTMLElement; summary: string; warnings: string[] } => {
    const card = showSupplyCard(circuitOf(...placed));
    return { card, summary: summaryOf(card), warnings: warningsOfSource().map((w) => `${w.critical ? '!' : ''}${w.text}`) };
  };
  const END = 'That can destroy the board and everything connected to it. Change the wiring before the board gets power.';

  it('say the same of a battery that is not at an input of the board', () => {
    const text = `3V3 must stay below 3.6 V, but up to 9.6 V arrive there from BT1 (6× AA). ${END}`;
    const { card, summary, warnings } = shown(nineVolts('3V3'));
    expect([summary, card.className, warnings]).toEqual([text, 'supply-card is-bad', [`!${text}`]]);
  });

  it('say it of a battery at the jack, too, and keep the run time', () => {
    const text = `5V must stay below 6.0 V, but up to 8.8 V arrive there from BT1 (6× AA) through F1. ${END}`;
    const { card, summary, warnings } = shown(nineVolts('DC_IN'), fuse('VIN', '5V'));
    expect([summary, card.className, warnings[0]]).toEqual([text, 'supply-card is-bad', `!${text}`]);
    expect(card.querySelector('table')).not.toBeNull();
    expect([...card.querySelectorAll('.supply-findings li')].map(textOf)).toEqual(warnings.slice(1));
  });

  it('name every rail, the first one at the top of the card and the other one below', () => {
    // The lead ends at the jack, and two buttons lead past it
    const { card, summary, warnings } = shown(nineVolts('BAT'), fuse('BAT', 'DC_IN'), button('BAT', '5V'), button('BAT', '3V3'));
    expect(warnings.slice(0, 2)).toEqual([expect.stringMatching(/^!5V must stay below 6\.0 V.* through SW1\./), expect.stringMatching(/^!3V3 must stay below 3\.6 V.* through SW2\./)]);
    expect([summary, ...[...card.querySelectorAll('.supply-findings li')].map(textOf)]).toEqual(warnings.map((text) => text.replace(/^!/, '')));
  });

  it('leave it to SUP-03 at the input the lead ends at', () => {
    const { warnings } = shown(nineVolts('5V'));
    expect(warnings.filter((text) => text.includes('must stay below'))).toEqual([expect.stringMatching(/^!BT1 \(6× AA\) delivers up to 9\.6 V, but Pin 5V|^!BT1 \(6× AA\) delivers up to 9\.6 V, but Pin \+5V/)]);
    // The lead ends at 5 V with 5 V, and a button leads around the regulator
    const around = shown(nineVolts('BAT'), regulator('LM7805', 'BAT', '5V'), button('BAT', '5V'));
    expect(around.warnings).toContainEqual(expect.stringMatching(/^!5V must stay below 6\.0 V, but up to 9\.6 V arrive there from BT1 \(6× AA\) through SW1\./));
  });

  it('leave a rail to SUP-03 only where that names it: not another rail, and not when a servo is what cannot take the voltage', () => {
    const { warnings } = shown(nineVolts('5V'), fuse('5V', '3V3'));
    expect(warnings.filter((text) => text.includes('must stay below'))).toEqual([expect.stringContaining('delivers up to 9.6 V'), expect.stringMatching(/^!3V3 must stay below 3\.6 V/)].reverse());

    const circuit = circuitOf(nineVolts('BAT'), fuse('BAT', '5V'));
    const servo = { instanceId: 'inst_1', compId: 'sg90-180', pinMap: { PWM: 'D9', GND: 'PWR_GND1' }, supplyNets: { '5V': 'NET_BAT' } };
    const [status] = computeSupplies(designWith('kcomp-v2', { circuit }), 100, listModuleLoads([servo], getCompDef), listRaisedRails(KCOMP, circuit, []));
    expect(status.report!.findings.filter(({ id }) => id === 'SUP-03').map(({ load }) => load?.compId)).toEqual(['sg90-180']);
    expect(status.raises?.map(({ net }) => net.id)).toEqual(['NET_5V']);
  });

  it('name a short circuit that a button closes first, and the voltage while nobody presses it', () => {
    const { card, summary, warnings } = shown(nineVolts('BAT'), button('BAT', 'GND'), fuse('BAT', '3V3'));
    expect(warnings).toEqual([expect.stringMatching(/^!Short circuit as soon as .* SW1/), expect.stringMatching(/^!3V3 must stay below 3\.6 V/)]);
    expect([summary, textOf(card.querySelector('.supply-findings'))].map((text) => `!${text}`)).toEqual(warnings);
  });

  it('name only the source it comes from', () => {
    const { supplies } = deriveWorkspace(designWith('kcomp-v2', { circuit: circuitOf(battery('DC_IN'), nineVolts('3V3')) }));
    expect(supplies.map(({ refDes, raises }) => [refDes, raises?.map(({ net }) => net.id)])).toEqual([['BT1', undefined], ['BT2', ['NET_3V3']]]);
  });

  it('repeat nothing: a single finding stands only at the top of the card', () => {
    const { card, warnings } = shown(battery('DC_IN'));
    expect([warnings.length, card.querySelector('.supply-findings')]).toEqual([1, null]);
  });

  it('say nothing of a voltage while the battery is always shorted', () => {
    expect(shown(nineVolts('BAT'), fuse('BAT', 'GND'), fuse('BAT', '3V3')).warnings).toEqual([expect.stringMatching(/^!Short circuit through F1/)]);
  });

  it('find swapped wires at a rail that is no input', () => {
    const [status] = computeSupplyStatuses(KCOMP, circuitOf(nineVolts('GND', '3V3')), 100, []);
    expect(status.state).toBe('reversed');
    expect(shown(nineVolts('GND', '3V3')).warnings).toEqual(['!Plus and minus of BT1 are swapped. Change the two wires over before you plug in BT1.']);
  });

  it('a regulator and the other rail have no card: the warning leads to the part at the rail', () => {
    const circuit = circuitOf(fuse('5V', 'X'), diode('X', '3V3'));
    expect(deriveWorkspace(designWith('kcomp-v2', { circuit })).warnings.map(({ text }) => text)).toEqual([expect.stringMatching(/^3V3 must stay below 3\.6 V/)]);
    expect(warningsOf(designWith('kcomp-v2', { circuit }), [railVoltageRule])).toEqual([{
      critical: true, text: `3V3 must stay below 3.6 V, but up to 4.3 V arrive there from 5V through F1, D1. ${END}`, target: { pinId: undefined, circuitPartId: circuit.parts[1].id, panIfOffscreen: true }
    }]);
    const [ofRegulator] = warningsOf(designWith('kcomp-v2', { circuit: circuitOf(regulator('LM7805', 'VIN', '3V3')) }), [railVoltageRule]);
    expect(ofRegulator.text).toContain('up to 5.0 V arrive there from U1 (LM7805).');
    expect(warningsOf(designWith('kcomp-v2', { circuit: circuitOf(nineVolts('3V3')) }), [railVoltageRule])).toEqual([]);
  });

  it.each([
    ['de', '3V3 muss unter 3,6 V bleiben, von BT1 (6× AA) kommen dort aber bis zu 9,6 V an.', '3V3 muss unter 3,6 V bleiben, von BT1 (6× AA) kommen dort über F1 aber bis zu 9,6 V an.'],
    ['sq', '3V3 duhet të mbetet nën 3,6 V, por nga BT1 (6× AA) vijnë atje deri në 9,6 V.', '3V3 duhet të mbetet nën 3,6 V, por nga BT1 (6× AA) përmes F1 vijnë atje deri në 9,6 V.']
  ] as const)('in %s', async (lang, direct, byFuse) => {
    await setLocaleAsync(lang);
    expect(shown(nineVolts('3V3')).summary).toContain(direct);
    expect(shown(nineVolts('BAT'), fuse('BAT', '3V3')).summary).toContain(byFuse);
  });
});
