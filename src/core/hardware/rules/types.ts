// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Declarative Pluggable Hardware Constraint Rule Interface
import type { BoardProfile, DerivedWorkspace, Design, DriverPackCore, RaisedRail, WarningItem } from '../../../types';
import type { PinLoad, PinVoltage, RailShort } from '../../power';

/** The design and what is already known about it. A rule judges these facts, it works none of them out again. */
export interface HardwareRuleContext
  extends Pick<DerivedWorkspace, 'board' | 'pinClaims' | 'pendingPins' | 'uartAssignments' | 'usbCurrent' | 'supplies'> {
  readonly design: Design;
  /** The driver pack of the code profile. */
  readonly driverPack: DriverPackCore | null;
  /** The signal pins that have to carry the current of a motor or a lamp. */
  readonly pinLoads: ReadonlyArray<PinLoad>;
  /** The highest voltage that can arrive at each signal pin from the circuit. */
  readonly pinVoltages: ReadonlyArray<PinVoltage>;
  /** The supply nets of the board that the circuit joins with GND. */
  readonly railShorts: ReadonlyArray<RailShort>;
  /** 5 V or 3.3 V of the board, when the circuit can bring too much voltage there. */
  readonly raisedRails: ReadonlyArray<RaisedRail>;
}

export interface HardwareConstraintRule {
  readonly id: string;
  readonly appliesTo?: (board: BoardProfile) => boolean;
  evaluate(ctx: HardwareRuleContext): WarningItem[];
}
