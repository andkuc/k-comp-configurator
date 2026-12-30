// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #242: a file edited by hand can have a wire at a pin that its part or module does not have. Such a wire is left out and named.
// Before, it took a pin of the board and stood in the netlist, but no view showed it, so nobody could take it away.
import { beforeEach, describe, expect, it } from 'vitest';
import { CORE_DISCRETE_PARTS, disconnectCircuitPin, setCircuitWireWaypoints, updateDiscretePartParams } from '../core/circuit';
import { getPinOccupancy } from '../core/hardware';
import { t } from '../i18n';
import { projectStore } from '../store';
import { openProject } from '../store/project';
import type { CircuitDocument, CircuitNetDef, CircuitPartInstance, DiscretePartDef, PlacedModuleRecord } from '../types';
import { startApp } from './helpers/project-app';
import { projectFile, viaJson } from './helpers/project-file';
import { state } from './helpers/project-state';

const BOARD = 'kcomp-v2';
const PATH = [{ x: 10, y: 20 }];

const part = (refDes: string, partDefId: string, pinNets: Record<string, string>, more: Partial<CircuitPartInstance> = {}): CircuitPartInstance =>
  ({ id: `cpart_${refDes}`, refDes, partDefId, valueLabel: '', params: {}, pinNets, ...more });

const net = (id: string): CircuitNetDef => ({ id, label: id, kind: 'signal', scope: 'circuit-internal', boardPinIds: [] });

const circuitWith = (parts: CircuitPartInstance[], extra: Partial<CircuitDocument> = {}): CircuitDocument => ({
  schema: 'kcomp-circuit/1',
  boardId: BOARD,
  parts,
  nets: [...new Set(parts.flatMap((p) => Object.values(p.pinNets)))].map(net),
  ...extra
});

/** Opens a project like a file from outside and returns what the user is told. */
async function open(circuit: CircuitDocument | null, modules: PlacedModuleRecord[] = []): Promise<ReadonlyArray<string>> {
  const { loaded, notes } = await openProject(viaJson(projectFile({ boardId: BOARD, circuit, modules })));
  expect(loaded).toBe(true);
  return notes;
}

const named = (count: number, list: string): string => t('toast.lostWiresSkipped', { count, list });
const pinNets = (): unknown => state.circuit?.parts.map((p) => p.pinNets);
const isFree = (pinId: string): boolean => getPinOccupancy(state, projectStore.getDerived().pinClaims)[pinId].isFree;

beforeEach(() => startApp(BOARD));

describe('a part of the circuit with a wire at a pin it does not have', () => {
  it('opens without this wire, and the pin of the board is free again', async () => {
    expect(await open(circuitWith([part('R1', 'resistor', { '1': 'NET_D7', '9': 'NET_D8' })]))).toEqual([named(1, 'R1 (9)')]);
    expect(pinNets()).toEqual([{ '1': 'NET_D7' }]);
    expect(state.circuit?.nets.map((n) => n.id)).toEqual(['NET_D7']);
    expect([isFree('D7'), isFree('D8')]).toEqual([false, true]);
  });

  it('loses the path of this wire, too, and keeps the others', async () => {
    const wireWaypoints = { '1': PATH, '9': PATH, 'node:NET_A:1': PATH };
    await open(circuitWith([part('R1', 'resistor', { '1': 'NET_A', '9': 'NET_B' }, { wireWaypoints })]));
    expect(state.circuit?.parts[0].wireWaypoints).toEqual({ '1': PATH, 'node:NET_A:1': PATH });
  });

  it('the values of a part decide which pins it has', async () => {
    const headers = [2, 6].map((pinCount) => part(`J${pinCount}`, 'pin-header', { '5': 'NET_A' }, { params: { pinCount } }));
    expect(await open(circuitWith(headers))).toEqual([named(1, 'J2 (5)')]);
    expect(pinNets()).toEqual([{}, { '5': 'NET_A' }]);
  });

  it('a part the project brings along has the pins of its own definition', async () => {
    const own: DiscretePartDef = { ...CORE_DISCRETE_PARTS.find((d) => d.id === 'resistor')!, id: 'own-part', pins: [{ id: 'IN', name: 'IN', electricalRole: 'passive' }] };
    expect(await open(circuitWith([part('X1', 'own-part', { IN: 'NET_A', '1': 'NET_B' })], { customParts: [own] }))).toEqual([named(1, 'X1 (1)')]);
    expect(pinNets()).toEqual([{ IN: 'NET_A' }]);
  });

  it('is named by its kind when it has no name, and after the parts nobody knows', async () => {
    const parts = [part('', 'resistor', { '9': 'NET_A' }), part('C1', 'no-such-part', { '9': 'NET_B' })];
    expect(await open(circuitWith(parts))).toEqual([t('toast.unknownPartsSkipped', { count: 1, list: 'C1 (no-such-part)' }), named(1, 'resistor (9)')]);
  });
});

describe('a module with a wire at a pin that cannot have it', () => {
  const probe = (record: Partial<PlacedModuleRecord>): PlacedModuleRecord => ({ compId: 'ds18b20', pinMap: {}, ...record });

  it('opens without a wire at a pin it does not have, and the pin of the board is free again', async () => {
    const notes = await open(null, [probe({ pinMap: { DQ: 'D7', GHOST: 'D8' }, wireWaypoints: { DQ: PATH, GHOST: PATH } })]);
    expect(notes).toEqual([named(1, 'Waterproof Temp Probe (GHOST)')]);
    expect(state.active.map((i) => [i.pinMap, i.wireWaypoints])).toEqual([[{ DQ: 'D7' }, { DQ: PATH }]]);
    expect([isFree('D7'), isFree('D8')]).toEqual([false, true]);
  });

  it('a pin that takes no net of the circuit is open again, and the app says so', async () => {
    const notes = await open(circuitWith([part('R1', 'resistor', { '1': 'NET_A' })]), [probe({ supplyNets: { '5V': 'NET_A' } })]);
    expect(notes).toEqual([named(1, 'Waterproof Temp Probe (5V)')]);
    expect(state.active[0].supplyNets).toBeUndefined();
    expect(projectStore.getDerived().pendingPins.map((p) => p.pinId)).toContain('5V');
  });

  it('a motor supply stays on its net, unless the net was only there for a wire that is left out', async () => {
    const servo = { compId: 'sg90-180', pinMap: {}, supplyNets: { '5V': 'NET_BAT' } };
    expect(await open(circuitWith([part('R1', 'resistor', { '1': 'NET_BAT' })]), [servo])).toEqual([]);
    expect(state.active[0].supplyNets).toEqual({ '5V': 'NET_BAT' });
    expect(await open(circuitWith([part('R1', 'resistor', { '9': 'NET_BAT' })]), [servo])).toEqual([named(1, 'R1 (9)')]);
    expect(state.active[0].supplyNets).toBeUndefined();
  });

  it('a pin without a wire is nothing to tell', async () => {
    expect(await open(null, [probe({ pinMap: { GHOST: null } })])).toEqual([]);
    expect(state.active[0].pinMap).toEqual({});
  });

  it('parts and modules share one sentence', async () => {
    expect(await open(circuitWith([part('R1', 'resistor', { '9': 'NET_A' })]), [probe({ pinMap: { GHOST: 'D8' } })]))
      .toEqual([named(2, 'R1 (9), Waterproof Temp Probe (GHOST)')]);
  });
});

describe('a wire that goes takes its path with it', () => {
  const doc = circuitWith([part('J1', 'pin-header', { '1': 'NET_A', '5': 'NET_B' }, { params: { pinCount: 6 } })]);

  it('when somebody takes it away, also the only path of a part', () => {
    const drawn = setCircuitWireWaypoints(doc, 'cpart_J1', '5', PATH);
    expect(disconnectCircuitPin(drawn, 'cpart_J1', '5').parts[0].wireWaypoints).toBeUndefined();
    expect(disconnectCircuitPin(drawn, 'cpart_J1', '1').parts[0].wireWaypoints).toEqual({ '5': PATH });
  });

  it('when the part loses the pin', () => {
    const smaller = updateDiscretePartParams(setCircuitWireWaypoints(doc, 'cpart_J1', '5', PATH), 'cpart_J1', { pinCount: 2 });
    expect([smaller.parts[0].pinNets, smaller.parts[0].wireWaypoints]).toEqual([{ '1': 'NET_A' }, undefined]);
  });
});
