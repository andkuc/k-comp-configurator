// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Undo/Redo History, Multi-Node ProjectDocument v1 (.kcomp.json), Compressed #cfg= Links & Lab Presets
import type { ActiveComponentInstance, PresetDef, ProjectDocument, ProjectNode } from '../types';
import { MAX_HISTORY, APP_VERSION, COPYRIGHT_AUTHOR, CONFIGURATOR_REPO_URL } from './constants';
import {
  state, getCleanProjectName, getProjectSlug,
  loadComponentSvg, getActiveOnboardDefs
} from './state';
import { getCompDef, addComponent } from './hardware';
import { t, tPreset } from '../i18n/index';
import {
  DEFAULT_BOARD_ID,
  getActiveBoard,
  getBoardById,
  getBoardPresets,
  listAllPresets,
  setActiveCarrierEnabled
} from '../boards';
import { normalizeCodeProfile } from './code-profiles';
import { isPatternId } from './patterns';
import { cloneProposal, createEmptyProposal, hasProposalContent, normalizeProposal } from './proposal';
import {
  PROJECT_SCHEMA_ID,
  ShareLinkError,
  decodeDocumentFromHashPayload,
  encodeShareDocumentWithShieldGuard,
  validateProjectDocument,
  type ShareLinkFailure
} from './document';
import { appBus, type ToastOptions } from '../store/bus';
import { nodeGraphStore } from '../store/nodes';
import { DEFAULT_NODE_ID, uiSessionStore } from '../store/ui-session';

function notifyToast(msg: string, opts: ToastOptions | null = null): void {
  appBus.emit('ui:toast', { msg, opts });
}

export function captureSnapshot(): string {
  return JSON.stringify(serializeProjectDocument());
}

export function pushUndoState(): void {
  state.undoStack.push(captureSnapshot());
  if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
  state.redoStack = [];
  appBus.emit('history:updateButtons');
}

export async function restoreSnapshot(snapJson: string): Promise<void> {
  const doc = validateProjectDocument(JSON.parse(snapJson));
  await applyProjectDocument(doc, false, 'history');
  appBus.emit('history:updateButtons');
}

export const canUndoProject = (): boolean => state.undoStack.length > 0;
export const canRedoProject = (): boolean => state.redoStack.length > 0;

export async function performUndo(): Promise<void> {
  if (!state.undoStack.length) return;
  state.redoStack.push(captureSnapshot());
  const prev = state.undoStack.pop();
  if (prev) await restoreSnapshot(prev);
  notifyToast(t('toast.undo'));
}

export async function performRedo(): Promise<void> {
  if (!state.redoStack.length) return;
  state.undoStack.push(captureSnapshot());
  const next = state.redoStack.pop();
  if (next) await restoreSnapshot(next);
  notifyToast(t('toast.redo'));
}

function buildActiveNodeSnapshot(): ProjectNode {
  const board = getActiveBoard();
  const profile = normalizeCodeProfile(state.codeProfile, board);
  const activeNodeId = uiSessionStore.getActiveNodeId() || DEFAULT_NODE_ID;

  const cleanVariants: Record<string, string> = {};
  for (const ob of board.onboardPeripherals) {
    if (!ob.modeVariants?.length) continue;
    const v = state.onboardVariants?.[ob.id];
    if (v && ob.modeVariants.some((mv) => mv.id === v)) {
      cleanVariants[ob.id] = v;
    }
  }

  return {
    id: activeNodeId,
    boardId: board.id,
    codeProfile: profile,
    carrierId: board.carrier && state.carrierEnabled ? board.carrier.id : null,
    powerDistribution: state.powerRailMode === 'rail' ? 'rail' : 'smart',
    onboard: { ...state.onboard },
    ...(Object.keys(cleanVariants).length ? { onboardVariants: cleanVariants } : {}),
    modules: state.active.map((i) => ({
      compId: i.compId,
      i2cHeader: i.i2cHeader || null,
      ...(i.i2cAddrOverride ? { i2cAddrOverride: i.i2cAddrOverride } : {}),
      pinMap: { ...i.pinMap },
      ...(i.supplyNets && Object.keys(i.supplyNets).length ? { supplyNets: { ...i.supplyNets } } : {}),
      ...(i.attachments && Object.keys(i.attachments).length ? { attachments: { ...i.attachments } } : {}),
      ...(i.wireWaypoints && Object.keys(i.wireWaypoints).length
        ? {
            wireWaypoints: Object.fromEntries(
              Object.entries(i.wireWaypoints)
                .filter(([, pts]) => Array.isArray(pts) && pts.length > 0)
                .map(([k, pts]) => [k, pts.map((pt) => ({ x: Math.round(pt.x * 10) / 10, y: Math.round(pt.y * 10) / 10 }))])
            )
          }
        : {}),
      position: i.customPos
        ? {
            x: Math.round(i.customPos.x),
            y: Math.round(i.customPos.y),
            ...(i.customPos.w ? { w: Math.round(i.customPos.w) } : {}),
            ...(i.customPos.h ? { h: Math.round(i.customPos.h) } : {})
          }
        : null,
      rotation: i.rotation || 0
    })),
    codeBlocks: (state.codeBlocks || []).map((b) => ({
      type: b.type,
      config: { ...(b.config || {}) }
    })),
    ...(state.circuit && state.circuit.boardId === board.id ? { circuit: state.circuit } : {}),
    ...(state.shield && state.shield.boardId === board.id ? { shield: state.shield } : {})
  };
}

export function serializeProjectDocument(): ProjectDocument {
  const prop = hasProposalContent(state.proposal) ? cloneProposal(state.proposal) : undefined;
  const activeNode = buildActiveNodeSnapshot();
  const allNodes = nodeGraphStore.mergeActiveNodeIntoList(activeNode);
  const links = nodeGraphStore.getLinks();

  return {
    schema: PROJECT_SCHEMA_ID,
    appVersion: APP_VERSION,
    name: getCleanProjectName(),
    nodes: allNodes,
    links,
    ...(prop ? { proposal: prop } : {}),
    uiPrefs: {
      wireMode: state.wireMode === 'curved' ? 'curved' : 'smart',
      snapToGrid: Boolean(state.snapToGrid),
      codeHints: state.codeHints !== false
    }
  };
}

/** `reason: 'history'` = undo / redo (passed on with `design:replaced`, so a repeat placement stays open, #71). */
export async function applyProjectDocument(rawDoc: unknown, pushHistory = true, reason?: 'history'): Promise<void> {
  const doc = validateProjectDocument(rawDoc);
  appBus.emit('design:replaced', reason ? { reason } : undefined);
  const primaryNode = doc.nodes[0];
  if (pushHistory) pushUndoState();

  // Preserve entire multi-node graph (secondary nodes & inter-node links) in central store
  nodeGraphStore.syncFromDocument(doc);
  uiSessionStore.setActiveNodeId(primaryNode.id || DEFAULT_NODE_ID);

  const boardKnown = Boolean(getBoardById(primaryNode.boardId));
  const resolvedBoardId = boardKnown ? primaryNode.boardId : DEFAULT_BOARD_ID;
  if (resolvedBoardId !== state.boardId) {
    await appBus.invoke('board:switch', { boardId: resolvedBoardId, opts: { force: true, skipUndo: true, preserveState: true } });
  }

  const board = getActiveBoard();
  if (!boardKnown) {
    notifyToast(t('toast.unknownBoardFallback', { board: primaryNode.boardId, fallback: board.shortName }));
  }

  state.codeProfile = normalizeCodeProfile(primaryNode.codeProfile, board);
  state.carrierEnabled = Boolean(board.carrier && primaryNode.carrierId === board.carrier.id);
  setActiveCarrierEnabled(state.carrierEnabled);
  state.powerRailMode = primaryNode.powerDistribution === 'rail' ? 'rail' : 'smart';

  const validActive: ActiveComponentInstance[] = [];
  const unknownModules: string[] = [];
  for (const m of primaryNode.modules) {
    const def = getCompDef(m.compId);
    if (!def) {
      unknownModules.push(m.compId);
      continue;
    }
    await loadComponentSvg(def.svgFile);
    validActive.push({
      instanceId: 'inst_' + state.nextInst++,
      compId: m.compId,
      i2cHeader: m.i2cHeader || null,
      i2cAddrOverride: m.i2cAddrOverride || null,
      pinMap: { ...m.pinMap },
      ...(m.supplyNets ? { supplyNets: { ...m.supplyNets } } : {}),
      attachments: m.attachments ? { ...m.attachments } : {},
      ...(m.wireWaypoints && Object.keys(m.wireWaypoints).length
        ? {
            wireWaypoints: Object.fromEntries(
              Object.entries(m.wireWaypoints).map(([k, pts]) => [k, pts.map((pt) => ({ x: pt.x, y: pt.y }))])
            )
          }
        : {}),
      customPos: m.position ? { ...m.position } : null,
      rotation: Number(m.rotation) || 0
    });
  }

  if (unknownModules.length > 0) {
    notifyToast(t('toast.unknownModulesSkipped', { count: unknownModules.length, list: unknownModules.join(', ') }));
  }

  state.onboard = {};
  state.onboardVariants = {};
  for (const ob of getActiveOnboardDefs()) {
    state.onboard[ob.id] = Boolean(primaryNode.onboard[ob.id]);
    if (ob.modeVariants?.length) {
      const requested = primaryNode.onboardVariants?.[ob.id];
      if (requested && ob.modeVariants.some((v) => v.id === requested)) {
        state.onboardVariants[ob.id] = requested;
      }
    }
  }

  state.projectName = doc.name || '';
  state.proposal = normalizeProposal(doc.proposal);
  appBus.emit('ui:syncProjectName');
  state.wireMode = doc.uiPrefs.wireMode;
  state.snapToGrid = doc.uiPrefs.snapToGrid;
  state.codeHints = doc.uiPrefs.codeHints;
  state.active = validActive;
  state.codeBlocks = primaryNode.codeBlocks
    .filter((b) => isPatternId(b.type))
    .map((b) => ({
      blockId: 'blk_' + state.nextBlockInst++,
      type: b.type,
      config: { ...b.config }
    }));
  state.circuit = primaryNode.circuit && primaryNode.circuit.boardId === board.id ? primaryNode.circuit : null;
  state.shield = primaryNode.shield && primaryNode.shield.boardId === board.id ? primaryNode.shield : null;
  state.editingBlockId = null;
  state.focusedId = null;
  appBus.emit('ui:syncWorkbenchToggles');
  appBus.emit('viewport:resetFit');
  appBus.emit('workspace:recompute');
}

export function buildProjectExportDocument(): ProjectDocument {
  return {
    ...serializeProjectDocument(),
    meta: {
      generator: 'K-Comp Configurator',
      author: COPYRIGHT_AUTHOR,
      source: CONFIGURATOR_REPO_URL
    }
  };
}

export function getProjectExportFilename(): string {
  return `${getProjectSlug(`${getActiveBoard().id}-project`)}.kcomp.json`;
}

export interface ProjectShareLink {
  readonly url: string;
  readonly strippedShieldRouting: boolean;
}

/** Builds the `#cfg=` link of the current project and puts it into the address bar. `src/ui/` hands it to the user. */
export async function buildShareLink(): Promise<ProjectShareLink> {
  const { encoded, strippedShieldRouting } = await encodeShareDocumentWithShieldGuard(serializeProjectDocument());
  const base = window.location.href.split('#')[0];
  try { window.history.replaceState(null, '', `#cfg=${encoded}`); } catch (_) {}
  return { url: `${base}#cfg=${encoded}`, strippedShieldRouting };
}

/** `none`: the address has no share link. A failure leaves the project alone; `src/ui/` tells the user why (#93). */
export type ShareLinkOutcome = 'none' | 'loaded' | ShareLinkFailure;

export async function tryLoadFromUrlHash(): Promise<ShareLinkOutcome> {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#cfg=')) return 'none';
  try {
    const doc = await decodeDocumentFromHashPayload(hash.slice(5));
    await applyProjectDocument(doc, false);
    notifyToast(t('toast.loadedShare'));
    return 'loaded';
  } catch (err) {
    console.warn('Invalid #cfg hash ignored:', err);
    return err instanceof ShareLinkError ? err.reason : 'damaged';
  }
}

const AUTOSAVE_KEY = 'kcomp_autosave_v1';
let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;

/** Removes the draft and cancels a pending debounced write, so the draft cannot reappear right after (#68). */
export function clearAutoSaveDraft(): void {
  if (autoSaveTimer !== null) {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
  try { localStorage.removeItem(AUTOSAVE_KEY); } catch (_) {}
}

/** Nothing worth a draft: the start page of the app. Opening the circuit tools alone already creates an empty circuit. */
function isEmptyDesign(doc: ProjectDocument): boolean {
  const node = doc.nodes[0];
  const hasCircuit = Boolean(node.circuit && (node.circuit.parts.length || node.circuit.customParts?.length));
  const hasAnyOnboard = Object.values(node.onboard).some((v) => v === true);
  return doc.nodes.length <= 1 && !node.modules.length && !node.codeBlocks.length && !hasCircuit && !node.shield && !doc.name && !hasAnyOnboard && !doc.proposal;
}

export function scheduleAutoSave(immediate = false): void {
  if (!state.bootComplete || !state.autoSaveEnabled) return;
  if (autoSaveTimer !== null) clearTimeout(autoSaveTimer);
  const write = (): void => {
    // A card follows the pointer in the live state: wait for the drop, or a cancelled drag would stay in the draft (#127)
    if (state.dragComp || state.rotateComp) {
      autoSaveTimer = setTimeout(write, 380);
      return;
    }
    try {
      const doc = serializeProjectDocument();
      if (isEmptyDesign(doc)) localStorage.removeItem(AUTOSAVE_KEY);
      else localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(doc));
    } catch (_) {}
  };
  if (immediate) write();
  else autoSaveTimer = setTimeout(write, 380);
}

export async function tryLoadFromAutoSave(): Promise<boolean> {
  if (!state.autoSaveEnabled) return false;
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return false;
    const doc = validateProjectDocument(JSON.parse(raw));
    if (isEmptyDesign(doc)) return false;
    await applyProjectDocument(doc, false);
    return true;
  } catch (_) {
    return false;
  }
}

/** Empties all that belongs to a design. New design and presets share it, so that neither forgets a part (#132). */
function clearDesign(): void {
  nodeGraphStore.reset();
  uiSessionStore.setActiveNodeId(DEFAULT_NODE_ID);
  state.active = [];
  state.codeBlocks = [];
  state.circuit = null;
  state.shield = null;
  state.editingBlockId = null;
  state.focusedId = null;
  state.projectName = '';
  state.proposal = createEmptyProposal();
  state.powerRailMode = 'smart';
  state.onboard = {};
  state.onboardVariants = {};
  for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
}

export interface ResetDesignOptions {
  skipUndo?: boolean;
  silent?: boolean;
}

export function resetToNewDesign(opts: ResetDesignOptions = {}): void {
  const anyOnboardOn = Object.values(state.onboard || {}).some((v) => v === true);
  const hasAnything = Boolean(
    state.active.length ||
    state.codeBlocks.length ||
    Boolean(state.circuit) ||
    Boolean(state.shield) ||
    state.projectName.trim() ||
    anyOnboardOn ||
    hasProposalContent(state.proposal)
  );
  if (!opts.skipUndo && hasAnything) pushUndoState();
  appBus.emit('design:replaced');

  clearDesign();
  appBus.emit('ui:syncProjectName');
  clearAutoSaveDraft();
  try {
    if (window.location.hash.startsWith('#cfg=')) {
      window.history.replaceState(null, '', window.location.href.split('#')[0]);
    }
  } catch (_) {}
  appBus.emit('viewport:resetFit');
  appBus.emit('workspace:recompute');
  if (!opts.silent) {
    notifyToast(t('toast.newDesign'), hasAnything ? { actionLabel: t('toast.undoBtn'), onAction: () => { void performUndo(); } } : null);
  }
}

export function getPresetsForBoard(boardId: string = getActiveBoard().id): PresetDef[] {
  return getBoardPresets(boardId);
}

export async function loadPreset(presetId: string): Promise<void> {
  const p = listAllPresets().find((x) => x.id === presetId);
  if (!p) return;
  appBus.emit('design:replaced');
  pushUndoState();

  const targetBoardId = p.boardId || DEFAULT_BOARD_ID;
  if (targetBoardId !== state.boardId) {
    await appBus.invoke('board:switch', { boardId: targetBoardId, opts: { force: true, skipUndo: true, silent: true } });
  }

  // A preset starts a new design: Shield, circuit, technique blocks and charter belong to the old one, undo brings them back
  clearDesign();
  for (const ob of getActiveOnboardDefs()) {
    state.onboard[ob.id] = Boolean(p.onboard && p.onboard[ob.id]);
    if (ob.modeVariants?.length && p.onboardVariants?.[ob.id]) {
      state.onboardVariants[ob.id] = p.onboardVariants[ob.id];
    }
  }
  state.projectName = tPreset(p, 'name').split('(')[0].trim();
  appBus.emit('ui:syncProjectName');
  for (const ext of p.external) await addComponent(ext.id, { ...ext, skipUndo: true });
  state.focusedId = null;
  appBus.emit('preset:loaded', { presetId: p.id });
  appBus.emit('viewport:resetFit');
  appBus.emit('workspace:recompute');
  notifyToast(t('toast.presetLoaded', { name: state.projectName }), {
    actionLabel: t('toast.undoBtn'),
    onAction: () => { void performUndo(); }
  });
}
