// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Replaces the whole design: undo and redo, New design, preset, file, share link, draft, another board. The pictures come first,
// the project is swapped in one go when they are there. So no step sees half a design, and a change in the meantime is not lost.
import { boardOf, getBoardById, listAllPresets } from '../../boards';
import { isKnownPart } from '../../core/circuit-parts';
import { readProject } from '../../core/format/project-format';
import { applyPlannedInstance, planComponentInstance } from '../../core/hardware';
import { t, tPreset } from '../../i18n/index';
import type { PresetDef, ProjectDocument, ProjectNode, ProjectState } from '../../types';
import { appBus, type AppEventMap, type ToastOptions } from '../bus';
import { dropDerived } from '../derived';
import { project } from '../project-state';
import { DEFAULT_NODE_ID } from '../ui-session';
import { applyContent, circuitFor, clearDesign, clearHardware, setBoard, setCarrier, setOnboard } from './apply';
import { loadArt } from './art';
import { changeProject, type ChangeOptions } from './change';
import { getRecordedSteps, peekStep, turnStep, type HistoryDirection } from './history';
import { describeRefusedModules, describeUnknownParts, notifyToast } from './notice';
import { readContent, type DesignContent, type ProjectContent, type TextsContent } from './snapshot';

type Reason = AppEventMap['design:replaced']['reason'];

const undoAction = (): ToastOptions => ({ actionLabel: t('toast.undoBtn'), onAction: () => { void performUndo(); } });

function sayBoardArtMissing(boardId: string): void {
  notifyToast(t('toast.boardArtMissing', { board: getBoardById(boardId)?.shortName ?? boardId }));
}

function swapDesign(reason: Reason, edit: (p: ProjectState) => void, opts: Pick<ChangeOptions<void>, 'step' | 'keeps' | 'beforeDraw'> = {}): boolean {
  appBus.emit('design:replaced', { reason });
  return changeProject(edit, {
    ...opts,
    redraw: 'always',
    beforeDraw: () => {
      opts.beforeDraw?.();
      appBus.emit('viewport:resetFit');
    }
  }).changed;
}

let latestRequest = 0;

/** Swaps as soon as the pictures are there. Of two requests the later one wins. */
async function swapWithArt(boardId: string, compIds: ReadonlyArray<string>, swap: () => void): Promise<boolean> {
  const request = ++latestRequest;
  const art = loadArt(boardId, compIds);
  const isThere = typeof art === 'boolean' ? art : await art;
  if (request !== latestRequest) return false;
  if (isThere) swap();
  else sayBoardArtMissing(boardId);
  return isThere;
}

// --- Undo and redo ---------------------------------------------------------------------------------------------------------

let travelling: Promise<void> | null = null;

async function travel(direction: HistoryDirection, pressedAt: number): Promise<void> {
  const step = peekStep(direction);
  // Whoever changes something after pressing undo does not want that change undone.
  if (!step || getRecordedSteps() !== pressedAt) return;
  if (step.parts.design !== undefined) {
    const { nodes, activeNodeId } = JSON.parse(step.parts.design) as DesignContent;
    const node = nodes.find((n) => n.id === activeNodeId) ?? nodes[0];
    const art = loadArt(node.boardId, node.modules.map((m) => m.compId));
    if (!(typeof art === 'boolean' ? art : await art)) return sayBoardArtMissing(node.boardId);
    if (getRecordedSteps() !== pressedAt) return;
  }
  const now = readContent();
  const putBack = (p: ProjectState): void => {
    turnStep(direction, now);
    applyContent(p, step.parts);
  };
  if (step.parts.design !== undefined) swapDesign('history', putBack, { step: false });
  else changeProject(putBack, { step: false });
  appBus.emit('history:updateButtons');
  notifyToast(t(direction === 'undo' ? 'toast.undo' : 'toast.redo'));
}

/** One after the other, also when the pictures of the first one are still on their way. */
function travelInTurn(direction: HistoryDirection): Promise<void> {
  const pressedAt = getRecordedSteps();
  const turn = travelling ? travelling.then(() => travel(direction, pressedAt)) : travel(direction, pressedAt);
  const done = turn.finally(() => { if (travelling === done) travelling = null; });
  travelling = done;
  return done;
}

export const performUndo = (): Promise<void> => travelInTurn('undo');
export const performRedo = (): Promise<void> => travelInTurn('redo');

// --- Another design --------------------------------------------------------------------------------------------------------

/** A step for a new design brings back name and charter of the old one too, whether the new one has others or not. */
const NEW_DESIGN_KEEPS = ['design', 'texts'] as const;

export function resetToNewDesign(): void {
  latestRequest++;
  const changed = swapDesign('new', clearDesign, { keeps: NEW_DESIGN_KEEPS });
  notifyToast(t('toast.newDesign'), changed ? undoAction() : null);
}

const presetName = (preset: PresetDef): string => tPreset(preset).split('(')[0].trim();

function applyPreset(p: ProjectState, preset: PresetDef): void {
  if (preset.boardId !== p.boardId) setBoard(p, preset.boardId);
  // A preset starts a new design: Shield, circuit, technique blocks and charter belong to the old one, undo brings them back
  clearDesign(p);
  setOnboard(p, preset.onboard, preset.onboardVariants);
  p.projectName = presetName(preset);
  for (const { id, ...opts } of preset.external) {
    const plan = planComponentInstance(p, id, opts);
    if (!plan.blockedReason) applyPlannedInstance(p, plan);
  }
}

export async function loadPreset(presetId: string): Promise<void> {
  const preset = listAllPresets().find((x) => x.id === presetId);
  if (!preset) return;
  await swapWithArt(preset.boardId, preset.external.map((m) => m.id), () => {
    swapDesign('loaded', (p) => applyPreset(p, preset), {
      keeps: NEW_DESIGN_KEEPS,
      beforeDraw: () => appBus.emit('preset:loaded', { presetId: preset.id })
    });
    notifyToast(t('toast.presetLoaded', { name: presetName(preset) }), undoAction());
  });
}

const contentOf = (doc: ProjectDocument): ProjectContent => {
  const design: DesignContent = { activeNodeId: doc.nodes[0].id || DEFAULT_NODE_ID, nodes: doc.nodes, links: doc.links };
  const texts: TextsContent = { name: doc.name, proposal: doc.proposal };
  return { design: JSON.stringify(design), texts: JSON.stringify(texts), view: JSON.stringify(doc.uiPrefs) };
};

export interface OpenedProject {
  readonly loaded: boolean;
  /** What of the document is not there, in words for the user. Who opens it shows them with its own message: there is one place for messages (#207). */
  readonly notes: ReadonlyArray<string>;
}

/** What of a document does not open: a board, modules or parts of the circuit nobody knows, and modules the board does not take. */
function listWhatIsLeftOut(node: ProjectNode): string[] {
  const board = boardOf(node);
  const unknownBoard = getBoardById(node.boardId) ? [] : [t('toast.unknownBoardFallback', { board: node.boardId, fallback: board.shortName })];
  const circuit = circuitFor(board, node);
  const unknownParts = circuit?.parts.filter((part) => !isKnownPart(circuit, part)) ?? [];
  return [...unknownBoard, ...describeRefusedModules(board, node.modules.map((m) => m.compId)), ...describeUnknownParts(unknownParts)];
}

/**
 * Opens a document from outside: file, share link, draft. Throws a `FormatError` when a field is not what it should be, and
 * not `loaded` means that the pictures are missing. Both times the project is what it was.
 */
export async function openProject(raw: unknown, opts: { readonly step?: boolean } = {}): Promise<OpenedProject> {
  const doc = readProject(raw);
  const node = doc.nodes[0];
  const loaded = await swapWithArt(boardOf(node).id, node.modules.map((m) => m.compId), () => {
    swapDesign('loaded', (p) => applyContent(p, contentOf(doc)), { step: opts.step, keeps: NEW_DESIGN_KEEPS });
  });
  return { loaded, notes: loaded ? listWhatIsLeftOut(node) : [] };
}

/** Another board starts without modules, circuit and Shield. Technique blocks, name and charter stay. */
export async function switchProjectBoard(boardId: string): Promise<boolean> {
  const board = getBoardById(boardId);
  if (!board) return false;
  if (board.id === project.boardId) {
    latestRequest++; // the board that is still loading is not wanted any more
    return true;
  }
  return swapWithArt(board.id, [], () => {
    swapDesign('loaded', (p) => {
      setBoard(p, board.id);
      clearHardware(p);
    });
    notifyToast(t('toast.boardSwitched', { board: board.name }));
  });
}

/** The empty project the app starts with: before the first drawing, so there is no step and nobody to tell. */
export function startProject(boardId: string, carrierEnabled: boolean): void {
  setBoard(project, boardId);
  setCarrier(project, carrierEnabled);
  clearHardware(project);
  dropDerived();
}

/** For tests: whatever still loads is not wanted any more. */
export function resetReplacing(): void {
  latestRequest++;
  travelling = null;
}
