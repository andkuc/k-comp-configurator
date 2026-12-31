// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// External supply of a board: VIN as one net and the DC jack as a connection
import { afterEach, describe, expect, it } from 'vitest';
import { BOARDS, listBoards, validateBoardJson } from '../boards';
import { CATALOG } from '../catalog';
import { findPowerInput, listWirableSharedNets, minInputVoltage, pickWireBoardPin, resolveBoardNet } from '../core/board-nets';
import { addDiscretePart, assignPartPinNet, createEmptyCircuit } from '../core/circuit';
import { getSharedPinCandidates, getSuitableBoardPins } from '../core/hardware';
import { getNetMeta } from '../core/net-meta';
import { createShieldFromBoard } from '../core/shield';
import { state, useBoard } from './helpers/project-state';

const KCOMP = BOARDS['kcomp-v2'];
const ESP32 = BOARDS['esp32-s3-devkit'];
const JACK_PINS = ['DCJ_PLUS', 'DCJ_MINUS'];

afterEach(() => useBoard('kcomp-v2'));

describe('VIN and the DC jack as nets', () => {
  it('both VIN pins are one supply net without a fixed voltage', () => {
    for (const pin of ['EXT_VIN', 'PWR_VIN']) expect(resolveBoardNet(KCOMP, pin)).toEqual({ id: 'NET_VIN', label: 'VIN', kind: 'power' });
    const vin = createShieldFromBoard(KCOMP).nets.find((n) => n.id === 'NET_VIN');
    expect(vin).toEqual({ id: 'NET_VIN', label: 'VIN', kind: 'power', scope: 'board', boardPinIds: ['PWR_VIN'] });
  });

  it('the plus of the jack is not VIN, because D2 lies between them; its minus is GND', () => {
    expect(resolveBoardNet(KCOMP, 'DCJ_PLUS').id).toBe('NET_DC_IN');
    expect(resolveBoardNet(KCOMP, 'DCJ_MINUS')).toEqual(resolveBoardNet(KCOMP, 'PWR_GND1'));
  });

  it('every shared net has a name of its own for the user', () => {
    for (const board of listBoards()) {
      for (const { pinId, net } of listWirableSharedNets(board)) {
        const meta = getNetMeta(board, pinId);
        expect(meta.id).toBe(net.id);
        expect(meta.label, `${board.id}:${pinId}`).not.toMatch(/^net\.|^Signal/);
      }
    }
  });

  it('a circuit part can be wired to 5 V, 3.3 V, VIN, the jack, GND and I²C, each listed once', () => {
    expect(listWirableSharedNets(KCOMP).map((x) => x.net.label).sort()).toEqual(['+3.3V', '+5V', 'DC IN', 'GND', 'I2C_SCL', 'I2C_SDA', 'VIN']);
  });

  it('no module is ever offered a pin of the jack', () => {
    for (const role of ['GND', 'POWER_5V', 'POWER_3V3', 'RESET']) {
      expect(getSharedPinCandidates(state, role).filter((id) => JACK_PINS.includes(id)), role).toEqual([]);
    }
    for (const def of CATALOG.components) {
      for (const pin of def.pins) {
        const offered = getSuitableBoardPins(state, { spec: pin, def }).map((p) => p.id);
        expect(offered.filter((id) => JACK_PINS.includes(id)), `${def.id}:${pin.id}`).toEqual([]);
      }
    }
  });

  it('a circuit part on a pin of the I²C bus uses the net of the header', () => {
    const { doc, part } = addDiscretePart(createEmptyCircuit(ESP32.id), 'resistor');
    const wired = assignPartPinNet(doc, ESP32, part.id, '1', { kind: 'board-pin', boardPinId: 'GPIO8' });
    expect(wired.parts[0].pinNets['1']).toBe('NET_I2C_SDA');
    expect(createShieldFromBoard(ESP32).parts.flatMap((p) => Object.values(p.padNets))).toContain('NET_I2C_SDA');
  });
});

describe('supply inputs of a board', () => {
  it('the jack needs the voltage of the regulator plus the drop of D2, VIN only that of the regulator', () => {
    expect(minInputVoltage(findPowerInput(KCOMP, 'DCJ_PLUS')!)).toBe(7.8);
    for (const pin of ['EXT_VIN', 'PWR_VIN']) expect(minInputVoltage(findPowerInput(KCOMP, pin)!)).toBe(7);
    for (const pin of ['PWR_GND1', 'DCJ_MINUS', 'D8']) expect(findPowerInput(KCOMP, pin), pin).toBeUndefined();
  });

  it('a 5 V pin is an input too; its own lowest voltage counts more than the calculated one', () => {
    expect(minInputVoltage(findPowerInput(KCOMP, 'PWR_5V')!)).toBe(4.5);
    expect(minInputVoltage(findPowerInput(ESP32, '5V_L')!)).toBe(3.75);
  });

  it('an input without parts in between needs the voltage of the rail it feeds', () => {
    expect(minInputVoltage({ id: 'X', plusPin: 'A', minusPin: 'B', connector: 'pin-header', stages: [], feeds: '3V3' })).toBe(3.3);
  });

  it('the limits of the chip are positive numbers, and only that of the converter may be missing', () => {
    const errorsOf = (key: string, value: unknown): ReadonlyArray<string> => validateBoardJson({ ...KCOMP, mcu: { ...KCOMP.mcu, [key]: value } }).errors;
    expect(errorsOf('adcMaxV', undefined)).toEqual([]);
    for (const value of [0, -1, '40', null]) expect(errorsOf('adcMaxV', value)).toEqual(['mcu.adcMaxV: must be positive number']);
    for (const value of [undefined, 0, -1, '40', null]) expect(errorsOf('pinMaxMa', value)).toEqual(['mcu.pinMaxMa: must be positive number']);
  });

  it('the validator accepts every board and names what is wrong', () => {
    for (const board of listBoards()) expect(validateBoardJson(board).errors, board.id).toEqual([]);
    const [jack] = KCOMP.powerInputs!;
    const errorsOf = (powerInputs: unknown): string => validateBoardJson({ ...KCOMP, powerInputs }).errors.join('\n');
    expect(errorsOf({})).toContain('powerInputs: array required');
    expect(errorsOf([null])).toContain('powerInputs[0]: object required');
    expect(errorsOf([jack, jack])).toContain('powerInputs[1].id');
    expect(errorsOf([{ ...jack, plusPin: 'NOPE' }])).toContain('unknown pin "NOPE"');
    expect(errorsOf([{ ...jack, minusPin: 'toString' }])).toContain('unknown pin "toString"');
    expect(errorsOf([{ ...jack, connector: 'usb' }])).toContain('powerInputs[0].connector');
    expect(errorsOf([{ ...jack, feeds: '12V' }])).toContain('"12V"');
    expect(errorsOf([{ ...jack, plug: { outerMm: 5.5, innerMm: 2.1, plus: 'left' } }])).toContain('powerInputs[0].plug');
    for (const key of ['minV', 'maxV', 'moduleMaxV']) expect(errorsOf([{ ...jack, [key]: 0 }])).toContain(`powerInputs[0].${key}`);
    expect(errorsOf([{ ...jack, limitedBy: '' }])).toContain('powerInputs[0].limitedBy');
    const regulator = { kind: 'linear-regulator', ref: 'IC4', outV: 5, dropoutV: 2 };
    for (const stage of [null, { ...regulator, quiescentMa: -1 }, { ...regulator, rthKPerW: '65' }, { kind: 'diode', ref: 'D2' }, { kind: 'diode', ref: '', dropV: 1 }, { kind: 'constructor', ref: 'X' }]) {
      expect(errorsOf([{ ...jack, stages: [stage] }]), JSON.stringify(stage)).toContain('stages[0]: invalid stage');
    }
  });
});

describe('where the wire of a circuit part ends', () => {
  const pick = (netId: string, wired: string[], partNets: string[]): string | null => pickWireBoardPin(KCOMP, netId, wired, partNets);

  it('the minus of a source at the jack stays at the jack, whatever else is wired to GND', () => {
    for (const wired of [['PWR_GND1', 'DCJ_MINUS'], ['DCJ_MINUS', 'PWR_GND1']]) {
      expect(pick('NET_GND', wired, ['NET_DC_IN', 'NET_GND'])).toBe('DCJ_MINUS');
      expect(pick('NET_GND', wired, ['NET_D8', 'NET_GND'])).toBe('PWR_GND1');
    }
  });

  it('keeps the pin the user chose, also when that is the only one', () => {
    expect(pick('NET_GND', ['PWR_GND2'], ['NET_DC_IN', 'NET_GND'])).toBe('PWR_GND2');
    expect(pick('NET_GND', ['PWR_GND2', 'PWR_GND1'], ['NET_5V', 'NET_GND']), 'a 5 V pin also feeds modules').toBe('PWR_GND2');
    expect(pick('NET_GND', ['DCJ_MINUS'], ['NET_D8', 'NET_GND'])).toBe('DCJ_MINUS');
    expect(pick('NET_VIN', ['PWR_VIN', 'EXT_VIN'], ['NET_VIN'])).toBe('PWR_VIN');
  });

  it('finds a pin for a net nobody has wired by hand, and none for an inner node', () => {
    expect(pick('NET_I2C_SDA', [], [])).toBe('A4');
    expect(pick('NET_D8', [], [])).toBe('D8');
    expect(resolveBoardNet(KCOMP, pick('NET_5V', [], [])!).id).toBe('NET_5V');
    expect(pick('NET_K1', [], [])).toBeNull();
    expect(pick('NET_D8', ['GONE'], [])).toBe('D8');
  });
});
