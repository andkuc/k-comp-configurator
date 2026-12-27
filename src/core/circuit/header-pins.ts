// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pins of the board a Shield can reach, for the wiring steps the app does by itself (100% DOM-Free)
import type { BoardProfile } from '../../types';
import { resolveBoardNet } from '../board-nets';

/** Nets a Shield can reach through the pin headers. */
export function headerNets(board: BoardProfile): ReadonlySet<string> {
  return new Set(headerPins(board).map((id) => resolveBoardNet(board, id).id));
}

function headerPins(board: BoardProfile): string[] {
  return (board.mechanical?.headers ?? []).flatMap((h) => h.pins).filter((id) => board.pins[id]);
}

/** The header pin of a net that lies next to another pin, so the wires stay short. */
export function nearestHeaderPin(board: BoardProfile, netId: string, toPinId: string): string | undefined {
  const to = board.pins[toPinId];
  const distance = (id: string): number => Math.hypot(board.pins[id].x - to.x, board.pins[id].y - to.y);
  return headerPins(board)
    .filter((id) => resolveBoardNet(board, id).id === netId)
    .sort((a, b) => distance(a) - distance(b))[0];
}
