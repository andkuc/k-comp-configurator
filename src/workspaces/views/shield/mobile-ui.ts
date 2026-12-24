// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shield below the Desktop Width (#96, concept §8.4): sections of the bottom nav, the bar above the canvas, and the panels
// that are columns on the desktop as sheets. Everything inside comes from the desktop renderers and their event binders.
import { escapeHtml } from '../../../core/html';
import { formatGridButtonSummary, formatShieldLength } from '../../../core/shield';
import { closeSheet, openSheet, type SheetHandle } from '../../../ui/layout/sheet';
import { isKeyboardOpen, isMobileShell, isSinglePanel } from '../../../ui/layout/viewport';
import type { WorkspaceContext } from '../../types';
import type { ShieldRedraw } from './redraw';
import type { ShieldSessionStore } from './session-store';
import { getShieldToolDef } from './tool-registry';
import type { ShieldSheetId } from './touch-targets';

export type ShieldSection = 'board' | '3d' | 'phases' | 'check';

export interface ShieldSheetContent {
  html: string;
  bind(body: HTMLElement): void;
}

export interface ShieldMobileHost {
  readonly store: ShieldSessionStore;
  getContext(): WorkspaceContext | null;
  getHost(): HTMLElement | null;
  getCanvas(): HTMLCanvasElement | null;
  /** Desktop renderer and binder behind a sheet; empty HTML closes it. */
  getSheetContent(id: ShieldSheetId): ShieldSheetContent;
  refreshPanels(): void;
  drawCanvas(): void;
  readonly draw: ShieldRedraw['draw'];
  /** Running gestures end when the canvas changes its size or its section. */
  resetTouch(): void;
}

export interface ShieldMobileUi {
  /** The window is below the desktop width. */
  readonly active: boolean;
  readonly section: ShieldSection;
  /** Bar, section and open sheet follow the store; runs after every change of the chrome. */
  sync(): void;
  openSheet(id: ShieldSheetId): void;
  closeSheet(): void;
  onSectionChange(id: string): void;
  onViewportChange(): void;
  onCanvasResize(): void;
  /** Leaves a panel that hides the canvas, before something is shown on it. */
  revealCanvas(): void;
  fit(): void;
  /** The view is gone; the next mount starts over. */
  reset(): void;
}

const FIT_PADDING = { desktop: 44, mobile: 20 } as const;

const SHEET_TITLES: Readonly<Record<ShieldSheetId, string>> = {
  options: 'shield.optionsBarLabel',
  parts: 'shield.bomTitle',
  properties: 'action.properties',
  grid: 'shield.gridDialogTitle',
  view: 'shield.viewSheetTitle'
};
/** Controls whose effect is on the canvas. */
export const SHOWS_ON_CANVAS = '[data-select-shield-part], [data-place-fp], [data-tool-mode], [data-act="astar"], [data-view-mode]';
const CLOSES_SHEET = `${SHOWS_ON_CANVAS}, [data-opt-meta-apply], [data-ws-return], [data-toggle-bom]`;
const FOCUSABLE = 'button, input, select, textarea';

export function createShieldMobileUi(host: ShieldMobileHost): ShieldMobileUi {
  const { store } = host;
  let section: ShieldSection = 'board';
  let sheet: { id: ShieldSheetId; handle: SheetHandle } | null = null;
  let barHtml = '';
  let size: { w: number; h: number } | null = null;
  /** View right after a fit: as long as nobody moved it, a new canvas size fits again. */
  let fitted: { panXUm: number; panYUm: number; pxPerMm: number } | null = null;

  const popoverOf = (id: ShieldSheetId): 'grid' | 'layers' | null => (id === 'grid' ? 'grid' : id === 'view' ? 'layers' : null);

  const canvasSize = (): { w: number; h: number } | null => {
    const cv = host.getCanvas();
    return cv && cv.clientWidth > 0 && cv.clientHeight > 0 ? { w: cv.clientWidth, h: cv.clientHeight } : null;
  };
  const fit = (): void => {
    size = canvasSize();
    if (!size && isMobileShell()) {
      fitted = null; // hidden behind a panel: fits as soon as it shows
      return;
    }
    store.fitToCanvas(size?.w ?? 800, size?.h ?? 520);
    const { panXUm, panYUm, pxPerMm } = store.viewport;
    fitted = { panXUm, panYUm, pxPerMm };
    host.drawCanvas();
  };

  const fillSheet = (): void => {
    if (!sheet) return;
    const { body } = sheet.handle;
    const content = host.getSheetContent(sheet.id);
    if (!content.html) {
      sheet.handle.close();
      return;
    }
    const focus = body.contains(document.activeElement) ? [...body.querySelectorAll(FOCUSABLE)].indexOf(document.activeElement!) : -1;
    const { scrollTop } = body;
    if (!host.draw(body, `<div class="shield-sheet shield-sheet-${sheet.id}">${content.html}</div>`)) return;
    content.bind(body);
    body.scrollTop = scrollTop;
    if (focus >= 0 && !body.contains(document.activeElement)) body.querySelectorAll<HTMLElement>(FOCUSABLE)[focus]?.focus({ preventScroll: true });
  };

  const open = (id: ShieldSheetId): void => {
    const t = host.getContext()?.t;
    if (!t) return;
    sheet?.handle.close(); // first: closing resets the popover it stood for
    const popover = popoverOf(id);
    if (popover) store.openPopover = popover;
    const content = host.getSheetContent(id);
    if (!content.html) return;
    const handle = openSheet({
      title: t(SHEET_TITLES[id]),
      closeLabel: t('modal.close'),
      html: '',
      onClose() {
        if (sheet?.handle !== handle) return;
        sheet = null;
        if (popover || id === 'options') store.openPopover = 'none';
        host.refreshPanels();
        // The bar was rendered anew meanwhile, so the button that opened the sheet is another element now
        if (document.activeElement === document.body) {
          host.getHost()?.querySelector<HTMLElement>(`[data-shield-sheet="${id}"]`)?.focus({ preventScroll: true });
        }
      }
    });
    sheet = { id, handle };
    fillSheet();
    handle.body.addEventListener('click', (e) => {
      if ((e.target as Element | null)?.closest(CLOSES_SHEET)) handle.close();
    });
  };

  const reportSection = (next: ShieldSection): void => {
    section = next;
    host.getContext()?.setSection(next);
  };

  const renderBar = (): void => {
    const slot = host.getHost()?.querySelector<HTMLElement>('[data-shield-mobile-slot]');
    const ctx = host.getContext();
    if (!slot || !ctx) return;
    const { t } = ctx;
    const def = getShieldToolDef(store.toolMode);
    const copper = store.toolMode === 'route' || store.toolMode === 'via';
    const state = copper
      ? `${store.activeLayer}${store.toolMode === 'route' ? ` · ${store.routeWidthUm === null ? 'Auto' : formatShieldLength(store.routeWidthUm, store.unit)}` : ''}`
      : '';
    const button = (attrs: string, icon: string, label: string, disabled = false): string =>
      `<button type="button" class="shield-touch-btn" ${attrs} ${disabled ? 'disabled' : ''} aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}"><span aria-hidden="true">${icon}</span></button>`;
    const grid = `${t('shield.gridDialogTitle')}: ${formatGridButtonSummary({ ...store.gridConfig, unit: store.unit })}`;
    const html = !isMobileShell() ? '' : `
      <div class="shield-mobile-bar" role="toolbar" aria-label="${escapeHtml(t('shield.toolsLabel'))}">
        ${button('data-mobile-act="undo"', '↶', t('toast.undo'), !store.commands.canUndo())}
        ${button('data-mobile-act="redo"', '↷', t('toast.redo'), !store.commands.canRedo())}
        <button type="button" class="shield-touch-btn shield-mobile-tool" data-shield-sheet="options" title="${escapeHtml(t('shield.optionsBarLabel'))}">
          ${def.iconSvg}<span class="shield-mobile-tool-text"><span>${escapeHtml(t(def.labelKey))}</span>${state ? `<small>${escapeHtml(state)}</small>` : ''}</span><span aria-hidden="true">▾</span>
        </button>
        ${button('data-mobile-act="fit"', '⛶', t('shield.fit'))}
        ${button('data-shield-sheet="grid"', '⊞', grid)}
        ${button('data-shield-sheet="view"', '⧉', t('shield.viewSheetTitle'))}
      </div>`;
    if (html === barHtml && slot.childElementCount > 0) return;
    if (!host.draw(slot, html)) return;
    barHtml = html;
    slot.querySelectorAll<HTMLElement>('[data-shield-sheet]').forEach((btn) => {
      btn.addEventListener('click', () => open(btn.dataset.shieldSheet as ShieldSheetId));
    });
    slot.querySelectorAll<HTMLElement>('[data-mobile-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.mobileAct;
        if (act === 'fit') fit();
        else {
          if (act === 'undo') store.undo();
          else store.redo();
          host.refreshPanels();
        }
      });
    });
  };

  const onCanvasResize = (): void => {
    const next = canvasSize();
    if (!next || !isMobileShell() || (size?.w === next.w && size.h === next.h)) return;
    // #97: the bottom nav makes room while the keyboard is open. The canvas is as before when it closes, so nothing moves.
    if (size?.w === next.w && isKeyboardOpen()) return;
    const vp = store.viewport;
    const untouched = fitted && vp.panXUm === fitted.panXUm && vp.panYUm === fitted.panYUm && vp.pxPerMm === fitted.pxPerMm;
    if (untouched || !size) {
      fit();
      return;
    }
    // Turned device, opened pane: what was in the middle stays there
    vp.panXUm += ((size.w - next.w) / 2 / vp.pxPerMm) * 1000;
    vp.panYUm += ((size.h - next.h) / 2 / vp.pxPerMm) * 1000;
    size = next;
  };

  return {
    get active(): boolean {
      return isMobileShell();
    },
    get section(): ShieldSection {
      return section;
    },
    sync() {
      const mobile = isMobileShell();
      store.fitPaddingPx = mobile ? FIT_PADDING.mobile : FIT_PADDING.desktop;
      renderBar();
      if (!mobile) {
        if (sheet) fillSheet(); // properties after a touch on a wide screen
        return;
      }
      // The 3D section is the 3D view; tools, coach and command line switch between 2D and 3D by themselves
      if (store.viewMode === '3d' && section !== '3d') reportSection('3d');
      else if (store.viewMode !== '3d' && section === '3d') reportSection('board');
      // `G` and `Shift+L` open the popovers, which are sheets here
      const wanted = store.openPopover === 'grid' ? 'grid' : store.openPopover === 'layers' ? 'view' : null;
      if (sheet) {
        if (popoverOf(sheet.id) && !wanted) sheet.handle.close();
        else fillSheet();
      } else if (wanted) open(wanted);
    },
    openSheet: open,
    closeSheet: () => { if (sheet) closeSheet(); },
    onSectionChange(id) {
      section = id as ShieldSection;
      host.resetTouch();
      if (section === '3d') store.viewMode = '3d';
      else if (store.viewMode === '3d') store.viewMode = '2d';
      host.refreshPanels();
    },
    onViewportChange() {
      host.resetTouch();
      store.openPopover = 'none';
      host.refreshPanels();
    },
    onCanvasResize,
    revealCanvas() {
      if (!isSinglePanel() || section === 'board') return;
      reportSection('board');
      onCanvasResize(); // now, not with the next frame: what follows moves the view
    },
    fit,
    reset() {
      section = 'board';
      size = null;
      fitted = null;
      barHtml = '';
    }
  };
}
