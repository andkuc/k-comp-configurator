// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Keyboard Shortcut Dispatcher for Shield PCB Editor (Grid, Layers, Routing, v1b & v2 Tools, Undo/Redo)
import {
  commitActiveDrawDraft,
  handleDrawToolShortcut,
  type ShieldDrawTransientState
} from './interaction-draw';
import { handleV1bToolShortcut } from './interaction-tools';
import type { ShieldSessionStore, ShieldToolId } from './session-store';

export interface ShieldKeyHandlerContext {
  readonly store: ShieldSessionStore;
  readonly drawSt: ShieldDrawTransientState;
  readonly getGhostRotationDeg: () => number;
  readonly setGhostRotationDeg: (deg: number) => void;
  readonly clearGhostWorld: () => void;
  readonly drawCanvas: () => void;
  readonly refreshPanels: () => void;
  readonly refreshHeader: () => void;
  readonly allowAltGrid: () => boolean;
  readonly canUseTool: (id: ShieldToolId) => boolean;
  readonly focusMetaInput: () => void;
  readonly focusCommandLine?: () => boolean;
  readonly captureCommandLineKey?: (char: string) => boolean;
  readonly toggleViewFromBelow?: () => void;
}

export function dispatchShieldKeyDown(ev: KeyboardEvent, ctx: ShieldKeyHandlerContext): void {
  const { store, drawSt } = ctx;
  if (!store.doc) return;
  if (ev.key === 'Alt' && ctx.allowAltGrid() && !store.altGridActive) {
    store.altGridActive = true;
    ctx.refreshHeader();
    return;
  }
  const target = ev.target as HTMLElement | null;
  const tag = target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
    if (ev.key === 'Escape' && store.openPopover !== 'none') {
      store.openPopover = 'none';
      ctx.refreshHeader();
    }
    return;
  }

  const k = ev.key.toLowerCase();
  if (ev.key === 'Escape') {
    if (store.openPopover !== 'none') {
      store.openPopover = 'none';
      ctx.refreshHeader();
      return;
    }
    store.placingFootprintId = null;
    ctx.clearGhostWorld();
    if (drawSt.draft) {
      drawSt.draft = null;
      ctx.drawCanvas();
      return;
    }
    if (store.routeDraft || store.astarPreview) {
      store.cancelDrafts();
    } else if (store.toolMode !== 'select') {
      store.setToolMode('select');
    }
    ctx.refreshPanels();
    ctx.refreshHeader();
  } else if (ev.key === 'Enter' && commitActiveDrawDraft(store, drawSt, ctx)) {
    ev.preventDefault();
  } else if (ev.key === 'Enter' && store.astarPreview) {
    ev.preventDefault();
    store.acceptAStarPreview();
    ctx.refreshPanels();
    ctx.refreshHeader();
  } else if (
    ((k === 'k' && (ev.ctrlKey || ev.metaKey) && !ev.altKey) ||
      (ev.key === ':' && !ev.ctrlKey && !ev.metaKey && !ev.altKey)) &&
    ctx.focusCommandLine?.()
  ) {
    ev.preventDefault();
  } else if ((ev.key === ' ' || ev.key === '/') && store.routeDraft) {
    ev.preventDefault();
    store.toggleKneeMode();
    ctx.drawCanvas();
  } else if (
    !ev.ctrlKey &&
    !ev.metaKey &&
    !ev.altKey &&
    ev.key.length === 1 &&
    ev.key !== ' ' &&
    ctx.captureCommandLineKey?.(ev.key)
  ) {
    ev.preventDefault();
  } else if (k === 'g' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    ev.preventDefault();
    store.togglePopover('grid');
    ctx.refreshHeader();
  } else if (k === 'l' && ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    ev.preventDefault();
    store.togglePopover('layers');
    ctx.refreshHeader();
  } else if (k === 'b' && ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey && store.viewMode === '2d' && ctx.toggleViewFromBelow) {
    ev.preventDefault();
    ctx.toggleViewFromBelow();
  } else if ((k === 's' || k === 'm') && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    store.setToolMode('select');
    ctx.refreshPanels();
    ctx.refreshHeader();
  } else if (handleV1bToolShortcut(ev, store, ctx) || handleDrawToolShortcut(ev, store, drawSt, ctx)) {
    return;
  } else if (k === 'w' && !ev.ctrlKey && !ev.metaKey) {
    const nextMode = store.toolMode === 'route' ? 'select' : 'route';
    if (nextMode === 'route') store.setPhase('route');
    store.setToolMode(nextMode);
    ctx.refreshPanels();
    ctx.refreshHeader();
  } else if (k === 'v' && !ev.ctrlKey && !ev.metaKey) {
    if (store.routeDraft || store.toolMode === 'via') {
      store.dropViaAndFlipLayer();
    } else {
      store.setToolMode('via');
      store.viewMode = '2d';
    }
    ctx.refreshPanels();
    ctx.refreshHeader();
  } else if (k === 'r' && !ev.ctrlKey && !ev.metaKey) {
    if (store.placingFootprintId) {
      ctx.setGhostRotationDeg((ctx.getGhostRotationDeg() + store.screenRotationDeg(90) + 360) % 360);
      ctx.drawCanvas();
    } else if (store.getSelectedPart()) {
      store.rotateSelected(store.screenRotationDeg(store.rotateStepDeg));
      ctx.refreshPanels();
    } else {
      store.setToolMode(store.toolMode === 'rotate' ? 'select' : 'rotate');
      store.viewMode = '2d';
      ctx.refreshHeader();
    }
  } else if (k === 'f' && !ev.ctrlKey && !ev.metaKey) {
    store.flipSelectedSide();
    ctx.refreshPanels();
  } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
    store.deleteSelected();
    ctx.refreshPanels();
  } else if ((ev.ctrlKey || ev.metaKey) && k === 'z') {
    ev.preventDefault();
    if (ev.shiftKey) store.redo();
    else store.undo();
    ctx.refreshPanels();
    ctx.refreshHeader();
  } else if ((ev.ctrlKey || ev.metaKey) && k === 'y') {
    ev.preventDefault();
    store.redo();
    ctx.refreshPanels();
    ctx.refreshHeader();
  }
}
