// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the multimeter says about a part. One entry per kind; a kind without an entry lets no current through and gets no reading.
// Which way the current takes through it stands in `src/core/power/part-paths.ts`.
import type { CircuitDocument, CircuitPartInstance, ElectricalModelKind } from '../../../types';
import { gateVoltageOf, isWired, nominalVoltage, pathsThrough, resistanceOf, sourcePath, wiredPart, type CurrentPath, type WiredPart } from '../../power';
import { getDiscretePartDef } from '../parts-registry';

export interface PartReading {
  readonly currentMa: number;
  /** Lit, switched on, pressed, or with a current through it. */
  readonly active: boolean;
  readonly summary: string;
}

/** A part with everything its model asks for. */
interface PartInUse extends WiredPart {
  readonly part: CircuitPartInstance;
  readonly isPressed: boolean;
}

interface Measured extends PartInUse {
  /** Voltage between two pins; an open pin counts as 0 V. */
  readonly volts: (plusPin: string, minusPin: string) => number;
  readonly currentMa: number;
}

interface PartModel {
  /** The pins the model knows. A part that has other ones, like an RGB LED, is none of its kind. */
  readonly pins: ReadonlyArray<string>;
  /** Which of its ways is open to the current now, `null` for none: a button nobody presses. Without this the only one. */
  readonly pick?: (part: PartInUse, paths: ReadonlyArray<CurrentPath>) => CurrentPath | null;
  readonly read?: (part: Measured) => Pick<PartReading, 'active' | 'summary'>;
}

/** Below this current a part counts as off. */
const MIN_CURRENT_MA = 0.05;
const OFF = { active: false, summary: 'OFF' };

const MODELS: Partial<Record<ElectricalModelKind, PartModel>> = {
  resistor: {
    pins: ['1', '2'],
    read: (part) => ({
      active: part.currentMa > MIN_CURRENT_MA,
      summary: `${((part.currentMa / 1000) * resistanceOf(part)).toFixed(2)} V · ${part.currentMa.toFixed(1)} mA`
    })
  },
  led: {
    pins: ['A', 'K'],
    read: ({ currentMa }) => (currentMa > MIN_CURRENT_MA ? { active: true, summary: `LIT (${currentMa.toFixed(1)} mA)` } : OFF)
  },
  diode: {
    pins: ['A', 'K'],
    read: ({ currentMa, volts }) => (currentMa > MIN_CURRENT_MA ? { active: true, summary: `ON (${volts('A', 'K').toFixed(2)} V)` } : OFF)
  },
  nmos: {
    pins: ['G', 'D', 'S'],
    read: (part) => {
      const active = part.volts('G', 'S') >= gateVoltageOf(part);
      // Rounded first: a few µV of leakage would read as -0.0 V
      const vgs = Number(part.volts('G', 'S').toFixed(1));
      return { active, summary: `${active ? 'ON' : 'OFF'} (Vgs=${vgs.toFixed(1)}V)` };
    }
  },
  'switch-momentary': {
    pins: ['1', '2'],
    pick: ({ isPressed }, [path]) => (isPressed ? path : null),
    read: ({ isPressed }) => ({ active: isPressed, summary: isPressed ? 'PRESSED' : 'OPEN' })
  },
  'switch-spdt': {
    pins: ['1', '2', '3'],
    // In a lead: a switch counts as on when only one of its two sides is wired
    pick: (_, paths) => {
      const sides = paths.filter(({ to }) => to);
      return sides.length === 1 ? sides[0] : null;
    }
  },
  fuse: { pins: ['1', '2'] },
  source: {
    pins: ['+', '-'],
    pick: (inUse) => {
      const volts = nominalVoltage(inUse.part);
      return volts === null ? null : sourcePath(inUse, volts);
    }
  }
};

/** A part of the circuit the multimeter can calculate with. */
export interface MeterPart {
  readonly id: string;
  /** `null` while nothing can flow, also because a wire is missing. */
  readonly path: CurrentPath | null;
  readonly read: (voltageOf: (netId: string) => number, currentMa: number) => PartReading | null;
}

function toMeterPart(part: CircuitPartInstance, kind: ElectricalModelKind, model: PartModel, defaults: CircuitPartInstance['params'], isPressed: boolean): MeterPart {
  const inUse: PartInUse = { ...wiredPart(part, defaults), part, isPressed };
  const paths = pathsThrough(kind, inUse);
  const path = model.pick ? model.pick(inUse, paths) : paths[0];
  return {
    id: part.id,
    path: path && isWired(path) ? path : null,
    read: (voltageOf, currentMa) => {
      const at = (pinId: string): number => (inUse.net(pinId) ? voltageOf(inUse.net(pinId)) : 0);
      const reading = model.read?.({ ...inUse, currentMa, volts: (plus, minus) => at(plus) - at(minus) });
      return reading ? { ...reading, currentMa: Number(currentMa.toFixed(2)) } : null;
    }
  };
}

/** The parts of the circuit that have a model, as their definition describes them: the package on the Shield does not matter. */
export function listMeterParts(circuit: CircuitDocument, pressed: ReadonlySet<string>): MeterPart[] {
  return circuit.parts.flatMap((part) => {
    const def = getDiscretePartDef(part.partDefId, circuit.customParts);
    const model = def && MODELS[def.modelKind];
    const pinIds = def?.pins.map((p) => p.id) ?? [];
    return model?.pins.every((id) => pinIds.includes(id)) ? [toMeterPart(part, def!.modelKind, model, def?.defaultParams ?? {}, pressed.has(part.id))] : [];
  });
}
