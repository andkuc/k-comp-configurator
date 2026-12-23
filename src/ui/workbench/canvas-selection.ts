// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Canvas Selection by Touch (#95): modules (`state.focusedId`) and circuit parts / wires (ui/circuit) keep their own
// selection; with a finger only one thing is selected at a time. The mouse behaves as before; merging them is #54.
import { appBus } from '../../store/bus';

export interface SelectionOwner {
  /** Drops the selection without rendering; returns whether there was one. */
  clear(): boolean;
}

/** A connection that waits for its second end (circuit pin tapped, no pin chosen yet). */
export interface PendingLink {
  toBoardPin(boardPinId: string): void;
  cancel(): void;
}

const owners = new Map<string, SelectionOwner>();
let pendingLink: PendingLink | null = null;

export function registerSelectionOwner(id: string, owner: SelectionOwner): void {
  owners.set(id, owner);
}

function clearOwners(): boolean {
  let cleared = false;
  for (const owner of owners.values()) cleared = owner.clear() || cleared;
  return cleared;
}

export function clearCanvasSelection(): void {
  if (clearOwners()) appBus.emit('workspace:recompute');
}

/** Drops every selection, then `select` sets the new one; everything is rendered once. */
export function selectOnly(select: () => void): void {
  clearOwners();
  select();
  appBus.emit('workspace:recompute');
}

export function setPendingLink(link: PendingLink | null): void {
  pendingLink = link;
}

export function getPendingLink(): PendingLink | null {
  return pendingLink;
}
