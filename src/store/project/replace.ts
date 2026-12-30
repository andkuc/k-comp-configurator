// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Replaces the whole design: undo and redo, New design, preset, file, share link, draft, another board. What has to be loaded comes
// first, the project is swapped in one go when it is there. So no step sees half a design, and a change in the meantime is not lost.
import { getBoardById, listAllPresets } from '../../boards';
import { readProject } from '../../core/format/project-format';
import { applyPlannedInstance, autoConnectPendingPins, planComponentInstance } from '../../core/hardware';
import { t, tPreset } from '../../i18n/index';
import type { PresetDef, ProjectDocument, ProjectState } from '../../types';
import { appBus, type AppEventMap, type ToastOptions } from '../bus';
import { dropDerived } from '../derived';
import { project } from '../project-state';
import { DEFAULT_NODE_ID } from '../ui-session';
import { applyContent, clearDesign, clearHardware, setBoard, setCarrier, setOnboard } from './apply';
import { loadArt } from './art';
import { changeProject, type ChangeOptions } from './change';
import { fitNode, loadPartLibrary, requireBoard } from './fit';
import { getRecordedSteps, peekStep, turnStep, type HistoryDirection } from './history';
import { notifyProblem, notifyToast } from './notice';
import { readContent, type DesignContent, type ProjectContent, type TextsContent } from './snapshot';

type Reason = AppEventMap['design:replaced']['reason'];

const undoAction = (): ToastOptions => ({ actionLabel: t('toast.undoBtn'), onAction: () => { void performUndo(); } });

const boardArtMissing = (boardId: string): string => t('toast.boardArtMissing', { board: getBoardById(boardId)?.shortName ?? boardId });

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

/** Something a design needs first. `there` is `true` at once when nobody has to wait, and `false` when it cannot be loaded. */
interface Need {
  readonly there: boolean | Promise<boolean>;
  /** Tells the user why the project is still the old one, and what to do. */
  readonly ifMissing: string;
}

const pictures = (boardId: string, compIds: ReadonlyArray<string>): Need => ({ there: loadArt(boardId, compIds), ifMissing: boardArtMissing(boardId) });

/** Swaps as soon as all is there. Of two requests the later one wins. */
async function swapWhenThere(needs: ReadonlyArray<Need>, swap: () => void): Promise<boolean> {
  const request = ++latestRequest;
  const missing: Need[] = [];
  for (const need of needs) {
    const isThere = typeof need.there === 'boolean' ? need.there : await need.there;
    if (!isThere) missing.push(need);
  }
  if (request !== latestRequest) return false;
  if (missing.length) notifyProblem(missing[0].ifMissing);
  else swap();
  return missing.length === 0;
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
    if (!(typeof art === 'boolean' ? art : await art)) return notifyProblem(boardArtMissing(node.boardId));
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
  await swapWhenThere([pictures(preset.boardId, preset.external.map((m) => m.id))], () => {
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

/**
 * Opens a document from outside: file, share link, draft. Throws a `FormatError` when a field is not what it should be and an
 * `UnknownBoardError` when the app does not have its board. Not `loaded` means that something it needs could not be loaded. Each time
 * the project is what it was.
 */
export async function openProject(raw: unknown, opts: { readonly step?: boolean } = {}): Promise<OpenedProject> {
  const doc = readProject(raw);
  const [first, ...others] = doc.nodes;
  let notes: ReadonlyArray<string> = [];
  const needs: Need[] = [
    pictures(requireBoard(first).id, first.modules.map((m) => m.compId)),
    { there: loadPartLibrary(first), ifMissing: t('toast.circuitPartsMissing') }
  ];
  const loaded = await swapWhenThere(needs, () => {
    const fitted = fitNode(first);
    let connected: string[] = [];
    swapDesign('loaded', (p) => {
      applyContent(p, contentOf({ ...doc, nodes: [fitted.node, ...others] }));
      if (fitted.hasOpenedPins) connected = autoConnectPendingPins(p);
    }, { step: opts.step, keeps: NEW_DESIGN_KEEPS });
    notes = connected.length ? [...fitted.notes, t('toast.autoConnected', { list: connected.join(', ') })] : fitted.notes;
  });
  return { loaded, notes };
}

/** Another board starts without modules, circuit and Shield. Technique blocks, name and charter stay. */
export async function switchProjectBoard(boardId: string): Promise<boolean> {
  const board = getBoardById(boardId);
  if (!board) return false;
  if (board.id === project.boardId) {
    latestRequest++; // the board that is still loading is not wanted any more
    return true;
  }
  return swapWhenThere([pictures(board.id, [])], () => {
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
