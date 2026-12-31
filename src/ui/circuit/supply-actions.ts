// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the buttons of the supply card do to the circuit, each in one undo step
import {
  connectCommonGround, connectModulesToShield, connectToJack, connectToShield, fitBatteryDivider, insertBatteryDivider, insertLeadParts, listModuleConnectors
} from '../../core/circuit';
import { connectGroundPin, pickBatteryPin, pickBestSharedPin } from '../../core/hardware';
import { findMonitorDivider, traceSupplyLead } from '../../core/power';
import { appBus } from '../../store/bus';
import { appendCodeBlock, type AlsoInStep } from '../../store/project';
import type { CircuitDocument, DerivedWorkspace, Design } from '../../types';
import type { SupplyCardCallbacks } from './supply-card';

/** Stores a circuit as one undo step; `alsoInStep` changes something else in the same step. */
export type CommitCircuit = (next: CircuitDocument, alsoInStep?: AlsoInStep) => void;

export function createSupplyActions(
  design: Design,
  { board, usbCurrent, supplyLoads }: Pick<DerivedWorkspace, 'board' | 'usbCurrent' | 'supplyLoads'>,
  commit: CommitCircuit
): SupplyCardCallbacks {
  const doc = design.circuit;
  /** Current of board and modules, it decides which fuse fits. */
  const boardMa = usbCurrent.total;
  const run = (edit: (circuit: CircuitDocument) => CircuitDocument): void => { if (doc) commit(edit(doc)); };

  /** Divider and code block. What is already there stays as it is. */
  function measureBattery(circuit: CircuitDocument, partId: string): void {
    const source = circuit.parts.find((p) => p.id === partId);
    const pinId = source && !findMonitorDivider(board, circuit, source) ? pickBatteryPin(design) : null;
    commit(pinId ? insertBatteryDivider(circuit, board, partId, pinId) : circuit, (p) => {
      if (!p.codeBlocks.some((b) => b.type === 'battery_monitor')) appendCodeBlock(p, 'battery_monitor');
    });
  }

  /** The minus wire, and the ground pins of the modules that have no way back. */
  function joinGround(circuit: CircuitDocument, partId: string): void {
    const source = circuit.parts.find((p) => p.id === partId);
    const gndPinId = pickBestSharedPin(design, 'GND');
    if (!source || !gndPinId) return;
    const lost = traceSupplyLead(board, circuit, source, supplyLoads).loads.filter((l) => !l.hasWayBack);
    commit(connectCommonGround(circuit, board, partId, gndPinId), (p) => lost.forEach(({ load }) => connectGroundPin(p, load)));
  }

  return {
    onInsertLeadParts: (partId, kinds) => run((d) => insertLeadParts(d, board, partId, kinds, boardMa, supplyLoads)),
    onConnectToJack: (partId) => run((d) => connectToJack(d, board, partId)),
    onConnectToShield: (partId, connector) => run((d) => (listModuleConnectors(d, board, partId, supplyLoads).includes(connector)
      ? connectModulesToShield(d, board, partId, connector, supplyLoads)
      : connectToShield(d, board, partId, connector, boardMa))),
    onJoinGround: (partId) => { if (doc) joinGround(doc, partId); },
    onOwnSupply: (instanceId) => appBus.emit('supply:own', { instanceId }),
    onBatteryMonitor: (partId, action) => {
      if (action === 'fit') run((d) => fitBatteryDivider(d, board, partId));
      else if (doc) measureBattery(doc, partId);
    }
  };
}
