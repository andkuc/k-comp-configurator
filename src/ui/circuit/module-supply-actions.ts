// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// One click gives a servo or a motor driver a supply of its own (lazy: only the click loads the circuit code). Plans the
// new circuit; the caller stores it as one undo step.
import { boardOf } from '../../boards';
import { createEmptyCircuit, wireModuleSource, type ModuleSource } from '../../core/circuit';
import { connectModuleToSource, getSupplyPin, getWouldBeLoad, pickBestSharedPin } from '../../core/hardware';
import { pickOwnSupply, type SupplyChoice } from '../../core/power';
import type { AlsoInStep } from '../../store/project';
import type { ActiveComponentInstance, CircuitDocument, Design, SupplyStatus } from '../../types';
import { findFreeSpot, rotatedRectBounds, type PlacementBounds } from '../workbench/placement/geometry';
import { getCircuitPartWorkbenchPos } from './canvas-layer';
import { CIRCUIT_PART_H, CIRCUIT_PART_W } from './part-svg';

export interface OwnSupplyRequest {
  readonly design: Design;
  readonly supplies: ReadonlyArray<SupplyStatus>;
  readonly inst: ActiveComponentInstance;
  /** Where the module lies, and what else is on the canvas. */
  readonly moduleBounds: PlacementBounds | null;
  readonly boardBounds: PlacementBounds;
  readonly cards: ReadonlyArray<PlacementBounds>;
  readonly gridStep: number;
}

export interface OwnSupplyPlan extends ModuleSource {
  readonly refDes: string;
  /** Moves the module pins, in the same undo step as the new circuit. */
  readonly connect: AlsoInStep;
}

/** Room below a new battery for its switch and its connector. */
const LEAD_ROOM = 150;

const partBounds = (doc: CircuitDocument): PlacementBounds[] => doc.parts.map((p, idx) => {
  const { x, y } = getCircuitPartWorkbenchPos(p, idx);
  return rotatedRectBounds({ x, y, w: CIRCUIT_PART_W, h: CIRCUIT_PART_H }, p.rotation || 0);
});

/** Joins a source that suits the module, otherwise adds 4 AA next to it. Null when there is nothing left to do. */
export function planOwnSupply(req: OwnSupplyRequest): OwnSupplyPlan | null {
  const { design, supplies, inst } = req;
  const board = boardOf(design);
  const load = getWouldBeLoad(design.active, inst);
  const pin = getSupplyPin(inst);
  if (!load || !pin) return null;
  const doc = design.circuit?.boardId === board.id ? design.circuit : createEmptyCircuit(board.id);
  // Already on a source: then only its ground wire is still missing.
  const plusNet = inst.supplyNets?.[pin.id];
  const feeding = plusNet ? supplies.find((s) => s.report?.consumers.some((c) => c.instanceId === inst.instanceId)) : undefined;
  const known: SupplyChoice | null = feeding ? { supply: feeding, plusNet } : pickOwnSupply(doc, supplies, load);
  const spot = known || !req.moduleBounds
    ? null
    : findFreeSpot(req.moduleBounds, { w: CIRCUIT_PART_W, h: CIRCUIT_PART_H }, req.boardBounds, [...req.cards, ...partBounds(doc)], req.gridStep, LEAD_ROOM);
  const gndPinId = pickBestSharedPin(design, 'GND');
  const source = gndPinId ? wireModuleSource(doc, board, { gndPinId, ...(known ? { partId: known.supply.partId, plusNet: known.plusNet } : {}), ...(spot ? { workbenchPos: spot } : {}) }) : null;
  if (!source) return null;
  // The second click of a double click finds everything wired: no empty undo step.
  const { groundPin } = pin.supply;
  const isWired = plusNet === source.plusNet && Boolean(inst.pinMap[groundPin] || inst.supplyNets?.[groundPin]);
  if (source.doc === doc && isWired) return null;
  return {
    ...source,
    refDes: source.doc.parts.find((p) => p.id === source.partId)?.refDes ?? '',
    connect: (p) => {
      const live = p.active.find((i) => i.instanceId === inst.instanceId);
      if (live) connectModuleToSource(live, source);
    }
  };
}
