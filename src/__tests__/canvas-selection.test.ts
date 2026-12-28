// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #54 C2 without a page: when a selection still points to something, what the store of the UI hands out, and the guard against
// the click after a drag. What the user does with it is in canvas-selection-app.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getActiveBoard } from '../boards';
import { assignPartPinNet } from '../core/circuit';
import { isInProject } from '../core/canvas-selection';
import { canvasSelection } from '../store/canvas-selection';
import { isLightTheme, uiSessionStore } from '../store/ui-session';
import type { ActiveComponentInstance, CanvasSelection, CircuitDocument, CircuitWireRef } from '../types';
import { CLICK_GUARD_MS, ignoreNextClick, isClickIgnored, resetClickGuard } from '../ui/workbench/click-guard';
import { circuitOf } from './helpers/project-steps';
import { useBoard } from './helpers/project-state';

const wire = (ref: Partial<CircuitWireRef> & Pick<CircuitWireRef, 'kind'>): CanvasSelection =>
  ({ kind: 'wire', wire: { wireId: 'w', netLabel: '', ...ref } as CircuitWireRef });

describe('a selection points to something in the project', () => {
  const servo = {
    instanceId: 'servo_1', compId: 'sg90-180', i2cHeader: null, pinMap: { PWM: 'D9' }, supplyNets: { VCC: 'NET_MOTOR' }, customPos: null, rotation: 0
  } satisfies ActiveComponentInstance;
  let circuit: CircuitDocument;
  let a: string;
  let b: string;
  let netId: string;

  beforeEach(() => {
    useBoard('kcomp-v2');
    circuit = circuitOf('resistor', 'resistor');
    [a, b] = circuit.parts.map((p) => p.id);
    circuit = assignPartPinNet(circuit, getActiveBoard(), a, '1', { kind: 'board-pin', boardPinId: 'D8' });
    circuit = assignPartPinNet(circuit, getActiveBoard(), b, '1', { kind: 'board-pin', boardPinId: 'D8' });
    netId = circuit.parts[0].pinNets['1']!;
  });

  it('a module or a part, as long as it is there', () => {
    const project = { active: [servo], circuit };
    expect(isInProject(project, { kind: 'module', instanceId: 'servo_1' })).toBe(true);
    expect(isInProject(project, { kind: 'module', instanceId: 'servo_2' })).toBe(false);
    expect(isInProject(project, { kind: 'part', partId: a })).toBe(true);
    expect(isInProject(project, { kind: 'part', partId: 'servo_1' })).toBe(false);
    expect(isInProject({ active: [], circuit: null }, { kind: 'part', partId: a })).toBe(false);
  });

  it('a wire, as long as both of its ends are on its net', () => {
    const board = wire({ kind: 'board', netId, partId: a, pinId: '1' });
    const internal = wire({ kind: 'internal', netId, partAId: a, pinAId: '1', partBId: b, pinBId: '1' });
    const both = (doc: CircuitDocument | null): boolean[] => [board, internal].map((s) => isInProject({ active: [], circuit: doc }, s));
    expect(both(circuit)).toEqual([true, true]);
    const moved = assignPartPinNet(circuit, getActiveBoard(), b, '1', { kind: 'board-pin', boardPinId: 'D7' });
    expect(both(moved)).toEqual([true, false]);
    expect(both({ ...circuit, parts: circuit.parts.slice(1) })).toEqual([false, false]);
    expect(both(null)).toEqual([false, false]);
  });

  it('the supply wire of a module, as long as the module gets its supply from that net', () => {
    const supply = wire({ kind: 'module', netId: 'NET_MOTOR', instanceId: 'servo_1', modulePinId: 'VCC' });
    const { supplyNets: _, ...onTheBoard } = servo;
    const there = (inst: ActiveComponentInstance): boolean => isInProject({ active: [inst], circuit }, supply);
    expect([there(servo), there({ ...servo, supplyNets: { VCC: 'NET_OTHER' } }), there(onTheBoard)]).toEqual([true, false, false]);
  });
});

describe('what the UI remembers', () => {
  afterEach(() => uiSessionStore.reset());

  it('one thing is selected, whatever its kind', () => {
    const kinds = (): unknown[] => [canvasSelection.moduleId(), canvasSelection.partId(), canvasSelection.wire()?.kind ?? null];
    expect(kinds()).toEqual([null, null, null]);
    canvasSelection.set({ kind: 'module', instanceId: 'm' });
    expect(kinds()).toEqual(['m', null, null]);
    canvasSelection.set({ kind: 'part', partId: 'p' });
    expect(kinds()).toEqual([null, 'p', null]);
    canvasSelection.set(wire({ kind: 'module', netId: 'n', instanceId: 'm', modulePinId: 'VCC' }));
    expect(kinds()).toEqual([null, null, 'module']);
    canvasSelection.set(null);
    expect(canvasSelection.get()).toBeNull();
  });

  it('a snapshot stays as it was, and listeners hear of real changes only', () => {
    const before = uiSessionStore.get();
    const heard: unknown[] = [];
    uiSessionStore.subscribe((_now, keys) => heard.push(keys));
    uiSessionStore.patch({ theme: 'light', pinLegendCollapsed: false });
    uiSessionStore.patch({ theme: 'light' });
    expect([before.theme, isLightTheme()]).toEqual(['dark', true]);
    expect(heard).toEqual([['theme']]);
  });
});

describe('the click after a drag', () => {
  afterEach(() => {
    vi.useRealTimers();
    resetClickGuard();
  });

  it('is ignored for a moment, the next one counts', () => {
    vi.useFakeTimers();
    expect(isClickIgnored()).toBe(false);
    ignoreNextClick();
    vi.advanceTimersByTime(CLICK_GUARD_MS - 1);
    expect(isClickIgnored()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(isClickIgnored()).toBe(false);
  });
});
