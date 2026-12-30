// @vitest-environment node
// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The random designs behind `npm run compare:designs` (#210): the same every time, and nothing but data goes to the other version
import { describe, expect, it } from 'vitest';
import { listBoards } from '../boards';
import { CATALOG } from '../catalog';
import { getDiscretePartDef, resolvePartPins } from '../core/circuit';
import type { CircuitPartInstance } from '../types';
import { recordDesign } from './design-record/record';
import { repeatDesign, rollDesign, type DesignPlan } from './design-record/random-designs';
import { STEP_NAMES } from './design-record/steps';
import { state } from './helpers/project-state';

const seedsTo = (last: number): number[] => Array.from({ length: last }, (_, i) => i + 1);
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe('random designs', () => {
  it('the steps alone lead to the design they were rolled for', async () => {
    for (const seed of seedsTo(15)) {
      const plan = await rollDesign(seed);
      const rolled = plain(recordDesign().project);
      expect((await repeatDesign(plain(plan))).built.project, `design ${seed}`).toEqual(rolled);
    }
  });

  it('are the same whatever was worked out before', async () => {
    const work = async (seed: number) => {
      const plan = await rollDesign(seed);
      return { plan, results: await repeatDesign(plan) };
    };
    const forwards = new Map<number, unknown>();
    for (const seed of seedsTo(15)) forwards.set(seed, await work(seed));
    for (const seed of seedsTo(15).reverse()) expect(await work(seed), `design ${seed}`).toEqual(forwards.get(seed));
  });

  it('have every board and every step', async () => {
    const plans: DesignPlan[] = [];
    for (const seed of seedsTo(150)) plans.push(await rollDesign(seed));
    expect(new Set(plans.map((p) => p.boardId))).toEqual(new Set(listBoards().map((b) => b.id)));
    expect(new Set(plans.flatMap((p) => p.steps.map((step) => step.do)))).toEqual(new Set(STEP_NAMES));
  });

  it('wire every part of the circuit, at the pins it has (#241)', async () => {
    const parts: CircuitPartInstance[] = [];
    const inner = new Set<string>();
    for (const seed of seedsTo(150)) {
      await rollDesign(seed);
      parts.push(...(state.circuit?.parts ?? []));
      state.circuit?.nets.forEach((n) => inner.add(n.scope));
    }
    const pinsOf = (p: CircuitPartInstance): string[] => resolvePartPins(getDiscretePartDef(p.partDefId)!, p.params).map((pin) => pin.id);
    expect(parts.filter((p) => Object.keys(p.pinNets).some((pin) => !pinsOf(p).includes(pin)))).toEqual([]);
    for (const partDefId of ['resistor', 'led', 'button', 'capacitor-ceramic']) {
      const found = parts.filter((p) => p.partDefId === partDefId);
      expect(found.length, partDefId).toBeGreaterThan(10);
      expect(found.filter((p) => Object.keys(p.pinNets).length < 2), partDefId).toEqual([]);
    }
    expect(inner).toEqual(new Set(['board', 'circuit-internal']));
  });

  it('come without an error', async () => {
    for (const seed of seedsTo(30)) {
      const { built, opened } = await repeatDesign(await rollDesign(seed));
      expect([built.error, opened.error], `design ${seed}`).toEqual([undefined, undefined]);
    }
  });

  it('no result carries a drawing: it would differ in every design when somebody edits the drawing or its line ends (#223)', async () => {
    const drawings = CATALOG.components.map((c) => c.svgFile).filter((file) => file !== undefined);
    expect(drawings.length).toBeGreaterThan(20);
    for (const seed of seedsTo(30)) {
      for (const [way, results] of Object.entries(await repeatDesign(await rollDesign(seed)))) {
        const carriers = Object.entries(results).filter(([, value]) => drawings.some((file) => JSON.stringify(value)?.includes(file)));
        expect(carriers.map(([name]) => name), `design ${seed}, ${way}`).toEqual([]);
      }
    }
  });

  it('what this version does not know is a result, not a crash', async () => {
    const plan = await rollDesign(1);
    const { built, opened } = await repeatDesign({ ...plan, steps: [{ do: 'fly', with: {} }], modules: ['no-such-module'] });
    expect(built).toEqual({ error: 'this version knows no step "fly"' });
    expect(opened['offers.plans']).toEqual({});
  });

  it('leaves clock and chance as they were', async () => {
    const { now } = Date;
    const { random } = Math;
    await rollDesign(2);
    expect([Date.now, Math.random]).toEqual([now, random]);
  });
});
