// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shield Workspace Chrome Event Binding: Phase Stepper Header, Tool Rail, Status Bar & Canvas HUD
import type { WorkspaceHistory } from '../../types';
import type { ShieldCommandBarController } from './command-bar';
import type {
  Shield3DBoards,
  ShieldPhase,
  ShieldPopoverId,
  ShieldSessionStore,
  ShieldToolMode,
  ShieldViewMode
} from './session-store';
import type { ShieldSkillCapabilities } from './skill-capabilities';
import type { Camera3DPreset, Shield3DViewerHandle } from './viewer3d/index';

/** Everything the chrome binders need from the workspace module (no direct access to its closure state). */
export interface ShieldChromeHost {
  readonly store: ShieldSessionStore;
  readonly cliBar: Pick<ShieldCommandBarController, 'isOpen' | 'toggle' | 'focus'>;
  readonly getCaps: () => ShieldSkillCapabilities;
  readonly getHost: () => HTMLElement | null;
  /** CSS size of the 2D canvas (with the 800 × 520 fallback), or `null` while it is not mounted. */
  readonly getCanvasSize: () => { readonly width: number; readonly height: number } | null;
  readonly getViewer3d: () => Shield3DViewerHandle | null;
  readonly refreshChrome: () => void;
  readonly refreshPanels: () => void;
  readonly drawCanvas: () => void;
  readonly toggleViewFromBelow: () => void;
  readonly returnToHardware: () => void;
  /** Below the desktop width the parts list is a sheet (#96); returns whether it was opened. */
  readonly openPartsSheet: () => boolean;
}

/** The Shield steps for Ctrl+Z, Ctrl+Y and the topbar while this workspace is open (#130). */
export function createShieldHistory({ store, refreshPanels }: Pick<ShieldChromeHost, 'store' | 'refreshPanels'>): WorkspaceHistory {
  return {
    canUndo: () => !!store.doc && store.commands.canUndo(),
    canRedo: () => !!store.doc && store.commands.canRedo(),
    undo: () => { if (store.undo()) refreshPanels(); },
    redo: () => { if (store.redo()) refreshPanels(); }
  };
}

export function bindShieldHeaderEvents(slot: HTMLElement, h: ShieldChromeHost): void {
  const { store } = h;
  slot.querySelectorAll<HTMLElement>('[data-shield-phase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ph = btn.dataset.shieldPhase as ShieldPhase | undefined;
      if (!ph) return;
      store.setPhase(ph);
      h.refreshPanels();
    });
  });
  slot.querySelectorAll<HTMLElement>('[data-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const a = btn.dataset.act;
      if (a === 'undo') store.undo();
      else if (a === 'redo') store.redo();
      h.refreshPanels();
    });
  });
  slot.querySelectorAll<HTMLElement>('[data-ws-return]').forEach((btn) => {
    btn.addEventListener('click', () => {
      h.returnToHardware();
    });
  });
}

export function bindShieldRailEvents(slot: HTMLElement, h: ShieldChromeHost): void {
  const { store } = h;
  slot.querySelector<HTMLElement>('[data-toggle-bom]')?.addEventListener('click', () => {
    if (h.openPartsSheet()) return;
    store.bomPanelOpen = !store.bomPanelOpen;
    h.refreshChrome();
    h.drawCanvas();
  });
  slot.querySelectorAll<HTMLElement>('[data-tool-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.toolMode as ShieldToolMode | undefined;
      if (!mode) return;
      store.setToolMode(mode);
      store.viewMode = '2d';
      h.refreshChrome();
      h.drawCanvas();
    });
  });
}

export function bindShieldStatusBarEvents(slot: HTMLElement, h: ShieldChromeHost): void {
  const { store } = h;
  slot.querySelectorAll<HTMLElement>('[data-toggle-popover]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const which = btn.dataset.togglePopover as Exclude<ShieldPopoverId, 'none'> | undefined;
      if (!which) return;
      store.togglePopover(which);
      h.refreshChrome();
    });
  });
  slot.querySelector<HTMLElement>('[data-toggle-cli]')?.addEventListener('click', () => {
    const nowOpen = h.cliBar.toggle(h.getCaps());
    h.refreshChrome();
    if (nowOpen) h.cliBar.focus(h.getHost()?.querySelector<HTMLElement>('[data-shield-cli-slot]') || null, h.getCaps());
    h.drawCanvas();
  });
}

export function bindShieldHudEvents(slot: HTMLElement, h: ShieldChromeHost): void {
  const { store } = h;
  slot.querySelectorAll<HTMLElement>('[data-view-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.viewMode as ShieldViewMode | undefined;
      store.viewMode = next === '3d' || next === 'stackup' ? next : '2d';
      h.refreshChrome();
      h.drawCanvas();
    });
  });
  slot.querySelectorAll<HTMLElement>('[data-canvas-style]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.canvasStyle = btn.dataset.canvasStyle === 'preview' ? 'preview' : 'cad';
      h.refreshChrome();
      h.drawCanvas();
    });
  });
  slot.querySelector<HTMLElement>('[data-stackup-axis]')?.addEventListener('click', () => {
    store.stackupAxis = store.stackupAxis === 'front' ? 'side' : 'front';
    h.refreshChrome();
    h.drawCanvas();
  });
  slot.querySelectorAll<HTMLElement>('[data-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const size = h.getCanvasSize();
      if (!size) return;
      const a = btn.dataset.act;
      if (a === 'zoom-in') store.zoomBy(1.22, size.width, size.height);
      else if (a === 'zoom-out') store.zoomBy(1 / 1.22, size.width, size.height);
      else if (a === 'fit') store.fitToCanvas(size.width, size.height);
      else if (a === 'view-below') return h.toggleViewFromBelow();
      h.drawCanvas();
    });
  });
  slot.querySelectorAll<HTMLElement>('[data-cam3d]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.cam3d as Camera3DPreset | undefined;
      if (preset) h.getViewer3d()?.setCameraPreset(preset);
    });
  });
  slot.querySelector<HTMLInputElement>('[data-shield-explode]')?.addEventListener('input', (ev) => {
    const val = Number((ev.currentTarget as HTMLInputElement).value) || 0;
    store.explodeFactor = Math.max(0, Math.min(1, val / 100));
    h.getViewer3d()?.setExplode(store.explodeFactor);
  });
  slot.querySelectorAll<HTMLElement>('[data-boards3d]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.boards3d = btn.dataset.boards3d as Shield3DBoards;
      h.getViewer3d()?.setBoards(store.boards3d);
      h.refreshChrome(); // not `drawCanvas()`: that would build the scene again
    });
  });
  slot.querySelectorAll<HTMLElement>('[data-ws-return]').forEach((btn) => {
    btn.addEventListener('click', () => {
      h.returnToHardware();
    });
  });
}
