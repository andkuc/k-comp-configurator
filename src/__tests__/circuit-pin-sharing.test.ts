// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #191: an Automatic Choice Leaves Pins Alone That Parts of the Circuit Hang on; by Hand They Can Be Shared
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { addDiscretePart, assignPartPinNet, createEmptyCircuit, insertBatteryDivider } from '../core/circuit';
import { applyProjectDocument, serializeProjectDocument } from '../core/persistence';
import {
  activateOptionalPin, addComponent, autoConnectPendingPins, computeCriticalWarnings, getExternalPinClaims, getPendingPins, getSuitableBoardPins,
  listCircuitPins, planModulePlacement, reassignComponentPin, removeComponent
} from '../core/hardware';
import { state } from '../core/state';
import type { ActiveComponentInstance, BoardProfile, CircuitDocument, ComponentPinSpec } from '../types';

const KCOMP = BOARDS['kcomp-v2'];
const ESP32 = BOARDS['esp32-s3-devkit'];
const CASES = [['kcomp-v2', KCOMP], ['esp32-s3-devkit', ESP32]] as const;

function start(board: BoardProfile): void {
  setActiveBoard(board.id);
  for (const c of CATALOG.components) state.svgCache.set(c.svgFile, document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  Object.assign(state, { catalog: CATALOG, boardId: board.id, active: [], onboard: {}, circuit: null, shield: null, focusedId: null, powerRailMode: 'smart' });
}

/** A part with one leg on each of these pins; `null` leaves the leg free. */
function wire(board: BoardProfile, partDefId: string, legs: Record<string, string>, doc: CircuitDocument = state.circuit ?? createEmptyCircuit(board.id)): void {
  const added = addDiscretePart(doc, partDefId, {});
  state.circuit = Object.entries(legs).reduce(
    (d, [leg, boardPinId]) => assignPartPinNet(d, board, added.part.id, leg, { kind: 'board-pin', boardPinId }),
    added.doc
  );
}

async function add(compId: string): Promise<ActiveComponentInstance> {
  await addComponent(compId, { skipUndo: true });
  return state.active[state.active.length - 1];
}
const pinOf = (inst: ActiveComponentInstance, id: string): string | null | undefined => inst.pinMap[id];
const DIGITAL: ComponentPinSpec = { id: 'IO', role: 'DIGITAL', allowedTypes: ['DIGITAL'] };
const freeDigital = (): string[] => getSuitableBoardPins(DIGITAL).filter((p) => !p.takenBy && !p.onboardBy).map((p) => p.id);

describe.each(CASES)('#191 pins of circuit parts on %s', (_, board) => {
  beforeEach(() => start(board));

  it('LED first: the new module gets another pin', async () => {
    const wanted = pinOf(await add('ds18b20'), 'DQ')!;
    start(board);
    wire(board, 'led', { A: wanted });

    const planned = planModulePlacement('ds18b20').draft!.pinMap.DQ;
    const module = await add('ds18b20');

    expect(pinOf(module, 'DQ')).toBeTruthy();
    expect(pinOf(module, 'DQ')).not.toBe(wanted);
    expect(planned).toBe(pinOf(module, 'DQ'));
  });

  it('module first: it keeps its pin when an LED comes to the same one, and the next module goes elsewhere', async () => {
    const first = await add('ds18b20');
    const shared = pinOf(first, 'DQ')!;
    wire(board, 'led', { A: shared });

    autoConnectPendingPins();
    expect(pinOf(first, 'DQ')).toBe(shared);

    removeComponent(first.instanceId);
    expect(pinOf(await add('ds18b20'), 'DQ')).not.toBe(shared);
  });

  it('a pull-up alone counts as well, and its module can be put there by hand', async () => {
    const wanted = pinOf(await add('ds18b20'), 'DQ')!;
    start(board);
    wire(board, 'resistor', { '1': wanted });

    const module = await add('ds18b20');
    expect(pinOf(module, 'DQ')).not.toBe(wanted);

    const spec = { id: 'DQ', role: 'DIGITAL', allowedTypes: ['DIGITAL'] } as const;
    const target = getSuitableBoardPins(spec as unknown as ComponentPinSpec, module.instanceId, 'DQ').find((p) => p.id === wanted)!;
    expect(target).toMatchObject({ takenBy: null, circuitBy: ['R1'] }); // the wire can be dragged to pins without `takenBy`
    expect(reassignComponentPin(module.instanceId, 'DQ', wanted)).toBe(true);
    autoConnectPendingPins();
    expect(pinOf(module, 'DQ')).toBe(wanted);
  });

  it('stays open when only pins with circuit parts are left', async () => {
    const pins = freeDigital();
    expect(pins.length).toBeGreaterThan(5);
    for (const pin of pins) wire(board, 'led', { A: pin });

    const module = await add('ds18b20');
    expect(pinOf(module, 'DQ')).toBeNull();
    expect(autoConnectPendingPins()).toEqual([]);
    expect(getPendingPins().map((p) => p.pinSpec.id)).toEqual(['DQ']);
  });

  it('GND and the supply are for all, and old names of the claims stay as they were', async () => {
    const before = await add('sg90-180');
    const wired = { ...before.pinMap };
    start(board);
    const gnd = Object.keys(board.pins).find((id) => id === wired.GND)!;
    wire(board, 'led', { K: gnd });

    expect(listCircuitPins(board, state.circuit).size).toBe(0);
    expect((await add('sg90-180')).pinMap).toEqual(wired);
    expect(Object.values(getExternalPinClaims()).every((c) => !c.instanceId.startsWith('circuit:'))).toBe(true);
  });

  it('a project from before opens with the same pins and no new warning', async () => {
    const module = await add('ds18b20');
    wire(board, 'led', { A: pinOf(module, 'DQ')! });
    const pinMap = { ...module.pinMap };
    const doc = JSON.parse(JSON.stringify(serializeProjectDocument()));
    const claims = JSON.stringify(Object.keys(getExternalPinClaims()).sort());
    const warnings = computeCriticalWarnings().map((w) => w.text);

    start(board);
    await applyProjectDocument(doc, false);

    expect(state.active.map((i) => i.pinMap)).toEqual([pinMap]);
    expect(JSON.stringify(Object.keys(getExternalPinClaims()).sort())).toBe(claims);
    expect(computeCriticalWarnings().map((w) => w.text)).toEqual(warnings);
  });
});

describe('#191 buses and quick fixes', () => {
  it('the pull-ups of the I2C bus do not keep an I2C pin away, but other modules', () => {
    start(ESP32);
    wire(ESP32, 'resistor', { '1': 'GPIO8' });
    const sda: ComponentPinSpec = { id: 'SDA', role: 'I2C_SDA' };
    expect(getSuitableBoardPins(sda).find((p) => p.id === 'GPIO8')).toMatchObject({ circuitBy: null });
    expect(getSuitableBoardPins(DIGITAL).find((p) => p.id === 'GPIO8')).toMatchObject({ circuitBy: ['R1'] });
  });

  it('an optional pin that is switched on looks for a pin without circuit parts', async () => {
    const wanted = async (): Promise<string> => {
      const inst = await add('ld2410c');
      const optional = 'OUT';
      expect(activateOptionalPin(inst.instanceId, optional)).toBe(true);
      return inst.pinMap[optional]!;
    };
    start(KCOMP);
    const pin = await wanted();
    start(KCOMP);
    wire(KCOMP, 'led', { A: pin });
    expect(await wanted()).not.toBe(pin);
  });

  it('the button that moves a pin away from a strapping pin does not offer the pin of an LED', async () => {
    const offered = (): string | undefined =>
      computeCriticalWarnings().flatMap((w) => w.quickActions ?? []).find((a) => a.pinReassign)?.pinReassign?.newPinId;
    start(ESP32);
    const inst = await add('ds18b20');
    reassignComponentPin(inst.instanceId, 'DQ', 'GPIO3');
    const pin = offered()!;
    expect(pin).toBeTruthy();
    wire(ESP32, 'led', { A: pin });
    expect(offered()).toBeTruthy();
    expect(offered()).not.toBe(pin);
  });

  it('the divider of a battery is taken as before, also for the DIP switches', () => {
    start(KCOMP);
    const added = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'battery', { params: { cellType: 'AA', cells: 8 } });
    const plus = assignPartPinNet(added.doc, KCOMP, added.part.id, '+', { kind: 'board-pin', boardPinId: 'PWR_VIN' });
    const doc = assignPartPinNet(plus, KCOMP, added.part.id, '-', { kind: 'board-pin', boardPinId: 'PWR_GND1' });
    state.circuit = insertBatteryDivider(doc, KCOMP, added.part.id, 'A3');
    expect(getExternalPinClaims().A3).toMatchObject({ compName: 'BT1' });
    expect(listCircuitPins(KCOMP, state.circuit).get('A3')).toEqual(['R1', 'R2', 'C1']);
  });
});
