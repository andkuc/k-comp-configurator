// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the buttons of the supply card do to the circuit, each in one undo step
import {
  connectCommonGround, connectModulesToShield, connectToJack, connectToShield, fitBatteryDivider, insertBatteryDivider, insertLeadParts, listModuleConnectors
} from '../../core/circuit';
import { getSupplyLoads, pickBatteryPin, pickBestSharedPin } from '../../core/hardware';
import { findMonitorDivider } from '../../core/power';
import { appBus } from '../../store/bus';
import { appendCodeBlock, type AlsoInStep } from '../../store/project';
import type { BoardProfile, CircuitDocument } from '../../types';
import type { SupplyCardCallbacks } from './supply-card';

/** Stores a circuit as one undo step; `alsoInStep` changes something else in the same step. */
export type CommitCircuit = (next: CircuitDocument, alsoInStep?: AlsoInStep) => void;

/** `boardMa`: current of board and modules, it decides which fuse fits. */
export function createSupplyActions(doc: CircuitDocument | null, board: BoardProfile, boardMa: number, commit: CommitCircuit): SupplyCardCallbacks {
  const run = (edit: (circuit: CircuitDocument) => CircuitDocument): void => { if (doc) commit(edit(doc)); };

  /** Divider and code block. What is already there stays as it is. */
  function measureBattery(circuit: CircuitDocument, partId: string): void {
    const source = circuit.parts.find((p) => p.id === partId);
    const pinId = source && !findMonitorDivider(board, circuit, source) ? pickBatteryPin(circuit) : null;
    commit(pinId ? insertBatteryDivider(circuit, board, partId, pinId) : circuit, (p) => {
      if (!p.codeBlocks.some((b) => b.type === 'battery_monitor')) appendCodeBlock(p, 'battery_monitor');
    });
  }

  return {
    onInsertLeadParts: (partId, kinds) => run((d) => insertLeadParts(d, board, partId, kinds, boardMa, getSupplyLoads())),
    onConnectToJack: (partId) => run((d) => connectToJack(d, board, partId)),
    onConnectToShield: (partId, connector) => run((d) => {
      const loads = getSupplyLoads();
      return listModuleConnectors(d, board, partId, loads).includes(connector)
        ? connectModulesToShield(d, board, partId, connector, loads)
        : connectToShield(d, board, partId, connector, boardMa);
    }),
    onJoinGround: (partId) => run((d) => {
      const gndPinId = pickBestSharedPin('GND');
      return gndPinId ? connectCommonGround(d, board, partId, gndPinId) : d;
    }),
    onOwnSupply: (instanceId) => appBus.emit('supply:own', { instanceId }),
    onBatteryMonitor: (partId, action) => {
      if (action === 'fit') run((d) => fitBatteryDivider(d, board, partId));
      else if (doc) measureBattery(doc, partId);
    }
  };
}
