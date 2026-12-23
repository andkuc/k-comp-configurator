// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Settings Modal Shell: left section navigation (Experience Level, Display, Compile, Project, Extensions) over focused section modules (#65, #68)
import { escapeHtml } from '../../../core/html';
import { t } from '../../../i18n/index';
import { appBus } from '../../../store/bus';
import {
  SETTINGS_SECTION_IDS,
  settingsStore,
  type SettingsSectionId
} from '../../../store/settings';
import { $ } from '../../dom-utils';
import { closeDialog, openDialog } from '../../layout/dialog';
import { bindCompileSection, renderCompileSectionHtml, resetCompileSectionErrors } from './compile-section';
import { bindDisplaySection, renderDisplaySectionHtml } from './display-section';
import { bindLevelSection, renderLevelSectionHtml } from './level-section';
import { bindProjectSection, renderProjectSectionHtml } from './project-section';

interface SectionMeta {
  id: SettingsSectionId;
  icon: string;
  labelKey: string;
}

const SECTIONS: Readonly<Record<SettingsSectionId, SectionMeta>> = {
  level:      { id: 'level',      icon: '🎓', labelKey: 'settings.navLevel' },
  display:    { id: 'display',    icon: '🎨', labelKey: 'settings.navDisplay' },
  compile:    { id: 'compile',    icon: '🛠', labelKey: 'settings.navCompile' },
  project:    { id: 'project',    icon: '📁', labelKey: 'settings.navProject' },
  extensions: { id: 'extensions', icon: '🧩', labelKey: 'settings.navExtensions' }
};

let activeSection: SettingsSectionId = 'level';

export function isSettingsSectionId(val: unknown): val is SettingsSectionId {
  return typeof val === 'string' && (SETTINGS_SECTION_IDS as ReadonlyArray<string>).includes(val);
}

function renderNavHtml(): string {
  const items = SETTINGS_SECTION_IDS.map((id) => {
    const meta = SECTIONS[id];
    const active = id === activeSection;
    return `
      <button type="button"
              class="settings-nav-btn ${active ? 'active' : ''}"
              role="tab"
              id="settingsTab-${id}"
              aria-controls="settingsPanel-${id}"
              aria-selected="${String(active)}"
              tabindex="${active ? '0' : '-1'}"
              data-settings-nav="${id}">
        <span class="settings-nav-ico" aria-hidden="true">${meta.icon}</span>
        <span class="settings-nav-label">${escapeHtml(t(meta.labelKey))}</span>
      </button>`;
  }).join('');
  return `<nav class="settings-nav" role="tablist" aria-orientation="vertical" aria-label="${escapeHtml(t('settings.navLabel'))}">${items}</nav>`;
}

function renderPanelHtml(id: SettingsSectionId, inner: string): string {
  return `
    <section class="settings-panel ${id === activeSection ? '' : 'hidden'}"
             role="tabpanel"
             id="settingsPanel-${id}"
             aria-labelledby="settingsTab-${id}"
             data-settings-panel="${id}">
      ${inner}
    </section>`;
}

function getVisibleNavButtons(body: HTMLElement): HTMLButtonElement[] {
  return Array.from(body.querySelectorAll<HTMLButtonElement>('[data-settings-nav]')).filter((b) => !b.classList.contains('hidden'));
}

/** Switches the visible section in place (no re-render, so form input and scroll state survive). */
function showSection(body: HTMLElement, id: SettingsSectionId, focus = false): void {
  activeSection = id;
  body.querySelectorAll<HTMLButtonElement>('[data-settings-nav]').forEach((btn) => {
    const on = btn.dataset.settingsNav === id;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
    btn.tabIndex = on ? 0 : -1;
    if (on && focus) btn.focus();
  });
  body.querySelectorAll<HTMLElement>('[data-settings-panel]').forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.settingsPanel !== id);
  });
}

function bindNav(body: HTMLElement): void {
  body.querySelectorAll<HTMLButtonElement>('[data-settings-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.settingsNav;
      if (isSettingsSectionId(id)) showSection(body, id);
    });
    btn.addEventListener('keydown', (ev) => {
      const visible = getVisibleNavButtons(body);
      const idx = visible.indexOf(btn);
      let next = -1;
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') next = (idx + 1) % visible.length;
      else if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') next = (idx - 1 + visible.length) % visible.length;
      else if (ev.key === 'Home') next = 0;
      else if (ev.key === 'End') next = visible.length - 1;
      if (next < 0) return;
      ev.preventDefault();
      const id = visible[next].dataset.settingsNav;
      if (isSettingsSectionId(id)) showSection(body, id, true);
    });
  });
}

/** Lets registered extensions fill their slot; hides the Extensions section when nothing was mounted. */
function mountExtensions(body: HTMLElement): void {
  const extSlots = body.querySelector<HTMLElement>('#settingsExtensionSlots');
  if (extSlots) appBus.emit('settings:renderExtensions', { container: extSlots });
  const empty = !extSlots || extSlots.childElementCount === 0;
  body.querySelector<HTMLElement>('[data-settings-nav="extensions"]')?.classList.toggle('hidden', empty);
  if (empty && activeSection === 'extensions') showSection(body, 'level');
}

export function renderSettingsModalBody(): void {
  const body = $('#settingsModalBody') as HTMLElement | null;
  if (!body) return;
  const cur = settingsStore.get();
  const rerender = (): void => renderSettingsModalBody();
  const prevScroll = body.querySelector<HTMLElement>('.settings-panels')?.scrollTop ?? 0;

  body.innerHTML = `
    <div class="settings-layout">
      ${renderNavHtml()}
      <div class="settings-panels">
        ${renderPanelHtml('level', renderLevelSectionHtml(cur))}
        ${renderPanelHtml('display', renderDisplaySectionHtml(cur))}
        ${renderPanelHtml('compile', renderCompileSectionHtml(cur))}
        ${renderPanelHtml('project', renderProjectSectionHtml())}
        ${renderPanelHtml('extensions', '<div id="settingsExtensionSlots" class="settings-extension-slots"></div>')}
      </div>
    </div>
    <div class="settings-foot-row">
      <span class="settings-foot-note">${escapeHtml(t('settings.autoSavedNote'))}</span>
    </div>`;
  // A re-render after a click must not jump the section back to the top
  const panels = body.querySelector<HTMLElement>('.settings-panels');
  if (panels) panels.scrollTop = prevScroll;

  bindNav(body);
  bindLevelSection(body, rerender);
  bindDisplaySection(body);
  bindCompileSection(body, rerender);
  bindProjectSection(body, rerender);

  mountExtensions(body);
}

/**
 * Opens the modal on `section` when given (deep links from the Device compiler chip or the AI drawer),
 * on Compile while a `?compiler=` URL awaits confirmation, otherwise on the last used section.
 */
export function openSettingsModal(section?: SettingsSectionId): void {
  resetCompileSectionErrors();
  if (section && isSettingsSectionId(section)) activeSection = section;
  else if (settingsStore.getPendingCompilerUrl()) activeSection = 'compile';
  renderSettingsModalBody();
  openDialog($('#settingsModal'), $(`#settingsTab-${activeSection}`));
}

export function closeSettingsModal(): void {
  closeDialog($('#settingsModal'));
}

export function getActiveSettingsSection(): SettingsSectionId {
  return activeSection;
}
