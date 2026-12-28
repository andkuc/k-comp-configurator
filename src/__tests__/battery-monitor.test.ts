// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #185 Battery measurement: where a battery can be measured, the divider for it, the pin, SUP-09 and the generated code
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, getActiveOnboardDefs, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import {
  addDiscretePart, assignPartPinNet, canMeasureBattery, connectToJack, createEmptyCircuit, fitBatteryDivider, insertBatteryDivider,
  insertLeadParts, resolvePartChoice, updateDiscretePartParams
} from '../core/circuit';
import { buildPatternEvalContextFromState, listAvailablePatterns } from '../core/code-blocks';
import { buildSketchModel } from '../core/codegen';
import { computeCriticalWarnings, computeDipStates, computeSupplies, getExternalPinClaims, pickBatteryPin } from '../core/hardware';
import { computeSupplyStatuses, listMonitorTaps } from '../core/power';
import type { BatteryMonitor, BoardProfile, CircuitDocument, CodeBlockInstance, CodeProfileId, SupplyStatus } from '../types';
import { state } from './helpers/project-state';

const KCOMP = BOARDS['kcomp-v2'];
const ESP32 = BOARDS['esp32-s3-devkit'];
const BUDDY = BOARDS.tinyarcbuddy;
const PINS = { 'kcomp-v2': 'A3', 'esp32-s3-devkit': 'GPIO4' } as Record<string, string>;

interface Wired { readonly doc: CircuitDocument; readonly id: string }

/** A battery at the jack, or with plus at the given pin. */
function battery(choice: string, board: BoardProfile, plus?: string): Wired {
  const c = resolvePartChoice(choice);
  const { doc, part } = addDiscretePart(createEmptyCircuit(board.id), c.partDefId, { params: c.params });
  if (!plus) return { doc: connectToJack(doc, board, part.id), id: part.id };
  const gnd = Object.keys(board.pins).find((id) => board.pins[id].caps.includes('GND'))!;
  const wired = assignPartPinNet(doc, board, part.id, '+', { kind: 'board-pin', boardPinId: plus });
  return { doc: assignPartPinNet(wired, board, part.id, '-', { kind: 'board-pin', boardPinId: gnd }), id: part.id };
}

const statusOf = (doc: CircuitDocument, id: string): SupplyStatus => computeSupplyStatuses(BOARDS[doc.boardId], doc, 95, []).find((s) => s.partId === id)!;
const hasTooHighPin = (s: SupplyStatus): boolean => Boolean(s.report?.findings.some((f) => f.id === 'SUP-09'));

function measured({ doc, id }: Wired): { doc: CircuitDocument; status: SupplyStatus; m: BatteryMonitor } {
  const next = insertBatteryDivider(doc, BOARDS[doc.boardId], id, PINS[doc.boardId]);
  const status = statusOf(next, id);
  return { doc: next, status, m: status.monitor! };
}

const block = (config: CodeBlockInstance['config'] = {}): CodeBlockInstance => ({ blockId: 'b1', type: 'battery_monitor', config });

beforeEach(() => {
  setActiveBoard('kcomp-v2');
  Object.assign(state, { catalog: CATALOG, active: [], circuit: null, shield: null, onboard: {}, codeBlocks: [], onboardVariants: {} });
});

afterEach(() => {
  setActiveBoard('kcomp-v2');
  Object.assign(state, { active: [], circuit: null, codeBlocks: [], onboard: {}, onboardVariants: {} });
});

describe('the divider', () => {
  it.each([
    ['battery:8xAA', KCOMP, undefined, 20_000, 12.8],
    ['battery:6xAA', KCOMP, undefined, 12_000, 9.6],
    ['battery:9V', KCOMP, undefined, 12_000, 9.6],
    ['battery:8xAA', KCOMP, 'PWR_VIN', 20_000, 12.8],
    ['battery:3xAA', ESP32, '5V_L', 9_100, 4.8]
  ] as const)('%s on %o at %s: R1 fits the fresh battery', (choice, board, plus, r1, freshV) => {
    const { m, status } = measured(battery(choice, board, plus));
    expect([m.r1Ohm, m.r2Ohm]).toEqual([r1, 10_000]);
    expect(m.pinV).toBeCloseTo(freshV / m.ratio, 6);
    // 10 % reserve for a pack that is fuller than its data sheet says, and for the tolerance of the resistors
    expect(m.pinV * 1.1).toBeLessThanOrEqual(board === KCOMP ? 5 : 2.9);
    expect(hasTooHighPin(status)).toBe(false);
  });

  it('every pack of the parts list stays below the limit of the pin', () => {
    const cases: Array<[BoardProfile, string | undefined]> = [[KCOMP, undefined], [KCOMP, 'EXT_VIN'], [ESP32, '5V_L']];
    let count = 0;
    for (const cell of ['AA', 'AAA', 'C', 'D']) {
      for (const n of [2, 3, 4, 5, 6, 8, 10]) {
        for (const chemistry of ['alkaline', 'nimh']) {
          for (const [board, plus] of cases) {
            const w = battery('battery:8xAA', board, plus);
            const doc = updateDiscretePartParams(w.doc, w.id, { cellType: cell, cells: n, chemistry });
            const { m } = measured({ doc, id: w.id });
            expect(m.pinV * 1.1, `${n}x ${cell} ${chemistry} ${board.id}`).toBeLessThanOrEqual(m.limitV);
            expect(m.warnV).toBeGreaterThan(m.presentV);
            count++;
          }
        }
      }
    }
    expect(count).toBe(168);
  });

  it('starts behind fuse and switch, so a battery that is switched off is not drained', () => {
    const w = battery('battery:8xAA', KCOMP, 'PWR_VIN');
    const doc = insertLeadParts(w.doc, KCOMP, w.id, ['switch', 'fuse', 'diode']);
    const source = doc.parts.find((p) => p.id === w.id)!;
    expect(listMonitorTaps(KCOMP, doc, source).map((t) => t.isProtected)).toEqual([false, false, true, true]);
    const { doc: next } = measured({ doc, id: w.id });
    const r1 = next.parts.find((p) => p.partDefId === 'resistor')!;
    expect(Object.values(r1.pinNets)).not.toContain(source.pinNets['+']);
    expect(Object.values(r1.pinNets)).toContain(doc.parts.find((p) => p.partDefId === 'switch')!.pinNets['1']);
  });

  it('stays behind fuse and switch when they are inserted later', () => {
    const w = battery('battery:8xAA', KCOMP, 'PWR_VIN');
    const { doc, m } = measured(w);
    const next = insertLeadParts(doc, KCOMP, w.id, ['switch', 'fuse']);
    // Only the limit moves: the fuse takes about 0.1 V.
    expect(statusOf(next, w.id).monitor).toEqual({ ...m, warnV: 7.5 });
    const plus = next.parts.find((p) => p.id === w.id)!.pinNets['+'];
    expect(next.parts.filter((p) => Object.values(p.pinNets).includes(plus)).map((p) => p.refDes).sort()).toEqual(['BT1', 'F1']);
  });

  it('the jack is measured at VIN, behind the diode of the board', () => {
    const { doc, m } = measured(battery('battery:8xAA', KCOMP));
    expect([m.pinId, m.dropV]).toEqual(['A3', 0.8]);
    const [r1, r2, c1] = doc.parts.slice(1);
    expect(Object.values(r1.pinNets)).toContain('NET_VIN');
    expect(Object.values(r2.pinNets)).toContain('NET_GND');
    expect([c1.partDefId, c1.params.capacitanceNf, m.partIds]).toEqual(['capacitor-ceramic', 100, [r1.id, r2.id, c1.id]]);
  });

  it('warns shortly before the rail sinks, never below the empty voltage', () => {
    expect(measured(battery('battery:8xAA', KCOMP)).m.warnV).toBe(8.2);
    const w = battery('battery:4xAA', ESP32, '5V_L');
    const nimh = updateDiscretePartParams(w.doc, w.id, { chemistry: 'nimh' });
    const { m, status } = measured({ doc: nimh, id: w.id });
    expect(m.warnV).toBeGreaterThanOrEqual(status.report!.requiredV);
  });

  it('cannot measure a battery whose voltage is the reference itself, and offers nothing without an analog pin', () => {
    const at5v = battery('battery:4xAA', KCOMP, 'PWR_5V');
    expect(canMeasureBattery(at5v.doc, KCOMP, at5v.id)).toBe(false);
    expect(insertBatteryDivider(at5v.doc, KCOMP, at5v.id, 'A3')).toBe(at5v.doc);
    const buddy = battery('battery:3xAA', BUDDY, BUDDY.powerInputs![0].plusPin);
    expect(insertBatteryDivider(buddy.doc, BUDDY, buddy.id, 'A3')).toBe(buddy.doc);
    const adapter = battery('dc-adapter', KCOMP);
    expect(canMeasureBattery(adapter.doc, KCOMP, adapter.id)).toBe(false);
  });

  it('SUP-09: a divider made for another battery is found and corrected', () => {
    const w = battery('battery:9V', KCOMP);
    const { doc } = measured(w);
    const twelve = updateDiscretePartParams(doc, w.id, { cellType: 'AA', cells: 10 });
    const bad = statusOf(twelve, w.id);
    expect([hasTooHighPin(bad), bad.monitor!.pinV > 5]).toEqual([true, true]);
    const fixed = fitBatteryDivider(twelve, KCOMP, w.id);
    expect([hasTooHighPin(statusOf(fixed, w.id)), statusOf(fixed, w.id).monitor!.r1Ohm]).toEqual([false, 27_000]);
    expect(fixed.parts.length).toBe(doc.parts.length);
  });

  it('counts resistors in parallel, wired by hand, and leaves them alone', () => {
    const w = battery('battery:8xAA', KCOMP);
    const { doc } = measured(w);
    const added = addDiscretePart(doc, 'resistor', { params: { resistanceOhm: 20_000 }, pinNets: { ...doc.parts[1].pinNets } });
    const status = statusOf(added.doc, w.id);
    expect([status.monitor!.r1Ohm, status.monitor!.ratio, hasTooHighPin(status)]).toEqual([10_000, 2, true]);
    expect(fitBatteryDivider(added.doc, KCOMP, w.id)).toBe(added.doc);
  });
});

describe('the pin', () => {
  const use = (board: string, w: Wired): void => { setActiveBoard(board); state.circuit = w.doc; };

  it('takes A3 first, then A0 behind its DIP switch, and never the joystick', () => {
    use('kcomp-v2', battery('battery:8xAA', KCOMP));
    expect(pickBatteryPin(state.circuit)).toBe('A3');
    const { part, doc } = addDiscretePart(state.circuit!, 'resistor', {});
    state.circuit = assignPartPinNet(doc, KCOMP, part.id, '1', { kind: 'board-pin', boardPinId: 'A3' });
    expect(pickBatteryPin(state.circuit)).toBe('A0');
    state.onboard = { onboard_pot: true };
    expect(pickBatteryPin(state.circuit)).toBeNull();
  });

  it('never takes ADC2, a strapping pin or the bus on the ESP32-S3', () => {
    use('esp32-s3-devkit', battery('battery:4xAA', ESP32, '5V_L'));
    const seen: string[] = [];
    for (let pin = pickBatteryPin(state.circuit); pin; pin = pickBatteryPin(state.circuit)) {
      seen.push(pin);
      const { part, doc } = addDiscretePart(state.circuit!, 'resistor', {});
      state.circuit = assignPartPinNet(doc, ESP32, part.id, '1', { kind: 'board-pin', boardPinId: pin });
    }
    expect(seen.sort()).toEqual(['GPIO1', 'GPIO10', 'GPIO2', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7']);
  });

  it('belongs to the battery: modules and onboard parts see that it is taken', () => {
    const w = battery('battery:8xAA', KCOMP);
    state.circuit = insertBatteryDivider(w.doc, KCOMP, w.id, 'A0');
    expect(getExternalPinClaims().A0).toEqual({ instanceId: `circuit:${w.id}`, compName: 'BT1', compPinId: 'A0' });
    expect(computeDipStates().find((d) => d.pin === 'A0')).toMatchObject({ on: false, forcedOff: true });
  });

  it('warns about a hand-wired ADC2 pin while Wi-Fi is on', () => {
    const w = battery('battery:4xAA', ESP32, '5V_L');
    use('esp32-s3-devkit', { ...w, doc: insertBatteryDivider(w.doc, ESP32, w.id, 'GPIO12') });
    const texts = (): string[] => computeCriticalWarnings().map((x) => x.text).filter((x) => x.includes('ADC2'));
    expect(computeSupplies()[0].monitor?.pinId).toBe('GPIO12');
    expect(texts()).toEqual([]);
    state.onboard = { onboard_wifi: true };
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain('BT1');
  });
});

describe('the code', () => {
  function sketch(board: BoardProfile, profile: CodeProfileId, w: Wired | null, opts: { onboard?: Record<string, boolean>; variant?: string; blocks?: CodeBlockInstance[] } = {}): string {
    setActiveBoard(board.id);
    const off = Object.fromEntries(getActiveOnboardDefs().map((ob) => [ob.id, false]));
    Object.assign(state, {
      boardId: board.id, codeProfile: profile, codeHints: true, codeBlocks: opts.blocks ?? [block()], circuit: w && measured(w).doc,
      onboard: { ...off, ...opts.onboard }, onboardVariants: opts.variant ? { onboard_oled: opts.variant } : {}
    });
    return buildSketchModel(computeDipStates()).plainText;
  }
  const numberOf = (code: string, name: string): number => Number(code.match(new RegExp(`${name}\\s*=?\\s*([\\d.]+)`))![1]);
  const OLED = { onboard_oled: true };

  it('K-Comp V2: warns on the OLED, in the full and in the paged mode', () => {
    const w = battery('battery:8xAA', KCOMP);
    const full = sketch(KCOMP, 'board-driver-cpp', w, { onboard: OLED });
    expect(full).toContain('#define BATTERY_PIN A3');
    expect([numberOf(full, 'BATTERY_RATIO'), numberOf(full, 'BATTERY_DROP_V'), numberOf(full, 'BATTERY_WARN_V'), numberOf(full, 'BATTERY_PRESENT_V')])
      .toEqual([3, 0.8, 8.2, 3.2]);
    expect(full).toMatch(/clearDisplay\(\);\n {2}if \(batteryLow\) \{[^}]*\}\n {2}updateDisplay\(\);/);
    expect(full).toMatch(/if \(batteryUpdated && \(batteryLow \|\| batteryShown\)\) \{\n\s+drawBatteryWarning\(\);/);
    expect(full).not.toContain('Battery low');

    const paged = sketch(KCOMP, 'board-driver-cpp', w, { onboard: OLED, variant: 'paged' });
    expect(paged).toContain('#include <kcomp_oled_paged.h>');
    expect(paged).toMatch(/firstPage\(\);\n {2}do \{\n {4}if \(batteryLow\)/);
    expect(paged).not.toContain('updateDisplay');
  });

  it('K-Comp V2: without a display of its own it prints to the serial monitor', () => {
    const w = battery('battery:8xAA', KCOMP);
    const grid: CodeBlockInstance = { blockId: 'b0', type: 'kcomp_oled_grid', config: {} };
    for (const opts of [{}, { onboard: OLED, blocks: [grid, block()] }]) {
      const code = sketch(KCOMP, 'board-driver-cpp', w, opts);
      expect(code).toContain('Serial.print(F("Battery low: "));');
      expect(code).not.toContain('drawBatteryWarning');
    }
  });

  it('K-Comp V2: checks the rail, because a sinking rail makes the battery look full', () => {
    const code = sketch(KCOMP, 'board-driver-cpp', battery('battery:8xAA', KCOMP));
    expect(code).toContain('if (railV > 4.2f) railV = 5.0f;');
    // The formula of the sketch with the numbers of the sketch: 5 V at the jack leave about 2.2 V for the rail.
    const volts = (vin: number, rail: number, usedRail: number): number =>
      (Math.round((vin / 3 / rail) * 1024) / 1024) * usedRail * numberOf(code, 'BATTERY_RATIO') + numberOf(code, 'BATTERY_DROP_V');
    expect(volts(11.2, 5, 5)).toBeCloseTo(12, 1);
    expect(volts(4.2, 2.2, 5)).toBeGreaterThan(numberOf(code, 'BATTERY_WARN_V'));
    expect(volts(4.2, 2.2, 2.2)).toBeCloseTo(5, 1);
  });

  it('ESP32-S3: C++ and MicroPython use the calibrated reading of the chip', () => {
    const w = battery('battery:3xAA', ESP32, '5V_L');
    const cpp = sketch(ESP32, 'generic-scaffold', w);
    expect(cpp).toContain('#define BATTERY_PIN 4');
    expect(cpp).toContain('analogReadMilliVolts(BATTERY_PIN)');
    expect(cpp).not.toMatch(/ADMUX|BATTERY_DROP_V|kcomp_|dtostrf/);
    const py = sketch(ESP32, 'micropython-esp32', w);
    expect(py).toMatch(/from machine import .*ADC.*Pin|from machine import .*Pin.*ADC/);
    expect(py).toContain('battery_adc = ADC(Pin(BATTERY_PIN), atten=ADC.ATTN_11DB)');
    expect(py).toContain('total_uv / 16_000_000 * BATTERY_RATIO');
    expect(numberOf(py, 'BATTERY_RATIO')).toBe(numberOf(cpp, 'BATTERY_RATIO'));
  });

  it('a limit set by hand wins, and without a battery the block stays harmless', () => {
    const w = battery('battery:8xAA', KCOMP);
    expect(numberOf(sketch(KCOMP, 'board-driver-cpp', w, { blocks: [block({ warnMv: 9000 })] }), 'BATTERY_WARN_V')).toBe(9);
    const alone = sketch(KCOMP, 'board-driver-cpp', null);
    expect(alone).toContain('nothing to measure');
    expect(alone).not.toContain('BATTERY_PIN');
  });

  it('gives way to names that another block already uses', () => {
    const w = battery('battery:8xAA', KCOMP);
    const toggle: CodeBlockInstance = { blockId: 'b0', type: 'toggle', config: { varName: 'batteryLow' } };
    const code = sketch(KCOMP, 'board-driver-cpp', w, { blocks: [toggle, block()] });
    expect(code).toContain('bool batteryLow2 = false;');
    expect(code).toContain('batteryLow2 = batteryVolts > BATTERY_PRESENT_V');
    expect(code.match(/^bool batteryLow\b/gm) ?? []).toHaveLength(1);
  });

  it('the block is offered only when a battery can be measured', () => {
    const isOffered = (): boolean => listAvailablePatterns(buildPatternEvalContextFromState()).some((s) => s.id === 'battery_monitor');
    const w = battery('battery:8xAA', KCOMP);
    state.circuit = w.doc;
    expect(isOffered()).toBe(false);
    state.circuit = measured(w).doc;
    expect(isOffered()).toBe(true);
  });
});
