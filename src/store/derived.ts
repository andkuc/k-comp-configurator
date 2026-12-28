// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Single-Pass Workspace Hardware Derivation (DIP, UART, Warnings, SRAM, USB Current & Electrical Netlist)
import { getActiveBoard, isBoardCarrierActive } from '../boards';
import { CATALOG } from '../catalog';
import { state } from '../core/state';
import {
  computeCriticalWarnings,
  computeDipStates,
  computeSramBreakdown,
  computeSupplies,
  computeUartAssignments,
  computeUsbCurrent
} from '../core/hardware';
import { deriveElectricalNetlist } from '../core/netlist';
import { summarizeCircuitDocument } from '../core/circuit-summary';
import { summarizeShieldDocument } from '../core/shield-summary';
import type { DerivedWorkspace } from './bus';

let latest: DerivedWorkspace | null = null;

/** The derived data of the project as it is now. They are worked out once per change, by whoever asks first. */
export const getDerived = (): DerivedWorkspace => (latest ??= deriveWorkspace());

/** After a change: what was derived before does not count any more. */
export function dropDerived(): void {
  latest = null;
}

export function deriveWorkspace(): DerivedWorkspace {
  const board = getActiveBoard();
  const catalog = state.catalog || CATALOG;
  const dipStates = computeDipStates();
  const uartAssignments = computeUartAssignments();
  const warnings = computeCriticalWarnings();
  const sram = computeSramBreakdown();
  const usbCurrent = computeUsbCurrent();
  const supplies = computeSupplies();
  const netlist = deriveElectricalNetlist({
    board,
    catalog,
    active: state.active,
    onboard: state.onboard,
    carrierEnabled: isBoardCarrierActive(board, state.carrierEnabled),
    uartAssignments,
    circuit: state.circuit,
    shield: state.shield
  });

  const circuitSummary = summarizeCircuitDocument(state.circuit, board);
  const shieldSummary = summarizeShieldDocument(state.shield, board);

  return {
    board,
    dipStates,
    uartAssignments,
    warnings,
    sram,
    usbCurrent,
    supplies,
    netlist,
    circuitSummary,
    shieldSummary
  };
}
