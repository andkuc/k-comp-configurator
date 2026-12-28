// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Phase v0.5.0-b Verification: Circuit Patterns, E24 Physics, Modules on the Shield, Logical Signals -> Rules/Codegen/@KTEST
import { describe, expect, it } from 'vitest';
import { BOARDS, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import { buildSketchString } from '../core/codegen';
import { computeDipStates, computeUsbCurrent } from '../core/hardware';
import { buildSelfTestSpec } from '../core/selftest';
import {
  CIRCUIT_PATTERNS,
  ShieldCommandStack,
  buildMechanicalAssemblyIR,
  calcAdcDivider,
  calcIpc2221MinWidthMm,
  calcLedSeriesResistor,
  cmdAddPatternBundle,
  cmdExplodePattern,
  createShieldFromBoard,
  getFootprintDef,
  instantiateCircuitPattern,
  snapToE24
} from '../core/shield';
import { initI18n } from '../i18n';
import { projectStore, settingsStore } from '../store';
import { addComponent } from '../store/project';
import { activateWorkspace, initWorkspaceShell, resetWorkspaceShell } from '../workspaces';
import { state } from './helpers/project-state';

function resetBoard(boardId: string) {
  initI18n();
  projectStore.reset();
  const board = setActiveBoard(boardId);
  state.boardId = board.id;
  state.codeProfile = board.defaultCodeProfile;
  state.catalog = CATALOG;
  state.active = [];
  state.codeBlocks = [];
  state.onboard = {};
  for (const ob of board.onboardPeripherals) {
    state.onboard[ob.id] = Boolean(ob.defaultEnabled);
  }
  state.circuit = null;
  state.shield = null;
  const dummySvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const c of CATALOG.components) {
    state.svgCache.set(c.svgFile, dummySvg);
  }
  return board;
}

describe('Circuit Patterns & Electronics Physics (v0.5.0-b)', () => {
  it('computes E24 standard resistors, LED series R, ADC voltage divider & IPC-2221 trace widths', () => {
    expect(snapToE24(290, 'ceil')).toBe(300);
    expect(snapToE24(310, 'ceil')).toBe(330);

    const led5v = calcLedSeriesResistor(5.0, 2.0, 10);
    expect(led5v.exactOhm).toBe(300);
    expect(led5v.e24Ohm).toBe(300);
    expect(led5v.actualMa).toBeCloseTo(10, 1);

    const div3v3 = calcAdcDivider(16.0, 3.3, 10000);
    expect(div3v3.r1E24Ohm).toBe(39000);
    expect(div3v3.r2E24Ohm).toBe(10000);
    expect(div3v3.ratio).toBeCloseTo(4.9, 2);
    expect(div3v3.maxSafeV).toBeCloseTo(16.17, 1);

    expect(calcIpc2221MinWidthMm(1.2, 1, 10)).toBeGreaterThanOrEqual(0.35);
    expect(calcIpc2221MinWidthMm(2.0, 1, 10)).toBeGreaterThanOrEqual(0.75);
  });

  it('instantiates all 6 Core Circuit Patterns with internal sub-nets and supports 1-click Opt-In Explode', () => {
    const board = BOARDS['kcomp-v2'];
    let doc = createShieldFromBoard(board);
    const stack = new ShieldCommandStack();

    expect(CIRCUIT_PATTERNS).toHaveLength(6);

    const led = instantiateCircuitPattern({
      doc,
      board,
      patternId: 'status-led',
      label: 'fanOk',
      boardPinId: 'D8',
      originXUm: 25400,
      originYUm: 25400
    });
    expect(led.parts).toHaveLength(2);
    expect(led.newNets).toHaveLength(1);
    expect(led.newNets[0].scope).toBe('shield-internal');

    doc = stack.execute({ doc }, cmdAddPatternBundle(led.instance, led.parts, led.newNets)).doc;
    expect(doc.patterns).toHaveLength(1);
    expect(doc.parts.filter((p) => p.patternInstanceId === led.instance.id)).toHaveLength(2);

    // 1-click Explode dissolves pattern into independent discrete parts while preserving parts & nets
    doc = stack.execute({ doc }, cmdExplodePattern(led.instance)).doc;
    expect(doc.patterns).toHaveLength(0);
    expect(doc.parts.some((p) => p.id === led.parts[0].id && !p.patternInstanceId)).toBe(true);

    // Undo restores the intact Circuit Pattern
    doc = stack.undo({ doc })!.doc;
    expect(doc.patterns).toHaveLength(1);
  });
});

describe('A module from the breadboard on the Shield (v0.5.0-b)', () => {
  it('comes with its size, its I2C nets and the vent for the enclosure', async () => {
    const board = resetBoard('kcomp-v2');
    await addComponent('bmp280');
    const { doc } = syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules: state.active, circuit: null });
    const bmp = doc.parts.find((p) => p.sourceModuleCompId === 'bmp280')!;
    expect(bmp.moduleBridgeMode).toBe('socket-on-shield');
    expect(getFootprintDef(bmp.footprintId)!.moduleGeometry?.widthMm).toBe(11.5);
    expect(Object.values(bmp.padNets)).toEqual(expect.arrayContaining(['NET_I2C_SDA', 'NET_I2C_SCL']));
    expect(buildMechanicalAssemblyIR(board, doc).enclosureFeatures.some((f) => f.id.includes('env_vent'))).toBe(true);
  });
});

describe('Bidirectional Logical Signal Synthesis -> Netlist, Rules, Codegen (C++/Py) & @KTEST (v0.5.0-b)', () => {
  it('propagates K-Comp V2 Shield MOSFET, LED & Button signals into DIP switches, USB current, C++ codegen & @KTEST', () => {
    const board = resetBoard('kcomp-v2');
    let doc = createShieldFromBoard(board);
    const stack = new ShieldCommandStack();

    // Place MOSFET power stage on D9 (shares DIP S1-6 with onboard buzzer!) + Button on D2 + LED on D8
    const mos = instantiateCircuitPattern({ doc, board, patternId: 'nmos-lowside', label: 'fanMotor', boardPinId: 'D9', originXUm: 25400, originYUm: 25400 });
    doc = stack.execute({ doc }, cmdAddPatternBundle(mos.instance, mos.parts, mos.newNets)).doc;
    const btn = instantiateCircuitPattern({ doc, board, patternId: 'debounced-button', label: 'stopBtn', boardPinId: 'D2', originXUm: 45720, originYUm: 25400 });
    doc = stack.execute({ doc }, cmdAddPatternBundle(btn.instance, btn.parts, btn.newNets)).doc;
    const led = instantiateCircuitPattern({ doc, board, patternId: 'status-led', label: 'runLed', boardPinId: 'D8', originXUm: 25400, originYUm: 40640 });
    doc = stack.execute({ doc }, cmdAddPatternBundle(led.instance, led.parts, led.newNets)).doc;

    state.shield = doc;
    const derived = projectStore.recompute();

    // 1. Netlist contains shield-internal sub-nets & 3 synthesized logical signals
    expect(derived.netlist.nets.some((n) => n.scope === 'shield-internal')).toBe(true);
    expect(derived.netlist.shieldSignals).toHaveLength(3);

    // 2. DIP S1-6 (Buzzer on D9) is automatically forced OFF because Shield claims D9!
    const dip6 = computeDipStates().find((d) => d.id === 6)!;
    expect(dip6.forcedOff).toBe(true);
    expect(dip6.reason).toContain('fanMotor');

    // 3. USB power budget includes Shield current
    const usb = computeUsbCurrent();
    expect(usb.breakdown.some((b) => b.startsWith('Shield PCB:'))).toBe(true);

    // 4. C++ Codegen emits clean helpers for all 3 Shield signals
    const cpp = buildSketchString(derived.dipStates);
    expect(cpp).toContain('#define PIN_SHIELD_FAN_MOTOR 9');
    expect(cpp).toContain('void setShieldFanMotorPwm(uint8_t duty)');
    expect(cpp).toContain('bool isShieldStopBtnPressed()');
    expect(cpp).toContain('void setShieldRunLed(bool on)');

    // 5. Layer-0 @KTEST Self-Test automatically includes Shield button, LED & MOSFET actuator checks!
    const st = buildSelfTestSpec({
      board,
      catalog: CATALOG,
      active: state.active,
      onboard: state.onboard,
      dipStates: derived.dipStates,
      netlist: derived.netlist
    });
    expect(st.actuators.some((a) => a.boardPinId === 'D9' && a.kind === 'pwm')).toBe(true);
    expect(st.actuators.some((a) => a.boardPinId === 'D8' && a.kind === 'led')).toBe(true);
    expect(st.inputPins.some((p) => p.boardPinId === 'D2')).toBe(true);
  });

  it('emits calibrated MicroPython voltage divider code for ESP32-S3 Shield ADC divider', () => {
    const board = resetBoard('esp32-s3-devkit');
    state.codeProfile = 'micropython-esp32';
    let doc = createShieldFromBoard(board);
    const stack = new ShieldCommandStack();

    const div = instantiateCircuitPattern({
      doc,
      board,
      patternId: 'adc-divider',
      label: 'battVoltage',
      boardPinId: 'GPIO4',
      originXUm: 35000,
      originYUm: 30000,
      params: { maxInputV: 16, r2Ohm: 10000 }
    });
    doc = stack.execute({ doc }, cmdAddPatternBundle(div.instance, div.parts, div.newNets)).doc;
    state.shield = doc;

    const derived = projectStore.recompute();
    const py = buildSketchString(derived.dipStates);
    expect(py).toContain('SHIELD_BATT_VOLTAGE_PIN = 4');
    expect(py).toContain('SHIELD_BATT_VOLTAGE_RATIO = 4.9000');
    expect(py).toContain('ADC(Pin(SHIELD_BATT_VOLTAGE_PIN), atten=ADC.ATTN_11DB)');
  });

  it('auto-syncs Hardware modules & discrete CircuitDocument parts into the 4-phase Shield Layout UI', async () => {
    const board = resetBoard('kcomp-v2');
    resetWorkspaceShell();
    settingsStore.applyPreset('professional', false);
    document.body.innerHTML = `
      <div id="workspaceSwitchSlot"></div>
      <main id="workspace"></main>
      <section id="workspaceStage" class="hidden"></section>
    `;
    const { addDiscretePart, assignPartPinNet, connectPartPins, createEmptyCircuit } = await import('../core/circuit');
    await addComponent('bmp280');
    let cDoc = createEmptyCircuit('kcomp-v2');
    const r = addDiscretePart(cDoc, 'resistor', { params: { resistanceOhm: 330 } });
    const led = addDiscretePart(r.doc, 'led', { params: { color: 'green' } });
    cDoc = assignPartPinNet(led.doc, board, r.part.id, '1', { kind: 'board-pin', boardPinId: 'D8' });
    cDoc = assignPartPinNet(cDoc, board, led.part.id, 'K', { kind: 'board-pin', boardPinId: 'GND' });
    state.circuit = connectPartPins(cDoc, r.part.id, '2', led.part.id, 'A').doc;
    projectStore.recompute();
    initWorkspaceShell();

    await activateWorkspace('shield');
    const stage = document.getElementById('workspaceStage')!;
    expect(stage.innerHTML).toContain('BMP280');
    expect(stage.innerHTML).toContain('1. Place');
    expect(stage.innerHTML).toContain('2. Route');
    expect(state.shield?.parts.some((p) => p.partDefId === 'resistor')).toBe(true);
    expect(state.shield?.parts.some((p) => p.sourceModuleCompId === 'bmp280')).toBe(true);
  });
});
