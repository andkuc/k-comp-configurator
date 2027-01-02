// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #194 A supply of their own for servos and motors: who counts where, SUP-07, and module pins that follow the circuit
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import { validateModuleJson } from '../catalog/module-validator';
import {
  addDiscretePart, assignPartPinNet, connectCommonGround, connectModulesToShield, connectPartPins, connectToJack, createEmptyCircuit, insertLeadParts,
  isOffBoardPart, listModuleConnectors, removeCircuitPart, resolvePartChoice, wireModuleSource
} from '../core/circuit';
import { getSupportedProfiles } from '../core/code-profiles';
import { buildSketchString } from '../core/codegen';
import { connectModuleToSource, disconnectModuleFromSource, getWouldBeLoad, supplyFindingText, syncModulesWithCircuit } from '../core/hardware';
import { computeSupplyStatuses, findSourceConnector, listModuleLoads, pickOwnSupply, type ModuleInstance } from '../core/power';
import { addComponent, openProject, reassignComponentPin, serializeProjectDocument, setPowerRailMode } from '../store/project';
import type { BoardProfile, CircuitDocument, CircuitPartInstance, SupplyFinding, SupplyLoad, SupplyStatus } from '../types';
import { viaJson } from './helpers/project-file';
import { resetArchEnv } from './helpers/test-env';
import { derive, state } from './helpers/project-state';

const KCOMP = BOARDS['kcomp-v2'];
const ESP32 = BOARDS['esp32-s3-devkit'];
const GND_PIN: Readonly<Record<string, string>> = { 'kcomp-v2': 'PWR_GND1', 'esp32-s3-devkit': 'GND_L1' };
const BASE_MA: Readonly<Record<string, number>> = { 'kcomp-v2': KCOMP.electrical.baseCurrentMa, 'esp32-s3-devkit': ESP32.electrical.baseCurrentMa };

const getDef = (id: string) => CATALOG.components.find((c) => c.id === id);
type Params = CircuitPartInstance['params'];

const servo = (n = 1, plusNet = 'NET_K1'): ModuleInstance => ({ instanceId: `inst_${n}`, compId: 'sg90-180', pinMap: { PWM: 'D9', GND: 'PWR_GND1' }, supplyNets: { '5V': plusNet } });
const driver = (n = 1, supplyNets: Record<string, string> = { M_VM: 'NET_K1', M_GND: 'NET_GND' }): ModuleInstance =>
  ({ instanceId: `drv_${n}`, compId: 'tb6612fng', pinMap: { GND: 'I2C1_GND' }, supplyNets });
const motor = (n: number): ModuleInstance => ({ instanceId: `mot_${n}`, compId: 'dc-motor', pinMap: {} });

/** A source for modules: plus on NET_K1, minus on GND of the board. */
function motorSource(choice: string, board: BoardProfile = KCOMP, params: Params = {}): { doc: CircuitDocument; id: string } {
  const c = resolvePartChoice(choice);
  const added = addDiscretePart(createEmptyCircuit(board.id), c.partDefId, { params: { ...c.params, ...params } });
  const wired = wireModuleSource(added.doc, board, { partId: added.part.id, gndPinId: GND_PIN[board.id] })!;
  return { doc: wired.doc, id: wired.partId };
}

const statusOf = (doc: CircuitDocument, active: ModuleInstance[], boardMa = 45): SupplyStatus =>
  computeSupplyStatuses(BOARDS[doc.boardId], doc, boardMa, [], listModuleLoads(active, getDef))[0];
const findings = (s: SupplyStatus): Array<[SupplyFinding['id'], SupplyFinding['severity']]> => (s.report?.findings ?? []).filter((f) => f.severity !== 'hint').map((f) => [f.id, f.severity]);
const judge = (choice: string, active: ModuleInstance[], params: Params = {}): ReturnType<typeof findings> => findings(statusOf(motorSource(choice, KCOMP, params).doc, active));

describe('which pack suits a servo (data sheet: 4.8 to 6 V, 6.6 V for a short time)', () => {
  it('4 AA: yes, alkaline 6.0 V and 6.4 V when fresh, NiMH 4.8 V', () => {
    const { report, state: lead } = statusOf(motorSource('battery:4xAA').doc, [servo()]);
    expect(lead).toBe('connected');
    expect(report!.input).toBeUndefined();
    expect(report!.consumers.map((c) => [c.compId, c.nominalV, c.freshV, c.fit])).toEqual([['sg90-180', 6, 6.4, 'ok']]);
    expect([report!.loadMa, report!.requiredV, report!.missingInLead]).toEqual([180, 4.8, ['switch']]);
    // About 2000 mAh at 180 mA; more than half of it above 4.8 V. Calculated from the data sheet of the cell.
    expect(report!.runtime!.total.from).toBeGreaterThan(9);
    expect(report!.runtime!.total.to).toBeLessThan(13);
    expect(report!.cleanShare).toBeGreaterThan(0.5);
    expect(judge('battery:4xAA', [servo()])).toEqual([]);
    expect(judge('battery:4xAA', [servo()], { chemistry: 'nimh' })).toEqual([]);
  });

  it('3 AA are too weak and 5 AA too strong; both name the pack that fits', () => {
    for (const [choice, id] of [['battery:3xAA', 'SUP-01'], ['battery:5xAA', 'SUP-03'], ['battery:9V', 'SUP-03']] as const) {
      const status = statusOf(motorSource(choice).doc, [servo()]);
      expect(findings(status)).toEqual([[id, 'error']]);
      expect(status.report!.betterPack).toBe('4× AA');
    }
  });

  it('3 servos need more than alkaline cells deliver; rechargeable ones do', () => {
    const three = [servo(1), servo(2), servo(3)];
    const status = statusOf(motorSource('battery:4xAA').doc, three);
    expect(status.report!.loadMa).toBe(540);
    expect(findings(status).map(([id]) => id)).toContain('SUP-05');
    expect(status.report!.betterPack).toBe('4× AA NiMH');
    expect(judge('battery:4xAA', three, { chemistry: 'nimh' })).toEqual([]);
  });

  it('a power adapter works too, and has no hint about a switch', () => {
    const status = statusOf(motorSource('dc-adapter', KCOMP, { volts: 5, maxMa: 1000 }).doc, [servo()]);
    expect([status.report!.findings, status.report!.runtime]).toEqual([[], null]);
    expect(judge('dc-adapter', [servo()], { volts: 9 })).toEqual([['SUP-03', 'error']]);
  });

  it('a fuse the user put in by hand counts, and the switch goes behind it', () => {
    const { doc, id } = motorSource('battery:4xAA');
    const loads = listModuleLoads([servo()], getDef);
    const fused = insertLeadParts(doc, KCOMP, id, ['fuse'], 0, loads);
    expect(statusOf(fused, [servo()]).report!.loadLimitRef).toBeUndefined();
    const both = insertLeadParts(fused, KCOMP, id, ['switch'], 0, loads);
    expect(statusOf(both, [servo()]).leadRefs).toEqual(['F1', 'SW1']);
    expect(statusOf(both, [servo()]).report!.missingInLead).toEqual([]);
    const small = { ...both, parts: both.parts.map((p) => (p.refDes === 'F1' ? { ...p, params: { ...p.params, fuseModel: 'MF-R010' } } : p)) };
    expect(statusOf(small, [servo()]).report!.loadLimitMa).toBeLessThanOrEqual(500);
  });
});

describe('motor driver (data sheet: 2.5 to 13.5 V, full current from 4.5 V on)', () => {
  const withMotors = [driver(), motor(1), motor(2)];

  it('counts the motors behind the driver, without load', () => {
    const r = statusOf(motorSource('battery:4xAA').doc, withMotors).report!;
    expect([r.loadMa, r.consumers[0].stallMa, r.consumers[0].motors!.count]).toEqual([320, 3000, 2]);
    expect(findings(statusOf(motorSource('battery:4xAA').doc, withMotors))).toEqual([]);
  });

  it('shares four motors out over two drivers', () => {
    const active = [driver(1), driver(2), motor(1), motor(2), motor(3)];
    expect(listModuleLoads(active, getDef).map((l) => l.motors?.count ?? 0)).toEqual([2, 1]);
  });

  it('without a motor there is no run time, and nothing divides by zero', () => {
    const r = statusOf(motorSource('battery:4xAA').doc, [driver()]).report!;
    expect([r.loadMa, r.runtime]).toEqual([0, null]);
    expect(Number.isFinite(r.cleanShare)).toBe(true);
  });

  it('below 4.5 V it works with less current: a warning; more than the motors take: a warning; more than the driver takes: an error', () => {
    expect(judge('battery:2xAA', withMotors)).toEqual([['SUP-01', 'warning']]);
    expect(judge('battery:1xAA', withMotors)).toEqual([['SUP-01', 'error']]);
    expect(judge('battery:6xAA', withMotors)).toEqual([['SUP-03', 'warning']]);
    expect(judge('battery:6xAA', [driver()])).toEqual([]);
    expect(judge('battery:9xAA', [driver()])).toEqual([]);
    expect(judge('battery:10xAA', withMotors)).toEqual([['SUP-03', 'error']]);
  });

  it('its two ground pins are one point: minus on the motor terminal alone is a common ground', () => {
    const { doc, id } = motorSource('battery:4xAA');
    const own = assignPartPinNet(doc, KCOMP, id, '-', { kind: 'new-node' });
    const minus = own.parts[0].pinNets['-'];
    expect(statusOf(own, [driver(1, { M_VM: 'NET_K1', M_GND: minus }), motor(1)]).state).toBe('connected');
    expect(statusOf(own, [{ ...driver(1, { M_VM: 'NET_K1', M_GND: minus }), pinMap: {} }]).state).toBe('no-gnd');
  });
});

describe('SUP-07: two supplies, nothing works', () => {
  it.each([KCOMP, ESP32])('minus open or only at the servo: an error, and the button joins it with GND ($id)', (board) => {
    const { doc, id } = motorSource('battery:4xAA', board);
    const open = assignPartPinNet(doc, board, id, '-', { kind: 'none' });
    expect(statusOf(open, [servo()]).state).toBe('no-gnd');
    expect(findings(statusOf(open, [servo()]))).toEqual([['SUP-07', 'error']]);
    const fixed = connectCommonGround(open, board, id, GND_PIN[board.id]);
    expect([statusOf(fixed, [servo()]).state, findings(statusOf(fixed, [servo()]))]).toEqual(['connected', []]);

    // Both wires of the servo at the battery, none to the board: the classic mistake.
    const apart = assignPartPinNet(doc, board, id, '-', { kind: 'new-node' });
    const minus = apart.parts[0].pinNets['-'];
    const lonely: ModuleInstance = { ...servo(), pinMap: { PWM: 'D9' }, supplyNets: { '5V': 'NET_K1', GND: minus } };
    expect(findings(statusOf(apart, [lonely]))).toEqual([['SUP-07', 'error']]);
    const joined = connectCommonGround(apart, board, id, GND_PIN[board.id]);
    expect(joined.nets.some((n) => n.id === minus)).toBe(false);
    expect(joined.nets.find((n) => n.id === 'NET_GND')!.boardPinIds).toEqual([GND_PIN[board.id]]);
  });

  it('a switch in the minus wire stays in it', () => {
    const { doc, id } = motorSource('battery:4xAA');
    const sw = addDiscretePart(assignPartPinNet(doc, KCOMP, id, '-', { kind: 'none' }), 'switch', {});
    const wired = connectPartPins(sw.doc, id, '-', sw.part.id, '2').doc;
    const out = assignPartPinNet(wired, KCOMP, sw.part.id, '1', { kind: 'new-node' });
    const fixed = connectCommonGround(out, KCOMP, id, 'PWR_GND1');
    expect(fixed.parts.find((p) => p.id === sw.part.id)!.pinNets['1']).toBe('NET_GND');
    expect(fixed.parts.find((p) => p.id === id)!.pinNets['-']).not.toBe('NET_GND');
    expect(statusOf(fixed, [servo()]).report!.missingInLead).toEqual([]);
  });

  it('names the ground pin of the module when that is the wire that is missing (#252)', () => {
    const { doc, id } = motorSource('battery:4xAA');
    const added = addDiscretePart(doc, 'terminal', {});
    const elsewhere = assignPartPinNet(added.doc, KCOMP, added.part.id, '1', { kind: 'new-node' });
    const g2 = elsewhere.parts.find((p) => p.id === added.part.id)!.pinNets['1'];
    const lost = { ...servo(), pinMap: { PWM: 'D9' }, supplyNets: { '5V': 'NET_K1', GND: g2 } };
    const textsOf = (d: CircuitDocument, ...active: ModuleInstance[]): string[] => {
      const s = statusOf(d, active);
      return s.report!.findings.filter((f) => f.id === 'SUP-07').map((f) => supplyFindingText(KCOMP, s, s.report!, f));
    };
    const pinText = expect.stringMatching(/^Pin GND of Angle Servo Motor \(0–180°\) is not connected to GND: /);
    const minusText = expect.stringMatching(/ have no common GND: .* Connect minus of BT1 to GND\.$/);
    expect(statusOf(elsewhere, [lost]).state).toBe('no-gnd');
    // Without any wire it is an open pin, and the module reports that itself
    expect(statusOf(doc, [{ ...servo(), pinMap: { PWM: 'D9' } }]).state).toBe('connected');
    expect(textsOf(elsewhere, servo(1), { ...lost, instanceId: 'inst_2' })).toEqual([pinText]);
    expect(listModuleConnectors(elsewhere, KCOMP, id, listModuleLoads([lost], getDef))).toEqual([]);
    // Both wires are missing: both are named
    const minusOpen = assignPartPinNet(elsewhere, KCOMP, id, '-', { kind: 'none' });
    expect(textsOf(minusOpen, lost)).toEqual([minusText, pinText]);
    // Behind a switch the pin is on GND, so only minus is missing
    const sw = addDiscretePart(minusOpen, 'switch', { pinNets: { '1': g2 } });
    expect(textsOf(assignPartPinNet(sw.doc, KCOMP, sw.part.id, '2', { kind: 'board-pin', boardPinId: 'PWR_GND1' }), lost)).toEqual([minusText]);
  });

  it('swapped wires are named as such', () => {
    const { doc, id } = motorSource('battery:4xAA');
    const swapped = { ...doc, parts: doc.parts.map((p) => (p.id === id ? { ...p, pinNets: { '+': 'NET_GND', '-': 'NET_K1' } } : p)) };
    expect(statusOf(swapped, [servo()]).state).toBe('reversed');
  });
});

describe('the board and its own supply are left alone', () => {
  beforeEach(() => resetArchEnv('kcomp-v2'));

  async function design(boardId: string, order: ReadonlyArray<'board' | 'motor'>, modules = ['sg90-180']): Promise<void> {
    resetArchEnv(boardId);
    for (const id of modules) await addComponent(id);
    const board = BOARDS[boardId];
    let doc = createEmptyCircuit(boardId);
    for (const kind of order) {
      if (kind === 'motor') {
        const wired = wireModuleSource(doc, board, { gndPinId: GND_PIN[boardId] })!;
        doc = wired.doc;
        state.active.forEach((inst) => connectModuleToSource(inst, wired));
        continue;
      }
      const added = addDiscretePart(doc, 'battery', { params: boardId === 'kcomp-v2' ? { cells: 8 } : { cells: 4, chemistry: 'nimh' } });
      if (boardId === 'kcomp-v2') doc = connectToJack(added.doc, board, added.part.id);
      else {
        const plus = assignPartPinNet(added.doc, board, added.part.id, '+', { kind: 'board-pin', boardPinId: '5V_L' });
        doc = insertLeadParts(assignPartPinNet(plus, board, added.part.id, '-', { kind: 'board-pin', boardPinId: 'GND_L1' }), board, added.part.id, ['diode']);
      }
    }
    state.circuit = doc;
  }

  it.each(['kcomp-v2', 'esp32-s3-devkit'])('the servo leaves the current of the board (%s)', async (boardId) => {
    await design(boardId, []);
    expect(derive().usbCurrent.total).toBe(BASE_MA[boardId] + 180);
    await design(boardId, ['motor']);
    expect(derive().usbCurrent.total).toBe(BASE_MA[boardId]);
    // No source feeds the board, so its limit is that of USB.
    expect(derive().currentBudget).toEqual({ total: BASE_MA[boardId], max: BOARDS[boardId].electrical.usbMaxMa });
    expect(derive().pendingPins).toEqual([]);
  });

  it.each([
    ['kcomp-v2', ['board', 'motor']], ['kcomp-v2', ['motor', 'board']], ['esp32-s3-devkit', ['board', 'motor']], ['esp32-s3-devkit', ['motor', 'board']]
  ] as const)('two sources on %s, added as %j: each keeps to its own', async (boardId, order) => {
    await design(boardId, order);
    const supplies = derive().supplies;
    const own = supplies.find((s) => s.report && !s.report.input)!;
    const main = supplies.find((s) => s.report?.input)!;
    expect(supplies.map((s) => s.refDes)).toEqual(['BT1', 'BT2']);
    expect([own.report!.loadMa, own.report!.consumers.length, main.report!.consumers.length]).toEqual([180, 1, 0]);
    expect(derive().currentBudget.ref).toBe(main.refDes);
    expect(derive().currentBudget.total).toBe(Math.round(main.report!.loadMa));
    expect(main.report!.loadMa).toBe(BASE_MA[boardId] + main.report!.ownMa);
    // The second battery has no way to an input, so nothing measures it.
    expect([own.monitor, derive().batteryMonitor]).toEqual([undefined, null]);
  });

  it('one source for both: the load is the sum, the board still counts as fed by it', async () => {
    await design('esp32-s3-devkit', ['board']);
    const net = state.circuit!.parts.find((p) => p.partDefId === 'battery')!.pinNets['+'];
    connectModuleToSource(state.active[0], { plusNet: net, minusNet: 'NET_GND' });
    const [status] = derive().supplies;
    expect([status.report!.input!.feeds.length > 0, status.report!.loadMa]).toEqual([true, BASE_MA['esp32-s3-devkit'] + 180 + status.report!.ownMa]);
    expect(derive().currentBudget.ref).toBe('BT1');
  });

  it('only the servo of the radar moves over, the distance sensor stays on the board', async () => {
    await design('kcomp-v2', ['motor'], ['hcsr04-sg90']);
    expect(state.active[0].supplyNets).toEqual({ SERVO_5V: 'NET_K1' });
    expect([state.active[0].pinMap.VCC, state.active[0].pinMap.SERVO_GND].every(Boolean)).toBe(true);
    expect(derive().usbCurrent.total).toBe(KCOMP.electrical.baseCurrentMa + 15);
  });

  it('a driver gets both motor wires; without them nothing is reported', async () => {
    await design('kcomp-v2', [], ['tb6612fng']);
    expect([derive().pendingPins, state.active[0].supplyNets]).toEqual([[], undefined]);
    await design('kcomp-v2', ['motor'], ['tb6612fng']);
    expect(state.active[0].supplyNets).toEqual({ M_VM: 'NET_K1', M_GND: 'NET_GND' });
    expect(derive().usbCurrent.total).toBe(KCOMP.electrical.baseCurrentMa + 10);
  });

  it('nothing wires the servo back to 5 V by itself, a board pin of the user does', async () => {
    await design('kcomp-v2', ['motor']);
    const inst = state.active[0];
    setPowerRailMode('rail');
    await addComponent('hcsr04');
    expect([inst.supplyNets, inst.pinMap['5V']]).toEqual([{ '5V': 'NET_K1' }, undefined]);
    reassignComponentPin(inst.instanceId, '5V', 'PWR_5V');
    expect([inst.supplyNets, inst.pinMap['5V']]).toEqual([undefined, 'PWR_5V']);
  });

  it('back to the board: the servo gets 5 V again, the driver stays open', async () => {
    await design('kcomp-v2', ['motor'], ['sg90-180', 'tb6612fng']);
    state.active.forEach((inst) => disconnectModuleFromSource(state, inst));
    expect(state.active.map((i) => i.supplyNets)).toEqual([undefined, undefined]);
    expect([Boolean(state.active[0].pinMap['5V']), state.active[1].pinMap.M_VM]).toEqual([true, undefined]);
  });

  it('is saved and opened again; without a circuit the servo is back on the board, a project without one has no such field', async () => {
    await design('kcomp-v2', ['motor']);
    const saved = viaJson(serializeProjectDocument());
    expect(saved.nodes[0].modules[0].supplyNets).toEqual({ '5V': 'NET_K1' });
    await openProject(saved);
    expect([state.active[0].supplyNets, derive().supplies[0].report!.consumers[0].instanceId]).toEqual([{ '5V': 'NET_K1' }, state.active[0].instanceId]);
    delete saved.nodes[0].circuit;
    await openProject(saved);
    expect([state.active[0].supplyNets, state.active[0].pinMap['5V']]).toEqual([undefined, 'PWR_5V']);
    await design('kcomp-v2', []);
    expect(JSON.stringify(serializeProjectDocument())).not.toContain('supplyNets');
  });

  it('module pins follow the circuit: a new name, a switch in between, and back to the board without a battery', async () => {
    await design('kcomp-v2', ['motor']);
    const inst = state.active[0];
    const change = (next: CircuitDocument): string[] => {
      const lost = syncModulesWithCircuit(state, state.circuit!, next).map((d) => d.id);
      state.circuit = next;
      return lost;
    };
    const bt = state.circuit!.parts[0].id;
    expect(change(insertLeadParts(state.circuit!, KCOMP, bt, ['switch'], 0, derive().supplyLoads))).toEqual([]);
    expect([inst.supplyNets, derive().supplies[0].leadRefs]).toEqual([{ '5V': 'NET_K1' }, ['SW1']]);

    // Joined with a net of the board, the internal name disappears.
    const cap = addDiscretePart(state.circuit!, 'capacitor-electrolytic', {});
    const onVin = assignPartPinNet(cap.doc, KCOMP, cap.part.id, '1', { kind: 'board-pin', boardPinId: 'PWR_VIN' });
    expect(change(connectPartPins(onVin, cap.part.id, '1', state.circuit!.parts.find((p) => p.refDes === 'SW1')!.id, '1').doc)).toEqual([]);
    expect(inst.supplyNets).toEqual({ '5V': 'NET_VIN' });

    expect(change(removeCircuitPart(state.circuit!, bt))).toEqual(['sg90-180']);
    expect([inst.supplyNets, Boolean(inst.pinMap['5V'])]).toEqual([undefined, true]);
  });

  it.each(['kcomp-v2', 'esp32-s3-devkit'])('the program does not care where the power comes from: every sketch stays the same (%s)', async (boardId) => {
    const modules = ['sg90-180', 'hcsr04-sg90', 'tb6612fng', 'dc-motor'];
    const sketches = (): string[] => getSupportedProfiles(BOARDS[boardId]).map(({ id }) => {
      state.codeProfile = id;
      return buildSketchString(state, derive());
    });
    await design(boardId, [], modules);
    const onBoard = sketches();
    await design(boardId, ['motor'], modules);
    expect(state.active.filter((i) => i.supplyNets)).toHaveLength(3);
    expect(sketches()).toEqual(onBoard);
  });

  it('a second servo joins the battery that is there, but not one with the wrong voltage', async () => {
    await design('kcomp-v2', ['motor']);
    await addComponent('sg90-180');
    const load = getWouldBeLoad(state.active, state.active[1])!;
    expect(pickOwnSupply(state.circuit, derive().supplies, load)?.supply.refDes).toBe('BT1');
    const tooStrong = { ...state.circuit!, parts: state.circuit!.parts.map((p) => ({ ...p, params: { ...p.params, cells: 6 } })) };
    expect(pickOwnSupply(tooStrong, computeSupplyStatuses(KCOMP, tooStrong, 45, [], derive().supplyLoads), load)).toBeNull();
    // The battery of the board is none for a servo, even with a voltage that would fit.
    await design('esp32-s3-devkit', ['board']);
    expect(pickOwnSupply(state.circuit, derive().supplies, getWouldBeLoad(state.active, state.active[0])!)).toBeNull();
  });

  it('every finding has a sentence without a gap', async () => {
    await design('kcomp-v2', ['motor']);
    const texts: string[] = [];
    for (const cells of [1, 3, 5, 6, 10]) {
      for (const active of [[servo()], [driver(), motor(1), motor(2)], [servo(1), servo(2), servo(3)]]) {
        const { doc, id } = motorSource('battery:4xAA', KCOMP, { cells });
        for (const d of [doc, assignPartPinNet(doc, KCOMP, id, '-', { kind: 'none' })]) {
          const s = statusOf(d, active);
          texts.push(...s.report!.findings.map((f) => supplyFindingText(KCOMP, s, s.report!, f)));
        }
      }
    }
    expect(texts.length).toBeGreaterThan(20);
    for (const text of texts) expect(text).not.toMatch(/\{\w+\}|undefined|NaN|^supply\./);
  });
});

describe('connector for the motor supply', () => {
  const loads: SupplyLoad[] = listModuleLoads([servo()], getDef);

  it('brings only the switch along: no fuse, no diode', () => {
    const { doc, id } = motorSource('battery:4xAA');
    expect(listModuleConnectors(doc, KCOMP, id, loads)).toEqual(['jst-xh', 'terminal', 'dc-jack']);
    const next = connectModulesToShield(doc, KCOMP, id, 'jst-xh', loads);
    expect(next.parts.filter((p) => !isOffBoardPart(p)).map((p) => p.partDefId).sort()).toEqual(['jst-xh', 'switch']);
    const status = statusOf(next, [servo()]);
    expect([status.state, status.leadRefs, findings(status)]).toEqual(['connected', ['SW1'], []]);
    expect(findSourceConnector(next, next.parts.find((p) => p.id === id)!)?.partDefId).toBe('jst-xh');
    // The net of the servo is its own, never 5 V.
    expect(next.nets.find((n) => n.id === 'NET_K1')).toMatchObject({ scope: 'circuit-internal', boardPinIds: [] });
    expect(listModuleConnectors(next, KCOMP, id, loads)).toEqual([]);
    expect(connectModulesToShield(next, KCOMP, id, 'jst-xh', loads)).toBe(next);
  });

  it('keeps a switch that is there, and an adapter needs none', () => {
    const { doc, id } = motorSource('battery:4xAA');
    const switched = insertLeadParts(doc, KCOMP, id, ['switch'], 0, loads);
    expect(connectModulesToShield(switched, KCOMP, id, 'terminal', loads).parts.filter((p) => p.partDefId === 'switch')).toHaveLength(1);
    const adapter = motorSource('dc-adapter', KCOMP, { volts: 5 });
    expect(listModuleConnectors(adapter.doc, KCOMP, adapter.id, loads)).toEqual(['dc-jack']);
    expect(connectModulesToShield(adapter.doc, KCOMP, adapter.id, 'dc-jack', loads).parts.map((p) => p.partDefId)).toEqual(['dc-adapter', 'dc-jack']);
  });

  it('is not offered for the battery of the board', () => {
    const board = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'battery', { params: { cells: 8 } });
    expect(listModuleConnectors(connectToJack(board.doc, KCOMP, board.part.id), KCOMP, board.part.id, loads)).toEqual([]);
  });
});

describe('module data', () => {
  const json = { ...getDef('sg90-180')!, schema: 'kcomp-module/1' } as Record<string, unknown>;
  for (const key of ['svgFile', 'friendlyName', 'subtitle', 'maxReason', 'shortWarn', 'protoNote']) delete json[key];
  const errorsWith = (patch: Record<string, unknown>): string[] => {
    const pins = getDef('sg90-180')!.pins.map((p) => (p.supply ? { ...p, supply: { ...p.supply, ...patch } } : p));
    return [...validateModuleJson({ ...json, pins }, 'sg90-180').errors];
  };

  it('every limit has a data sheet and stands in order', () => {
    expect(errorsWith({})).toEqual([]);
    expect(errorsWith({ source: '' }).join()).toContain('data sheet');
    expect(errorsWith({ minV: 7 }).join()).toContain('minV');
    expect(errorsWith({ groundPin: 'NOPE' }).join()).toContain('groundPin');
    expect(errorsWith({ currentMa: 900 }).join()).toContain('currentMa');
    expect(CATALOG.components.filter((c) => c.pins.some((p) => p.supply)).map((c) => c.id).sort()).toEqual(['hcsr04-sg90', 'sg90-180', 'sg90-360', 'tb6612fng']);
  });
});
