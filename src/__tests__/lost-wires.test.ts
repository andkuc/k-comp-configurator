// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A file edited by hand can have a wire at a pin that its part or module does not have (#242), or to a pin that the board does not have
// (#244). Such a wire is left out and named. Before, no view showed it, so nobody could take it away: the first kind took a pin of
// the board, with the second kind an open pin counted as connected.
import { beforeEach, describe, expect, it } from 'vitest';
import { boardOf } from '../boards';
import { CORE_DISCRETE_PARTS } from '../core/circuit';
import { getCompDef, getDisplayLabel, getPinOccupancy } from '../core/hardware';
import { t } from '../i18n';
import { projectStore } from '../store';
import { openProject, performUndo } from '../store/project';
import type { CircuitDocument, CircuitNetDef, CircuitPartInstance, DiscretePartDef, LaidWire, PlacedModuleRecord } from '../types';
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
const connected = (list: string): string => t('toast.autoConnected', { list });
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

  it('loses the way of this wire, too, and of any other wire that is not there', async () => {
    const parts = [part('R1', 'resistor', { '1': 'NET_D7', '2': 'NET_A', '9': 'NET_D8' }), part('R2', 'resistor', { '1': 'NET_A' })];
    const from = (pinId: string): { partId: string; pinId: string } => ({ partId: 'cpart_R1', pinId });
    const laid: LaidWire[] = [
      { wire: { kind: 'board', from: from('1'), boardPinId: 'D7' }, corners: PATH },
      { wire: { kind: 'internal', from: from('2'), to: { partId: 'cpart_R2', pinId: '1' } }, corners: PATH }
    ];
    const lost: LaidWire[] = [
      { wire: { kind: 'board', from: from('9'), boardPinId: 'D8' }, corners: PATH },
      { wire: { kind: 'board', from: from('1'), boardPinId: 'D6' }, corners: PATH },
      { wire: { kind: 'internal', from: from('2'), to: { partId: 'cpart_R3', pinId: '1' } }, corners: PATH }
    ];
    await open(circuitWith(parts, { laidWires: [...lost, ...laid] }));
    expect(state.circuit?.laidWires).toEqual(laid);
    await open(circuitWith([], { laidWires: lost }));
    expect(state.circuit).toEqual({ schema: 'kcomp-circuit/1', boardId: BOARD, parts: [], nets: [] });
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

describe('a part of the circuit on a net that is not there', () => {
  const boardNet = (id: string, ...boardPinIds: string[]): CircuitNetDef => ({ ...net(id), scope: 'board', boardPinIds });

  it('opens without a wire to a pin the board does not have', async () => {
    const r1 = part('R1', 'resistor', { '1': 'NET_D7', '2': 'NET_D99' });
    expect(await open(circuitWith([r1], { nets: [boardNet('NET_D7', 'D7'), boardNet('NET_D99', 'D99')] }))).toEqual([named(1, 'R1 (2)')]);
    expect(pinNets()).toEqual([{ '1': 'NET_D7' }]);
    expect(state.circuit?.nets).toEqual([boardNet('NET_D7', 'D7')]);
  });

  it('opens without a wire to a node the circuit does not have', async () => {
    expect(await open(circuitWith([part('R1', 'resistor', { '1': 'NET_X' })], { nets: [] }))).toEqual([named(1, 'R1 (1)')]);
  });

  it('keeps a wire to a net of the board, whether the circuit describes it or not', async () => {
    const r1 = part('R1', 'resistor', { '1': 'NET_GND', '2': 'NET_D7' });
    expect(await open(circuitWith([r1], { nets: [boardNet('NET_GND')] }))).toEqual([]);
    expect(pinNets()).toEqual([r1.pinNets]);
  });

  it('a net ends only at pins of the board that belong to it', async () => {
    const r1 = part('R1', 'resistor', { '1': 'NET_GND' });
    expect(await open(circuitWith([r1], { nets: [boardNet('NET_GND', 'D99', 'D7', 'PWR_GND2')] }))).toEqual([]);
    expect(state.circuit?.nets).toEqual([boardNet('NET_GND', 'PWR_GND2')]);
  });
});

describe('a module with a wire it cannot have', () => {
  const WIRED = { '5V': 'PWR_5V', GND: 'PWR_GND1', DQ: 'D7' };
  const probe = (record: Partial<PlacedModuleRecord> = {}): PlacedModuleRecord => ({ compId: 'ds18b20', pinMap: WIRED, ...record });
  const servo = (netId: string): PlacedModuleRecord => ({ compId: 'sg90-180', pinMap: { PWM: 'D9', GND: 'PWR_GND1' }, supplyNets: { '5V': netId } });

  it('at a pin it does not have: opens without it, and the pin of the board is free again', async () => {
    const notes = await open(null, [probe({ pinMap: { ...WIRED, GHOST: 'D8' }, wireWaypoints: { DQ: PATH, GHOST: PATH } })]);
    expect(notes).toEqual([named(1, 'Waterproof Temp Probe (GHOST)')]);
    expect(state.active.map((i) => [i.pinMap, i.wireWaypoints])).toEqual([[WIRED, { DQ: PATH }]]);
    expect([isFree('D7'), isFree('D8')]).toEqual([false, true]);
  });

  it('to a pin the board does not have: gets the pin that is chosen when nobody asks, and the user learns which', async () => {
    const attachments = { DQ: { kind: 'carrier-row', holeIndex: 2 }, GND: { kind: 'board-pin' } } as const;
    const notes = await open(null, [probe({ pinMap: { ...WIRED, DQ: 'D99' }, wireWaypoints: { DQ: PATH, GND: PATH }, attachments })]);
    const [inst] = state.active;
    expect(notes).toEqual([named(1, 'Waterproof Temp Probe (DQ)'), connected(`Waterproof Temp Probe (DQ) → ${inst.pinMap.DQ}`)]);
    expect(isFree(inst.pinMap.DQ!)).toBe(false);
    expect([inst.wireWaypoints, inst.attachments]).toEqual([{ GND: PATH }, { GND: { kind: 'board-pin' } }]);
    expect(projectStore.getDerived().pendingPins).toEqual([]);
    await performUndo();
    expect(state.active).toEqual([]);
  });

  it('at a pin that takes no net of the circuit: gets one of the board', async () => {
    const { '5V': _supply, ...pinMap } = WIRED;
    const notes = await open(circuitWith([part('R1', 'resistor', { '1': 'NET_A' })]), [probe({ pinMap, supplyNets: { '5V': 'NET_A' } })]);
    const [inst] = state.active;
    expect(notes).toEqual([named(1, 'Waterproof Temp Probe (5V)'), connected(`Waterproof Temp Probe (5V) → ${inst.pinMap['5V']}`)]);
    expect(inst.supplyNets).toBeUndefined();
    expect(boardOf(state).pins[inst.pinMap['5V']!].caps).toContain('5V');
  });

  it('a motor supply stays on its net', async () => {
    expect(await open(circuitWith([part('R1', 'resistor', { '1': 'NET_BAT' })]), [servo('NET_BAT')])).toEqual([]);
    expect(state.active[0].supplyNets).toEqual({ '5V': 'NET_BAT' });
  });

  it('a motor supply is back on the board when its net goes with a wire that is left out', async () => {
    const notes = await open(circuitWith([part('R1', 'resistor', { '9': 'NET_BAT' })]), [servo('NET_BAT')]);
    const [inst] = state.active;
    const name = getDisplayLabel(getCompDef('sg90-180'));
    expect(notes).toEqual([named(2, `R1 (9), ${name} (5V)`), connected(`${name} (5V) → ${inst.pinMap['5V']}`)]);
    expect(inst.supplyNets).toBeUndefined();
  });

  it.each([
    ['of a circuit with other parts', [part('R1', 'resistor', { '1': 'NET_A' })]],
    ['of a circuit without parts', []]
  ])('a motor supply is back on the board when no part is on its net: %s (#245)', async (_which, parts) => {
    const notes = await open(circuitWith(parts, { nets: [net('NET_A'), net('NET_BAT')] }), [servo('NET_BAT')]);
    const [inst] = state.active;
    const name = getDisplayLabel(getCompDef('sg90-180'));
    expect(notes).toEqual([named(1, `${name} (5V)`), connected(`${name} (5V) → ${inst.pinMap['5V']}`)]);
    expect(inst.supplyNets).toBeUndefined();
    expect(state.circuit?.nets.map((n) => n.id)).toEqual(parts.length ? ['NET_A'] : []);
  });

  it('an open pin is nothing to tell and stays open, as long as no wire is left out', async () => {
    expect(await open(null, [probe({ pinMap: { GHOST: null, DQ: null } })])).toEqual([]);
    expect(state.active[0].pinMap).toEqual({ DQ: null });
  });

  it('an I2C header the board does not have is no header, the wires stay', async () => {
    const pinMap = { VCC: 'H3_VCC', GND: 'H3_GND', SCL: 'H3_SCL', SDA: 'H3_SDA' };
    expect(await open(null, [{ compId: 'bmp280', pinMap, i2cHeader: 'H9' }, { compId: 'bmp280', pinMap, i2cHeader: 'H3' }])).toEqual([]);
    expect(state.active.map((i) => [i.i2cHeader, i.pinMap])).toEqual([[null, pinMap], ['H3', pinMap]]);
  });

  it('parts and modules share one sentence', async () => {
    expect(await open(circuitWith([part('R1', 'resistor', { '9': 'NET_A' })]), [probe({ pinMap: { ...WIRED, GHOST: 'D8' } })]))
      .toEqual([named(2, 'R1 (9), Waterproof Temp Probe (GHOST)')]);
  });
});
