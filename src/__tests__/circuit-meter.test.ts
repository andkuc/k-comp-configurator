// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #233: which pins of the board the virtual multimeter can switch, and what the circuit does then
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import { resolveBoardNet } from '../core/board-nets';
import { addDiscretePart, syncHardwareAndCircuitToShield } from '../core/circuit';
import { createShieldFromBoard, solveShieldDcOperatingPoint, type DcSimulationReport, type DcStimulus } from '../core/shield';
import { t } from '../i18n';
import { settingsStore } from '../store';
import { appBus } from '../store/bus';
import type { BoardProfile, ShieldDocument } from '../types';
import { syncHardwareCircuitUi } from '../ui/circuit-bridge';
import { derive, state, useBoard } from './helpers/project-state';
import { circuitOf, ESP32, KCOMP, withModules } from './helpers/section-scenes';
import { buttonOn, dividerOn, ledOn, motorOn, shieldWith } from './helpers/shield-circuits';

const measure = (doc: ShieldDocument, pinStates: DcStimulus['pinStates'] = {}, board: BoardProfile = KCOMP): DcSimulationReport =>
  solveShieldDcOperatingPoint(doc, board, { pinStates });
/** The pins that can be switched, each with its state. */
const pinsOf = (dc: DcSimulationReport): Array<[string, unknown]> => dc.controls.flatMap((c) => (c.kind === 'pin' ? [[c.id, c.value] as [string, unknown]] : []));
const stateOf = (doc: ShieldDocument, dc: DcSimulationReport, refDes: string): { active: boolean; currentMa: number } => {
  const { active, currentMa } = dc.parts.get(doc.parts.find((p) => p.refDes === refDes)!.id)!;
  return { active, currentMa };
};
const singlePart = (board: BoardProfile, partDefId: string, pinNets: Record<string, string>): ShieldDocument =>
  syncHardwareAndCircuitToShield({
    board, catalog: CATALOG, activeModules: [], circuit: circuitOf(board, { X1: [partDefId, { pinNets }] }), existingShield: null, includeOffBoard: true
  }).doc;

describe('Switching pins with the virtual multimeter (#233)', () => {
  it('an LED on D8 is dark after a reset, lit with HIGH and dark with LOW', () => {
    const doc = shieldWith(KCOMP, ledOn('NET_D8', 25_400, 25_400));
    const reset = measure(doc);
    expect(pinsOf(reset)).toEqual([['D8', 'INPUT']]);
    expect(stateOf(doc, reset, 'D1')).toEqual({ active: false, currentMa: 0 });

    const high = measure(doc, { D8: 'HIGH' });
    expect(pinsOf(high)).toEqual([['D8', 'HIGH']]);
    expect(high.nets.get('NET_D8')).toMatchObject({ voltageV: 5, fixed: true });
    expect(stateOf(doc, high, 'D1').currentMa).toBeGreaterThan(5);

    const low = measure(doc, { D8: 'LOW' });
    expect(pinsOf(low)).toEqual([['D8', 'LOW']]);
    expect(low.nets.get('NET_D8')).toMatchObject({ voltageV: 0, fixed: true });
    expect(stateOf(doc, low, 'D1')).toEqual({ active: false, currentMa: 0 });
  });

  it('a pin gives the logic voltage of its board', () => {
    const doc = shieldWith(ESP32, ledOn('NET_GPIO4', 0, 22_860));
    expect(measure(doc, { GPIO4: 'HIGH' }, ESP32).nets.get('NET_GPIO4')?.voltageV).toBe(3.3);
  });

  it('a pin that reads does not hold its net: button and divider decide the voltage', () => {
    const button = shieldWith(KCOMP, buttonOn('NET_D2', 45_720, 25_400));
    const sw = button.parts.find((p) => p.refDes === 'SW1')!.id;
    expect(pinsOf(measure(button))).toEqual([['D2', 'INPUT']]);
    expect(measure(button).nets.get('NET_D2')!.voltageV).toBeGreaterThan(4.8);
    expect(solveShieldDcOperatingPoint(button, KCOMP, { pressedSwitches: new Set([sw]) }).nets.get('NET_D2')!.voltageV).toBeLessThan(0.2);

    const divider = shieldWith(KCOMP, dividerOn('NET_A0', 45_720, 25_400));
    const dc = solveShieldDcOperatingPoint(divider, KCOMP, { externalVoltages: { NET_IN: 9.8 } });
    expect(pinsOf(dc)).toEqual([['A0', 'INPUT']]);
    expect(dc.nets.get('NET_A0')!.voltageV).toBeCloseTo(2, 1);
  });

  it('every wired pin has one control, in the order of the board', () => {
    const doc = shieldWith(KCOMP, motorOn('NET_D10', 25_400, 40_640), ledOn('NET_D8', 25_400, 25_400), buttonOn('NET_D2', 45_720, 25_400));
    const order = Object.keys(KCOMP.pins);
    const pins = pinsOf(measure(doc)).map(([id]) => id);
    expect(pins).toEqual(['D2', 'D8', 'D10'].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
    expect(stateOf(doc, measure(doc, { D10: 'HIGH' }), 'Q1').active).toBe(true);
    expect(stateOf(doc, measure(doc, { D8: 'HIGH' }), 'Q1').active).toBe(false);
  });

  it('nothing to switch: supply, GND, RESET, a pin the board keeps for itself, a pin with a source or with a module only', () => {
    for (const board of Object.values(BOARDS)) {
      for (const [pinId, pin] of Object.entries(board.pins)) {
        const net = resolveBoardNet(board, pinId);
        if (pin.signalPin && !pin.blocked && net.kind !== 'reset') continue;
        const doc = singlePart(board, 'resistor', { '1': net.id, '2': net.id === 'NET_GND' ? 'NET_5V' : 'NET_GND' });
        expect(pinsOf(measure(doc, {}, board)), `${board.id} ${pinId}`).toEqual([]);
      }
    }
    expect(pinsOf(measure(singlePart(KCOMP, 'battery', { '+': 'NET_A0', '-': 'NET_GND' })))).toEqual([]);
    const module = withModules(KCOMP, createShieldFromBoard(KCOMP), [{ id: 'led-single', pinMap: { SIG: 'D7' } }]);
    expect(pinsOf(measure(module))).toEqual([]);
  });

  it('a state for a pin without a control changes nothing: what the bar shows is what is measured', () => {
    const doc = shieldWith(KCOMP, ledOn('NET_D8', 25_400, 25_400));
    const plain = measure(doc);
    for (const pin of ['D7', 'D0', 'PWR_GND1', 'nowhere']) expect(measure(doc, { [pin]: 'HIGH' }), pin).toEqual(plain);
  });
});

describe('The bar of the multimeter above the schematic (#233)', () => {
  const overlay = (): HTMLElement => document.getElementById('hwSchematicOverlay')!;
  const pinBtn = (level: string): HTMLElement | null => overlay().querySelector(`[data-hw-meter-pin="D8"][data-pin-state="${level}"]`);
  const switchBtn = (): HTMLElement | null => overlay().querySelector('[data-hw-meter-sw]');
  const pressedState = (): string | undefined => overlay().querySelector<HTMLElement>('[data-hw-meter-pin][aria-pressed="true"]')?.dataset.pinState;
  const isLit = (): boolean => overlay().textContent!.includes('LIT');
  const redraw = (): Promise<void> => syncHardwareCircuitUi(derive());

  /** An LED with its resistor in a new project, from this net to GND. */
  async function openCircuit(netId: string): Promise<void> {
    state.circuit = circuitOf(KCOMP, {
      r1: ['resistor', { params: { resistanceOhm: 330 }, pinNets: { '1': netId, '2': 'NET_K1' } }],
      d1: ['led', { pinNets: { A: 'NET_K1', K: 'NET_GND' } }]
    });
    appBus.emit('design:replaced', { reason: 'loaded' });
    await redraw();
  }
  /** As with the keyboard: the button has the focus when it is pressed. */
  function press(button: HTMLElement | null): void {
    button!.focus();
    button!.click();
  }

  // The controller binds to the page once, so all tests share one page.
  let unsubscribe = (): void => {};
  beforeAll(async () => {
    document.body.innerHTML = `
      <svg id="masterSvg"><g id="circuitWiresLayer"></g><g id="circuitLayer"></g><g id="pinFlagsLayer"></g><g id="dragOverlayLayer"></g></svg>
      <div id="hwStageModeSwitch"><button data-hw-stage="schematic">Schematic</button></div>
      <div id="hwSchematicOverlay" class="hidden"></div>`;
    unsubscribe = appBus.on('workspace:recompute', () => { void redraw(); });
    useBoard(KCOMP.id);
    settingsStore.applyPreset('professional');
    await openCircuit('NET_K2');
    document.querySelector<HTMLElement>('[data-hw-stage="schematic"]')!.click();
  });
  afterAll(() => {
    unsubscribe();
    settingsStore.applyPreset('beginner');
    state.circuit = null;
    document.body.innerHTML = '';
  });

  it('starts with INPUT, only HIGH lights the LED, and the focus stays on the button', async () => {
    await openCircuit('NET_D8');
    expect([pressedState(), isLit()]).toEqual(['INPUT', false]);
    for (const [level, lit] of [['HIGH', true], ['LOW', false], ['HIGH', true], ['INPUT', false]] as const) {
      press(pinBtn(level));
      expect([pressedState(), isLit()]).toEqual([level, lit]);
      expect(document.activeElement).toBe(pinBtn(level));
    }
  });

  it('another project starts with INPUT again, undo and redo keep what is set', async () => {
    await openCircuit('NET_D8');
    for (const [reason, after] of [['history', 'HIGH'], ['loaded', 'INPUT'], ['new', 'INPUT']] as const) {
      press(pinBtn('HIGH'));
      appBus.emit('design:replaced', { reason });
      await redraw();
      expect(pressedState(), reason).toBe(after);
    }
  });

  it('with nothing to switch the bar says what is missing; a button can be pressed without any pin', async () => {
    await openCircuit('NET_K2');
    expect(overlay().querySelector('[data-hw-meter-pin]')).toBeNull();
    expect(overlay().textContent).toContain(t('shield.meterEmptyHint'));

    state.circuit = addDiscretePart(state.circuit!, 'button', { pinNets: { '1': 'NET_5V', '2': 'NET_K2' } }).doc;
    await redraw();
    expect(overlay().textContent).not.toContain(t('shield.meterEmptyHint'));
    expect([switchBtn()?.getAttribute('aria-pressed'), isLit()]).toEqual(['false', false]);
    press(switchBtn());
    expect([switchBtn()?.getAttribute('aria-pressed'), isLit()]).toEqual(['true', true]);
    expect(document.activeElement).toBe(switchBtn());
  });
});
