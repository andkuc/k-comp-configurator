// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A project from outside can name what this app does not have: a board, modules, parts of the circuit, and pins of these (#207, #222,
// #242). All of that is left out here and told, before the project is swapped. An undo step needs none of it: the app has made it.
import { boardOf, getBoardById } from '../../boards';
import { getCompDef, getDisplayLabel, getModuleRefusal } from '../../core/hardware';
import { canUseSupplyNet } from '../../core/power';
import { t } from '../../i18n/index';
import type { BoardProfile, CircuitDocument, PlacedModuleRecord, ProjectNode } from '../../types';
import { describeLostWires, describeRefusedModules, describeUnknownParts } from './notice';

let library: typeof import('../../core/circuit/fit-circuit') | null = null;

/** The circuit of a node, if it was made for this board. */
const circuitFor = (board: BoardProfile, { circuit }: ProjectNode): CircuitDocument | null => (circuit?.boardId === board.id ? circuit : null);

/**
 * Loads what the app knows about circuit parts, if the project has some; every view of the circuit needs it a moment later anyway.
 * `true` at once when nobody has to wait, `false` when it cannot be loaded.
 */
export function loadPartLibrary(node: ProjectNode): boolean | Promise<boolean> {
  if (library || !circuitFor(boardOf(node), node)?.parts.length) return true;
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
 * circuit. No view shows any other wire, so nobody could take it away.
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
  const board = boardOf(node);
  const foreign = circuitFor(board, node);
  if (foreign?.parts.length && !library) throw new Error('The definitions of the circuit parts are not loaded');
  const { circuit, unknownParts, lostWires } = (foreign && library?.fitCircuit(foreign, board)) ?? { circuit: foreign, unknownParts: [], lostWires: [] };
  const fitted = node.modules.filter((m) => !getModuleRefusal(board, m.compId)).map((m) => fitModule(m, board, circuit));
  return {
    node: { ...node, boardId: board.id, modules: fitted.map(({ module }) => module), circuit, shield: node.shield?.boardId === board.id ? node.shield : null },
    notes: [
      ...(getBoardById(node.boardId) ? [] : [t('toast.unknownBoardFallback', { board: node.boardId, fallback: board.shortName })]),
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
