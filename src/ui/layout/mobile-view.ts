// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Compact-Layout Policy (#88): how the Hardware panels react to core domain events. The core reports what happened
// (`hardware:instanceAdded`, `preset:loaded`); only this module decides what that means at ≤ 960 px.
import { getCompDef, getDisplayLabel } from '../../core/hardware';
import { t } from '../../i18n/index';
import { appBus, type AppEventMap } from '../../store/bus';
import { uiSessionStore } from '../../store/ui-session';
import { setMobileView } from '../dom-utils';
import { isCompactViewport } from './viewport';

/**
 * A module added while Parts, Wiring or Code is showing stays out of sight: remember to fit the board view on the
 * next switch, and say where it went unless the core already showed a toast for it.
 */
export function handleInstanceAdded({ compId, notice }: AppEventMap['hardware:instanceAdded']): void {
  if (!isCompactViewport() || uiSessionStore.get().mobileView === 'board') return;
  uiSessionStore.patch({ needsMobileFit: true });
  if (notice !== null) return;
  const def = getCompDef(compId);
  if (def) appBus.emit('ui:toast', { msg: t('toast.addedMobile', { name: getDisplayLabel(def) }), opts: null });
}

/** A preset fits its own view, so no fit is pending; the compact layout shows the board with the new design. */
export function handlePresetLoaded(): void {
  uiSessionStore.patch({ needsMobileFit: false });
  if (isCompactViewport()) setMobileView('board');
}

/** Subscribes the policy to the bus (once, from main.ts). Returns the unsubscribe function. */
export function bindMobileViewPolicy(): () => void {
  const offAdded = appBus.on('hardware:instanceAdded', handleInstanceAdded);
  const offPreset = appBus.on('preset:loaded', handlePresetLoaded);
  return () => {
    offAdded();
    offPreset();
  };
}
