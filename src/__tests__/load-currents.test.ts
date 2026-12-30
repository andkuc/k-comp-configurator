// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #234 The current of a motor or a lamp at a connector: which nets carry it, and what the Shield does with that
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import { addDiscretePart, createEmptyCircuit, listLoadCurrents, syncHardwareAndCircuitToShield, updateDiscretePartParams } from '../core/circuit';
import { analyzeIpc2221Traces, getDefaultTraceWidthForNet } from '../core/shield';
import { setLocale } from '../i18n/index';
import { settingsStore } from '../store';
import type { CircuitDocument, CircuitNetDef, CircuitPartInstance, ShieldDocument, ShieldNetDef } from '../types';
import { renderCircuitInspectorHtml } from '../ui/circuit/inspector-panel';
import { derive, state, useBoard } from './helpers/project-state';

const BOARD = BOARDS['kcomp-v2'];
const BOARD_NETS: Readonly<Record<string, CircuitNetDef['kind']>> = { GND: 'gnd', '5V': 'power', D5: 'signal', D6: 'signal' };
type Pins = CircuitPartInstance['pinNets'];
type Placed = readonly [partDefId: string, pins: Pins, params?: CircuitPartInstance['params']];

/** Net names without `NET_`; those of `BOARD_NETS` are the ones of the board. */
function circuitOf(...placed: ReadonlyArray<Placed>): CircuitDocument {
  const id = (net: string): string => `NET_${net}`;
  const doc = placed.reduce((d, [partDefId, pins, params]) =>
    addDiscretePart(d, partDefId, { params, pinNets: Object.fromEntries(Object.entries(pins).map(([pin, net]) => [pin, id(net)])) }).doc, createEmptyCircuit(BOARD.id));
  const names = [...new Set(placed.flatMap(([, pins]) => Object.values(pins)))];
  return {
    ...doc,
    nets: names.map((name) => ({ id: id(name), label: name, kind: BOARD_NETS[name] ?? 'signal', scope: BOARD_NETS[name] ? 'board' : 'circuit-internal', boardPinIds: [] }))
  };
}
const currents = (...placed: ReadonlyArray<Placed>): Record<string, number> =>
  Object.fromEntries([...listLoadCurrents(circuitOf(...placed))].map(([net, ma]) => [net.slice(4), ma]));

const battery = (plus: string, minus = 'GND'): Placed => ['battery', { '+': plus, '-': minus }];
const terminal = (pins: Pins, loadMa = 0): Placed => ['terminal', pins, { pinCount: Object.keys(pins).length, loadMa }];
const resistor = (a: string, b: string, resistanceOhm: number): Placed => ['resistor', { '1': a, '2': b }, { resistanceOhm }];
/** A motor between `plus` and a MOSFET to `source`, with its flyback diode. */
const motor = (plus: string, drain: string, loadMa: number, source = 'GND'): Placed[] => [
  terminal({ '1': plus, '2': drain }, loadMa),
  ['diode', { A: drain, K: plus }],
  ['nmos', { G: 'D5', D: drain, S: source }]
];
const relay = (com: string, no: string, nc?: string): Placed => ['relay', { COIL1: '5V', COIL2: 'KD', COM: com, NO: no, ...(nc ? { NC: nc } : {}) }];

describe('the nets on the way of a load', () => {
  it('a motor at a MOSFET: from the battery through switch and fuse to the terminal, and the drain', () => {
    const lead: Placed[] = [battery('BAT'), ['switch', { '1': 'BAT', '2': 'SW' }], ['fuse', { '1': 'SW', '2': 'VMOT' }]];
    const gate: Placed[] = [resistor('D5', 'G', 220), resistor('G', 'GND', 10_000)];
    expect(currents(...lead, ...gate, ...motor('VMOT', 'M', 1500))).toEqual({ BAT: 1500, SW: 1500, VMOT: 1500, M: 1500 });
  });

  it('two motors: the common nets carry both, each drain only its own', () => {
    expect(currents(battery('BAT'), ['switch', { '1': 'BAT', '2': 'VMOT' }], ...motor('VMOT', 'M1', 1500), ...motor('VMOT', 'M2', 700)))
      .toEqual({ BAT: 2200, VMOT: 2200, M1: 1500, M2: 700 });
  });

  it.each([
    ['a power supply at a connector', [terminal({ '1': 'IN', '2': 'GND' }), relay('IN', 'OUT'), terminal({ '1': 'OUT', '2': 'GND' }, 800)], { IN: 800, OUT: 800 }],
    ['a circuit of its own without GND', [terminal({ '1': 'IN', '2': 'BACK' }), relay('IN', 'OUT'), terminal({ '1': 'OUT', '2': 'BACK' }, 800)], { IN: 800, OUT: 800, BACK: 800 }],
    ['a battery with its own minus', [battery('BAT', 'BACK'), relay('BAT', 'OUT'), terminal({ '1': 'OUT', '2': 'BACK' }, 800)], { BAT: 800, OUT: 800, BACK: 800 }],
    ['5V of the board, behind a switch', [['switch', { '1': '5V', '2': 'VM' }], ...motor('VM', 'M', 300)], { VM: 300, M: 300 }],
    ['the same terminal', [terminal({ '1': 'IN', '2': 'GND', '3': 'IN', '4': 'M' }, 900), ['nmos', { G: 'D5', D: 'M', S: 'GND' }]], { IN: 900, M: 900 }],
    ['outside, only the minus of the motor is here', [terminal({ '1': 'M', '2': 'GND' }, 900), ['nmos', { G: 'D5', D: 'M', S: 'GND' }]], { M: 900 }],
    ['outside, and its plus is here for the diode only', motor('IN', 'M', 900), { M: 900 }]
  ] satisfies ReadonlyArray<[string, Placed[], Record<string, number>]>)('fed from %s', (_, placed, expected) => {
    expect(currents(...placed)).toEqual(expected);
  });

  it('another load without a value does not end the way', () => {
    expect(currents(terminal({ '1': 'IN', '2': 'GND' }), ['fuse', { '1': 'IN', '2': 'VMOT' }], ...motor('VMOT', 'M1', 1500), ...motor('VMOT', 'M2', 0)))
      .toEqual({ IN: 1500, VMOT: 1500, M1: 1500 });
  });

  it('a lamp on the way is a load and no supply', () => {
    expect(currents(terminal({ '1': 'IN', '2': 'GND' }), ['fuse', { '1': 'IN', '2': 'VMOT' }], terminal({ '1': 'VMOT', '2': 'GND' }, 500), relay('VMOT', 'OUT'), terminal({ '1': 'OUT', '2': 'GND' }, 800)))
      .toEqual({ IN: 1300, VMOT: 1300, OUT: 800 });
  });

  it('a relay with two contacts turns a motor round: each wire is plus once, and the supply carries it once', () => {
    const turn: Placed = ['relay', { COIL1: '5V', COIL2: 'KD', COM1: 'A', COM2: 'B', NC1: 'VMOT', NO1: 'BACK', NC2: 'BACK', NO2: 'VMOT' }, { relayModel: 'finder4052' }];
    expect(currents(battery('VMOT', 'BACK'), turn, terminal({ '1': 'A', '2': 'B' }, 600))).toEqual({ VMOT: 600, BACK: 600, A: 600, B: 600 });
  });

  it('the current of a motor does not run through the relay of another one', () => {
    // The relay brakes its motor: at rest it joins both wires. From plus a way leads through it to minus, but no current takes both contacts
    const braked = (out: string, minus: string, loadMa: number): Placed[] => [relay(out, 'VMOT', minus), terminal({ '1': out, '2': minus }, loadMa)];
    expect(currents(battery('VMOT'), ...braked('OUT', 'GND', 400), ...motor('VMOT', 'M', 1500))).toEqual({ VMOT: 1900, OUT: 400, M: 1500 });
    expect(currents(battery('VMOT', 'BACK'), ...braked('OUT1', 'BACK', 400), ...braked('OUT2', 'BACK', 1500))).toEqual({ VMOT: 1900, OUT1: 400, OUT2: 1500, BACK: 1900 });
  });

  it('a shunt is on the way, the data line of an LED strip is not', () => {
    expect(currents(battery('VMOT'), ...motor('VMOT', 'M', 1500, 'SHUNT'), resistor('SHUNT', 'GND', 1), resistor('SHUNT', 'D6', 1000)))
      .toEqual({ VMOT: 1500, M: 1500, SHUNT: 1500 });
    expect(currents(battery('VLED'), resistor('D6', 'DATA', 330), resistor('DATA', 'GND', 10_000), terminal({ '1': 'VLED', '2': 'DATA', '3': 'GND' }, 2000))).toEqual({ VLED: 2000 });
  });

  it.each([
    ['npn', ['npn', { B: 'D5', C: 'OUT', E: 'GND' }], { '1': 'VMOT', '2': 'OUT' }],
    ['pnp', ['pnp', { B: 'D5', E: 'VMOT', C: 'OUT' }], { '1': 'OUT', '2': 'GND' }],
    ['button', ['button', { '1': 'VMOT', '2': 'OUT' }], { '1': 'OUT', '2': 'GND' }],
    ['inductor', ['inductor', { '1': 'OUT', '2': 'VMOT' }], { '1': 'OUT', '2': 'GND' }],
    ['lm317', ['lm317', { IN: 'VMOT', OUT: 'OUT', ADJ: 'ADJ' }], { '1': 'OUT', '2': 'GND' }],
    ['lm78xx', ['lm78xx', { IN: 'VMOT', OUT: 'OUT', GND: 'GND' }], { '1': 'OUT', '2': 'GND' }]
  ] satisfies ReadonlyArray<[string, Placed, Pins]>)('leads through a part that switches or supplies it: %s', (_, part, pins) => {
    expect(currents(battery('VMOT'), part, terminal(pins, 100))).toEqual({ VMOT: 100, OUT: 100 });
  });

  it('nothing without a value, and nothing for a pole that leads nowhere', () => {
    expect(currents(battery('VMOT'), ...motor('VMOT', 'M', 0))).toEqual({});
    expect(currents(terminal({ '1': 'K1', '2': 'K2' }, 1500))).toEqual({});
  });
});

describe('the value at the connector', () => {
  const paramsWith = (loadMa: number | string): CircuitPartInstance['params'] => addDiscretePart(createEmptyCircuit(BOARD.id), 'terminal', { params: { loadMa } }).part.params;

  it('is a whole number of mA within the limits, and stored only when there is a load', () => {
    expect([1500.4, 99_999].map((ma) => paramsWith(ma).loadMa)).toEqual([1500, 10_000]);
    for (const none of [0, -5, '', 'x']) expect(paramsWith(none)).toEqual({ pinCount: 2 });
  });

  describe('the field', () => {
    beforeEach(() => { useBoard(BOARD.id); setLocale('en'); });

    const hasField = (circuit: CircuitDocument, refDes: string): boolean => {
      state.circuit = circuit;
      return String(renderCircuitInspectorHtml(state, derive().supplies, circuit.parts.find((p) => p.refDes === refDes)!.id, null)).includes('data-param-key="loadMa"');
    };

    it('is offered at every connector for a load, but not where the battery plugs in', () => {
      settingsStore.applyPreset('professional', false);
      const pins = { '1': 'VMOT', '2': 'M' };
      const circuit = circuitOf(battery('VMOT'), terminal({ '1': 'VMOT', '2': 'GND' }), terminal(pins), ['jst-xh', pins], ['pin-header', pins], ['nmos', { D: 'M' }]);
      expect(['J1', 'J2', 'J3', 'J4', 'Q1'].map((ref) => hasField(circuit, ref))).toEqual([false, true, true, true, false]);
    });

    it('is shown wherever it has a value, so nobody searches for a current that is counted', () => {
      settingsStore.applyPreset('intermediate', false);
      expect(hasField(circuitOf(battery('VMOT'), terminal({ '1': 'VMOT', '2': 'GND' })), 'J1')).toBe(false);
      expect(hasField(circuitOf(battery('VMOT'), terminal({ '1': 'VMOT', '2': 'GND' }, 500)), 'J1')).toBe(true);
    });
  });
});

describe('the Shield with a load', () => {
  const shieldOf = (circuit: CircuitDocument, existingShield: ShieldDocument | null = null): ShieldDocument =>
    syncHardwareAndCircuitToShield({ board: BOARD, catalog: CATALOG, activeModules: [], circuit, existingShield }).doc;
  const netOf = (doc: ShieldDocument, name: string): ShieldNetDef => doc.nets.find((n) => n.id === `NET_${name}`)!;
  const circuit = circuitOf(battery('BAT'), terminal({ '1': 'BAT', '2': 'GND' }), ['switch', { '1': 'BAT', '2': 'VMOT' }], ...motor('VMOT', 'M', 3000));
  const load = circuit.parts.find((p) => p.params.loadMa)!;

  it('the coach names a trace that is too narrow for the motor, and a new trace has the right width', () => {
    const doc = shieldOf(circuit);
    const trace = { id: 't', netId: 'NET_M', layer: 'F.Cu', x1Um: 0, y1Um: 0, x2Um: 10_000, y2Um: 0 } as const;
    const issuesAt = (widthUm: number): string[] => analyzeIpc2221Traces({ ...doc, traces: [{ ...trace, widthUm }] }).issues.map((i) => i.title);
    expect(issuesAt(406)).toEqual(['M: 0.41 mm trace too narrow for 3.00 A']);
    const width = getDefaultTraceWidthForNet(doc, 'NET_M');
    expect(width).toBeGreaterThan(1300);
    expect(issuesAt(width)).toEqual([]);
    expect(getDefaultTraceWidthForNet(doc, 'NET_BAT')).toBe(width);
    expect(getDefaultTraceWidthForNet(doc, 'NET_D5')).toBe(doc.rules.defaultTraceWidthUm);
  });

  it('the current goes when the value is emptied', () => {
    const before = shieldOf(circuit);
    expect(netOf(before, 'M').maxCurrentMa).toBe(3000);
    const after = shieldOf(updateDiscretePartParams(circuit, load.id, { loadMa: 0 }), before);
    expect(after.nets.filter((n) => n.maxCurrentMa !== undefined)).toEqual([]);
  });
});
