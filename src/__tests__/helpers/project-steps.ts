// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What holds for every change of the project (#54), and short ways to a design with something in it
import { expect } from 'vitest';
import { getActiveBoard } from '../../boards';
import { addDiscretePart, createEmptyCircuit, resolvePartChoice } from '../../core/circuit';
import { state } from '../../core/state';
import { deriveWorkspace, projectStore } from '../../store';
import { addComponent, getHistoryDepth, performRedo, performUndo, setCircuit } from '../../store/project';
import type { CircuitDocument } from '../../types';
import { captureSnapshot } from './project-state';

/** Undo and redo steps. */
export const steps = (): number[] => [getHistoryDepth().undo, getHistoryDepth().redo];
export const modules = (): string[] => state.active.map((i) => i.compId);
export const instanceId = (n = 0): string => state.active[n].instanceId;
export const blockId = (n = 0): string => state.codeBlocks[n].blockId;

export async function addTwoModules(): Promise<void> {
  await addComponent('bmp280');
  await addComponent('joystick-2axis');
}

export const circuitOf = (...choices: string[]): CircuitDocument => choices.reduce((doc, choice) => {
  const { partDefId, params } = resolvePartChoice(choice);
  return addDiscretePart(doc, partDefId, { params }).doc;
}, createEmptyCircuit(getActiveBoard().id));

export const putCircuit = (...choices: string[]): void => setCircuit(circuitOf(...choices));

function expectFreshDerived(when: string): void {
  expect(projectStore.getDerived(), `derived data ${when}`).toEqual(deriveWorkspace());
}

/** Does something that changes the project: one step, and undo and redo lead to exactly the same project again. */
export async function expectOneStep(run: () => unknown): Promise<void> {
  const before = captureSnapshot();
  const [undo] = steps();
  await run();
  const after = captureSnapshot();
  expect(after).not.toBe(before);
  expect(steps()).toEqual([undo + 1, 0]);
  expectFreshDerived('after the change');

  await performUndo();
  expect(captureSnapshot(), 'after undo').toBe(before);
  expect(steps()).toEqual([undo, 1]);
  expectFreshDerived('after undo');
  await performRedo();
  expect(captureSnapshot(), 'after redo').toBe(after);
  expect(steps()).toEqual([undo + 1, 0]);
}
