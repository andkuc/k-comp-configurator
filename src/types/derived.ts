// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// All that is worked out from a design, once per change (`deriveWorkspace()`). Views and warning rules read it.
import type { BoardProfile } from './board';
import type { CircuitSummary } from './circuit';
import type { ElectricalNetlist } from './netlist';
import type { BatteryMonitor, SupplyLoad, SupplyStatus } from './power';
import type { ShieldSummary } from './shield';
import type {
  DipSwitchState, OnboardState, PendingPinEntry, PinClaim, PinOccupancy, SramBreakdown, UartAssignment, UsbCurrentEstimate, WarningItem
} from './state';

/** Current and its limit: those of the source that feeds the board (`ref`), otherwise those of USB. */
export interface CurrentBudget {
  readonly total: number;
  readonly max: number;
  readonly ref?: string;
}

export interface DerivedWorkspace {
  readonly board: BoardProfile;
  /** Who has a pin for itself: modules, the Shield, the divider of a battery. Decides about DIP switches and conflicts. */
  readonly pinClaims: Readonly<Record<string, PinClaim>>;
  /** Everything on each pin of the board, for lists, tooltips and numbers. */
  readonly pinOccupancy: Readonly<Record<string, PinOccupancy>>;
  /** Module pins that need a wire and have none. */
  readonly pendingPins: ReadonlyArray<PendingPinEntry>;
  readonly dipStates: ReadonlyArray<DipSwitchState>;
  /** The parts of the board, by ID. */
  readonly onboardStates: Readonly<Record<string, OnboardState>>;
  readonly uartAssignments: Readonly<Record<string, UartAssignment>>;
  readonly warnings: ReadonlyArray<WarningItem>;
  readonly sram: SramBreakdown;
  readonly usbCurrent: UsbCurrentEstimate;
  readonly currentBudget: CurrentBudget;
  /** Batteries and adapters of the circuit. */
  readonly supplies: ReadonlyArray<SupplyStatus>;
  /** Servos and motors that hang on one of them. */
  readonly supplyLoads: ReadonlyArray<SupplyLoad>;
  /** The first battery with a divider; a second one would need a pin and a warning of its own. */
  readonly batteryMonitor: BatteryMonitor | null;
  readonly netlist: ElectricalNetlist;
  readonly circuitSummary: CircuitSummary | null;
  readonly shieldSummary: ShieldSummary | null;
}
