// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A project from outside can name what this app does not have: a board, modules, parts of the circuit (#207, #222). All of that is
// left out here and told, before the project is swapped. An undo step needs none of it: the app has made it.
import { boardOf, getBoardById } from '../../boards';
import { getModuleRefusal } from '../../core/hardware';
import { t } from '../../i18n/index';
import type { BoardProfile, CircuitDocument, PlacedModuleRecord, ProjectNode } from '../../types';
import { describeRefusedModules, describeUnknownParts } from './notice';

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

/** A pin on a net the circuit does not have is open: the circuit may be missing, or belong to another board. */
function withKnownNets({ supplyNets, ...module }: PlacedModuleRecord, circuit: CircuitDocument | null): PlacedModuleRecord {
  const known = Object.entries(supplyNets ?? {}).filter(([, netId]) => circuit?.nets.some((n) => n.id === netId));
  return known.length ? { ...module, supplyNets: Object.fromEntries(known) } : module;
}

export interface FittedNode {
  readonly node: ProjectNode;
  /** What is left out, in words for the user. */
  readonly notes: ReadonlyArray<string>;
}

/** The node as this app can show it. For one with a circuit `loadPartLibrary()` comes first. */
export function fitNode(node: ProjectNode): FittedNode {
  const board = boardOf(node);
  const foreign = circuitFor(board, node);
  if (foreign?.parts.length && !library) throw new Error('The definitions of the circuit parts are not loaded');
  const { circuit, unknownParts } = (foreign && library?.fitCircuit(foreign)) ?? { circuit: foreign, unknownParts: [] };
  const modules = node.modules.filter((m) => !getModuleRefusal(board, m.compId)).map((m) => withKnownNets(m, circuit));
  return {
    node: { ...node, boardId: board.id, modules, circuit, shield: node.shield?.boardId === board.id ? node.shield : null },
    notes: [
      ...(getBoardById(node.boardId) ? [] : [t('toast.unknownBoardFallback', { board: node.boardId, fallback: board.shortName })]),
      ...describeRefusedModules(board, node.modules.map((m) => m.compId)),
      ...describeUnknownParts(unknownParts)
    ]
  };
}
