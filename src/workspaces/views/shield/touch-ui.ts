// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shield Touch & Compact Editing (#96): puts the touch controller, its overlay and the layout below the desktop width
// together for the workspace module. With a mouse at desktop width none of it shows or acts.
import type { DerivedWorkspace } from '../../../store/bus';
import { openActionSheet } from '../../../ui/input/action-sheet';
import type { WorkspaceContext } from '../../types';
import type { ShieldChromeHost } from './chrome-events';
import type { ShieldInteractionController } from './interaction';
import { buildShieldSheetContent } from './mobile-sheets';
import { SHOWS_ON_CANVAS, createShieldMobileUi, type ShieldMobileUi } from './mobile-ui';
import type { ShieldOptionsBarHandlers } from './options-bar';
import type { ShieldPanelEventHandlers } from './panels';
import type { ShieldRedraw } from './redraw';
import { createShieldTouchBar } from './touch-bar';
import { createShieldTouch } from './touch-controller';
import { selectedItemActions, type ShieldTargetHost } from './touch-targets';

export interface ShieldTouchUiHost {
  readonly chrome: ShieldChromeHost;
  readonly interaction: ShieldInteractionController;
  getContext(): WorkspaceContext | null;
  getCanvas(): HTMLCanvasElement | null;
  /** The project as the panels show it now. */
  getDerived(): DerivedWorkspace;
  readonly draw: ShieldRedraw['draw'];
  readonly takeOver: ShieldRedraw['takeOver'];
  readonly optionsHandlers: ShieldOptionsBarHandlers;
  readonly panelHandlers: ShieldPanelEventHandlers;
}

export interface ShieldTouchUi {
  readonly mobile: ShieldMobileUi;
  /** Before `interaction.bindCanvas`: fingers must not reach the mouse handlers. */
  bindCanvas(cv: HTMLCanvasElement): void;
  /** After every redraw of the canvas. */
  syncOverlay(): void;
  /** Field of the Name and Value tools, on small screens in the options sheet. */
  focusMetaInput(): void;
  /** Running gestures and held arrows end without an effect. */
  reset(): void;
}

export function createShieldTouchUi(host: ShieldTouchUiHost): ShieldTouchUi {
  const { chrome, interaction } = host;
  const { store } = chrome;
  const t: WorkspaceContext['t'] = (key, params) => host.getContext()?.t(key, params) ?? key;
  const query = (selector: string): HTMLElement | null => chrome.getHost()?.querySelector<HTMLElement>(selector) ?? null;
  const refreshPanels = (): void => chrome.refreshPanels();

  const mobile: ShieldMobileUi = createShieldMobileUi({
    store,
    getContext: host.getContext,
    getHost: chrome.getHost,
    getCanvas: host.getCanvas,
    getSheetContent(id) {
      return buildShieldSheetContent(id, {
        chrome,
        derived: host.getDerived(),
        t,
        options: host.optionsHandlers,
        panels: host.panelHandlers,
        openCommandLine() {
          mobile.closeSheet();
          const open = chrome.cliBar.toggle(chrome.getCaps());
          chrome.refreshChrome();
          if (open) chrome.cliBar.focus(query('[data-shield-cli-slot]'), chrome.getCaps());
          chrome.drawCanvas();
        }
      });
    },
    refreshPanels,
    drawCanvas: chrome.drawCanvas,
    draw: host.draw,
    resetTouch: () => reset()
  });

  const common = {
    store,
    t,
    refreshPanels,
    drawCanvas: chrome.drawCanvas,
    openSheet: mobile.openSheet,
    zoomTo(box: Parameters<ShieldTargetHost['zoomTo']>[0]) {
      const size = chrome.getCanvasSize();
      if (!size) return;
      store.zoomToRectUm(box, size.width, size.height);
      chrome.drawCanvas();
    }
  };

  const touch = createShieldTouch({
    ...common,
    interaction,
    getTooltipEl: () => query('[data-shield-tooltip]'),
    showAim: (at) => bar.showAim(at),
    getGripRect: () => bar.getGripRect(),
    fitCanvas: mobile.fit,
    closePopover() {
      if (store.openPopover === 'none') return;
      store.openPopover = 'none';
      chrome.refreshChrome();
    }
  });

  const bar = createShieldTouchBar({
    ...common,
    interaction,
    draw: host.draw,
    takeOver: host.takeOver,
    getSlot: () => query('[data-shield-touch-slot]'),
    getCanvas: host.getCanvas,
    isShown: () => mobile.active || touch.fingerActive,
    isFingerActive: () => touch.fingerActive,
    getBottomInset: () => (mobile.active ? 0 : (query('.shield-canvas-hud')?.offsetHeight ?? 0) + 8),
    openSelectionActions() {
      const spec = selectedItemActions({ ...common, isOutlineArmed: () => false, armOutline: () => {} });
      if (spec) openActionSheet(spec, t('modal.close'));
    }
  });

  const reset = (): void => {
    touch.reset();
    bar.reset();
  };

  return {
    mobile,
    bindCanvas(cv) {
      bar.reset();
      touch.bindCanvas(cv);
      // Phases and Check hide the canvas on phones: what they start has to be seen
      query('.shield-ws-shell')?.addEventListener('click', (e) => {
        if ((e.target as Element | null)?.closest(SHOWS_ON_CANVAS)) mobile.revealCanvas();
      });
    },
    syncOverlay: bar.sync,
    focusMetaInput() {
      if (mobile.active) mobile.openSheet('options');
      const root = mobile.active ? document.querySelector('[data-shield-sheet-content="options"]') : chrome.getHost();
      const input = root?.querySelector<HTMLInputElement>('[data-opt-meta-input]');
      input?.focus();
      input?.select();
    },
    reset
  };
}
