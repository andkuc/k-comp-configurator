// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Global Keyboard Shortcuts (Escape Dismiss, Undo/Redo, Save, Delete & Quick-Rotate)
import { uiSessionStore } from '../store/ui-session';
import { $ } from './dom-utils';
import { redoStep, undoStep } from './history';
import { hideTooltip } from './inspector';
import { closeLanguageMenu } from './language-switcher';
import { closeDialog, isLayerOpen, keepFocus } from './layout/dialog';
import { closeBlockInfoModalSafe } from './lazy-modals';
import { saveProjectFile } from './project-actions';
import { closeHudOptions, closeMobileMenu, closeProjectMenu, closeShortcutsHelp } from './topbar-chrome';
import { clearCanvasSelection, getPendingLink, getSelectionKeys } from './workbench/canvas-selection';
import { cancelPlacement, isPlacementActive, nudgePlacement, placeGhost, rotatePlacement } from './workbench/placement/session';

/** Arrow keys while placing (#72): one grid step per press, `Shift` = 5 steps. */
const NUDGE_KEYS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1]
};

const isHardware = (): boolean => uiSessionStore.get().activeWorkspace === 'hardware';

export interface GlobalShortcutDeps {
  closeInfoModal: () => void;
  closeSettingsModal: () => void;
  setHoveredNet: (netId: string | null) => void;
  setHwHover: (hwId: string | null) => void;
}

export function bindGlobalShortcuts(deps: GlobalShortcutDeps): void {
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    const tag = (target?.tagName || '').toLowerCase();
    const inInput = tag === 'input' || tag === 'textarea' || tag === 'select';

    if (e.key === 'Escape') {
      // An open click-to-place session is cancelled first and alone (#70).
      if (cancelPlacement()) {
        e.preventDefault();
        return;
      }
      closeProjectMenu();
      closeLanguageMenu();
      closeMobileMenu();
      closeHudOptions();
      closeShortcutsHelp();
      deps.setHoveredNet(null);
      deps.setHwHover(null);
      hideTooltip();
      // The canvas is out of sight in every other workspace, and in a field Escape belongs to the field (#130).
      if (isHardware() && !inInput) {
        getPendingLink()?.cancel();
        clearCanvasSelection();
      }
      // After the page was drawn again: the button that gets the focus back would be replaced otherwise (#131).
      deps.closeInfoModal();
      closeDialog($('#svgModal'));
      closeDialog($('#printModal'));
      closeDialog($('#aboutModal'));
      deps.closeSettingsModal();
      closeBlockInfoModalSafe();
      return;
    }
    const withCtrl = e.ctrlKey || e.metaKey ? e.key.toLowerCase() : '';
    // Also from a text field (#134) and an open dialog: saving changes nothing, and the browser would save the page.
    if (withCtrl === 's') {
      e.preventDefault();
      // Circuit values and most fields in Shield pass on what was typed only when they lose the focus.
      if (inInput) keepFocus(() => target!.blur());
      void saveProjectFile();
      return;
    }
    if (inInput) return;

    // Everything below changes the project, which is out of sight behind a dialog (#133).
    if (isLayerOpen()) {
      if (withCtrl === 'z' || withCtrl === 'y') e.preventDefault(); // still not the browser's: Cmd+Y opens its history
      return;
    }

    if (isPlacementActive() && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const nudge = NUDGE_KEYS[e.key];
      if (nudge) {
        e.preventDefault();
        nudgePlacement(nudge[0], nudge[1], e.shiftKey);
        return;
      }
      if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        rotatePlacement(e.shiftKey ? -90 : 90);
        return;
      }
      // Enter on a focused button (e.g. ✕ in the hint bar) keeps its own meaning.
      if (e.key === 'Enter' && tag !== 'button' && tag !== 'a') {
        e.preventDefault();
        placeGhost(null);
        return;
      }
    }

    if (withCtrl === 'z') {
      e.preventDefault();
      if (e.shiftKey) redoStep();
      else undoStep();
      return;
    }
    if (withCtrl === 'y') {
      e.preventDefault();
      redoStep();
      return;
    }
    // The selection is out of sight in every other workspace, and Shield has these keys itself (#130).
    if (!isHardware() || isPlacementActive() || e.ctrlKey || e.metaKey || e.altKey) return;
    const keys = getSelectionKeys();
    if (keys && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      keys.remove();
    } else if (keys?.rotate && e.key.toLowerCase() === 'r') {
      e.preventDefault();
      keys.rotate(e.shiftKey ? -90 : 90);
    }
  });
}
