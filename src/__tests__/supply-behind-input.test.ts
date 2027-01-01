// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #269 A servo or a motor driver that gets its current over the board: a battery at the jack feeds `VIN` through D2, and 5 V through IC4 as well
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import { listLoadCurrents, syncHardwareAndCircuitToShield } from '../core/circuit';
import { getWouldBeLoad, supplyFindingText, syncModulesWithCircuit } from '../core/hardware';
import { listInputsBehind } from '../core/board-nets';
import { computeSupplyStatuses, listModuleLoads, pickOwnSupply } from '../core/power';
import { getCompDef } from '../core/hardware/catalog-queries';
import { setLocale } from '../i18n/index';
import { settingsStore } from '../store';
import { addComponent } from '../store/project';
import type { BoardProfile, CircuitDocument, SupplyLoad, SupplyStatus } from '../types';
import { pinDestination } from '../ui/modals/labsheet-wires';
import { createDice, type Dice } from './design-record/dice';
import { fixedContacts, netsFrom, slideSettings, type Contact } from './helpers/contacts';
import { battery, circuitOf, relay, terminal, type Pins, type Placed } from './helpers/load-circuits';
import { derive, state } from './helpers/project-state';
import { showSupplyCard, summaryOf, textOf, warningsOfSource } from './helpers/supply-card';
import { resetArchEnv } from './helpers/test-env';

const BOARD = BOARDS['kcomp-v2'];
const BOARD_MA = 45;
/** What IC4 needs for itself. */
const OWN_MA = 5;

const cells = (n: number, plus = 'DC_IN', minus = 'GND'): Placed => battery(plus, minus, { cells: n });
const fuse = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }, { fuseModel: 'MF-R050' }];
const DIODE_V = 0.35;
const diode = (a: string, k: string, diodeType = '1N5819'): Placed => ['diode', { A: a, K: k }, { diodeType }];
const slide = (a: string, b: string): Placed => ['switch', { '1': a, '2': b }];

let servo: SupplyLoad;
const servoAt = (net: string, ground = 'GND'): SupplyLoad[] => [{ ...servo, netId: `NET_${net}`, groundNets: [`NET_${ground}`] }];
const statusesOf = (loads: ReadonlyArray<SupplyLoad>, ...placed: ReadonlyArray<Placed>): SupplyStatus[] => computeSupplyStatuses(BOARD, circuitOf(...placed), BOARD_MA, [], loads);
const idsOf = ({ report }: SupplyStatus): string[] => (report?.findings ?? []).map(({ id, load }) => (load ? `${id} ${load.compId}` : id));
/** `8.2 8.8 strong`: the voltage at the servo, with a fresh battery, and what the app thinks of it. */
const atServo = ({ report }: SupplyStatus): string[] => (report?.consumers ?? []).map(({ nominalV, freshV, fit }) => `${nominalV} ${freshV} ${fit}`);
/** The servo of the project hangs on this net of the circuit. */
function wireServo(supplyNets: Record<string, string>): void {
  const [inst] = state.active;
  const pinMap = Object.fromEntries(Object.entries(inst.pinMap).filter(([pin]) => !(pin in supplyNets)));
  state.active[0] = { ...inst, pinMap, supplyNets: Object.fromEntries(Object.entries(supplyNets).map(([pin, net]) => [pin, `NET_${net}`])) };
}

beforeEach(async () => {
  resetArchEnv('kcomp-v2');
  setLocale('en');
  settingsStore.applyPreset('professional', false);
  await addComponent('sg90-180');
  servo = getWouldBeLoad(state.active, state.active[0])!;
});

it('what an input passes on, over which parts of the board', () => {
  const passedOn = Object.values(BOARDS).flatMap((board) => (board.powerInputs ?? []).flatMap((from) =>
    listInputsBehind(board, from).map(({ netId, passed }) => `${board.id}: ${from.id} → ${netId} over ${passed.map(({ ref }) => ref).join(' ')}`)));
  expect(passedOn).toEqual([
    'kcomp-v2: DC_JACK → NET_VIN over D2',
    'kcomp-v2: DC_JACK → NET_5V over D2 IC4 S4',
    'kcomp-v2: EXT_HEADER → NET_5V over IC4 S4'
  ]);
  // Two inputs with a regulator each have nothing to do with each other, however many parts they pass
  const [jack, pin] = BOARD.powerInputs!;
  const apart: BoardProfile = { ...BOARD, powerInputs: [jack, { ...pin, stages: [{ kind: 'linear-regulator', ref: 'IC9', outV: 5, dropoutV: 2 }] }] };
  expect([listInputsBehind(apart, jack), listInputsBehind(apart, undefined)]).toEqual([[], []]);
});

describe('a servo at VIN and a battery at the jack', () => {
  it.each([
    [4, '5.2 5.6 ok', ['SUP-01']],
    [6, '8.2 8.8 strong', ['SUP-03 sg90-180']],
    [8, '11.2 12 strong', ['SUP-03 sg90-180']]
  ] as const)('with %i AA the servo gets what D2 leaves of it', (n, expected, findings) => {
    const [status] = statusesOf(servoAt('VIN'), cells(n));
    expect([atServo(status), idsOf(status)]).toEqual([[expected], findings]);
    expect(status.report).toMatchObject({ input: { id: 'DC_JACK' }, loadMa: BOARD_MA + OWN_MA + 180, stallMa: 600 });
  });

  it('has the run time of both, and not that of the board alone', () => {
    const [[alone], [both]] = [statusesOf([], cells(8)), statusesOf(servoAt('VIN'), cells(8))];
    expect(both.report!.runtime!.total.to).toBeLessThan(alone.report!.runtime!.total.to / 3);
  });

  it('IC4 gets no hotter: the current of the servo leaves before it', () => {
    const [[alone], [both]] = [statusesOf([], cells(8)), statusesOf(servoAt('VIN'), cells(8))];
    expect(both.report!.heat).toEqual(alone.report!.heat);
  });

  it('card and warning say it in words, with the voltage at the servo', () => {
    wireServo({ '5V': 'VIN' });
    const card = showSupplyCard(circuitOf(cells(6)));
    const text = 'BT1 (6× AA) delivers 8.2 V, and up to 8.8 V when fresh. Angle Servo Motor (0–180°) takes 6.0 V at most.';
    expect([summaryOf(card), card.className]).toEqual([text, 'supply-card is-bad']);
    expect(textOf(card)).toContain('Angle Servo Motor (0–180°): 4.8 to 6.0 V allowed, 8.2 V here');
    expect(warningsOfSource().map(({ critical, text: said }) => [critical, said])).toContainEqual([true, text]);
  });

  it('a driver takes more, so here nothing is wrong with the voltage', async () => {
    resetArchEnv('kcomp-v2');
    for (const id of ['tb6612fng', 'dc-motor']) await addComponent(id);
    const driver = { ...state.active[0], supplyNets: { M_VM: 'NET_VIN', M_GND: 'NET_GND' } };
    const [status] = statusesOf(listModuleLoads([driver, state.active[1]], getCompDef), cells(8));
    expect(status.report!.consumers.map(({ compId, nominalV, fit }) => [compId, nominalV, fit])).toEqual([['tb6612fng', 11.2, 'ok']]);
    // The motor is made for 6 V
    expect(idsOf(status)).toContain('SUP-03 tb6612fng');
    expect(supplyFindingText(BOARD, status, status.report!, status.report!.findings[0])).toContain('11.2');
  });

  it('names what has to be fitted, and not the D2 of the board', () => {
    const [plain] = statusesOf(servoAt('VIN'), cells(8));
    expect(plain.leadRefs).toEqual([]);
    const [full] = statusesOf(servoAt('OUT'), cells(8, 'BAT'), fuse('BAT', 'F'), diode('F', 'D'), diode('D', 'DC_IN', '1N4007'), slide('OUT', 'VIN'));
    // Here D2 is in the circuit as well, behind another one of 0.35 V: it takes 0.7 V, and that of the board 0.8 V
    expect([full.leadRefs, atServo(full)]).toEqual([['F1', 'D1', 'D2', 'SW1'], ['10.15 10.95 strong']]);
    expect(statusesOf(servoAt('OUT'), cells(8), diode('VIN', 'D'), diode('D', 'OUT'))[0].leadRefs).toEqual(['D1', 'D2']);
  });

  it('a fuse in the lead carries the board and the servo, one behind VIN only the servo', () => {
    const limitOf = (...placed: Placed[]): unknown => {
      const { limitedMa, loadLimitRef } = statusesOf(servoAt('OUT'), ...placed)[0].report!;
      return [limitedMa, loadLimitRef];
    };
    const adapter = (plus: string): Placed => ['dc-adapter', { '+': plus, '-': 'GND' }, { volts: 9, maxMa: 2000 }];
    expect(limitOf(adapter('BAT'), fuse('BAT', 'DC_IN'), slide('VIN', 'OUT'))).toEqual([BOARD_MA + OWN_MA + 180, 'F1']);
    expect(limitOf(adapter('DC_IN'), fuse('VIN', 'OUT'))).toEqual([180, 'F1']);
  });

  it('a relay behind VIN switches it, as it does without the board in between', () => {
    const [behind] = statusesOf(servoAt('X'), cells(8), relay('VIN', 'X'));
    expect(behind.report!.consumers[0].isSwitched).toBe(true);
    expect([behind.leadRefs, behind.report!.switchedBy]).toEqual([[], undefined]);
  });

  it('a relay that gives the current to either the board or the servo: they take turns', () => {
    const [status] = statusesOf(servoAt('X'), cells(8, 'BAT'), relay('BAT', 'DC_IN', 'X'));
    expect(status.report).toMatchObject({ takesTurns: true, loadMa: 180 + OWN_MA });
    const [together] = statusesOf(servoAt('VIN'), cells(8, 'BAT'), relay('BAT', 'DC_IN', 'X'));
    expect(together.report).toMatchObject({ takesTurns: false, loadMa: 180 + OWN_MA + BOARD_MA });
  });

  it('without the minus wire both are named, and a servo with a ground of its own', () => {
    expect(idsOf(statusesOf(servoAt('VIN'), cells(8, 'DC_IN', 'BACK'))[0])).toContain('SUP-07');
    const [lost] = statusesOf(servoAt('VIN', 'X'), cells(8));
    expect([lost.state, idsOf(lost)[0]]).toEqual(['no-gnd', 'SUP-07 sg90-180']);
  });

  it('behind an LM317 nobody knows the voltage: it is named, and the servo is not judged', () => {
    const [status] = statusesOf(servoAt('X'), cells(8), ['lm317', { IN: 'VIN', OUT: 'X', ADJ: 'ADJ' }]);
    expect([status.unknownBehind, atServo(status), status.report!.loadMa]).toEqual([['U1'], [], BOARD_MA + OWN_MA]);
  });
});

describe('which way counts', () => {
  it('a plus wire that gets to VIN itself does not lead over D2', () => {
    expect(atServo(statusesOf(servoAt('VIN'), cells(6, 'BAT'), fuse('BAT', 'DC_IN'), fuse('BAT', 'VIN'))[0])).toEqual(['9 9.6 strong']);
  });

  it('beside a wire to VIN nothing takes the way over IC4 and back from 5 V: servo and lamp hang on the battery', () => {
    const [status] = statusesOf(servoAt('VIN'), cells(6, 'BAT'), fuse('BAT', 'VIN'), fuse('5V', 'VIN'), terminal({ '1': 'VIN', '2': 'GND' }, 100));
    expect([atServo(status), status.report!.connectorLoads.map(({ ref, currentMa }) => [ref, currentMa])]).toEqual([['9 9.6 strong'], [['J1', 100]]]);
  });

  it('a switch beside D2 brings the whole voltage while it is closed', () => {
    expect(atServo(statusesOf(servoAt('VIN'), cells(6), slide('DC_IN', 'VIN'))[0])).toEqual(['9 9.6 strong']);
    expect(atServo(statusesOf(servoAt('VIN'), cells(6), relay('DC_IN', 'VIN'))[0])).toEqual(['8.2 8.8 strong']);
  });

  it('a longer way without a relay comes before one over the jack with a relay', () => {
    const long = [slide('P', 'BAT'), fuse('P', 'Q'), fuse('Q', 'R'), fuse('R', 'VIN')];
    expect(atServo(statusesOf(servoAt('VIN'), cells(6, 'BAT'), relay('BAT', 'DC_IN'), ...long)[0])).toEqual(['9 9.6 strong']);
  });

  it('a battery at VIN does not feed a servo at the jack', () => {
    expect(atServo(statusesOf(servoAt('DC_IN'), cells(6, 'VIN'))[0])).toEqual([]);
  });

  it('each of two batteries feeds it over its own way', () => {
    expect(statusesOf(servoAt('VIN'), cells(6), cells(4, 'BAT'), diode('BAT', 'VIN')).map((s) => [s.refDes, ...atServo(s)]))
      .toEqual([['BT1', '8.2 8.8 strong'], ['BT2', '5.65 6.05 ok']]);
  });

  it('a battery that feeds the board as well is not offered to another servo', () => {
    const loads = servoAt('VIN');
    const circuit = circuitOf(cells(4));
    expect(pickOwnSupply(circuit, computeSupplyStatuses(BOARD, circuit, BOARD_MA, [], loads), servo)).toBeNull();
  });

  it('on a board without an input behind another one nothing changes', () => {
    for (const [boardId, plus] of [['esp32-s3-devkit', '5V'], ['tinyarcbuddy', '3V3']] as const) {
      const circuit: CircuitDocument = { ...circuitOf(battery(plus, 'GND', { cells: 3, chemistry: 'nimh' })), boardId };
      const ofNet = (net: string): string[] => atServo(computeSupplyStatuses(BOARDS[boardId], circuit, BOARD_MA, [], servoAt(net))[0]);
      expect([ofNet(plus), ofNet(plus === '5V' ? '3V3' : '5V')], boardId).toEqual([[expect.stringMatching(/^3\.6 /)], []]);
    }
  });
});

describe('a servo at 5 V behind the regulator of the board', () => {
  it.each(['DC_IN', 'VIN'])('gets 5 V from a battery at %s, and its current heats IC4', (input) => {
    const [[alone], [both]] = [statusesOf([], cells(8, input)), statusesOf(servoAt('5V'), cells(8, input))];
    expect([atServo(both), both.report!.loadMa]).toEqual([['5 5 ok'], BOARD_MA + OWN_MA + 180]);
    expect(both.report!.heat!.watts).toBeCloseTo(alone.report!.heat!.watts * (BOARD_MA + 180) / BOARD_MA, 6);
    expect(idsOf(both)).toContain('SUP-06');
    expect(both.leadRefs).toEqual([]);
  });

  it('counts as much as the same servo at a pin of the board', () => {
    const report = (): unknown => {
      state.circuit = circuitOf(cells(8));
      const { report: r } = derive().supplies[0];
      return [r!.loadMa, r!.heat, r!.runtime!.total];
    };
    const atPin = report();
    wireServo({ '5V': '5V' });
    expect(report()).toEqual(atPin);
  });
});

describe('what follows from it', () => {
  it('the Shield knows the voltage behind VIN', () => {
    const netsOf = (plus: string, ...placed: Placed[]): string[] => {
      wireServo({ '5V': plus });
      return syncHardwareAndCircuitToShield({ board: BOARD, catalog: CATALOG, activeModules: state.active, circuit: circuitOf(...placed), includeOffBoard: true, existingShield: null }).doc.nets
        .filter((n) => n.ownSupply).map((n) => `${n.label} ${n.nominalVoltageV}V`).sort();
    };
    expect(netsOf('OUT', cells(6), slide('VIN', 'OUT'))).toEqual(['OUT 8.2V']);
    expect(netsOf('OUT', cells(6, 'BAT'), fuse('BAT', 'F'), diode('F', 'DC_IN'), slide('VIN', 'OUT'))).toEqual(['BAT 9V', 'F 9V', 'OUT 7.85V']);
    expect(netsOf('X', cells(6), relay('5V', 'X'))).toEqual(['X 5V']);
    // While the relay leads to the jack, the way from VIN to the servo is open
    const inTurns: Placed = ['relay', { COM1: 'BAT', NO1: 'DC_IN', COM2: 'VIN', NC2: 'OUT' }, { relayModel: 'finder4052' }];
    expect(netsOf('OUT', cells(6, 'BAT'), inTurns)).toEqual([]);
    expect(netsOf('OUT', cells(6, 'BAT'), ['lm317', { IN: 'BAT', OUT: 'DC_IN', ADJ: 'ADJ' }], slide('VIN', 'OUT'))).toEqual([]);
  });

  it('the servo stays at VIN when the battery moves to the jack, and goes back to the board without one', () => {
    wireServo({ '5V': 'VIN' });
    const lostAfter = (before: ReadonlyArray<Placed>, after: ReadonlyArray<Placed>): string[] => syncModulesWithCircuit(state, circuitOf(...before), circuitOf(...after)).map(({ id }) => id);
    const other = terminal({ '1': 'VIN', '2': 'GND' });
    expect([lostAfter([cells(6, 'VIN')], [cells(6), other]), state.active[0].supplyNets]).toEqual([[], { '5V': 'NET_VIN' }]);
    expect([lostAfter([cells(6), other], [other]), state.active[0].supplyNets]).toEqual([['sg90-180'], undefined]);
    // 5 V is there without a battery, too: the servo takes a pin of the board again
    wireServo({ '5V': '5V' });
    expect(lostAfter([cells(4, '5V')], [cells(6), terminal({ '1': '5V', '2': 'GND' })])).toEqual(['sg90-180']);
  });

  it('the lab sheet sends both wires of the servo to the board, because the battery has a plug', () => {
    const rowsOf = (...placed: Placed[]): string[] => {
      state.circuit = circuitOf(...placed);
      const ctx = { board: BOARD, circuit: state.circuit, supplies: derive().supplies };
      return ['5V', 'GND'].map((pin) => pinDestination(state.active[0], pin, ctx));
    };
    wireServo({ '5V': 'VIN', GND: 'GND' });
    expect(rowsOf(cells(6), terminal({ '1': 'VIN', '2': 'GND' }))).toEqual(['VIN', 'GND']);
    expect(rowsOf(cells(6, 'VIN'))).toEqual(['BT1 + (6× AA)', 'BT1 − (6× AA)']);
    // Of two batteries the one that has a wire there
    expect(rowsOf(cells(6), cells(4, 'VIN'))).toEqual(['BT2 + (4× AA)', 'BT2 − (4× AA)']);
    wireServo({ '5V': 'X', GND: 'GND' });
    expect(rowsOf(cells(4, 'BAT'), relay('BAT', 'X'))).toEqual(['X', 'BT1 − (4× AA)']);
  });
});

describe('random circuits', () => {
  const NETS = ['BAT', 'DC_IN', 'DC_IN', 'VIN', 'VIN', '5V', 'X', 'Y', 'GND'];
  const DROPS: Readonly<Record<string, (volts: number) => number>> = {
    'NET_DC_IN NET_VIN': (v) => v - 0.8,
    'NET_VIN NET_5V': (v) => Math.min(5, v - 2)
  };
  function rollPart(dice: Dice): Placed {
    const pins = (...names: string[]): Pins => Object.fromEntries(names.map((name) => [name, dice.pick(NETS)!]));
    return dice.pick<() => Placed>([() => ['switch', pins('1', '2', '3')], () => ['fuse', pins('1', '2')], () => ['fuse', pins('1', '2')], () => ['diode', pins('A', 'K')]])!();
  }
  /** Every voltage that can arrive at a net, over any way, while the slide switches stand like this. */
  function voltagesAt(circuit: CircuitDocument, contacts: ReadonlyArray<Contact>, goal: string): number[] {
    const diodes = circuit.parts.filter((p) => p.partDefId === 'diode').map(({ pinNets }) => `${pinNets.A} ${pinNets.K}`);
    const steps = [
      ...[...contacts, ...fixedContacts(circuit.parts, 'fuse')].map(([from, to]) => ({ from, to, behind: (v: number) => v })),
      ...diodes.map((at) => ({ from: at.split(' ')[0], to: at.split(' ')[1], behind: (v: number) => v - DIODE_V })),
      ...Object.entries(DROPS).map(([at, behind]) => ({ from: at.split(' ')[0], to: at.split(' ')[1], behind }))
    ];
    const out: number[] = [];
    const walk = (net: string, volts: number, passed: ReadonlyArray<string>): void => {
      if (net === goal) out.push(Math.round(volts * 100) / 100);
      if (net !== 'NET_GND') for (const { from, to, behind } of steps) if (from === net && to && !passed.includes(to)) walk(to, behind(volts), [...passed, to]);
    };
    walk('NET_BAT', 9, ['NET_BAT']);
    return out;
  }

  it('the card counts the servo when the current gets there in any position of the switches, with a voltage that can arrive', () => {
    const dice = createDice(269);
    const counts = { overBoard: 0, atWire: 0, nothing: 0 };
    for (let i = 0; i < 1500; i++) {
      const net = dice.pick(['VIN', 'VIN', '5V', 'X', 'Y'])!;
      const circuit = circuitOf(cells(6, 'BAT'), ...Array.from({ length: 1 + dice.below(4) }, () => rollPart(dice)));
      const settings = slideSettings(circuit.parts).map((contacts) => ({
        arriving: voltagesAt(circuit, contacts, `NET_${net}`), isShorted: voltagesAt(circuit, contacts, 'NET_GND').length > 0
      }));
      if (settings.some(({ isShorted }) => isShorted)) continue;
      const [status] = computeSupplyStatuses(BOARD, circuit, BOARD_MA, [], servoAt(net));
      const volts = settings.flatMap(({ arriving }) => arriving);
      const name = JSON.stringify([net, circuit.parts.map(({ partDefId, pinNets }) => [partDefId, pinNets])]);
      const consumers = status.report?.consumers ?? [];
      expect(consumers.length, name).toBe(volts.length > 0 ? 1 : 0);
      // The card and the Shield agree on it
      expect(listLoadCurrents(BOARD, circuit, 0, servoAt(net)).get('NET_BAT') ?? 0, name).toBe(consumers.length * 600);
      for (const { nominalV } of consumers) expect(volts, name).toContain(nominalV);
      const byWire = slideSettings(circuit.parts).some((contacts) => netsFrom('NET_BAT', [...contacts, ...fixedContacts(circuit.parts, 'fuse', 'diode')]).has(`NET_${net}`));
      counts[consumers.length === 0 ? 'nothing' : byWire ? 'atWire' : 'overBoard']++;
    }
    for (const count of Object.values(counts)) expect(count, JSON.stringify(counts)).toBeGreaterThan(30);
  });
});
