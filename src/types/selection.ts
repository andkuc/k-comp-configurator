// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What can be selected on the Hardware canvas

/** A wire of the circuit, named by the pins at its ends: the circuit has nets, a wire is only how one of them is drawn. */
export type CircuitWireRef =
  | { readonly kind: 'board'; readonly wireId: string; readonly netId: string; readonly netLabel: string; readonly partId: string; readonly pinId: string }
  | { readonly kind: 'internal'; readonly wireId: string; readonly netId: string; readonly netLabel: string; readonly partAId: string; readonly pinAId: string; readonly partBId: string; readonly pinBId: string }
  | { readonly kind: 'module'; readonly wireId: string; readonly netId: string; readonly netLabel: string; readonly instanceId: string; readonly modulePinId: string };

/** One thing at a time: a module, a part of the circuit, or one of its wires (#54). The wires of a module belong to the module. */
export type CanvasSelection =
  | { readonly kind: 'module'; readonly instanceId: string }
  | { readonly kind: 'part'; readonly partId: string }
  | { readonly kind: 'wire'; readonly wire: CircuitWireRef };
