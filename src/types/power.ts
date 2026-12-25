// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Contracts for the external supply of a board: its inputs and the parts the current passes on the way to a rail

/** One part between a supply input and the rail it feeds, in the order the current passes them. */
export type PowerStage =
  | { readonly kind: 'diode'; readonly ref: string; readonly dropV: number }
  | { readonly kind: 'linear-regulator'; readonly ref: string; readonly outV: number; readonly dropoutV: number }
  | { readonly kind: 'selector'; readonly ref: string; readonly position: string };

export type PowerInputConnector = 'barrel-jack' | 'pin-header';

export interface BoardPowerInput {
  readonly id: string;
  /** Board pins the source is wired to. */
  readonly plusPin: string;
  readonly minusPin: string;
  readonly connector: PowerInputConnector;
  readonly stages: ReadonlyArray<PowerStage>;
  /** Capability of the rail behind the last stage (e.g. `5V`). */
  readonly feeds: string;
}
