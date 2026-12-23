// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Hardware Panel Policy below 1024 px (#88, #92): how the panels react to core domain events and to the size class. The
// core reports what happened (`hardware:instanceAdded`, `preset:loaded`); only this module decides what that means where
// one panel shows at a time (compact) or the canvas shares the width with one pane (medium).
import { getCompDef, getDisplayLabel } from '../../core/hardware';
import { t } from '../../i18n/index';
import { appBus, type AppEventMap } from '../../store/bus';
import { uiSessionStore } from '../../store/ui-session';
import { setMobileView } from '../dom-utils';
import type { SizeClass } from './breakpoints';
import { getSizeClass, isSinglePanel, matchesViewport, onLayoutChange, onSizeClassChange } from './viewport';

/**
 * A module added while Parts, Wiring or Code is showing stays out of sight: remember to fit the board view on the
 * next switch, and say where it went unless the core already showed a toast for it.
 */
export function handleInstanceAdded({ compId, notice }: AppEventMap['hardware:instanceAdded']): void {
  if (!isSinglePanel() || uiSessionStore.get().mobileView === 'board') return;
  uiSessionStore.patch({ needsMobileFit: true });
  if (notice !== null) return;
  const def = getCompDef(compId);
  if (def) appBus.emit('ui:toast', { msg: t('toast.addedMobile', { name: getDisplayLabel(def) }), opts: null });
}

/** A preset fits its own view, so no fit is pending; the compact layout shows the board with the new design. */
export function handlePresetLoaded(): void {
  uiSessionStore.patch({ needsMobileFit: false });
  if (isSinglePanel()) setMobileView('board');
}

/** Placement and "locate" need the canvas: compact switches to it, on medium widths it is in view and the pane stays. */
export function showBoard(): void {
  if (isSinglePanel()) setMobileView('board');
}

/**
 * Medium widths start with the parts catalog next to the canvas, like the desktop layout; so does a window that shrinks
 * from there. In landscape on a phone (`short`) and on compact widths the board has the screen to itself.
 */
export function openDefaultPane(size: SizeClass = getSizeClass(), previous: SizeClass = 'expanded'): void {
  if (size !== 'medium' || previous !== 'expanded' || matchesViewport('short')) return;
  if (uiSessionStore.get().mobileView === 'board') setMobileView('parts');
}

/** Subscribes the policy to the bus and the size class (once, from main.ts). Returns the unsubscribe function. */
export function bindMobileViewPolicy(): () => void {
  const offs = [
    appBus.on('hardware:instanceAdded', handleInstanceAdded),
    appBus.on('preset:loaded', handlePresetLoaded),
    appBus.on('ui:showBoard', showBoard),
    onSizeClassChange(openDefaultPane),
    onLayoutChange(() => appBus.emit('viewport:refit'))
  ];
  return () => offs.forEach((off) => off());
}
