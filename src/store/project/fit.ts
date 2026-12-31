// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A project from outside can name what this app does not have. Without its board it does not open at all: pins, circuit and Shield mean
// nothing on another one (#244). Modules, parts of the circuit and pins of these are left out here and told, before the project is
// swapped (#207, #222, #242). An undo step needs none of it: the app has made it.
import { getBoardById } from '../../boards';
import { getCompDef, getDisplayLabel, getModuleRefusal } from '../../core/hardware';
import { canUseSupplyNet } from '../../core/power';
import type { BoardProfile, CircuitDocument, PlacedModuleRecord, ProjectNode } from '../../types';
import { describeLostWires, describeRefusedModules, describeUnknownParts } from './notice';

type PartLibrary = typeof import('../../core/circuit/fit-circuit');

let library: PartLibrary | null = null;

export class UnknownBoardError extends Error {
  constructor(readonly boardId: string) {
    super(`Unknown board: ${boardId}`);
    this.name = 'UnknownBoardError';
  }
}

/** The board of a node from outside. */
export function requireBoard({ boardId }: ProjectNode): BoardProfile {
  const board = getBoardById(boardId);
  if (!board) throw new UnknownBoardError(boardId);
  return board;
}

/**
 * Loads what the app knows about circuit parts, if the project has some; every view of the circuit needs it a moment later anyway.
 * `true` at once when nobody has to wait, `false` when it cannot be loaded.
 */
export function loadPartLibrary(node: ProjectNode): boolean | Promise<boolean> {
  if (library || !node.circuit?.parts.length) return true;
  return import('../../core/circuit/fit-circuit').then(
    (loaded) => {
      library = loaded;
      return true;
    },
    (err: unknown) => {
      console.warn('No definitions of the circuit parts:', err);
      return false;
    }
  );
}

/** What `fitCircuit()` finds, also for a node without a circuit. */
interface FittedCircuit extends Omit<ReturnType<PartLibrary['fitCircuit']>, 'circuit'> {
  readonly circuit: CircuitDocument | null;
}

/** A circuit without parts has no nets and wires either, and nobody needs the definitions for it. */
function fitCircuitOf({ circuit }: ProjectNode, board: BoardProfile): FittedCircuit {
  if (!circuit) return { circuit: null, unknownParts: [], lostWires: [] };
  if (!circuit.parts.length) {
    const { laidWires: _none, ...empty } = circuit;
    return { circuit: { ...empty, nets: [] }, unknownParts: [], lostWires: [] };
  }
  if (!library) throw new Error('The definitions of the circuit parts are not loaded');
  return library.fitCircuit(circuit, board);
}

interface FittedModule {
  readonly module: PlacedModuleRecord;
  /** The pins with a wire that is left out. */
  readonly lostPins: ReadonlyArray<string>;
}

const pick = <T>(entries: Readonly<Record<string, T>> = {}, stays: (pinId: string, value: T) => boolean): Record<string, T> =>
  Object.fromEntries(Object.entries(entries).filter(([pinId, value]) => stays(pinId, value)));

/** A field that may be missing is missing when nothing is in it. */
const orMissing = <T extends object>(entries: T): T | undefined => (Object.keys(entries).length ? entries : undefined);

/**
 * A module with the wires it can have: from one of its own pins to a pin of the board, or from the pin of a motor supply to a net of the
 * fitted circuit, which has only nets with a part on them. No view shows any other wire, so nobody could take it away.
 */
function fitModule(module: PlacedModuleRecord, board: BoardProfile, circuit: CircuitDocument | null): FittedModule {
  const def = getCompDef(module.compId);
  const hasPin = (pinId: string): boolean => Boolean(def?.pins.some((pin) => pin.id === pinId));
  const hasNet = (netId: string): boolean => Boolean(circuit?.nets.some((net) => net.id === netId));

  const pinMap = pick(module.pinMap, (pinId, boardPinId) => hasPin(pinId) && (boardPinId === null || Object.hasOwn(board.pins, boardPinId)));
  const supplyNets = pick(module.supplyNets, (pinId, netId) => canUseSupplyNet(def, pinId) && hasNet(netId));
  const isWired = (pinId: string): boolean => Boolean(pinMap[pinId] ?? supplyNets[pinId]);
  const wires = { ...pick(module.pinMap, (_pinId, boardPinId) => boardPinId !== null), ...module.supplyNets };
  return {
    module: {
      ...module,
      pinMap,
      supplyNets: orMissing(supplyNets),
      attachments: orMissing(pick(module.attachments, isWired)),
      wireWaypoints: orMissing(pick(module.wireWaypoints, isWired)),
      // Only the name of the place: the wires say themselves where they end
      i2cHeader: module.i2cHeader && Object.hasOwn(board.i2cHeaders, module.i2cHeader) ? module.i2cHeader : null
    },
    lostPins: Object.keys(wires).filter((pinId) => !isWired(pinId))
  };
}

export interface FittedNode {
  readonly node: ProjectNode;
  /** What is left out, in words for the user. */
  readonly notes: ReadonlyArray<string>;
  /** A wire of a module is left out, so a pin that needs one may be open now. */
  readonly hasOpenedPins: boolean;
}

/** The node as this app can show it. For one with a circuit `loadPartLibrary()` comes first. */
export function fitNode(node: ProjectNode): FittedNode {
  const board = requireBoard(node);
  const { circuit, unknownParts, lostWires } = fitCircuitOf(node, board);
  const fitted = node.modules.filter((m) => !getModuleRefusal(board, m.compId)).map((m) => fitModule(m, board, circuit));
  return {
    node: { ...node, modules: fitted.map(({ module }) => module), circuit },
    notes: [
      ...describeRefusedModules(board, node.modules.map((m) => m.compId)),
      ...describeUnknownParts(unknownParts),
      ...describeLostWires([
        ...lostWires.map(({ part, pinId }) => ({ name: part.refDes || part.partDefId, pinId })),
        ...fitted.flatMap(({ module, lostPins }) => lostPins.map((pinId) => ({ name: getDisplayLabel(getCompDef(module.compId)), pinId })))
      ])
    ],
    hasOpenedPins: fitted.some(({ lostPins }) => lostPins.length > 0)
  };
}
