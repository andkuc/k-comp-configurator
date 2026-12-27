// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the buttons of the supply card do to the circuit, each in one undo step
import { connectToJack, connectToShield, fitBatteryDivider, insertBatteryDivider, insertLeadParts } from '../../core/circuit';
import { appendCodeBlock, hasBlockType } from '../../core/code-blocks';
import { pickBatteryPin } from '../../core/hardware';
import { findMonitorDivider } from '../../core/power';
import type { BoardProfile, CircuitDocument } from '../../types';
import type { SupplyCardCallbacks } from './supply-card';

/** Stores a circuit as one undo step; `alsoInStep` changes something else in the same step. */
export type CommitCircuit = (next: CircuitDocument, alsoInStep?: () => void) => void;

/** `boardMa`: current of board and modules, it decides which fuse fits. */
export function createSupplyActions(doc: CircuitDocument | null, board: BoardProfile, boardMa: number, commit: CommitCircuit): SupplyCardCallbacks {
  const run = (edit: (circuit: CircuitDocument) => CircuitDocument): void => { if (doc) commit(edit(doc)); };

  /** Divider and code block. What is already there stays as it is. */
  function measureBattery(circuit: CircuitDocument, partId: string): void {
    const source = circuit.parts.find((p) => p.id === partId);
    const pinId = source && !findMonitorDivider(board, circuit, source) ? pickBatteryPin(circuit) : null;
    commit(pinId ? insertBatteryDivider(circuit, board, partId, pinId) : circuit, () => {
      if (!hasBlockType('battery_monitor')) appendCodeBlock('battery_monitor');
    });
  }

  return {
    onInsertLeadParts: (partId, kinds) => run((d) => insertLeadParts(d, board, partId, kinds, boardMa)),
    onConnectToJack: (partId) => run((d) => connectToJack(d, board, partId)),
    onConnectToShield: (partId, connector) => run((d) => connectToShield(d, board, partId, connector, boardMa)),
    onBatteryMonitor: (partId, action) => {
      if (action === 'fit') run((d) => fitBatteryDivider(d, board, partId));
      else if (doc) measureBattery(doc, partId);
    }
  };
}
