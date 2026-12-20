// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Settings › Project: Auto-Save, reset panel layout and clear all local K-Comp data on this device (#68)
import { escapeHtml } from '../../../core/html';
import { clearAutoSaveDraft } from '../../../core/persistence';
import { t } from '../../../i18n/index';
import { appBus } from '../../../store/bus';
import { isAutoSaveEnabled, resetLayoutPrefs } from '../../chrome-prefs';

/** Every browser-storage key the configurator writes starts with this prefix. */
export const LOCAL_DATA_PREFIX = 'kcomp_';

let reloadPage = (): void => window.location.reload();

/** Replaces the page reload after "Clear local data" (unit tests). */
export function setReloadHandlerForTests(fn: () => void): void {
  reloadPage = fn;
}

/** Removes every `kcomp_*` entry from localStorage and sessionStorage; returns the removed keys. */
export function clearKcompBrowserData(): string[] {
  const removed: string[] = [];
  for (const store of [localStorage, sessionStorage]) {
    try {
      const keys: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k && k.startsWith(LOCAL_DATA_PREFIX)) keys.push(k);
      }
      for (const k of keys) {
        store.removeItem(k);
        removed.push(k);
      }
    } catch (_) {}
  }
  return removed;
}

function renderActionRowHtml(labelKey: string, descKey: string, controlHtml: string): string {
  return `
    <div class="settings-row">
      <div class="settings-row-info">
        <div class="settings-row-title"><span>${escapeHtml(t(labelKey))}</span></div>
        <div class="settings-row-desc">${escapeHtml(t(descKey))}</div>
      </div>
      ${controlHtml}
    </div>`;
}

export function renderProjectSectionHtml(): string {
  const autoSave = isAutoSaveEnabled();
  const autoSaveSwitch = `
    <button type="button"
            class="settings-switch ${autoSave ? 'is-on' : ''}"
            role="switch"
            aria-checked="${String(autoSave)}"
            aria-label="${escapeHtml(t('menu.autoSave'))}"
            id="settingsAutoSaveSwitch">
      <span class="settings-switch-thumb" aria-hidden="true"></span>
    </button>`;
  const layoutBtn = `<button type="button" id="btnSettingsResetLayout" class="btn btn-ghost btn-sm">↺ ${escapeHtml(t('settings.resetLayoutBtn'))}</button>`;
  const clearBtn = `<button type="button" id="btnSettingsClearData" class="btn btn-ghost btn-sm settings-danger-btn">🗑 ${escapeHtml(t('settings.clearDataBtn'))}</button>`;

  return `
    <section class="settings-group">
      <h3 class="settings-group-title">${escapeHtml(t('settings.groupProject'))}</h3>
      <div class="settings-group-list">
        ${renderActionRowHtml('menu.autoSave', 'settings.autoSaveDesc', autoSaveSwitch)}
        ${renderActionRowHtml('settings.resetLayoutLabel', 'settings.resetLayoutDesc', layoutBtn)}
        ${renderActionRowHtml('settings.clearDataLabel', 'settings.clearDataDesc', clearBtn)}
      </div>
    </section>`;
}

export function bindProjectSection(body: HTMLElement, rerender: () => void): void {
  // Auto-Save goes through the app bus so the Project menu and Settings share one code path (draft scheduling, toast)
  body.querySelector<HTMLButtonElement>('#settingsAutoSaveSwitch')?.addEventListener('click', () => {
    appBus.emit('ui:setAutoSave', { enabled: !isAutoSaveEnabled() });
    rerender();
  });

  body.querySelector<HTMLButtonElement>('#btnSettingsResetLayout')?.addEventListener('click', () => {
    resetLayoutPrefs();
    appBus.emit('viewport:resetFit');
    appBus.emit('ui:toast', { msg: t('toast.layoutReset') });
  });

  body.querySelector<HTMLButtonElement>('#btnSettingsClearData')?.addEventListener('click', () => {
    if (!window.confirm(t('settings.clearDataConfirm'))) return;
    clearAutoSaveDraft();
    clearKcompBrowserData();
    reloadPage();
  });
}
