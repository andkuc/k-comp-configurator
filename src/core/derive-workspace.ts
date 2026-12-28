// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// All that is worked out from a design, each thing once: pins, DIP switches, UART channels, current, supplies, warnings, netlist.
// Pure: the same design gives the same result, whatever the app shows. The store keeps the result of the live project.
import { boardOf } from '../boards';
import { CATALOG, getDriverPackForProfile } from '../catalog';
import type { DerivedWorkspace, Design } from '../types';
import { summarizeCircuitDocument } from './circuit-summary';
import { normalizeCodeProfile } from './code-profiles';
import {
  computeCurrentBudget,
  computeDipStates,
  computeOnboardStates,
  computeSramBreakdown,
  computeSupplies,
  computeUartAssignments,
  computeUsbCurrent,
  evaluateConstraintRules,
  getCompDef,
  getExternalPinClaims,
  getPendingPins,
  getPinOccupancy
} from './hardware';
import { deriveElectricalNetlist } from './netlist';
import { listModuleLoads } from './power';
import { summarizeShieldDocument } from './shield-summary';

export function deriveWorkspace(design: Design): DerivedWorkspace {
  const board = boardOf(design);
  const pinClaims = getExternalPinClaims(design);
  const pendingPins = getPendingPins(design);
  const dipStates = computeDipStates(design, pinClaims);
  const uartAssignments = computeUartAssignments(design);
  const usbCurrent = computeUsbCurrent(design);
  const supplyLoads = listModuleLoads(design.active, getCompDef);
  const supplies = computeSupplies(design, usbCurrent.total, supplyLoads);
  const driverPack = getDriverPackForProfile(normalizeCodeProfile(design.codeProfile, board), board.mcu, board.defaultDriverPackId);

  return {
    board,
    pinClaims,
    pinOccupancy: getPinOccupancy(design, pinClaims),
    pendingPins,
    dipStates,
    onboardStates: computeOnboardStates(design, dipStates, pinClaims),
    uartAssignments,
    warnings: evaluateConstraintRules({ design, board, driverPack, pinClaims, pendingPins, uartAssignments, usbCurrent, supplies }),
    sram: computeSramBreakdown(design),
    usbCurrent,
    currentBudget: computeCurrentBudget(board, usbCurrent.total, supplies),
    supplies,
    supplyLoads,
    batteryMonitor: supplies.find((s) => s.monitor)?.monitor ?? null,
    netlist: deriveElectricalNetlist({
      board,
      catalog: CATALOG,
      active: design.active,
      onboard: design.onboard,
      carrierEnabled: Boolean(board.carrier && design.carrierEnabled),
      uartAssignments,
      circuit: design.circuit,
      shield: design.shield
    }),
    circuitSummary: summarizeCircuitDocument(design.circuit, board),
    shieldSummary: summarizeShieldDocument(design.shield, board)
  };
}
