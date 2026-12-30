// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #247 A battery that feeds the board and a motor: a fuse and a regulator get only the current that leads through them
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { addDiscretePart, createEmptyCircuit } from '../core/circuit';
import { computeCurrentBudget, supplyFindingText } from '../core/hardware';
import { computeSupplyStatuses } from '../core/power';
import { splitCurrent } from '../core/power/current-split';
import { setLocale } from '../i18n/index';
import type { CircuitPartInstance, SupplyLoad, SupplyReport, SupplyStage, SupplyStatus } from '../types';

const BOARD = BOARDS['kcomp-v2'];
const BOARD_MA = 100;

type Placed = readonly [partDefId: string, pins: CircuitPartInstance['pinNets'], params?: CircuitPartInstance['params']];

/** 10 rechargeable cells feed the board at the jack through F1, and a motor of 900 mA on the net `motorNet`. */
function statusWith(motorNet: string | null, more: ReadonlyArray<Placed> = [], params: CircuitPartInstance['params'] = {}): SupplyStatus {
  const parts: Placed[] = [['battery', { '+': 'BAT', '-': 'NET_GND' }, { cells: 10, chemistry: 'nimh', ...params }], ['fuse', { '1': 'BAT', '2': 'NET_DC_IN' }], ...more];
  const doc = parts.reduce((d, [partDefId, pinNets, p]) => addDiscretePart(d, partDefId, { pinNets, params: p }).doc, createEmptyCircuit(BOARD.id));
  const motor: SupplyLoad = {
    instanceId: 'm', compId: 'tb6612fng', pinId: 'M_VM', netId: motorNet ?? '', groundNets: ['NET_GND'], currentMa: 900, stallMa: 3000, motors: null,
    needs: { groundPin: 'M_GND', minV: 4.5, maxV: 15, peakV: 18, source: '' }
  };
  return computeSupplyStatuses(BOARD, doc, BOARD_MA, [], motorNet ? [motor] : [])[0];
}
const reportWith = (...args: Parameters<typeof statusWith>): SupplyReport => statusWith(...args).report!;
const warnings = (r: SupplyReport): string[] => r.findings.filter((f) => f.severity !== 'hint' && f.id !== 'SUP-04').map((f) => f.id);

describe('board and motor on one battery', () => {
  it('a motor straight at the battery loads neither the fuse nor the regulator of the board', () => {
    const [alone, beside] = [reportWith(null), reportWith('BAT')];
    expect([alone.loadMa, beside.loadMa]).toEqual([105, 1005]);
    expect(warnings(beside)).toEqual([]);
    expect(beside.heat).toEqual(alone.heat);
    // The battery lasts shorter, of course, but the fuse loses as little as before
    expect(beside.runtime!.total.to).toBeLessThan(alone.runtime!.total.to / 5);
    expect(beside.stations[1].fresh).toBe(alone.stations[1].fresh);
  });

  it('behind the fuse it counts there, but still not in the regulator', () => {
    const behind = reportWith('NET_DC_IN');
    expect(behind).toMatchObject({ limitedMa: 1005, loadLimitMa: 500, loadLimitRef: 'F1' });
    expect(warnings(behind)).toEqual(['SUP-05']);
    // The fuse takes some of the voltage now, so the regulator even stays a little cooler
    expect(behind.heat!.riseK).toBeLessThan(reportWith(null).heat!.riseK);
  });

  it('the message and the gauge name the current at the weakest link', () => {
    setLocale('en');
    const own: Placed = ['fuse', { '1': 'BAT', '2': 'VMOT' }];
    const status = statusWith('VMOT', [own]);
    const text = status.report!.findings.filter((f) => f.id === 'SUP-05').map((f) => supplyFindingText(BOARD, status, status.report!, f));
    expect(text).toEqual(['About 900 mA needed, but the fuse F2 carries only 500 mA permanently. Choose a larger one.']);
    expect(computeCurrentBudget(BOARD, BOARD_MA, [status])).toEqual({ total: 900, max: 500, ref: 'BT1' });
  });

  it('a regulator in front of the motor is judged, too', () => {
    const r = reportWith('OUT', [['lm78xx', { IN: 'BAT', OUT: 'OUT', GND: 'NET_GND' }, { regModel: 'LM7805' }]]);
    expect([r.heat!.ref, warnings(r)]).toEqual(['U1', ['SUP-06']]);
    expect(r.ownMa).toBe(10);
  });

  it('a measured current is shared out as it was estimated', () => {
    const r = reportWith('NET_DC_IN', [], { measuredMa: 505 });
    expect([r.loadMa, r.limitedMa]).toEqual([505, 505]);
    expect(reportWith('BAT', [], { measuredMa: 505 }).heat!.watts).toBeCloseTo(reportWith(null).heat!.watts / 2, 2);
  });
});

describe('the split itself', () => {
  const fuse = (ref: string): SupplyStage => ({ kind: 'fuse', ref, ohm: 1, holdMa: 500 });
  const reg: SupplyStage = { kind: 'linear-regulator', ref: 'U1', outV: 5, dropoutV: 2, quiescentMa: 5 };

  it('counts a part once, however many ways lead through it, and a part nothing leads through carries nothing', () => {
    const s = splitCurrent([{ stages: [fuse('F1'), reg], ma: 100 }, { stages: [fuse('F1'), reg, fuse('F2')], ma: 300 }], 0);
    expect([s.loadMa, s.ownMa, s.into(fuse('F1')), s.into(fuse('F2')), s.usedBehind(reg), s.into(fuse('F9'))]).toEqual([405, 5, 405, 305, 400, 0]);
  });

  it('a part of the board and one of the circuit stay two parts, even under the same name', () => {
    const own: SupplyStage = { ...reg, outV: 9, quiescentMa: 7 };
    const s = splitCurrent([{ stages: [reg], ma: 100 }, { stages: [own], ma: 900 }], 0);
    expect([s.ownMa, s.usedBehind(reg), s.usedBehind(own), s.into(own)]).toEqual([12, 100, 900, 907]);
  });

  it('with a measured current and nothing estimated, every way may carry all of it', () => {
    const s = splitCurrent([{ stages: [fuse('F1')], ma: 0 }], 250);
    expect([s.loadMa, s.into(fuse('F1'))]).toEqual([250, 250]);
    expect(splitCurrent([], 0).loadMa).toBe(0);
    expect(splitCurrent([{ stages: [reg], ma: 100 }], 3).usedBehind(reg)).toBe(0);
  });
});
