// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// All that is worked out from a design, each thing once: pins, DIP switches, UART channels, current, supplies, warnings, netlist.
// Pure: the same design gives the same result, whatever the app shows. The store keeps the result of the live project.
import { boardOf, carrierOf } from '../boards';
import { CATALOG, getDriverPackForProfile } from '../catalog';
import type { DerivedWorkspace, Design } from '../types';
import { normalizeCodeProfile } from './code-profiles';
import {
  computeCurrentBudget,
  computeDipStates,
  computeOnboardStates,
  computeSramBreakdown,
  computeSupplies,
  listModulePinIds,
  computeUartAssignments,
  computeUsbCurrent,
  evaluateConstraintRules,
  getCompDef,
  getExternalPinClaims,
  getPendingPins,
  getPinOccupancy
} from './hardware';
import { deriveElectricalNetlist } from './netlist';
import { listModuleLoads, listPinLoads, listPinVoltages, listRailShorts, listRaisedRails } from './power';

export function deriveWorkspace(design: Design): DerivedWorkspace {
  const board = boardOf(design);
  const pinClaims = getExternalPinClaims(design);
  const pendingPins = getPendingPins(design);
  const dipStates = computeDipStates(design, pinClaims);
  const uartAssignments = computeUartAssignments(design);
  const supplyLoads = listModuleLoads(design.active, getCompDef);
  const usbCurrent = computeUsbCurrent(design, supplyLoads);
  const raisedRails = listRaisedRails(board, design.circuit, listModulePinIds(design));
  const supplies = computeSupplies(design, usbCurrent.total, supplyLoads, raisedRails);
  const pinLoads = listPinLoads(board, design.circuit);
  const pinVoltages = listPinVoltages(board, design.circuit);
  const railShorts = listRailShorts(board, design.circuit);
  const driverPack = getDriverPackForProfile(normalizeCodeProfile(design.codeProfile, board), board.mcu, board.defaultDriverPackId);

  return {
    board,
    pinClaims,
    pinOccupancy: getPinOccupancy(design, pinClaims),
    pendingPins,
    dipStates,
    onboardStates: computeOnboardStates(design, dipStates, pinClaims),
    uartAssignments,
    warnings: evaluateConstraintRules({ design, board, driverPack, pinClaims, pendingPins, uartAssignments, usbCurrent, supplies, pinLoads, pinVoltages, railShorts, raisedRails }),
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
      carrierEnabled: Boolean(carrierOf(design)),
      uartAssignments,
      circuit: design.circuit
    })
  };
}
