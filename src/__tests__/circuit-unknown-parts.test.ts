// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #222: a file can have a part nobody knows, from another version or written by hand. It is left out of the circuit and named, like a
// module the board does not take. Before, it stayed in the project, on no canvas and without a word.
import { beforeEach, describe, expect, it } from 'vitest';
import { CORE_DISCRETE_PARTS, getDiscretePartDef, resolvePartPins } from '../core/circuit';
import { getCompDef, getDisplayLabel } from '../core/hardware';
import { t } from '../i18n';
import { openProject, performUndo } from '../store/project';
import type { CircuitDocument, CircuitNetDef, CircuitPartInstance, DiscretePartDef, ProjectDocument } from '../types';
import { startApp } from './helpers/project-app';
import { projectFile, viaJson } from './helpers/project-file';
import { state } from './helpers/project-state';

const BOARD = 'kcomp-v2';

const part = (refDes: string, partDefId: string, pinNets: Record<string, string>): CircuitPartInstance =>
  ({ id: `cpart_${refDes}`, refDes, partDefId, valueLabel: '', params: {}, pinNets });

const inner = (id: string): CircuitNetDef => ({ id, label: id, kind: 'signal', scope: 'circuit-internal', boardPinIds: [] });

const circuitWith = (parts: CircuitPartInstance[], extra: Partial<CircuitDocument> = {}): CircuitDocument => ({
  schema: 'kcomp-circuit/1',
  boardId: BOARD,
  parts,
  nets: [...new Set(parts.flatMap((p) => Object.values(p.pinNets)))].map(inner),
  ...extra
});

const fileWith = (circuit: CircuitDocument, modules: ProjectDocument['nodes'][number]['modules'] = []): unknown =>
  viaJson(projectFile({ boardId: BOARD, circuit, modules }));

const named = (count: number, list: string): string => t('toast.unknownPartsSkipped', { count, list });
const refs = (): string[] | undefined => state.circuit?.parts.map((p) => p.refDes);
const nets = (): string[] | undefined => state.circuit?.nets.map((n) => n.id);

describe('the parts of the library', () => {
  it.each(['capacitor', 'terminal-2p', 'TestPoint_1mm'])('the old ID %s is not one of them', (id) => {
    expect(getDiscretePartDef(id)).toBeUndefined();
  });
});

describe('a part nobody knows', () => {
  beforeEach(() => startApp(BOARD));

  it('is left out and named, the rest of the circuit opens', async () => {
    const circuit = circuitWith([
      part('R1', 'resistor', { '1': 'NET_A', '2': 'NET_B' }),
      part('C1', 'capacitor', { '1': 'NET_B', '2': 'NET_C' }),
      part('Q1', 'no-such-part', { '1': 'NET_D' })
    ]);
    expect(await openProject(fileWith(circuit))).toEqual({ loaded: true, notes: [named(2, 'C1 (capacitor), Q1 (no-such-part)')] });
    expect(refs()).toEqual(['R1']);
    expect(nets()).toEqual(['NET_A', 'NET_B']);
  });

  it('a module that hangs on its net is back on the board, and the user learns it', async () => {
    const circuit = circuitWith([part('BT1', 'power-bank', { '+': 'NET_BANK', '-': 'NET_GND' })]);
    const servo = { compId: 'sg90-180', pinMap: { PWM: 'D9', GND: 'PWR_GND1' }, supplyNets: { '5V': 'NET_BANK' } };
    const pin = `${getDisplayLabel(getCompDef(servo.compId))} (5V)`;
    expect((await openProject(fileWith(circuit, [servo]))).notes).toEqual([
      named(1, 'BT1 (power-bank)'), t('toast.lostWiresSkipped', { count: 1, list: pin }), t('toast.autoConnected', { list: `${pin} → PWR_5V` })
    ]);
    expect(state.active.map((inst) => [inst.supplyNets, inst.pinMap['5V']])).toEqual([[undefined, 'PWR_5V']]);
  });

  it('without a name of its own the kind is named', async () => {
    expect((await openProject(fileWith(circuitWith([part('', 'no-such-part', {})])))).notes).toEqual([named(1, 'no-such-part')]);
  });

  it('undo brings back what was there before', async () => {
    await openProject(fileWith(circuitWith([part('R7', 'resistor', { '1': 'NET_A' })])));
    await openProject(fileWith(circuitWith([part('C1', 'capacitor', {})])));
    expect(refs()).toEqual([]);
    await performUndo();
    expect(refs()).toEqual(['R7']);
  });
});

describe('a circuit with parts that are known', () => {
  beforeEach(() => startApp(BOARD));

  it('opens as it is, without a note: the library, and parts the project brings along', async () => {
    const own: DiscretePartDef = { ...getDiscretePartDef('resistor')!, id: 'own-part' };
    const parts = [...CORE_DISCRETE_PARTS, own].map((def, i) => part(`X${i}`, def.id, { [resolvePartPins(def, {})[0].id]: `NET_${i}` }));
    const circuit = circuitWith(parts, { customParts: [own] });
    expect(await openProject(fileWith(circuit))).toEqual({ loaded: true, notes: [] });
    expect(state.circuit).toEqual(viaJson(circuit));
  });

  it('a net nobody uses goes without a word, as with every change of a circuit (#245)', async () => {
    const circuit = circuitWith([part('R1', 'resistor', { '1': 'NET_A' })], { nets: [inner('NET_A'), inner('NET_LONELY')] });
    expect((await openProject(fileWith(circuit))).notes).toEqual([]);
    expect(nets()).toEqual(['NET_A']);
  });
});
