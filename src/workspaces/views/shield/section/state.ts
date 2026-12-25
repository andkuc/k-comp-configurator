// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Where the Section View Cuts (#163): Session State Only, Never in the Project, Share Links or Undo
import { placeOnCut, type CutAxis } from '../../../../core/shield';
import type { PointUm } from '../../../../types';

export interface ShieldSectionState {
  axis: CutAxis;
  /** Position of the cut line A–A; null: not chosen yet, so the tightest spot of the Shield. */
  atUm: number | null;
  /** Height of the plan B–B; null: above everything. */
  zUm: number | null;
  /** Place along the line whose gap counts, after a jump to it; null: the smallest gap of the whole cut. */
  nearUm: number | null;
  showMap: boolean;
}

export function createSectionState(): ShieldSectionState {
  return { axis: 'x', atUm: null, zUm: null, nearUm: null, showMap: false };
}

/** Moves the line exactly through a place, such as the lead of a finding. */
export function aimSectionAt(state: ShieldSectionState, place: PointUm): void {
  const { atUm, alongUm } = placeOnCut(place, state.axis);
  state.atUm = atUm;
  state.nearUm = alongUm;
}
