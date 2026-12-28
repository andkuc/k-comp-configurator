// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the last drawing of the Hardware canvas worked out: where the cards are, and which rails and holes the wires take. The
// drawing writes it (component-cards.ts, wire-layer.ts); drags, lab sheet, charter and inspector read it afterwards.
import type { BreadboardRail } from '../../core/breadboard';
import type { CarrierFeederSpec, CarrierHoleAssignment } from '../../core/carrier-breadboard';
import type { PlacedComponentEntry } from './wires/types';

export interface CanvasDrawing {
  readonly cards: ReadonlyArray<PlacedComponentEntry>;
  /** Rails of the breadboard on the board that share a pin between several wires. */
  readonly rails: ReadonlyArray<BreadboardRail>;
  /** Wires from the board to the supply rails of the carrier breadboard. */
  readonly feeders: ReadonlyArray<CarrierFeederSpec>;
  /** Hole of the carrier breadboard for each wire, see `wireKeyOf()`. */
  readonly carrierHoles: Readonly<Record<string, CarrierHoleAssignment>>;
}

const EMPTY: CanvasDrawing = { cards: [], rails: [], feeders: [], carrierHoles: {} };
let drawing = EMPTY;

export const getCanvasDrawing = (): CanvasDrawing => drawing;

export function updateCanvasDrawing(part: Partial<CanvasDrawing>): void {
  drawing = { ...drawing, ...part };
}

/** For tests: nothing is drawn yet. */
export function resetCanvasDrawing(): void {
  drawing = EMPTY;
}

export const findCard = (instanceId: string): PlacedComponentEntry | undefined =>
  drawing.cards.find((card) => card.box.inst.instanceId === instanceId);

/** Names the wire of a module pin. */
export const wireKeyOf = (instanceId: string, pinId: string): string => `${instanceId}::${pinId}`;
