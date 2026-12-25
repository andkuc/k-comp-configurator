// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #155 Batteries and adapters: the results of docs/BATTERY_POWER_CONCEPT.md §3, the way through the lead, SUP-01 to SUP-06
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { addDiscretePart, assignPartPinNet, connectPartPins, connectToJack, createEmptyCircuit, insertSupplyDiode, resolvePartChoice } from '../core/circuit';
import { CELL_MODELS, computeSupplyStatuses, getCellModel } from '../core/power';
import type { BoardProfile, CircuitDocument, CircuitPartInstance, SupplyCheckId, SupplyReport, SupplyStatus } from '../types';

const KCOMP = BOARDS['kcomp-v2'];
const ESP32 = BOARDS['esp32-s3-devkit'];
const BUDDY = BOARDS.tinyarcbuddy;

type Params = CircuitPartInstance['params'];

/** A circuit with one source; `plus` / `minus` are board pins, without them it goes to the jack. */
function withSource(choice: string, opts: { board?: BoardProfile; plus?: string; minus?: string; params?: Params } = {}): { doc: CircuitDocument; id: string } {
  const board = opts.board ?? KCOMP;
  const { partDefId, params } = resolvePartChoice(choice);
  const { doc, part } = addDiscretePart(createEmptyCircuit(board.id), partDefId, { params: { ...params, ...opts.params } });
  if (!opts.plus) return { doc: connectToJack(doc, board, part.id), id: part.id };
  const plus = assignPartPinNet(doc, board, part.id, '+', { kind: 'board-pin', boardPinId: opts.plus });
  return { doc: assignPartPinNet(plus, board, part.id, '-', { kind: 'board-pin', boardPinId: opts.minus ?? 'PWR_GND1' }), id: part.id };
}

function statusOf(doc: CircuitDocument, boardMa = 95, modulePins: string[] = []): SupplyStatus {
  return computeSupplyStatuses(BOARDS[doc.boardId], doc, boardMa, modulePins)[0];
}

function reportOf(choice: string, boardMa = 95, opts: Parameters<typeof withSource>[1] = {}): SupplyReport {
  return statusOf(withSource(choice, opts).doc, boardMa).report!;
}

const idsOf = (r: SupplyReport | undefined): SupplyCheckId[] => (r?.findings ?? []).map((f) => f.id);

describe('which pack for the DC jack of the K-Comp V2 (concept §3)', () => {
  it('the jack needs 7.8 V: 5 V, 2 V for the regulator, 0.8 V for D2', () => {
    const r = reportOf('battery:6xAA');
    expect(r.requiredV).toBe(7.8);
    expect(r.stations.map((s) => [s.ref, s.kind, +s.limit.toFixed(2)])).toEqual([['BT1', 'source', 7.8], ['D2', 'diode', 7], ['IC4', 'linear-regulator', 5]]);
  });

  it('4 AA: no, about 3.6 V arrive at best', () => {
    const r = reportOf('battery:4xAA');
    expect([r.nominalV, r.stations[0].fresh]).toEqual([6, 6.4]);
    expect(r.stations[2].fresh).toBeCloseTo(3.6, 5);
    expect(r.cleanShare).toBe(0);
    expect(idsOf(r)).toEqual(['SUP-01']);
    expect(r.betterPack).toBe('8× AA');
  });

  it('5 AA: no, although the fresh pack has 8.0 V', () => {
    const r = reportOf('battery:5xAA');
    expect([r.nominalV, r.stations[0].fresh]).toEqual([7.5, 8]);
    expect(idsOf(r)).toEqual(['SUP-01']);
  });

  it('6 AA: yes, clean down to 1.30 V per cell, about a third of the run time at 100 mA', () => {
    const r = reportOf('battery:6xAA');
    expect(r.loadMa).toBe(100);
    expect(r.requiredV / 6).toBeCloseTo(1.3, 5);
    expect(r.cleanShare).toBeGreaterThan(0.25);
    expect(r.cleanShare).toBeLessThan(0.35);
    // "clean 5 V for about 7 h of 25 h"
    expect(r.runtime!.total.from).toBeLessThan(25);
    expect(r.runtime!.total.to).toBeGreaterThan(25);
    expect(r.runtime!.clean.from).toBeLessThan(7.2);
    expect(r.runtime!.clean.to).toBeGreaterThan(7);
    expect(idsOf(r)).toEqual(['SUP-02']);
    expect(r.betterPack).toBe('8× AA');
  });

  it('8 AA: yes, clean down to 0.97 V per cell, nearly the whole capacity', () => {
    const r = reportOf('battery:8xAA');
    expect([r.nominalV, r.stations[0].fresh]).toEqual([12, 12.8]);
    expect(r.requiredV / 8).toBeCloseTo(0.975, 5);
    expect(r.cleanShare).toBeGreaterThan(0.9);
    expect(r.findings).toEqual([]);
    expect(r.betterPack).toBeNull();
  });

  it('9 V block: yes, clean for about a fifth of its run time at 30 mA', () => {
    const r = reportOf('battery:9V', 25);
    expect([r.loadMa, r.nominalV, r.stations[0].fresh]).toEqual([30, 9, 9.6]);
    expect(r.cleanShare).toBeGreaterThan(0.17);
    expect(r.cleanShare).toBeLessThan(0.25);
    expect(idsOf(r)).toEqual(['SUP-02']);
  });

  it('heat: 8 fresh cells and 200 mA are 1.4 W and 70 to 90 K, at 100 mA it is half of that', () => {
    const hot = reportOf('battery:8xAA', 200);
    expect(hot.heat!.watts).toBeCloseTo(1.4, 5);
    expect(hot.heat!.riseK).toBeGreaterThan(70);
    expect(hot.heat!.riseK).toBeLessThan(92);
    expect(idsOf(hot)).toEqual(['SUP-06']);
    expect(reportOf('battery:8xAA', 100).heat!.watts).toBeCloseTo(0.7, 5);
  });

  it('rechargeable cells: 6 are too few, 8 are right', () => {
    const nimh = { params: { chemistry: 'nimh' } };
    expect(reportOf('battery:6xAA', 95, nimh).nominalV).toBe(7.2);
    expect(idsOf(reportOf('battery:6xAA', 95, nimh))).toEqual(['SUP-01']);
    expect(reportOf('battery:6xAA', 95, nimh).betterPack).toBe('8× AA NiMH');
    expect(reportOf('battery:8xAA', 95, nimh).findings).toEqual([]);
    expect(reportOf('battery:8xAA', 95, nimh).nominalV).toBe(9.6);
  });

  it('adapters: 9 and 12 V are right, 7.5 V is too weak; there is no run time', () => {
    const adapter = (volts: number) => reportOf('dc-adapter', 95, { params: { volts } });
    expect(idsOf(adapter(7.5))).toEqual(['SUP-01']);
    expect(adapter(7.5).betterPack).toBeNull();
    expect(adapter(9)).toMatchObject({ findings: [], runtime: null, cleanShare: 1, loadLimitMa: 1000 });
    expect(adapter(12).findings).toEqual([]);
    expect(idsOf(reportOf('dc-adapter', 400, { params: { volts: 9, maxMa: 300 } }))).toContain('SUP-05');
  });
});

describe('the other inputs', () => {
  it('4 AA on the 5 V pin are above the limit of the ATmega328P, and no diode protects them', () => {
    const r = reportOf('battery:4xAA', 95, { plus: 'PWR_5V' });
    expect([r.pinV, r.pinLimitV]).toEqual([6.4, 6]);
    expect(idsOf(r)).toEqual(['SUP-03', 'SUP-04']);
  });

  it('VIN is behind D2: a battery needs a diode of its own, an adapter is not charged', () => {
    expect(idsOf(reportOf('battery:8xAA', 95, { plus: 'PWR_VIN' }))).toEqual(['SUP-04']);
    expect(reportOf('battery:8xAA', 95, { plus: 'EXT_VIN' }).requiredV).toBe(7);
    expect(idsOf(reportOf('dc-adapter', 95, { plus: 'PWR_VIN' }))).toEqual([]);
  });

  it('the 9 V block is made for small currents', () => {
    expect(idsOf(reportOf('battery:9V', 200))).toEqual(['SUP-02', 'SUP-05']);
  });

  it('ESP32-S3: the regulator needs 3.75 V, and a module on the 5 V pin lowers the limit to 5.5 V', () => {
    const { doc } = withSource('battery:4xAA', { board: ESP32, plus: '5V_L', minus: 'GND_L1' });
    const alone = statusOf(doc, 80).report!;
    expect([alone.requiredV, alone.pinLimitV, idsOf(alone)]).toEqual([3.75, 20, ['SUP-04']]);
    const shared = statusOf(doc, 80, ['5V_L']).report!;
    expect([shared.pinLimitV, idsOf(shared)]).toEqual([5.5, ['SUP-03', 'SUP-04']]);
  });

  it('ESP32-S3 behind a diode: 4 AA NiMH are right, 3 AA alkaline are clean for about a fifth only', () => {
    const behindDiode = (choice: string, params?: Params): SupplyReport => {
      const { doc, id } = withSource(choice, { board: ESP32, plus: '5V_L', minus: 'GND_L1', params });
      return statusOf(insertSupplyDiode(doc, id), 80).report!;
    };
    expect(behindDiode('battery:4xAA', { chemistry: 'nimh' }).findings).toEqual([]);
    const alkaline = behindDiode('battery:3xAA');
    expect(idsOf(alkaline)).toEqual(['SUP-02']);
    expect(alkaline.cleanShare).toBeCloseTo(0.18, 2);
  });

  it('Tiny Arc Buddy: 3 AA behind a diode fit its VCC pin, 2 are too weak, 4 too strong, and S4 has to be off', () => {
    const behindDiode = (choice: string, params?: Params): SupplyReport => {
      const { doc, id } = withSource(choice, { board: BUDDY, plus: 'VCC', minus: 'GND', params });
      expect(idsOf(statusOf(doc, 4).report)).toContain('SUP-04');
      return statusOf(insertSupplyDiode(doc, id), 4).report!;
    };
    expect(idsOf(behindDiode('battery:2xAA'))).toEqual(['SUP-01']);
    expect(idsOf(behindDiode('battery:3xAA'))).toEqual([]);
    expect(idsOf(behindDiode('battery:4xAA', { chemistry: 'nimh' }))).toEqual([]);
    const strong = behindDiode('battery:4xAA');
    expect([strong.requiredV, strong.pinLimitV, idsOf(strong)]).toEqual([3.05, 5.5, ['SUP-03']]);
    expect(strong.input.stages).toEqual([{ kind: 'selector', ref: 'S4', position: 'OFF' }]);
  });

  it('a board without data for its inputs gives no report', () => {
    const board = { ...KCOMP, powerInputs: undefined };
    const [status] = computeSupplyStatuses(board, withSource('battery:6xAA').doc, 95, []);
    expect(status).toMatchObject({ state: 'open' });
    expect(status.report).toBeUndefined();
  });
});

describe('the way of the current through the lead', () => {
  it('the diode the app inserts removes SUP-04 and costs 0.35 V', () => {
    const { doc, id } = withSource('battery:8xAA', { plus: 'PWR_VIN' });
    const next = insertSupplyDiode(doc, id);
    const status = statusOf(next);
    expect(next.parts.map((p) => p.valueLabel)).toEqual(['8× AA', '1N5819']);
    expect(status.leadRefs).toEqual(['D1']);
    expect([status.report!.requiredV, idsOf(status.report)]).toEqual([7.35, []]);
    expect(next.nets.find((n) => n.id === 'NET_VIN')?.boardPinIds).toEqual(['PWR_VIN']);
  });

  it('a switch passes the current from COM to either side, a diode only towards its bar', () => {
    const { doc, id } = withSource('battery:8xAA', { plus: 'DCJ_PLUS', minus: 'DCJ_MINUS' });
    const build = (partDefId: string, near: string, far: string): SupplyStatus => {
      const cut = assignPartPinNet(doc, KCOMP, id, '+', { kind: 'none' });
      const added = addDiscretePart(cut, partDefId);
      const wired = assignPartPinNet(added.doc, KCOMP, added.part.id, far, { kind: 'board-pin', boardPinId: 'DCJ_PLUS' });
      return statusOf(connectPartPins(wired, id, '+', added.part.id, near).doc);
    };
    for (const [near, far] of [['2', '1'], ['2', '3'], ['1', '2'], ['3', '2']]) expect(build('switch', near, far), near + far).toMatchObject({ state: 'connected', leadRefs: ['SW1'] });
    expect(build('switch', '1', '3').state).toBe('open');
    expect(build('diode', 'A', 'K').state).toBe('connected');
    expect(build('diode', 'K', 'A').state).toBe('open');
  });

  it('a 7805 in the lead is one more station', () => {
    const { doc, id } = withSource('battery:8xAA', { board: ESP32, plus: '5V_L', minus: 'GND_L1' });
    const cut = assignPartPinNet(doc, ESP32, id, '+', { kind: 'none' });
    const reg = addDiscretePart(cut, 'lm78xx');
    let next = assignPartPinNet(reg.doc, ESP32, reg.part.id, 'OUT', { kind: 'board-pin', boardPinId: '5V_L' });
    next = connectPartPins(next, id, '+', reg.part.id, 'IN').doc;
    expect(statusOf(next).state, 'without GND the regulator does not work').toBe('open');
    next = assignPartPinNet(next, ESP32, reg.part.id, 'GND', { kind: 'board-pin', boardPinId: 'GND_L1' });
    const r = statusOf(next, 80, ['5V_L']).report!;
    expect(r.stations.map((s) => s.ref)).toEqual(['BT1', 'U1', 'U2']);
    expect([r.pinV, r.requiredV, +r.ownMa.toFixed(1)]).toEqual([5, 7, 5.3]);
  });

  it('names open wires, a missing GND and swapped wires', () => {
    const { doc, id } = withSource('battery:8xAA');
    const cut = (pin: '+' | '-') => statusOf(assignPartPinNet(doc, KCOMP, id, pin, { kind: 'none' })).state;
    expect([cut('+'), cut('-')]).toEqual(['open', 'no-gnd']);
    expect(statusOf(withSource('battery:8xAA', { plus: 'PWR_GND1', minus: 'PWR_VIN' }).doc).state).toBe('reversed');
  });

  it('only one source is plugged into the jack by itself', () => {
    const { doc } = withSource('battery:8xAA');
    const second = addDiscretePart(doc, 'dc-adapter');
    expect(connectToJack(second.doc, KCOMP, second.part.id)).toBe(second.doc);
    expect(connectToJack(createEmptyCircuit(ESP32.id), ESP32, 'x').parts).toEqual([]);
  });
});

describe('cells and own values', () => {
  it('every model of the table is consistent', () => {
    for (const c of CELL_MODELS) {
      const name = `${c.size} ${c.chemistry}`;
      const falling = (values: number[]) => values.every((v, i) => i === 0 || v < values[i - 1]);
      expect(falling(c.curve.map(([, v]) => v)), name).toBe(true);
      expect(falling(c.curve.map(([s]) => -s)), name).toBe(true);
      expect([c.curve[0][0], c.curve.at(-1)![0], c.curve.at(-1)![1]], name).toEqual([0, 1, c.emptyV]);
      expect(falling(c.capacity.map(([ma]) => -ma)) && falling(c.capacity.map(([, mah]) => mah)), name).toBe(true);
      expect(c.freshV, name).toBeGreaterThan(c.nominalV);
    }
    expect(getCellModel('9V', 'nimh')).toMatchObject({ size: '9V', chemistry: 'alkaline' });
  });

  it('a measured current replaces the estimate, own capacity and resistance the data sheet', () => {
    const measured = reportOf('battery:8xAA', 95, { params: { measuredMa: 62 } });
    expect([measured.loadMa, measured.loadMeasured]).toEqual([62, true]);
    const own = reportOf('battery:8xAA', 95, { params: { capacityMah: 1000 } });
    expect(own.runtime!.total.from).toBeCloseTo(8.5, 5);
    const weak = reportOf('battery:8xAA', 295, { params: { cellMilliohm: 900 } });
    expect(weak.cleanShare).toBeLessThan(reportOf('battery:8xAA', 295).cleanShare);
  });

  it('odd parameters of an opened project never break the calculation', () => {
    for (const params of [{ cells: 11 }, { cells: 'x' }, { cells: -3 }, { cellType: 'D' }, { chemistry: 'lipo' }, { measuredMa: -5, capacityMah: 'x' }] as Params[]) {
      const r = reportOf('battery:6xAA', 95, { params });
      expect(Number.isFinite(r.cleanShare) && r.nominalV > 0 && r.loadMa === 100, JSON.stringify(params)).toBe(true);
    }
  });
});
