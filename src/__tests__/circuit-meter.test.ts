// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The virtual multimeter: which pins of the board it can switch (#233) and what it reads in a circuit (#236)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { resolveBoardNet } from '../core/board-nets';
import { addDiscretePart, getDiscretePartDef, measureCircuit, type MeterReport, type MeterSettings, type PartReading } from '../core/circuit';
import { t } from '../i18n';
import { settingsStore } from '../store';
import { appBus } from '../store/bus';
import type { BoardProfile, CircuitDocument } from '../types';
import { syncHardwareCircuitUi } from '../ui/circuit-bridge';
import { derive, state, useBoard } from './helpers/project-state';
import { circuitOf, ESP32, KCOMP } from './helpers/section-scenes';
import { buttonOn, circuitWith, dividerOn, ledOn, motorOn } from './helpers/shield-circuits';

const measure = (circuit: CircuitDocument, pinStates: MeterSettings['pinStates'] = {}, board: BoardProfile = KCOMP): MeterReport =>
  measureCircuit(board, circuit, { pinStates });
/** The pins that can be switched, each with its state. */
const pinsOf = ({ controls }: MeterReport): Array<[string, string]> => controls.flatMap((c): Array<[string, string]> => (c.kind === 'pin' ? [[c.pinId, c.state]] : []));
const idOf = (circuit: CircuitDocument, refDes: string): string => circuit.parts.find((p) => p.refDes === refDes)!.id;
const readingOf = (circuit: CircuitDocument, { parts }: MeterReport, refDes: string): PartReading | undefined => parts.get(idOf(circuit, refDes));
const singlePart = (board: BoardProfile, partDefId: string, pinNets: Record<string, string>): CircuitDocument => circuitOf(board, { X1: [partDefId, { pinNets }] });
/** The circuit with a power supply between this net and GND. */
const fedAt = (circuit: CircuitDocument, netId: string, volts: number): CircuitDocument =>
  addDiscretePart(circuit, 'dc-adapter', { params: { volts }, pinNets: { '+': netId, '-': 'NET_GND' } }).doc;

describe('Switching pins with the virtual multimeter (#233)', () => {
  it('an LED on D8 is dark after a reset, lit with HIGH and dark with LOW', () => {
    const circuit = circuitWith(KCOMP, ledOn('NET_D8', 0, 0));
    const reset = measure(circuit);
    expect(pinsOf(reset)).toEqual([['D8', 'INPUT']]);
    expect(readingOf(circuit, reset, 'D1')).toEqual({ active: false, currentMa: 0, summary: 'OFF' });

    const high = measure(circuit, { D8: 'HIGH' });
    expect(pinsOf(high)).toEqual([['D8', 'HIGH']]);
    expect(high.nets.get('NET_D8')!.voltageV).toBe(5);
    expect(readingOf(circuit, high, 'D1')!.currentMa).toBeGreaterThan(5);

    const low = measure(circuit, { D8: 'LOW' });
    expect(pinsOf(low)).toEqual([['D8', 'LOW']]);
    expect(low.nets.get('NET_D8')!.voltageV).toBe(0);
    expect(readingOf(circuit, low, 'D1')).toEqual({ active: false, currentMa: 0, summary: 'OFF' });
  });

  it('a pin gives the logic voltage of its board', () => {
    const circuit = circuitWith(ESP32, ledOn('NET_GPIO4', 0, 0));
    expect(measure(circuit, { GPIO4: 'HIGH' }, ESP32).nets.get('NET_GPIO4')?.voltageV).toBe(3.3);
  });

  it('a pin that reads does not hold its net: button and divider decide the voltage', () => {
    const button = circuitWith(KCOMP, buttonOn('NET_D2', 0, 0));
    expect(pinsOf(measure(button))).toEqual([['D2', 'INPUT']]);
    expect(measure(button).nets.get('NET_D2')!.voltageV).toBeGreaterThan(4.8);
    expect(measureCircuit(KCOMP, button, { pressedSwitches: new Set([idOf(button, 'SW1')]) }).nets.get('NET_D2')!.voltageV).toBeLessThan(0.2);

    const divider = measure(fedAt(circuitWith(KCOMP, dividerOn('NET_A0', 0, 0)), 'NET_IN', 9));
    expect(pinsOf(divider)).toEqual([['A0', 'INPUT']]);
    expect(divider.nets.get('NET_A0')!.voltageV).toBeCloseTo((9 * 10) / 49, 2);
  });

  it('every wired pin has one control, in the order of the board', () => {
    const circuit = circuitWith(KCOMP, motorOn('NET_D10', 0, 0), ledOn('NET_D8', 0, 0), buttonOn('NET_D2', 0, 0));
    const order = Object.keys(KCOMP.pins);
    const pins = pinsOf(measure(circuit)).map(([id]) => id);
    expect(pins).toEqual(['D2', 'D8', 'D10'].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
    expect(readingOf(circuit, measure(circuit, { D10: 'HIGH' }), 'Q1')!.active).toBe(true);
    expect(readingOf(circuit, measure(circuit, { D8: 'HIGH' }), 'Q1')!.active).toBe(false);
  });

  it('nothing to switch: supply, GND, RESET, a pin the board keeps for itself and a pin with a source', () => {
    for (const board of Object.values(BOARDS)) {
      for (const [pinId, pin] of Object.entries(board.pins)) {
        const net = resolveBoardNet(board, pinId);
        if (pin.signalPin && !pin.blocked && net.kind !== 'reset') continue;
        const circuit = singlePart(board, 'resistor', { '1': net.id, '2': net.id === 'NET_GND' ? 'NET_5V' : 'NET_GND' });
        expect(pinsOf(measure(circuit, {}, board)), `${board.id} ${pinId}`).toEqual([]);
      }
    }
    expect(pinsOf(measure(singlePart(KCOMP, 'battery', { '+': 'NET_A0', '-': 'NET_GND' })))).toEqual([]);
  });

  it('a state for a pin without a control changes nothing: what the bar shows is what is measured', () => {
    const circuit = circuitWith(KCOMP, ledOn('NET_D8', 0, 0));
    const plain = measure(circuit);
    for (const pin of ['D7', 'D0', 'PWR_GND1', 'nowhere']) expect(measure(circuit, { [pin]: 'HIGH' }), pin).toEqual(plain);
  });
});

describe('The multimeter reads the circuit, not the packages on the Shield (#236)', () => {
  /** An LED between 5 V and an N-MOSFET at D10. */
  const lowSide = (nmos: NonNullable<Parameters<typeof addDiscretePart>[2]>): CircuitDocument => circuitOf(KCOMP, {
    r1: ['resistor', { params: { resistanceOhm: 330 }, pinNets: { '1': 'NET_5V', '2': 'NET_K1' } }],
    d1: ['led', { pinNets: { A: 'NET_K1', K: 'NET_K2' } }],
    q1: ['nmos', { ...nmos, pinNets: { G: 'NET_D10', D: 'NET_K2', S: 'NET_GND' } }]
  });

  it.each([
    ['IRLZ44N in TO-220', {}],
    ['IRLZ44N in TO-92', { preferredPackageId: 'Transistor_TO92' }],
    ['2N7000 in TO-92', { params: { model: '2N7000' } }]
  ])('an N-MOSFET switches in every package: %s', (_name, nmos) => {
    const circuit = lowSide(nmos);
    expect(readingOf(circuit, measure(circuit, { D10: 'HIGH' }), 'D1')).toMatchObject({ active: true, summary: expect.stringContaining('LIT') });
    expect(readingOf(circuit, measure(circuit, { D10: 'LOW' }), 'D1')).toMatchObject({ active: false, summary: 'OFF' });
  });

  it('no current flows through a part with an open pin', () => {
    const circuit = circuitOf(KCOMP, { r1: ['resistor', { pinNets: { '1': 'NET_5V' } }], d1: ['led', { pinNets: { A: 'NET_5V' } }] });
    expect(readingOf(circuit, measure(circuit), 'R1')).toEqual({ active: false, currentMa: 0, summary: '0.00 V · 0.0 mA' });
    expect(readingOf(circuit, measure(circuit), 'D1')).toEqual({ active: false, currentMa: 0, summary: 'OFF' });
  });

  it('says nothing about a part it has no model for, and nothing about a net without a part', () => {
    const circuit = circuitOf(KCOMP, {
      d1: ['rgb-led', { pinNets: { R: 'NET_D8', COM: 'NET_GND' } }],
      rv1: ['potentiometer', { pinNets: { '1': 'NET_5V', '2': 'NET_A0', '3': 'NET_GND' } }]
    });
    const report = measure(circuit, { D8: 'HIGH' });
    expect(report.parts.size).toBe(0);
    expect([...report.nets.keys()]).toEqual(['NET_3V3', 'NET_5V', 'NET_A0', 'NET_D8', 'NET_GND']);
  });

  it('knows the parts a project brings along', () => {
    const circuit = circuitWith(KCOMP, ledOn('NET_D8', 0, 0));
    const led = circuit.parts.find((p) => p.partDefId === 'led')!;
    const own: CircuitDocument = {
      ...circuit,
      parts: circuit.parts.map((p) => (p === led ? { ...p, partDefId: 'my-led' } : p)),
      customParts: [{ ...getDiscretePartDef('led')!, id: 'my-led' }]
    };
    expect(readingOf(own, measure(own, { D8: 'HIGH' }), 'D1')!.active).toBe(true);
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
