// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Puts the content of a document, or an empty design, into the live project. No undo step, no events, no pictures: that is up
// to the callers in this folder, they do it inside of `changeProject()`.
import { DEFAULT_BOARD_ID, getActiveBoard, getActiveOnboardDefs, getBoardById, setActiveBoard, setActiveCarrierEnabled } from '../../boards';
import { normalizeCodeProfile } from '../../core/code-profiles';
import { getCompDef } from '../../core/hardware';
import { isPatternId } from '../../core/patterns';
import { createEmptyProposal, normalizeProposal } from '../../core/proposal';
import { state } from '../../core/state';
import type { BoardProfile, EditableInstance, PlacedModuleRecord, PresetDef, ProjectNode, ProjectState } from '../../types';
import { nodeGraphStore } from '../nodes';
import { DEFAULT_NODE_ID, uiSessionStore } from '../ui-session';
import type { DesignContent, ProjectContent, TextsContent, ViewContent } from './snapshot';

/** The board of a node. A file may name one that does not exist here, then it opens on the default board. */
export const boardOf = (node: Pick<ProjectNode, 'boardId'>): BoardProfile => getBoardById(node.boardId) ?? getBoardById(DEFAULT_BOARD_ID)!;

export function setCarrier(p: ProjectState, on: boolean): void {
  p.carrierEnabled = Boolean(getActiveBoard().carrier) && on;
  setActiveCarrierEnabled(p.carrierEnabled);
}

/** Changes to a board with its default code profile and carrier. Modules and the rest stay, see `clearHardware()`. */
export function setBoard(p: ProjectState, boardId: string): void {
  const board = setActiveBoard(boardId);
  p.boardId = board.id;
  p.codeProfile = normalizeCodeProfile(undefined, board);
  setCarrier(p, Boolean(board.carrier?.defaultEnabled));
}

/** Switches the parts of the board; what `on` does not name is off, a mode that does not exist is the default one. */
export function setOnboard(p: ProjectState, on: Readonly<Record<string, boolean>> = {}, variants: PresetDef['onboardVariants'] = {}): void {
  const defs = getActiveOnboardDefs();
  p.onboard = Object.fromEntries(defs.map((ob) => [ob.id, Boolean(on[ob.id])]));
  p.onboardVariants = Object.fromEntries(defs.flatMap((ob) => {
    const chosen = variants?.[ob.id];
    return chosen && ob.modeVariants?.some((v) => v.id === chosen) ? [[ob.id, chosen]] : [];
  }));
}

/** Empties all that depends on the board: modules, circuit, Shield, parts of the board. */
export function clearHardware(p: ProjectState): void {
  p.active = [];
  p.circuit = null;
  p.shield = null;
  setOnboard(p);
  state.focusedId = null;
}

/** Empties all that belongs to a design. New design and presets share it, so that neither forgets a part (#132). */
export function clearDesign(p: ProjectState): void {
  nodeGraphStore.reset();
  uiSessionStore.setActiveNodeId(DEFAULT_NODE_ID);
  clearHardware(p);
  p.codeBlocks = [];
  p.projectName = '';
  p.proposal = createEmptyProposal();
  p.powerRailMode = 'smart';
  state.editingBlockId = null;
}

const toInstance = (p: ProjectState, m: PlacedModuleRecord): EditableInstance => ({
  instanceId: `inst_${p.nextInst++}`,
  compId: m.compId,
  i2cHeader: m.i2cHeader || null,
  i2cAddrOverride: m.i2cAddrOverride || null,
  pinMap: { ...m.pinMap },
  ...(m.supplyNets ? { supplyNets: { ...m.supplyNets } } : {}),
  attachments: { ...m.attachments },
  ...(m.wireWaypoints && Object.keys(m.wireWaypoints).length
    ? { wireWaypoints: Object.fromEntries(Object.entries(m.wireWaypoints).map(([pin, points]) => [pin, points.map((pt) => ({ ...pt }))])) }
    : {}),
  customPos: m.position ? { ...m.position } : null,
  rotation: Number(m.rotation) || 0
});

/** A block of the same kind at the same place is the same block, so an undo does not close its editor. */
function setCodeBlocks(p: ProjectState, records: ProjectNode['codeBlocks']): void {
  const before = p.codeBlocks;
  p.codeBlocks = records.filter((b) => isPatternId(b.type)).map((b, i) => ({
    blockId: before[i]?.type === b.type ? before[i].blockId : `blk_${p.nextBlockInst++}`,
    type: b.type,
    config: { ...b.config }
  }));
  if (!p.codeBlocks.some((b) => b.blockId === state.editingBlockId)) state.editingBlockId = null;
}

function applyDesign(p: ProjectState, { nodes, links, activeNodeId }: DesignContent): void {
  const node = nodes.find((n) => n.id === activeNodeId) ?? nodes[0];
  nodeGraphStore.syncFromDocument({ nodes, links });
  uiSessionStore.setActiveNodeId(node.id || DEFAULT_NODE_ID);

  const board = boardOf(node);
  if (board.id !== getActiveBoard().id) setBoard(p, board.id);
  p.boardId = board.id;
  p.codeProfile = normalizeCodeProfile(node.codeProfile, board);
  setCarrier(p, node.carrierId === board.carrier?.id);
  p.powerRailMode = node.powerDistribution === 'rail' ? 'rail' : 'smart';
  p.active = node.modules.filter((m) => getCompDef(m.compId)).map((m) => toInstance(p, m));
  setOnboard(p, node.onboard, node.onboardVariants);
  setCodeBlocks(p, node.codeBlocks);
  p.circuit = node.circuit?.boardId === board.id ? node.circuit : null;
  p.shield = node.shield?.boardId === board.id ? node.shield : null;
  state.focusedId = null;
}

/** Puts the given parts back; the others stay as they are. */
export function applyContent(p: ProjectState, { design, texts, view }: Partial<ProjectContent>): void {
  if (design !== undefined) applyDesign(p, JSON.parse(design) as DesignContent);
  if (texts !== undefined) {
    const { name, proposal } = JSON.parse(texts) as TextsContent;
    p.projectName = name;
    p.proposal = normalizeProposal(proposal);
  }
  if (view !== undefined) {
    const { wireMode, snapToGrid, codeHints } = JSON.parse(view) as ViewContent;
    Object.assign(p, { wireMode, snapToGrid, codeHints });
  }
}
