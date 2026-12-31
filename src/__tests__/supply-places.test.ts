// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #249 Where the button "Connect to BT1" puts a servo or a motor driver: only where the current of the source arrives
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { connectCommonGround, wireModuleSource } from '../core/circuit';
import { getWouldBeLoad } from '../core/hardware';
import { computeSupplyStatuses, pickOwnSupply } from '../core/power';
import { addComponent, changeProject } from '../store/project';
import type { CircuitDocument, SupplyLoad } from '../types';
import { planOwnSupply, type OwnSupplyPlan } from '../ui/circuit/module-supply-actions';
import { battery, circuitOf, motor, relay, terminal, type Placed } from './helpers/load-circuits';
import { derive, state } from './helpers/project-state';
import { resetArchEnv } from './helpers/test-env';

const BOARD = BOARDS['kcomp-v2'];
const NIMH = { cells: 4, chemistry: 'nimh' };
const NINE_VOLTS = { cells: 6 };

const fuse = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }, { fuseModel: 'MF-R050' }];
const diode = (a: string, k: string): Placed => ['diode', { A: a, K: k }];
const to5V = (from: string, to: string): Placed => ['lm78xx', { IN: from, OUT: to, GND: 'GND' }, { regModel: 'LM7805' }];
/** A slide switch: the current comes in the middle and leaves at one of the two contacts. */
const slide = (com: string, first: string, second?: string): Placed => ['switch', { '2': com, '1': first, ...(second ? { '3': second } : {}) }];

let servo: SupplyLoad;
let driver: SupplyLoad;

beforeEach(async () => {
  resetArchEnv('kcomp-v2');
  await addComponent('sg90-180');
  await addComponent('tb6612fng');
  [servo, driver] = state.active.map((inst) => getWouldBeLoad(state.active, inst)!);
});

/** The source and the net the app proposes for `load`, while others hang on the nets in `there`. */
function placeFor(load: SupplyLoad, there: ReadonlyArray<readonly [SupplyLoad, string]>, ...placed: ReadonlyArray<Placed>): string | null {
  const circuit = circuitOf(...placed);
  const loads = there.map(([other, net], i) => ({ ...other, instanceId: `other_${i}`, netId: `NET_${net}` }));
  const choice = pickOwnSupply(circuit, computeSupplyStatuses(BOARD, circuit, BOARD.electrical.baseCurrentMa, [], loads), load);
  return choice && `${choice.supply.refDes} ${choice.plusNet?.replace('NET_', '') ?? 'open'}`;
}

describe('a source that feeds a servo already', () => {
  it.each<[string, string, Placed[]]>([
    ['a motor with its flyback diode', 'VMOT', [battery('VMOT'), ...motor('VMOT', 'M', 300)]],
    ['a diode against swapped wires', 'VMOT', [battery('VMOT'), diode('GND', 'VMOT')]],
    ['a lamp behind a fuse of its own', 'VMOT', [battery('VMOT'), fuse('VMOT', 'LAMP'), terminal({ '1': 'LAMP', '2': 'GND' }, 300)]],
    ['a switch that has GND at its other contact', 'VMOT', [battery('BAT'), ['switch', { '1': 'BAT', '2': 'VMOT', '3': 'GND' }]]],
    ['a lamp at the first contact of the same switch', 'VMOT', [battery('BAT'), slide('BAT', 'LAMP', 'VMOT'), terminal({ '1': 'LAMP', '2': 'GND' }, 300)]]
  ])('%s: the next one joins the first', (_name, net, placed) => {
    expect(placeFor(servo, [[servo, net]], ...placed)).toBe(`BT1 ${net}`);
  });

  it('takes the net with the right voltage: 9 V for a motor driver, 5 V behind the regulator for a servo', () => {
    const circuit = [battery('BAT', 'GND', NINE_VOLTS), to5V('BAT', 'V5')];
    expect(placeFor(servo, [[driver, 'BAT'], [servo, 'V5']], ...circuit)).toBe('BT1 V5');
    expect(placeFor(driver, [[servo, 'V5'], [driver, 'BAT']], ...circuit)).toBe('BT1 BAT');
    expect(placeFor(servo, [[driver, 'BAT']], ...circuit)).toBeNull();
  });

  it('is no choice when it feeds the board, too', () => {
    expect(placeFor(servo, [[servo, 'BAT']], battery('BAT'), diode('BAT', '5V'))).toBeNull();
  });

  it('is no choice when the same servo is too weak there: the card would call that an error', () => {
    expect(placeFor(servo, [[servo, 'VMOT']], battery('VMOT', 'GND', NIMH))).toBe('BT1 VMOT');
    expect(placeFor(servo, [[servo, 'VMOT']], battery('BAT', 'GND', NIMH), diode('BAT', 'VMOT'))).toBeNull();
  });
});

describe('a source that feeds nothing yet', () => {
  it('takes the servo at the far end of its lead', () => {
    expect(placeFor(servo, [], ['battery', {}, { cells: 4 }])).toBe('BT1 open');
    expect(placeFor(servo, [], battery('BAT'), terminal({ '1': 'BAT', '2': 'GND' }), slide('F', 'VMOT'), fuse('BAT', 'F'))).toBe('BT1 VMOT');
    expect(placeFor(servo, [], battery('BAT', 'GND', NINE_VOLTS), to5V('BAT', 'V5'))).toBe('BT1 V5');
    expect(placeFor(servo, [], battery('BAT', 'GND', NIMH), diode('BAT', 'VMOT'))).toBeNull();
  });

  it('is still free when its switch has GND at the other contact, and nothing leads on from there', () => {
    expect(placeFor(servo, [], battery('BAT'), ['switch', { '1': 'BAT', '2': 'VMOT', '3': 'GND' }], slide('D5', 'GND'))).toBe('BT1 VMOT');
  });

  it('is not free with a motor, a protection diode or the board on its wire', () => {
    expect(placeFor(servo, [], battery('VMOT'), ...motor('VMOT', 'M', 0))).toBeNull();
    expect(placeFor(servo, [], battery('VMOT'), diode('GND', 'VMOT'))).toBeNull();
    expect(placeFor(servo, [], battery('BAT'), slide('BAT', 'D5'))).toBeNull();
    expect(placeFor(servo, [], battery('GND', 'BAT'))).toBeNull();
  });

  it('stands behind one that feeds a servo already', () => {
    expect(placeFor(servo, [[servo, 'VMOT']], ['battery', {}, { cells: 4 }], battery('VMOT'))).toBe('BT2 VMOT');
  });
});

describe('the minus wire', () => {
  const minusNets = (...others: ReadonlyArray<Placed>): Array<string | undefined> => {
    const own = wireModuleSource(circuitOf(...others), BOARD, { gndPinId: 'PWR_GND1' });
    const doc = circuitOf(battery('VMOT'), ...others);
    return [own?.minusNet, wireModuleSource(doc, BOARD, { partId: doc.parts[0].id, plusNet: 'NET_VMOT', gndPinId: 'PWR_GND1' })?.minusNet];
  };

  it('ends at GND, not behind a switch or a diode between GND and a signal pin', () => {
    expect(minusNets(slide('D5', 'GND'))).toEqual(['NET_GND', 'NET_GND']);
    expect(minusNets(diode('GND', 'D5'))).toEqual(['NET_GND', 'NET_GND']);
  });

  it('ends at GND also when something else hangs on it', () => {
    const doc = circuitOf(battery('VMOT', 'BACK'), slide('BACK', 'GND'), fuse('BACK', 'LAMP'));
    expect(wireModuleSource(doc, BOARD, { partId: doc.parts[0].id, plusNet: 'NET_VMOT', gndPinId: 'PWR_GND1' })?.minusNet).toBe('NET_GND');
  });

  it('SUP-07 joins the minus with GND, never the relay output behind a flyback diode: that would short the battery', () => {
    const doc = circuitOf(battery('VMOT', 'BACK'), relay('VMOT', 'OUT'), terminal({ '1': 'OUT', '2': 'BACK' }, 300), diode('BACK', 'OUT'));
    const pins = Object.fromEntries(connectCommonGround(doc, BOARD, doc.parts[0].id, 'PWR_GND1').parts.map((p) => [p.refDes, p.pinNets]));
    expect(pins).toMatchObject({ BT1: { '-': 'NET_GND' }, K1: { NO: 'NET_OUT' }, J1: { '1': 'NET_OUT', '2': 'NET_GND' }, D1: { A: 'NET_GND', K: 'NET_OUT' } });
  });
});

describe('the button in the module card', () => {
  const planFor = (n: number): OwnSupplyPlan | null => planOwnSupply({
    design: state, supplies: derive().supplies, inst: state.active[n], moduleBounds: null, boardBounds: { minX: 0, minY: 0, maxX: 100, maxY: 100 }, cards: [], gridStep: 10
  });
  const useCircuit = (circuit: CircuitDocument, ...nets: ReadonlyArray<string>): void => {
    changeProject((p) => {
      p.circuit = circuit;
      nets.forEach((net, i) => { p.active[i].supplyNets = { '5V': `NET_${net}` }; delete p.active[i].pinMap['5V']; });
    });
  };

  beforeEach(async () => {
    resetArchEnv('kcomp-v2');
    await addComponent('sg90-180');
    await addComponent('sg90-180');
  });

  it('wires the second servo to the first one, not to the MOSFET of the motor', () => {
    useCircuit(circuitOf(battery('VMOT'), ...motor('VMOT', 'M', 300)), 'VMOT');
    expect(planFor(1)).toMatchObject({ refDes: 'BT1', plusNet: 'NET_VMOT', minusNet: 'NET_GND' });
  });

  it('leaves a servo that is wired where it is', () => {
    useCircuit(circuitOf(battery('BAT'), slide('BAT', 'VMOT')), 'BAT', 'VMOT');
    expect([planFor(0), planFor(1)]).toEqual([null, null]);
  });
});
