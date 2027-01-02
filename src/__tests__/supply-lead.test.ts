// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #276 The card calculates with a plain lead: fuse, switch, diode and regulator in a row. At anything else it says where it stops
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { deriveWorkspace } from '../core/derive-workspace';
import { getWouldBeLoad } from '../core/hardware';
import { computeSupplyStatuses, findSourceConnector } from '../core/power';
import { CORE_DISCRETE_PARTS, insertLeadParts } from '../core/circuit';
import { setLocale, setLocaleAsync } from '../i18n/index';
import { settingsStore } from '../store';
import { addComponent } from '../store/project';
import type { SupplyLoad, SupplyStatus } from '../types';
import { listSupplyWires } from '../ui/modals/labsheet-wires';
import { battery, circuitOf, diode, fuse, motor, relay, resistor, slide, terminal, to5V, type Placed } from './helpers/load-circuits';
import { derive, state } from './helpers/project-state';
import { showSupplyCard, summaryOf, textOf, warningsOfSource, wireFirstModule } from './helpers/supply-card';
import { resetArchEnv } from './helpers/test-env';

const BOARD = BOARDS['kcomp-v2'];
const BASE_MA = BOARD.electrical.baseCurrentMa;
const SERVO_MA = 180;

const cells = (n: number, plus = 'BAT', minus = 'GND'): Placed => battery(plus, minus, { cells: n });
const lm317 = (from: string, to: string): Placed => ['lm317', { IN: from, OUT: to, ADJ: 'ADJ' }];
const inCable = ([partDefId, pins, params]: Placed): Placed => [partDefId, pins, { ...params, place: 'cable' }];
const nmos = (d: string, s: string): Placed => ['nmos', { G: 'D5', D: d, S: s }];

let servo: SupplyLoad;
const servoAt = (net: string): SupplyLoad[] => [{ ...servo, netId: `NET_${net}`, groundNets: ['NET_GND'] }];
const statusOf = (placed: ReadonlyArray<Placed>, loads: ReadonlyArray<SupplyLoad> = []): SupplyStatus => computeSupplyStatuses(BOARD, circuitOf(...placed), BASE_MA, [], loads)[0];
/** The same circuit with its parts in two orders: the result never depends on it. */
function statusesOf(placed: ReadonlyArray<Placed>, loads: ReadonlyArray<SupplyLoad> = []): SupplyStatus[] {
  const circuit = circuitOf(...placed);
  return [circuit.parts, [...circuit.parts].reverse()].map((parts) => computeSupplyStatuses(BOARD, { ...circuit, parts }, BASE_MA, [], loads).find((s) => s.refDes === 'BT1')!);
}
/** `connected DC_JACK 1 servo`: the state, the input of the board and the modules it feeds. */
const fedBy = ({ state: lead, report }: SupplyStatus): string =>
  [lead, ...(report?.input ? [report.input.id] : []), ...(report?.consumers.length ? [`${report.consumers.length} servo`] : [])].join(' ');

beforeEach(async () => {
  resetArchEnv('kcomp-v2');
  setLocale('en');
  settingsStore.applyPreset('professional', false);
  await addComponent('sg90-180');
  servo = getWouldBeLoad(state.active, state.active[0])!;
});

describe('a plain lead', () => {
  it.each<[string, string[], Placed[]]>([
    ['fuse, switch, diode', ['F1', 'SW1', 'D1'], [cells(8), fuse('BAT', 'A'), slide('B', 'A'), diode('B', 'VIN')]],
    ['and a regulator', ['F1', 'SW1', 'U1'], [cells(8), fuse('BAT', 'A'), slide('B', 'A'), ['lm78xx', { IN: 'B', OUT: 'VIN', GND: 'GND' }, { regModel: 'LM7809' }]]],
    ['switch and fuse in the minus wire', ['SW1', 'F1'], [cells(8, 'VIN', 'BACK'), slide('BACK', 'X'), fuse('X', 'GND')]],
    ['its plug is no part of it', ['F1'], [cells(8), terminal({ '1': 'BAT', '2': 'GND' }), fuse('BAT', 'VIN')]],
    ['nor behind a fuse in the cable', ['F1', 'D1'], [cells(8), inCable(fuse('BAT', 'X')), terminal({ '1': 'X', '2': 'GND' }), diode('X', 'VIN')]],
    ['a capacitor carries no steady current', ['F1'], [cells(8), fuse('BAT', 'VIN'), ['capacitor-ceramic', { '1': 'BAT', '2': 'GND' }]]]
  ])('%s', (_name, leadRefs, placed) => {
    for (const status of statusesOf(placed)) {
      expect([fedBy(status), status.leadRefs, status.stopsAt]).toEqual(['connected EXT_HEADER', leadRefs, undefined]);
    }
  });

  it('feeds the board and a servo, each where the current leaves', () => {
    const { report, leadRefs } = statusOf([cells(8), fuse('BAT', 'F'), diode('F', 'VIN'), to5V('F', 'VM')], servoAt('VM'));
    expect([leadRefs, report!.consumers[0].nominalV, report!.loadMa - report!.ownMa]).toEqual([['F1', 'D1', 'U1'], 5, BASE_MA + SERVO_MA]);
  });
});

it('the plug of a source: any connector of the library or of the project, straight at it or behind its cable', () => {
  const [terminalDef] = CORE_DISCRETE_PARTS.filter((d) => d.id === 'terminal');
  const customParts = [{ ...terminalDef, id: 'my-plug' }, { ...terminalDef, id: 'my-chip', modelKind: 'ic-generic' as const }];
  const plugs = [...CORE_DISCRETE_PARTS, ...customParts].filter(({ id, pins: [plus, minus] }) => {
    if (!minus) return false;
    const circuit = circuitOf(cells(4), inCable(fuse('BAT', 'F')), terminal({ '1': 'F', '2': 'GND' }));
    const parts = circuit.parts.map((p) => (p.partDefId === 'terminal' ? { ...p, partDefId: id, pinNets: { [plus.id]: 'NET_F', [minus.id]: 'NET_GND' } } : p));
    return findSourceConnector({ ...circuit, parts, customParts }, parts[0]) !== undefined;
  }).map(({ id }) => id);
  expect(plugs).toEqual([...CORE_DISCRETE_PARTS.filter((d) => d.modelKind === 'connector').map((d) => d.id), 'my-plug']);
});

it('a fuse the app puts in front of the plug hangs in the cable, and the lab sheet sends the plus wire there', () => {
  const plugged = circuitOf(cells(4, 'VM'), terminal({ '1': 'VM', '2': 'GND' }));
  const { parts } = insertLeadParts(plugged, BOARD, plugged.parts[0].id, ['fuse', 'switch'], 0, servoAt('VM'));
  expect(parts.slice(2).map((p) => [p.refDes, p.params.place])).toEqual([['F1', 'cable'], ['SW1', 'cable']]);
  wireFirstModule({ '5V': 'VM' });
  state.circuit = { ...plugged, parts };
  const { supplies } = derive();
  expect([fedBy(supplies[0]), supplies[0].stopsAt]).toEqual(['connected 1 servo', undefined]);
  expect(listSupplyWires({ board: BOARD, circuit: state.circuit, supplies }).map(({ pin, dest }) => `${pin} ${dest}`)).toEqual(['+ F1 1', '− J1 2']);
});

describe('what the app does not calculate is named, and nothing is claimed about it', () => {
  it.each<[string, string, string[] | undefined, Placed[], string?]>([
    ['a relay before the board', 'open', ['K1'], [cells(8), relay('BAT', 'VIN')]],
    ['a button before the board', 'open', ['SW1'], [cells(8), ['button', { '1': 'BAT', '2': 'VIN' }]]],
    ['a transistor before a servo', 'open', ['Q1'], [cells(4), ['pnp', { E: 'BAT', B: 'B', C: 'VM' }]], 'VM'],
    ['an LM317 behind a fuse', 'open', ['U1'], [cells(8), fuse('BAT', 'F'), lm317('F', 'VIN')]],
    ['a regulator without its ground', 'open', ['U1'], [cells(8), ['lm78xx', { IN: 'BAT', OUT: 'VIN' }]]],
    ['a diode the wrong way round', 'open', ['D1'], [cells(8), diode('VIN', 'BAT')]],
    ['a resistor', 'open', ['R1'], [cells(8), resistor('BAT', 'VIN', 10)]],
    ['a motor with its MOSFET, at the only battery', 'open', ['J1', 'D1'], [cells(4), ...motor('BAT', 'M')]],
    ['a motor beside a servo', 'connected 1 servo', ['J1', 'D1'], [cells(4, 'VM'), ...motor('VM', 'M')], 'VM'],
    ['a lamp at a second connector, behind the fuse of the board', 'connected EXT_HEADER', ['J2'],
      [cells(8), terminal({ '1': 'BAT', '2': 'GND' }), fuse('BAT', 'VIN'), terminal({ '1': 'VIN', '2': 'GND' })]],
    ['a motor at a connector between fuse and diode: the fuse lies on the Shield, so this is no plug', 'connected EXT_HEADER', ['J1'],
      [cells(8), fuse('BAT', 'X'), terminal({ '1': 'X', '2': 'GND' }), diode('X', 'VIN')]],
    ['a second battery in parallel', 'connected EXT_HEADER', ['BT2'], [cells(8, 'VIN'), cells(8, 'VIN')]],
    ['a second battery in series', 'open', ['BT2'], [cells(4, 'VIN', 'MID'), cells(4, 'MID')]],
    ['a transistor in the minus wire', 'open', ['Q1'], [cells(8, 'VIN', 'BACK'), nmos('BACK', 'GND')]],
    ['a shunt in the minus wire', 'open', ['R1'], [cells(8, 'VIN', 'BACK'), resistor('BACK', 'GND', 0.1)]],
    ['a signal pin', 'open', ['D5'], [cells(1), fuse('BAT', 'D5')]],
    ['what hangs at 5 V belongs to the board', 'connected 5V_PIN', undefined, [cells(4), diode('BAT', '5V'), ...motor('5V', 'M')]]
  ])('%s', (_name, fed, stopsAt, placed, net) => {
    for (const status of statusesOf(placed, net ? servoAt(net) : [])) {
      expect([fedBy(status), status.stopsAt && [...status.stopsAt].sort()]).toEqual([fed, stopsAt && [...stopsAt].sort()]);
    }
  });

});

describe('two ways to the same place (#275)', () => {
  it.each<[string, Placed[]]>([
    ['a fuse beside a diode', [cells(8), fuse('BAT', 'VIN'), diode('BAT', 'VIN')]],
    ['two fuses beside each other', [cells(8), fuse('BAT', 'VIN'), fuse('BAT', 'VIN')]],
    ['a ring of three', [cells(8), fuse('BAT', 'A'), fuse('A', 'VIN'), slide('VIN', 'BAT')]],
    ['to VIN and to the jack', [cells(8), fuse('BAT', 'VIN'), fuse('BAT', 'DC_IN')]]
  ])('%s: nobody knows which one the current takes, so nothing is calculated, in any order of the parts', (_name, placed) => {
    const [one, other] = statusesOf(placed);
    expect([one.state, one.report, one.stopsAt!.length > 1]).toEqual(['open', undefined, true]);
    expect([other.state, other.report, [...other.stopsAt!].sort()]).toEqual(['open', undefined, [...one.stopsAt!].sort()]);
  });

  it('behind a way of its own the servo is still judged', () => {
    for (const status of statusesOf([cells(4), fuse('BAT', 'VM'), fuse('BAT', 'X'), diode('BAT', 'X')], servoAt('VM'))) {
      expect([fedBy(status), [...status.stopsAt!].sort()]).toEqual(['connected 1 servo', ['D1', 'F2']]);
    }
  });
});

describe('the card', () => {
  const named = (ref: string): string => `From ${ref} on the app does not calculate: what hangs there is missing in this card.`;

  it('says it in gray when it can calculate nothing, without a warning', () => {
    const card = showSupplyCard(circuitOf(cells(8), fuse('BAT', 'F'), relay('F', 'VIN')));
    expect([textOf(card), card.className, warningsOfSource()]).toEqual([named('K1'), 'supply-card', []]);
  });

  it('says it below what it does know', () => {
    const card = showSupplyCard(circuitOf(cells(6), fuse('BAT', 'F'), diode('F', 'VIN'), relay('F', 'X')));
    expect(summaryOf(card)).not.toContain('does not calculate');
    expect(textOf(card)).toContain(named('K1'));
    expect(textOf(card).split('does not calculate')).toHaveLength(2);
  });

  it.each([
    ['de', 'Ab K1 rechnet die App nicht weiter: Was dort hängt, fehlt in dieser Karte.'],
    ['sq', 'Nga K1 e tutje aplikacioni nuk llogarit: ajo që është lidhur atje mungon në këtë kartë.']
  ] as const)('in %s', async (lang, text) => {
    await setLocaleAsync(lang);
    expect(textOf(showSupplyCard(circuitOf(cells(8), relay('BAT', 'VIN'))))).toBe(text);
  });

  it('a connector has no field for the current of a load', () => {
    const { parts } = circuitOf(terminal({ '1': 'BAT', '2': 'GND' }), ['jst-xh', { '1': 'BAT' }], ['pin-header', { '1': 'BAT' }]);
    expect(parts.map((p) => 'loadMa' in p.params)).toEqual([false, false, false]);
  });
});

describe('a servo at 5 V or 3.3 V of the circuit (#272)', () => {
  const usbMa = (supplyNets: Record<string, string>, ...placed: Placed[]): number => {
    wireFirstModule(supplyNets);
    state.circuit = circuitOf(...placed);
    return derive().usbCurrent.total;
  };

  it('counts at USB as much as at the 5 V pin of the board', () => {
    const atPin = deriveWorkspace(state).usbCurrent;
    expect(atPin.total).toBe(BASE_MA + SERVO_MA);
    expect(usbMa({ '5V': '5V' }, terminal({ '1': '5V', '2': 'GND' }))).toBe(atPin.total);
    expect(derive().usbCurrent.lines.at(-1)).toMatchObject({ amount: SERVO_MA, target: { instanceId: state.active[0].instanceId } });
    expect(usbMa({ '5V': 'VM' }, slide('VM', '5V'))).toBe(atPin.total);
  });

  it('but not with a battery of its own, nor where the app does not know', () => {
    expect(usbMa({ '5V': 'VM' }, battery('VM'))).toBe(BASE_MA);
    expect(usbMa({ '5V': 'VM' }, relay('5V', 'VM'))).toBe(BASE_MA);
  });

  it('with a battery at the jack it is part of the board, and heats its regulator like one at the pin', () => {
    const reportWith = (): unknown => {
      const { loadMa, heat, consumers } = derive().supplies[0].report!;
      return [loadMa, heat, consumers.length];
    };
    state.circuit = circuitOf(cells(8, 'DC_IN'));
    const atPin = reportWith();
    usbMa({ '5V': '5V' }, cells(8, 'DC_IN'));
    expect(reportWith()).toEqual(atPin);
  });

  it('a battery at the 5 V pin delivers it with the current of the board, once', () => {
    expect(usbMa({ '5V': '5V' }, cells(4), diode('BAT', '5V'))).toBe(BASE_MA);
    const { supplies: [{ report }], currentBudget } = derive();
    expect([report!.loadMa, report!.consumers.length, currentBudget.total]).toEqual([BASE_MA + SERVO_MA, 1, BASE_MA + SERVO_MA]);
  });
});
