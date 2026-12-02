// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Global Keyboard Shortcuts (Escape Dismiss, Undo/Redo, Save, Delete & Quick-Rotate)
import { removeComponent } from '../core/hardware';
import { performRedo, performUndo } from '../core/persistence';
import { state } from '../core/state';
import { closeLanguageMenu } from '../i18n/index';
import { $ } from './dom-utils';
import { hideTooltip } from './inspector';
import { closeBlockInfoModalSafe } from './lazy-modals';
import { saveProjectFile } from './project-actions';
import { closeHudOptions, closeMobileMenu, closeProjectMenu } from './topbar-chrome';

export interface GlobalShortcutDeps {
  closeInfoModal: () => void;
  closeSettingsModal: () => void;
  setHoveredNet: (netId: string | null) => void;
  setHwHover: (hwId: string | null) => void;
  recomputeAndRender: () => void;
  quickRotateComponent: (instanceId: string, deltaDeg: number) => void;
}

export function bindGlobalShortcuts(deps: GlobalShortcutDeps): void {
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    const tag = (target?.tagName || '').toLowerCase();
    const inInput = tag === 'input' || tag === 'textarea' || tag === 'select';

    if (e.key === 'Escape') {
      closeProjectMenu();
      closeLanguageMenu();
      closeMobileMenu();
      closeHudOptions();
      deps.closeInfoModal();
      ($('#svgModal') as HTMLElement | null)?.classList.add('hidden');
      ($('#printModal') as HTMLElement | null)?.classList.add('hidden');
      ($('#aboutModal') as HTMLElement | null)?.classList.add('hidden');
      deps.closeSettingsModal();
      closeBlockInfoModalSafe();
      ($('#shortcutsPopover') as HTMLElement | null)?.classList.add('hidden');
      ($('#btnShortcutsHelp') as HTMLElement | null)?.setAttribute('aria-expanded', 'false');
      deps.setHoveredNet(null);
      deps.setHwHover(null);
      hideTooltip();
      if (state.focusedId) {
        state.focusedId = null;
        deps.recomputeAndRender();
      }
      return;
    }
    if (inInput) return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) void performRedo();
      else void performUndo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      void performRedo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveProjectFile();
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace') && state.focusedId) {
      e.preventDefault();
      removeComponent(state.focusedId);
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'r' && state.focusedId) {
      e.preventDefault();
      deps.quickRotateComponent(state.focusedId, e.shiftKey ? -90 : 90);
    }
  });
}
