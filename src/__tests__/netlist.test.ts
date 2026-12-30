// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
import { beforeEach, describe, expect, it } from 'vitest';
import { ESP32_S3_DEVKIT_BOARD, KCOMP_V2_BOARD, boardOf } from '../boards';
import { CATALOG } from '../catalog';
import { projectStore } from '../store';
import { initI18n } from '../i18n';
import { deriveElectricalNetlist } from '../core/netlist';
import { syncHardwareAndCircuitToShield } from '../core/circuit/shield-sync';
import { createPlacedPart } from '../core/shield';
import { addComponent, reassignComponentPin } from '../store/project';
import { derive, state, useBoard } from './helpers/project-state';
import { giveEveryModuleArt } from './helpers/component-art';
import { circuitWith, ledOn } from './helpers/shield-circuits';
import { resetCanvasDrawing } from '../ui/workbench/canvas-drawing';

function setupBoard(boardId: string) {
  initI18n();
  const board = useBoard(boardId);
  state.codeProfile = board.defaultCodeProfile;
  state.active = [];
  resetCanvasDrawing();
  state.onboard = {};
  for (const ob of boardOf(state).onboardPeripherals) state.onboard[ob.id] = false;
  if (board.capabilities.hasWirelessSlot) state.onboard.onboard_wireless = false;

  giveEveryModuleArt();

  projectStore.reset();
}

describe('Pure Headless Electrical Netlist Engine (v0.2.9)', () => {
  beforeEach(() => setupBoard('esp32-s3-devkit'));

  it('derives normalized power, I2C, and HW-UART nets on ESP32-S3 without any DOM dependency', async () => {
    await addComponent('bmi160');
    await addComponent('aht10');
    await addComponent('gy-neo6m');

    const netlist = deriveElectricalNetlist({
      board: ESP32_S3_DEVKIT_BOARD,
      catalog: CATALOG,
      active: state.active,
      onboard: state.onboard,
      carrierEnabled: true,
      uartAssignments: derive().uartAssignments
    });

    expect(netlist.boardId).toBe('esp32-s3-devkit');
    expect(netlist.logicVoltage).toBe(3.3);
    expect(netlist.unconnectedPins).toHaveLength(0);
    expect(netlist.stats.i2cDevices).toBe(2);
    expect(netlist.stats.uartChannels).toBe(1);

    const net3v3 = netlist.nets.find((n) => n.id === 'NET_3V3');
    const netSda = netlist.nets.find((n) => n.id === 'NET_I2C_SDA');
    const uartNets = netlist.nets.filter((n) => n.kind === 'uart');

    expect(net3v3?.endpoints.length).toBe(3);
    expect(netSda?.endpoints.length).toBe(2);
    expect(uartNets.length).toBe(2);
    expect(uartNets.every((u) => u.uartKind === 'hw' && u.uartChannel === 1)).toBe(true);
  });

  it('tracks K-Comp V2 I2C devices including onboard OLED cleanly', async () => {
    setupBoard('kcomp-v2');
    state.onboard.onboard_oled = true;
    await addComponent('bmi160');

    const netlist = deriveElectricalNetlist({
      board: KCOMP_V2_BOARD,
      catalog: CATALOG,
      active: state.active,
      onboard: state.onboard
    });

    expect(netlist.boardId).toBe('kcomp-v2');
    expect(netlist.logicVoltage).toBe(5);
    expect(netlist.stats.i2cDevices).toBe(2);
  });

  it('modules and parts of the circuit share the nets of the board', async () => {
    setupBoard('kcomp-v2');
    await addComponent('bmp280');
    const wiresOfModule = derive().netlist.stats.totalConnections;
    state.circuit = circuitWith(KCOMP_V2_BOARD, ledOn('NET_D8', 0, 0));

    const { nets, stats } = derive().netlist;
    const at = (id: string): string[] => {
      const net = nets.find((n) => n.id === id)!;
      return [...net.endpoints.map((e) => `${e.compId}.${e.compPinId}`), ...net.partEndpoints.map((e) => `${e.refDes}.${e.pinId}`)];
    };
    expect(at('NET_D8')).toEqual(['R1.1']);
    expect(at('NET_LED')).toEqual(['R1.2', 'D1.A']);
    expect(at('NET_GND')).toEqual(['bmp280.GND', 'D1.K']);
    expect(['NET_LED', 'NET_GND'].map((id) => nets.find((n) => n.id === id)!.scope)).toEqual(['circuit-internal', 'board']);
    expect(stats.totalConnections).toBe(wiresOfModule + 4);
  });

  it('the Shield brings no wires: neither those of its modules and parts a second time, nor any that are gone in the Hardware view (#231)', async () => {
    setupBoard('kcomp-v2');
    await addComponent('bmp280');
    await addComponent('joystick-2axis');
    state.circuit = circuitWith(KCOMP_V2_BOARD, ledOn('NET_D8', 0, 0));
    const before = derive().netlist;
    const { doc } = syncHardwareAndCircuitToShield({ board: KCOMP_V2_BOARD, catalog: CATALOG, activeModules: state.active, circuit: state.circuit });
    const jumper = { ...createPlacedPart(doc, 'Jumper_Wire_RM10.16mm', 30_000, 30_000)!, padNets: { '1': 'NET_GND', '2': 'NET_GND' } };
    state.shield = { ...doc, parts: [...doc.parts, jumper] };
    expect(doc.parts.filter((p) => p.sourceModuleInstanceId || p.sourceCircuitPartId)).toHaveLength(4);
    expect(derive().netlist).toEqual(before);

    // The Shield follows when its tab is opened. Until then it still has the socket and the parts of before.
    state.active = state.active.slice(0, 1);
    state.circuit = null;
    const { nets, stats } = derive().netlist;
    expect(nets.flatMap((n) => [...n.partEndpoints, ...n.endpoints.filter((e) => e.compId !== 'bmp280')])).toEqual([]);
    expect(stats.totalConnections).toBe(Object.values(state.active[0].pinMap).filter(Boolean).length);
  });
});

describe('ESP32-S3 1-Click Warning Quick-Fix Actions', () => {
  beforeEach(() => setupBoard('esp32-s3-devkit'));

  it('provides a 1-click quick-fix to move an ADC2 analog sensor onto a Wi-Fi-safe ADC1 pin', async () => {
    state.onboard.onboard_wifi = true;
    await addComponent('ad8232');
    const ecg = state.active[0];
    ecg.pinMap.OUTPUT = 'GPIO15';

    const warns = derive().warnings;
    const adc2Warn = warns.find((w) => w.critical && /ADC2/i.test(w.text));
    expect(adc2Warn).toBeDefined();
    expect(adc2Warn!.quickActions).toHaveLength(1);

    const qa = adc2Warn!.quickActions![0].pinReassign!;
    expect(ESP32_S3_DEVKIT_BOARD.capabilities.adc1Pins).toContain(qa.newPinId);

    expect(reassignComponentPin(qa.instanceId, qa.compPinId, qa.newPinId)).toBe(true);
    expect(ecg.pinMap.OUTPUT).toBe(qa.newPinId);
    expect(derive().warnings.some((w) => /ADC2/i.test(w.text))).toBe(false);
  });

  it('provides a 1-click quick-fix to move a module off a strapping pin (GPIO0)', async () => {
    await addComponent('gy-neo6m');
    const gps = state.active[0];
    gps.pinMap.TX = 'GPIO0';

    const warns = derive().warnings;
    const strapWarn = warns.find((w) => w.advisory && w.text.includes('GPIO0'));
    expect(strapWarn).toBeDefined();
    expect(strapWarn!.quickActions).toHaveLength(1);

    const qa = strapWarn!.quickActions![0].pinReassign!;
    expect(ESP32_S3_DEVKIT_BOARD.capabilities.strappingPins).not.toContain(qa.newPinId);

    reassignComponentPin(qa.instanceId, qa.compPinId, qa.newPinId);
    expect(derive().warnings.some((w) => w.text.includes('GPIO0'))).toBe(false);
  });
});
