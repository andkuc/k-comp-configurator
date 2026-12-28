// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Selecting on the Hardware canvas (#95, #54): one thing at a time, for mouse, finger, keyboard and the lists beside the canvas.
// The selection itself is in store/canvas-selection.ts. Also here: a connection that waits for its second end.
import { appBus } from '../../store/bus';
import { canvasSelection } from '../../store/canvas-selection';
import type { CanvasSelection } from '../../types';

/** Selects and draws. */
export function selectOnCanvas(selection: CanvasSelection | null): void {
  canvasSelection.set(selection);
  appBus.emit('workspace:recompute');
}

export function clearCanvasSelection(): void {
  if (canvasSelection.get()) selectOnCanvas(null);
}

/** A second click on the same module lets go of it. Returns whether it is selected now. */
export function toggleModule(instanceId: string): boolean {
  const select = canvasSelection.moduleId() !== instanceId;
  selectOnCanvas(select ? { kind: 'module', instanceId } : null);
  return select;
}

/** What *Delete* and *R* do with the selected thing. */
export interface SelectionKeys {
  remove(): void;
  rotate?(deltaDeg: number): void;
}

/** `null`: not mine, or not now, because the thing is out of sight. */
type KeysFor = (selection: CanvasSelection) => SelectionKeys | null;

const keysFor = new Map<string, KeysFor>();

/** Whoever draws a thing says what the keys do with it: the circuit code is only loaded when somebody needs it. */
export function registerSelectionKeys(owner: 'modules' | 'circuit', keys: KeysFor): void {
  keysFor.set(owner, keys);
}

export function getSelectionKeys(): SelectionKeys | null {
  const selection = canvasSelection.get();
  if (!selection) return null;
  for (const keys of keysFor.values()) {
    const found = keys(selection);
    if (found) return found;
  }
  return null;
}

/** A connection that waits for its second end (circuit pin tapped, no pin chosen yet). */
export interface PendingLink {
  toBoardPin(boardPinId: string): void;
  cancel(): void;
}

let pendingLink: PendingLink | null = null;

export function setPendingLink(link: PendingLink | null): void {
  pendingLink = link;
}

export function getPendingLink(): PendingLink | null {
  return pendingLink;
}
