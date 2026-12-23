// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shield Sheet Contents (#96): the desktop panels, options and popovers again, inside a sheet. `.shield-palette` and
// `.shield-inspector` stay as wrappers because the event binders look for them.
import { escapeHtml } from '../../../core/html';
import type { DerivedWorkspace } from '../../../store/bus';
import type { WorkspaceContext } from '../../types';
import { bindShieldHudEvents, type ShieldChromeHost } from './chrome-events';
import { bindShieldGridDialogEvents, renderShieldGridDialogHtml } from './grid-dialog';
import { bindShieldLayerPopoverEvents, renderShieldLayerPopoverHtml } from './layer-popover';
import type { ShieldSheetContent } from './mobile-ui';
import { bindShieldOptionsBarEvents, renderShieldOptionsBarHtml, type ShieldOptionsBarHandlers } from './options-bar';
import { bindShieldPanelEvents, renderShieldPaletteHtml, renderShieldSelectionCardHtml, type ShieldPanelEventHandlers } from './panels';
import type { ShieldSheetId } from './touch-targets';

export interface ShieldSheetDeps {
  readonly chrome: ShieldChromeHost;
  readonly derived: DerivedWorkspace;
  readonly t: WorkspaceContext['t'];
  readonly options: ShieldOptionsBarHandlers;
  readonly panels: ShieldPanelEventHandlers;
  /** Opens the command line below the canvas. */
  openCommandLine(): void;
}

const HELP_ROWS = ['Tap', 'TapAgain', 'Hold', 'DragSel', 'Pinch', 'TapTwice', 'HoldButton'];

function viewControlsHtml({ chrome, t }: ShieldSheetDeps): string {
  const { store } = chrome;
  const toggle = (attrs: string, on: boolean, label: string): string =>
    `<button type="button" class="btn ${on ? 'btn-primary' : ''}" ${attrs} aria-pressed="${on}">${escapeHtml(label)}</button>`;
  const flat = store.viewMode === '2d';
  return `
    <div class="shield-sheet-grid">
      ${toggle('data-canvas-style="cad"', store.canvasStyle === 'cad', t('shield.viewCad'))}
      ${toggle('data-canvas-style="preview"', store.canvasStyle === 'preview', t('shield.viewBoardPreview'))}
      ${toggle('data-act="view-below"', store.viewFromBelow, t('shield.viewFromBelow'))}
      ${toggle(`data-view-mode="${flat ? 'stackup' : '2d'}"`, !flat, '2.5D Stack-Up')}
      ${chrome.getCaps().showCommandLineToggle ? toggle('data-sheet-cli', chrome.cliBar.isOpen(chrome.getCaps()), t('shield.cliLabel')) : ''}
    </div>`;
}

function touchHelpHtml(t: WorkspaceContext['t']): string {
  const rows = HELP_ROWS.map((k) => `<dt>${escapeHtml(t(`help.k${k}`))}</dt><dd>${escapeHtml(t(`help.v${k}`))}</dd>`).join('');
  return `<section class="shield-sheet-help"><h4>${escapeHtml(t('help.touchTitle'))}</h4><dl>${rows}</dl></section>`;
}

export function buildShieldSheetContent(id: ShieldSheetId, deps: ShieldSheetDeps): ShieldSheetContent {
  const { chrome, derived, t } = deps;
  const { store } = chrome;
  const caps = chrome.getCaps();
  const bindPanels = (body: HTMLElement): void => bindShieldPanelEvents(body, store, deps.panels);

  if (id === 'options') {
    return {
      html: renderShieldOptionsBarHtml(store, derived, caps, t),
      bind: (body) => bindShieldOptionsBarEvents(body, store, deps.options, t)
    };
  }
  if (id === 'parts') return { html: `<div class="shield-palette">${renderShieldPaletteHtml(store, t)}</div>`, bind: bindPanels };
  if (id === 'properties') {
    const card = renderShieldSelectionCardHtml(store, caps, t);
    return { html: card && `<div class="shield-inspector"><div class="shield-inspector-body">${card}</div></div>`, bind: bindPanels };
  }
  if (id === 'grid') {
    return {
      html: renderShieldGridDialogHtml(store, caps, t),
      bind: (body) => bindShieldGridDialogEvents(body, store, () => chrome.refreshPanels(derived))
    };
  }
  const redraw = (): void => {
    chrome.refreshChrome(derived);
    chrome.drawCanvas();
  };
  return {
    html: viewControlsHtml(deps) + renderShieldLayerPopoverHtml(store, caps, t) + touchHelpHtml(t),
    bind(body) {
      bindShieldHudEvents(body, derived, chrome);
      bindShieldLayerPopoverEvents(body, store, redraw);
      body.querySelector<HTMLElement>('[data-sheet-cli]')?.addEventListener('click', deps.openCommandLine);
    }
  };
}
