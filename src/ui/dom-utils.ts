// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shared DOM Query Helper, Status Toast & Workbench Chrome Sync Utilities
import type { WarningItem } from '../types';
import { getActiveBoard } from '../boards';
import { escapeHtml } from '../core/html';
import { state } from '../core/state';
import { getCleanProjectName } from '../core/project-name';
import { appBus, type ToastOptions } from '../store/bus';
import { uiSessionStore } from '../store/ui-session';
import { t } from '../i18n/index';
import { isSinglePanel } from './layout/viewport';

export const $ = (sel: string): any => document.querySelector(sel);

/** Lights up `hwId` on the board while mouse or pen is over `el`. A finger has no hover: its enter and leave come with
 *  the tap, which has an effect of its own (#95). */
export function bindHwHover(el: Element, hwId: string): void {
  const emit = (id: string | null) => (e: Event): void => {
    if ((e as PointerEvent).pointerType !== 'touch') appBus.emit('hover:hw', { hwId: id });
  };
  el.addEventListener('pointerenter', emit(hwId));
  el.addEventListener('pointerleave', emit(null));
}

export function syncProjectNameUI(): void {
  const inp = $('#projectNameInput') as HTMLInputElement | null;
  if (inp && inp.value !== state.projectName) {
    inp.value = state.projectName || '';
  }
  const clean = getCleanProjectName();
  document.title = clean ? t('app.titleProject', { name: clean }) : t('app.title');
}

export function showToast(msg: string, opts: ToastOptions | null = null): void {
  const el = $('#statusToast') as HTMLElement | null;
  if (!el) return;
  if (state.toastTimer !== null) clearTimeout(state.toastTimer);
  if (opts && opts.actionLabel && typeof opts.onAction === 'function') {
    const onAction = opts.onAction;
    el.innerHTML = `<span>${escapeHtml(msg)}</span><button type="button" class="toast-action-btn">${escapeHtml(opts.actionLabel)}</button>`;
    el.classList.add('has-action');
    const btn = el.querySelector<HTMLButtonElement>('.toast-action-btn');
    if (btn) {
      btn.addEventListener('click', (e: MouseEvent) => {
        e.stopPropagation();
        if (state.toastTimer !== null) clearTimeout(state.toastTimer);
        el.classList.add('hidden');
        onAction();
      });
    }
    el.classList.remove('hidden');
    state.toastTimer = setTimeout(() => el.classList.add('hidden'), opts.duration || 4800);
  } else {
    el.classList.remove('has-action');
    el.textContent = msg;
    el.classList.remove('hidden');
    state.toastTimer = setTimeout(() => el.classList.add('hidden'), (opts && opts.duration) || 2600);
  }
}

/**
 * Shows a Hardware panel below the desktop width: instead of the board on compact widths, next to it on medium ones
 * (`board` closes the pane). `uiSessionStore` owns the value, `body[data-mobile-view]` mirrors it for CSS.
 * The workspace shell marks the bottom-nav button from the same store value (#91).
 */
export function setMobileView(view: string): void {
  uiSessionStore.patch({ mobileView: view });
  document.body.setAttribute('data-mobile-view', view);
  const menu = $('#topbarActions') as HTMLElement | null;
  const menuBtn = $('#btnMobileMenu') as HTMLElement | null;
  if (menu) menu.classList.remove('open');
  if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');

  if (view === 'board') {
    if (uiSessionStore.get().needsMobileFit) {
      uiSessionStore.patch({ needsMobileFit: false });
      if (state.active.length) appBus.emit('viewport:resetFit');
      else appBus.emit('viewport:zoomToBoard');
    } else {
      appBus.emit('viewport:applyViewBox');
    }
  } else if (!isSinglePanel()) {
    // The pane takes width from the canvas next to it: the touch hit areas follow the new scale (#86).
    appBus.emit('viewport:applyViewBox');
  }
}

let navHasWarnings = false;

/** Module count and warning dot of the bottom nav. Without an argument (nav rebuilt) the last warnings still count. */
export function updateMobileNavIndicators(warnings?: WarningItem[] | null): void {
  if (warnings !== undefined) navHasWarnings = Boolean(warnings?.length);
  const badge = $('#mnavCountBadge') as HTMLElement | null;
  if (badge) {
    const cnt = state.active.length;
    badge.textContent = String(cnt);
    badge.classList.toggle('hidden', cnt === 0);
  }
  const warnDot = $('#mnavWarnDot') as HTMLElement | null;
  if (warnDot) {
    warnDot.classList.toggle('hidden', !navHasWarnings);
  }
}

export function syncWorkbenchToggles(): void {
  const wm = $('#btnWireMode') as HTMLElement | null;
  if (wm) {
    const val = wm.querySelector('.hud-opt-val');
    const lbl = state.wireMode === 'smart' ? t('hud.smart') : t('hud.curved');
    if (val) val.textContent = lbl;
    else wm.textContent = lbl;
    wm.classList.toggle('is-active', state.wireMode === 'smart');
  }
  const sg = $('#btnSnapGrid') as HTMLElement | null;
  if (sg) {
    const val = sg.querySelector('.hud-opt-val');
    const lbl = state.snapToGrid ? t('hud.grid') : t('hud.free');
    if (val) val.textContent = lbl;
    else sg.textContent = lbl;
    sg.classList.toggle('is-active', state.snapToGrid);
  }
  const prm = $('#btnPowerRailMode') as HTMLElement | null;
  if (prm) {
    const hasBb = !!getActiveBoard().breadboard;
    prm.classList.toggle('hidden', !hasBb);
    const val = prm.querySelector('.hud-opt-val');
    const isRail = state.powerRailMode === 'rail';
    const lbl = isRail ? t('hud.powerRailBb') : t('hud.powerRailSmart');
    if (val) val.textContent = lbl;
    else prm.textContent = lbl;
    prm.classList.toggle('is-active', isRail);
  }
  const dot = $('#hudOptDot') as HTMLElement | null;
  if (dot) {
    const hasMoved = state.active.some((i) => !!i.customPos || !!(i.rotation && i.rotation % 360 !== 0));
    const nonDefault = state.wireMode !== 'smart' || !state.snapToGrid || state.powerRailMode === 'rail' || hasMoved;
    dot.classList.toggle('hidden', !nonDefault);
  }
}
