// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #247 A motor or a lamp at a connector is a load of its battery or adapter: card, warnings and lab sheet count it
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { connectCommonGround, connectModulesToShield, CORE_DISCRETE_PARTS, createEmptyCircuit, insertLeadParts, listModuleConnectors } from '../core/circuit';
import { getWouldBeLoad, supplyFindingText } from '../core/hardware';
import { computeSupplyStatuses, isConnector, kindOfPart, LOAD_CONNECTORS, LOAD_FIELD, pickOwnSupply } from '../core/power';
import { setLocale } from '../i18n/index';
import { settingsStore } from '../store';
import { addComponent } from '../store/project';
import type { CircuitDocument, SupplyReport, SupplyStatus } from '../types';
import { renderCircuitInspectorHtml } from '../ui/circuit/inspector-panel';
import { buildSupplyBomLines } from '../ui/modals/labsheet-supply';
import { listSupplyWires } from '../ui/modals/labsheet-wires';
import { battery, circuitOf, motor, relay, resistor, terminal, type Placed } from './helpers/load-circuits';
import { derive, state } from './helpers/project-state';
import { resetArchEnv } from './helpers/test-env';

const BOARD = BOARDS['kcomp-v2'];
const BASE_MA = BOARD.electrical.baseCurrentMa;

const fuse = (a: string, b: string, fuseModel = 'MF-R050'): Placed => ['fuse', { '1': a, '2': b }, { fuseModel }];
const switchBetween = (a: string, b: string): Placed => ['switch', { '2': a, '1': b }];
const adapter = (plus: string, minus = 'GND'): Placed => ['dc-adapter', { '+': plus, '-': minus }, { volts: 12, maxMa: 2000 }];
const TEN_NIMH = { cells: 10, chemistry: 'nimh' };

const statusesOf = (...placed: ReadonlyArray<Placed>): SupplyStatus[] => computeSupplyStatuses(BOARD, circuitOf(...placed), BASE_MA, []);
const loadsOf = (s: SupplyStatus): string[] => s.report?.connectorLoads.map((l) => `${l.ref} ${l.currentMa}`) ?? [];
const idsOf = (r: SupplyReport | undefined): string[] => (r?.findings ?? []).map((f) => f.id);
const textsOf = (s: SupplyStatus): string[] => s.report!.findings.map((f) => supplyFindingText(BOARD, s, s.report!, f));

beforeEach(() => { resetArchEnv('kcomp-v2'); setLocale('en'); });

describe('a battery that feeds only a motor at a connector', () => {
  it('names a fuse and cells that are too weak', () => {
    const [weakFuse] = statusesOf(adapter('BAT'), fuse('BAT', 'F'), switchBetween('F', 'VMOT'), ...motor('VMOT', 'M', 5000));
    expect([weakFuse.state, weakFuse.leadRefs, loadsOf(weakFuse)]).toEqual(['connected', ['F1', 'SW1'], ['J1 5000']]);
    expect(textsOf(weakFuse)).toEqual(['About 5000 mA needed, but the fuse F1 carries only 500 mA permanently. Choose a larger one.']);
    const [weakCells] = statusesOf(battery('BAT'), switchBetween('BAT', 'VMOT'), ...motor('VMOT', 'M', 9000));
    // Nothing about a share of the capacity (SUP-02), although the cells break down under this current
    expect(textsOf(weakCells)).toEqual(['BT1 (4× AA): about 9000 mA needed, suited for 500 mA at most.']);
  });

  it('says how long it lasts, but nothing about the voltage: which one the motor needs, nobody knows', () => {
    const [{ report }] = statusesOf(battery('BAT'), switchBetween('BAT', 'VMOT'), ...motor('VMOT', 'M', 300));
    expect(report).toMatchObject({ consumers: [], requiredV: 0, loadMa: 300, cleanShare: 1, findings: [], betterPack: null });
    expect(report!.input).toBeUndefined();
    expect(report!.runtime!.clean).toEqual(report!.runtime!.total);
    expect(statusesOf(adapter('VMOT'), ...motor('VMOT', 'M', 300))[0].report).toMatchObject({ runtime: null, findings: [], cleanShare: 1 });
  });

  it('knows the lead of a lamp although a relay beside the fuse is the shorter way: the relay does not switch it off', () => {
    const [status] = statusesOf(battery('BAT'), relay('BAT', 'OUT'), fuse('BAT', 'F'), fuse('F', 'OUT'), terminal({ '1': 'OUT', '2': 'GND' }, 300));
    expect([status.report!.connectorLoads[0].isSwitched, status.leadRefs]).toEqual([false, ['F1', 'F2']]);
  });

  it('a small resistor across the battery is no short circuit, and no way for a lamp with an open wire', () => {
    expect(loadsOf(statusesOf(battery('BAT'), resistor('BAT', 'GND', 10), terminal({ '1': 'BAT', '2': 'GND' }, 300))[0])).toEqual(['J1 300']);
    expect(statusesOf(battery('BAT'), resistor('BAT', 'GND', 10), terminal({ '1': 'BAT', '2': 'X' }, 300))[0].state).toBe('open');
  });

  it('counts a lamp that a signal pin switches to GND: the pin is its switch', () => {
    const [status] = statusesOf(battery('BAT'), terminal({ '1': 'BAT', '2': 'D5' }, 30));
    expect([status.state, status.leadRefs, loadsOf(status), idsOf(status.report)]).toEqual(['connected', [], ['J1 30'], []]);
    const [withMotor] = statusesOf(battery('BAT'), switchBetween('BAT', 'VMOT'), terminal({ '1': 'VMOT', '2': 'D5' }, 30), ...motor('VMOT', 'M', 300));
    expect([withMotor.report!.loadMa, loadsOf(withMotor)]).toEqual([330, ['J1 30', 'J2 300']]);
    // The jack of the board passes the current on to VIN
    expect(loadsOf(statusesOf(['dc-adapter', { '+': 'DC_IN', '-': 'GND' }, { volts: 9, maxMa: 1000 }], terminal({ '1': 'VIN', '2': 'D5' }, 30))[0])).toEqual(['J1 30']);
  });

  it('the way home over a pin needs the GND of the board', () => {
    const [status] = statusesOf(battery('BAT', 'BACK'), terminal({ '1': 'BAT', '2': 'D5' }, 30));
    expect([status.state, idsOf(status.report)]).toEqual(['no-gnd', ['SUP-07']]);
    expect(textsOf(status)[0]).toMatch(/^J1 and the board have no common GND: .* Connect minus of BT1 to GND\.$/);
    const [fused] = statusesOf(battery('BAT', 'BACK'), fuse('BACK', 'GND'), terminal({ '1': 'BAT', '2': 'D5' }, 30));
    expect([fused.state, fused.leadRefs]).toEqual(['connected', ['F1']]);
    // An LED strip with a data line at the same pin has its own way home
    const strip = terminal({ '1': 'BAT', '2': 'D5', '3': 'BACK' }, 1500);
    expect(statusesOf(battery('BAT', 'BACK'), strip, terminal({ '1': '5V', '2': 'D5' }, 30))[0].state).toBe('connected');
  });

  it('two motors add up, and two batteries feed only their own', () => {
    expect(loadsOf(statusesOf(battery('VMOT'), ...motor('VMOT', 'M1', 300), ...motor('VMOT', 'M2', 400))[0])).toEqual(['J1 300', 'J2 400']);
    const two = statusesOf(battery('A'), battery('B'), ...motor('A', 'M1', 300), ...motor('B', 'M2', 400));
    expect(two.map((s) => [s.refDes, loadsOf(s), s.report!.loadMa])).toEqual([['BT1', ['J1 300'], 300], ['BT2', ['J2 400'], 400]]);
  });

  it('a regulator on the way gets hot', () => {
    const [{ report }] = statusesOf(battery('BAT', 'GND', TEN_NIMH), ['lm78xx', { IN: 'BAT', OUT: 'OUT', GND: 'GND' }, { regModel: 'LM7805' }], terminal({ '1': 'OUT', '2': 'GND' }, 800));
    expect([report!.heat!.ref, report!.loadMa, idsOf(report)]).toEqual(['U1', 805, ['SUP-06', 'SUP-08']]);
  });

  it('a transistor or a relay switches it off as well as a switch, but is no part of the lead', () => {
    const [atMosfet] = statusesOf(battery('VMOT'), ...motor('VMOT', 'M', 300));
    expect([atMosfet.leadRefs, idsOf(atMosfet.report)]).toEqual([[], []]);
    const [always] = statusesOf(battery('BAT'), fuse('BAT', 'L'), terminal({ '1': 'L', '2': 'GND' }, 300));
    expect(textsOf(always)).toEqual(['The lead of BT1 has no switch: without it J1 always stays on the battery.']);
    const [one] = statusesOf(battery('BAT'), fuse('BAT', 'L', 'MF-R110'), terminal({ '1': 'L', '2': 'GND' }, 100), ...motor('L', 'M', 100));
    expect(idsOf(one.report)).toEqual(['SUP-08']);
  });
});

describe('the way home', () => {
  it('behind a relay the motor may have a circuit of its own, without the GND of the board', () => {
    const [status] = statusesOf(battery('BAT', 'BACK'), relay('BAT', 'OUT'), terminal({ '1': 'OUT', '2': 'BACK' }, 300));
    expect([status.state, loadsOf(status), idsOf(status.report)]).toEqual(['connected', ['J1 300'], []]);
  });

  it('at a MOSFET it needs the common GND, and the button makes it (SUP-07)', () => {
    const circuit = circuitOf(battery('VMOT', 'BACK'), ...motor('VMOT', 'M', 300));
    const [status] = computeSupplyStatuses(BOARD, circuit, BASE_MA, []);
    expect([status.state, textsOf(status)[0]]).toEqual(['no-gnd', expect.stringMatching(/^J1 and the board have no common GND: .* Connect minus of BT1 to GND\.$/)]);
    const [joined] = computeSupplyStatuses(BOARD, connectCommonGround(circuit, BOARD, status.partId, 'PWR_GND1'), BASE_MA, []);
    expect([joined.state, idsOf(joined.report)]).toEqual(['connected', []]);
  });

  it('a battery the wrong way round is named, one with an open circuit feeds nothing', () => {
    expect(statusesOf(battery('GND', 'VMOT'), ...motor('VMOT', 'M', 300))[0].state).toBe('reversed');
    expect(statusesOf(battery('VMOT'), terminal({ '1': 'VMOT', '2': 'M' }, 300))[0]).toMatchObject({ state: 'open' });
    // The brake contact alone joins one pole with plus and minus, the other one hangs in the air
    expect(statusesOf(battery('VMOT'), relay('OUT', 'VMOT', 'GND'), terminal({ '1': 'OUT', '2': 'X' }, 300))[0].report).toBeUndefined();
  });
});

describe('a battery that also feeds the board', () => {
  it('counts both, each where it flows', () => {
    const [{ report }] = statusesOf(battery('BAT', 'GND', TEN_NIMH), fuse('BAT', 'DC_IN'), ...motor('BAT', 'M', 1200));
    expect(report).toMatchObject({ loadMa: BASE_MA + 5 + 1200, limitedMa: BASE_MA + 5 + 1200, loadLimitMa: 2000 });
    expect(report!.input!.id).toBe('DC_JACK');
  });

  it('a motor at VIN hangs on the battery at the jack, behind the fuse in the cable', () => {
    const [{ report }] = statusesOf(battery('BAT', 'GND', TEN_NIMH), fuse('BAT', 'DC_IN'), ...motor('VIN', 'M', 1200));
    expect(report).toMatchObject({ limitedMa: BASE_MA + 5 + 1200, loadLimitMa: 500, loadLimitRef: 'F1' });
    expect(statusesOf(battery('BAT'), fuse('BAT', 'VIN'), ...motor('DC_IN', 'M', 1200)).flatMap(loadsOf)).toEqual([]);
  });

  it('what hangs on a rail of the board is no load of the battery itself', () => {
    const [status] = statusesOf(battery('BAT'), ['diode', { A: 'BAT', K: '5V' }], ...motor('5V', 'M', 300));
    expect([status.report!.input!.id, loadsOf(status)]).toEqual(['5V_PIN', []]);
  });

  it('beside a servo the servo decides about the voltage', async () => {
    await addComponent('sg90-180');
    const servo = getWouldBeLoad(state.active, state.active[0])!;
    const circuit = circuitOf(battery('VMOT'), ...motor('VMOT', 'M', 200));
    const [status] = computeSupplyStatuses(BOARD, circuit, BASE_MA, [], [{ ...servo, netId: 'NET_VMOT' }]);
    expect(status.report).toMatchObject({ requiredV: 4.8, loadMa: 380, betterPack: null });
    // Only the servo has a limit, and only the servo has no switch: J1 hangs on a MOSFET
    expect(textsOf(status)).toEqual([
      expect.stringMatching(/^BT1 \(4× AA\) stays above 4\.8 V .* After that Angle Servo Motor \(0–180°\) gets weaker\.$/),
      'The lead of BT1 has no switch: without it Angle Servo Motor (0–180°) always stays on the battery.'
    ]);
    // A battery that only turns a motor is not offered to a servo
    const [motorOnly] = computeSupplyStatuses(BOARD, circuit, BASE_MA, []);
    expect(pickOwnSupply(circuit, [motorOnly], servo)).toBeNull();
    expect(pickOwnSupply(circuit, [status], servo)).toEqual({ supply: status, plusNet: 'NET_VMOT' });
  });
});

describe('a connector without a current', () => {
  const waiting = (...placed: ReadonlyArray<Placed>): string | undefined => statusesOf(...placed)[0].waitsFor;

  it('is named, unless it is the plug of the battery or only measures', () => {
    expect(waiting(battery('BAT'), terminal({ '1': 'BAT', '2': 'GND' }), switchBetween('BAT', 'VMOT'), ...motor('VMOT', 'M', 0))).toBe('J2');
    expect(waiting(battery('BAT'), terminal({ '1': 'BAT', '2': 'GND' }), switchBetween('BAT', 'VMOT'))).toBeUndefined();
    expect(waiting(battery('BAT'), resistor('BAT', 'MEAS', 100), terminal({ '1': 'MEAS', '2': 'GND' }))).toBeUndefined();
    expect(waiting(battery('VMOT'), ...motor('VMOT', 'M1', 0), ...motor('VMOT', 'M2', 300))).toBeUndefined();
  });

  it('the connectors for a load are those with the field', () => {
    const withField = CORE_DISCRETE_PARTS.filter((d) => d.paramsSchema.some((p) => p.key === LOAD_FIELD.key)).map((d) => d.id);
    expect(withField.sort()).toEqual([...LOAD_CONNECTORS].sort());
  });

  it('the kind of every part of the library is known without loading it', () => {
    for (const { id, modelKind } of CORE_DISCRETE_PARTS) expect(kindOfPart({}, id), id).toBe(modelKind);
  });

  it('current can come in at every connector of the library, and at one the project brings along', () => {
    const [terminalDef] = CORE_DISCRETE_PARTS.filter((d) => d.id === 'terminal');
    const doc: CircuitDocument = { ...createEmptyCircuit(BOARD.id), customParts: [{ ...terminalDef, id: 'my-plug' }, { ...terminalDef, id: 'my-chip', modelKind: 'ic-generic' }] };
    const [part] = circuitOf(terminal({ '1': 'BAT' })).parts;
    const connectors = [...CORE_DISCRETE_PARTS, ...doc.customParts!].filter((d) => isConnector(doc, { ...part, partDefId: d.id })).map((d) => d.id);
    expect(connectors).toEqual([...CORE_DISCRETE_PARTS.filter((d) => d.modelKind === 'connector').map((d) => d.id), 'my-plug']);
  });
});

describe('card, warnings and lab sheet', () => {
  const cardOf = (circuit: CircuitDocument, refDes = 'BT1'): HTMLElement => {
    state.circuit = circuit;
    const host = document.createElement('div');
    host.innerHTML = String(renderCircuitInspectorHtml(state, derive().supplies, circuit.parts.find((p) => p.refDes === refDes)!.id, null));
    return host.querySelector<HTMLElement>('.supply-card')!;
  };
  const summary = (card: HTMLElement): string => (card.querySelector('summary') ?? card.querySelector('div'))!.textContent!.trim();

  beforeEach(() => { settingsStore.applyPreset('professional', false); });

  it('the card says what the battery feeds and for how long, without a column for a limit', () => {
    const card = cardOf(circuitOf(battery('BAT'), switchBetween('BAT', 'VMOT'), ...motor('VMOT', 'M', 300)));
    expect(summary(card)).toMatch(/^Feeds J1, lasts about \d+ to \d+ hours\.$/);
    expect(card.classList.contains('is-ok')).toBe(true);
    expect([...card.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual(['Full', 'Empty']);
    expect(card.querySelector('tbody')!.textContent).not.toMatch(/[✓✗]/);
    expect(card.textContent).toMatch(/J1: up to 300 mA/);
    expect(card.textContent).toMatch(/Empty after .*Calculated with the largest current/s);
    expect(card.textContent).not.toMatch(/limit/i);
  });

  it('an adapter has no run time, and a measured current is no estimate', () => {
    const plugged = cardOf(circuitOf(adapter('VMOT'), ...motor('VMOT', 'M', 300)), 'PS1');
    expect(summary(plugged)).toBe('Feeds J1.');
    expect(plugged.textContent).not.toMatch(/battery lasts/);
    expect(cardOf(circuitOf(battery('VMOT', 'GND', { cells: 4, measuredMa: 120 }), ...motor('VMOT', 'M', 300))).textContent).not.toMatch(/largest current/);
  });

  it('without a current the card says where the battery leads', () => {
    expect(summary(cardOf(circuitOf(battery('VMOT'), ...motor('VMOT', 'M', 0))))).toBe('Leads to J1. How much the load there draws is not entered yet.');
    expect(summary(cardOf(circuitOf(battery('VMOT'))))).toBe('Not connected to the board yet.');
  });

  it('the warnings name it, and the way out is on the card', () => {
    state.circuit = circuitOf(adapter('BAT'), fuse('BAT', 'VMOT'), ...motor('VMOT', 'M', 5000));
    expect(derive().warnings.map((w) => [w.text, w.target?.circuitPartId])).toContainEqual([expect.stringMatching(/^About 5000 mA needed, but the fuse F1/), state.circuit.parts[0].id]);
  });

  it('puts a plug on the Shield, with a switch when there is none', () => {
    const direct = circuitOf(battery('BAT'), fuse('BAT', 'L'), terminal({ '1': 'L', '2': 'GND' }, 300));
    const id = direct.parts[0].id;
    expect(listModuleConnectors(direct, BOARD, id, [])).toEqual(['jst-xh', 'terminal', 'dc-jack']);
    const next = connectModulesToShield(direct, BOARD, id, 'jst-xh', []);
    expect(next.parts.map((p) => p.refDes)).toEqual(['BT1', 'F1', 'J1', 'J2', 'SW1']);
    const [status] = computeSupplyStatuses(BOARD, next, BASE_MA, []);
    expect([status.state, [...status.leadRefs].sort(), loadsOf(status), idsOf(status.report)]).toEqual(['connected', ['F1', 'SW1'], ['J1 300'], []]);
    const switched = insertLeadParts(direct, BOARD, id, ['switch']);
    expect(connectModulesToShield(switched, BOARD, id, 'terminal', []).parts.filter((p) => p.partDefId === 'switch')).toHaveLength(1);
  });

  it('the lab sheet says whose battery it is, lists its lead and both wires', () => {
    state.circuit = circuitOf(battery('BAT'), switchBetween('BAT', 'VMOT'), ...motor('VMOT', 'M', 300));
    const { supplies } = derive();
    const lines = buildSupplyBomLines(state.circuit, supplies);
    expect([...new Set(lines.map((l) => l.source))]).toEqual(['BT1 (J1)', 'SW1']);
    const wiresOf = (circuit: CircuitDocument): string[][] =>
      listSupplyWires({ board: BOARD, circuit, supplies: computeSupplyStatuses(BOARD, circuit, BASE_MA, []) }).map((w) => [w.item, w.pin, w.dest]);
    expect(wiresOf(state.circuit)[0]).toEqual(['BT1 (4× AA)', '+', 'SW1 2']);
    expect(wiresOf(circuitOf(battery('VMOT'), ...motor('VMOT', 'M', 300)))[0]).toEqual(['BT1 (4× AA)', '+', 'J1 1']);
  });
});
