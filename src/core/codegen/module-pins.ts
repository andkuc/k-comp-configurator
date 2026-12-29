// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What a sketch calls the modules and their pins, and what it does with each pin: one place for C++ and MicroPython (#219)
import { isOptionalPin } from '../pin-tiers';
import type { ActiveComponentInstance, ComponentDef, ComponentPinSpec } from '../../types';
import type { HardwareSnapshot } from './types';

/** `interrupt` is an input with a pull-up. */
export type PinUse = 'analog' | 'pwm' | 'interrupt' | 'output' | 'input';

export interface SketchPin {
  readonly spec: ComponentPinSpec;
  /** `HC_SR04_TRIG_PIN`: the number of the board pin. */
  readonly constName: string;
  /** `hc_sr04_trig`: the object MicroPython works with. */
  readonly varName: string;
  /** `raw_potentiometer`, `raw_joystick_2axis_vrx`: what a hint calls the value read from an analog pin. */
  readonly rawName: string;
  readonly use: PinUse;
}

export interface SketchModule {
  readonly inst: ActiveComponentInstance;
  readonly def: ComponentDef;
  /** 1 for the first of its kind, 2 for the second. */
  readonly nr: number;
  /** `_1`, `_2` with several of a kind, else empty. */
  readonly suffix: string;
  /** `HC_SR04`, `HC_SR04_2`: how its constants start. */
  readonly constBase: string;
  /** `hc_sr04`, `hc_sr04_2`: how its variables start. */
  readonly varBase: string;
  /** The pins the module needs besides supply and I2C, also those without a board pin yet. */
  readonly signals: ReadonlyArray<SketchPin>;
  /** The optional pins that have a board pin. */
  readonly extras: ReadonlyArray<SketchPin>;
}

/** What the comment behind an optional pin calls it. */
export const EXTRA_PIN_NOTE: Readonly<Record<PinUse, string>> = {
  analog: 'signal',
  input: 'signal',
  interrupt: 'interrupt',
  output: 'control',
  pwm: 'control'
};

const NO_SIGNAL = new Set(['GND', 'POWER_5V', 'POWER_3V3', 'RESET', 'I2C_VCC', 'I2C_GND', 'I2C_SCL', 'I2C_SDA', 'SLOT']);
const DRIVEN_BY_BOARD = new Set(['TRIG', 'SCK', 'LED', 'SET', 'SDN']);

/** `LO+` and `LO-` are two pins: a sign becomes a word, a hyphen between two words only separates them. */
const nameOf = (id: string): string =>
  id.toUpperCase().replaceAll('+', '_PLUS').replace(/-$/, '_MINUS').replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');

function useOf(compId: string, { id, role }: ComponentPinSpec): PinUse {
  if (role === 'ANALOG') return 'analog';
  if (role === 'PWM') return 'pwm';
  if (role === 'INT') return 'interrupt';
  return DRIVEN_BY_BOARD.has(id) || (compId === 'rf433-tx' && id === 'DATA') ? 'output' : 'input';
}

function describeModule(def: ComponentDef, inst: ActiveComponentInstance, nr: number, suffix: string): SketchModule {
  const constBase = `${nameOf(def.id)}${suffix}`;
  const varBase = constBase.toLowerCase();
  const hasOneAnalogPin = def.pins.filter((p) => p.role === 'ANALOG').length === 1;
  const toPin = (spec: ComponentPinSpec): SketchPin => {
    const varName = `${varBase}_${nameOf(spec.id).toLowerCase()}`;
    return {
      spec,
      constName: `${constBase}_${nameOf(spec.id)}_PIN`,
      varName,
      rawName: `raw_${hasOneAnalogPin ? varBase : varName}`,
      use: useOf(def.id, spec)
    };
  };
  const signals = def.pins.filter((p) => !isOptionalPin(p) && !NO_SIGNAL.has(p.role || '')).map(toPin);
  return {
    inst,
    def,
    nr,
    suffix,
    constBase,
    varBase,
    signals: signals.length === 1 ? [{ ...signals[0], varName: varBase }] : signals,
    extras: def.pins.filter((p) => p.tier === 'optional' && inst.pinMap[p.id]).map(toPin)
  };
}

/** The modules of a design in the order of the sketch, each with its names. */
export function listSketchModules({ active, componentDefs, activeCountsByCompId }: HardwareSnapshot): SketchModule[] {
  const seen = new Map<string, number>();
  return active.flatMap((inst) => {
    const def = componentDefs.get(inst.compId);
    if (!def) return [];
    const nr = (seen.get(def.id) ?? 0) + 1;
    seen.set(def.id, nr);
    return [describeModule(def, inst, nr, (activeCountsByCompId.get(def.id) ?? 0) > 1 ? `_${nr}` : '')];
  });
}
