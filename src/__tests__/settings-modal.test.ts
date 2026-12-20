// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #65/#66 Regression: Settings modal shell (section navigation, deep links, empty-Extensions rule) and the Experience Level section
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initI18n } from '../i18n';
import { appBus, settingsStore } from '../store';
import { FEATURE_KEYS, SETTINGS_STORAGE_KEY, SKILL_PRESETS } from '../store/settings';
import { resetLevelSectionUiState } from '../ui/modals/settings/level-section';
import { closeSettingsModal, getActiveSettingsSection, openSettingsModal } from '../ui/modals/settings';

const body = (): HTMLElement => document.getElementById('settingsModalBody')!;
const navBtn = (id: string): HTMLButtonElement => body().querySelector<HTMLButtonElement>(`[data-settings-nav="${id}"]`)!;
const panel = (id: string): HTMLElement => body().querySelector<HTMLElement>(`[data-settings-panel="${id}"]`)!;
const visiblePanels = (): string[] =>
  Array.from(body().querySelectorAll<HTMLElement>('[data-settings-panel]'))
    .filter((p) => !p.classList.contains('hidden'))
    .map((p) => p.dataset.settingsPanel || '');

describe('Settings modal shell & section navigation (#65)', () => {
  let unsubs: Array<() => void> = [];

  beforeEach(() => {
    initI18n();
    localStorage.removeItem(SETTINGS_STORAGE_KEY);
    settingsStore.reset();
    resetLevelSectionUiState();
    document.body.innerHTML = '<div id="settingsModal" class="modal hidden"><div id="settingsModalBody"></div></div>';
    openSettingsModal('level');
  });

  afterEach(() => {
    for (const u of unsubs) u();
    unsubs = [];
    closeSettingsModal();
    settingsStore.reset();
    document.body.innerHTML = '';
  });

  it('shows exactly one section at a time behind an accessible vertical tablist', () => {
    expect(document.getElementById('settingsModal')!.classList.contains('hidden')).toBe(false);
    const nav = body().querySelector('.settings-nav')!;
    expect(nav.getAttribute('role')).toBe('tablist');
    expect(Array.from(nav.querySelectorAll<HTMLElement>('[role="tab"]')).map((b) => b.dataset.settingsNav))
      .toEqual(['level', 'display', 'compile', 'extensions']);
    expect(visiblePanels()).toEqual(['level']);
    expect(navBtn('level').getAttribute('aria-selected')).toBe('true');
    expect(panel('level').getAttribute('aria-labelledby')).toBe('settingsTab-level');

    // Every section keeps its existing content (moved unchanged)
    expect(panel('level').querySelectorAll('[data-settings-preset]').length).toBe(3);
    expect(panel('level').querySelectorAll('[data-settings-feature]').length).toBe(12);
    expect(panel('display').querySelectorAll('[data-scale-row]').length).toBe(2);
    expect(panel('compile').querySelector('#settingsCompilerAddForm')).not.toBeNull();

    navBtn('display').click();
    expect(visiblePanels()).toEqual(['display']);
    expect(navBtn('display').getAttribute('aria-selected')).toBe('true');
    expect(navBtn('level').tabIndex).toBe(-1);
    expect(getActiveSettingsSection()).toBe('display');
  });

  it('switches sections in place so a half-typed compile server URL survives', () => {
    navBtn('compile').click();
    const url = body().querySelector<HTMLInputElement>('#settingsCompilerUrl')!;
    url.value = 'http://192.168.0.20:8787';
    navBtn('display').click();
    navBtn('compile').click();
    expect(body().querySelector<HTMLInputElement>('#settingsCompilerUrl')!.value).toBe('http://192.168.0.20:8787');
  });

  it('stays on the active section across re-renders (preset click, feature switch)', () => {
    body().querySelector<HTMLButtonElement>('[data-settings-preset="beginner"]')!.click();
    expect(settingsStore.getBasePreset()).toBe('beginner');
    expect(visiblePanels()).toEqual(['level']);
    body().querySelector<HTMLButtonElement>('[data-settings-feature="plotterFft"]')!.click();
    expect(visiblePanels()).toEqual(['level']);
    expect(body().querySelector('.settings-base-row')).not.toBeNull();
  });

  it('hides the Extensions section while no extension mounts a panel and shows it once one does', () => {
    expect(navBtn('extensions').classList.contains('hidden')).toBe(true);
    openSettingsModal('extensions');
    expect(visiblePanels()).toEqual(['level']);

    unsubs.push(appBus.on('settings:renderExtensions', ({ container }) => {
      (container as HTMLElement).innerHTML = '<section class="settings-group" id="fakeExtPanel">Fake</section>';
    }));
    openSettingsModal('extensions');
    expect(navBtn('extensions').classList.contains('hidden')).toBe(false);
    expect(visiblePanels()).toEqual(['extensions']);
    expect(panel('extensions').querySelector('#fakeExtPanel')).not.toBeNull();
  });

  it('deep-links into a section and opens Compile while a ?compiler= URL awaits confirmation', () => {
    openSettingsModal('compile');
    expect(visiblePanels()).toEqual(['compile']);

    closeSettingsModal();
    openSettingsModal('display');
    closeSettingsModal();
    settingsStore.setPendingCompilerUrl('https://codespace.example.dev:8787');
    openSettingsModal();
    expect(visiblePanels()).toEqual(['compile']);
    expect(panel('compile').querySelector('#btnSettingsConfirmUrlSrv')).not.toBeNull();

    // Without a pending URL the modal reopens on the last used section
    settingsStore.dismissPendingCompilerUrl();
    navBtn('display').click();
    closeSettingsModal();
    openSettingsModal();
    expect(visiblePanels()).toEqual(['display']);
  });

  it('moves between visible tabs with arrow keys, Home and End, skipping a hidden Extensions tab', () => {
    const key = (target: HTMLElement, k: string) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    key(navBtn('level'), 'ArrowDown');
    expect(getActiveSettingsSection()).toBe('display');
    expect(document.activeElement).toBe(navBtn('display'));
    key(navBtn('display'), 'End');
    expect(getActiveSettingsSection()).toBe('compile');
    key(navBtn('compile'), 'ArrowDown');
    expect(getActiveSettingsSection()).toBe('level');
    key(navBtn('level'), 'ArrowUp');
    expect(getActiveSettingsSection()).toBe('compile');
    key(navBtn('compile'), 'Home');
    expect(getActiveSettingsSection()).toBe('level');
  });
});

describe('Settings › Experience Level: Customize, level dots and Based-on/Restore (#66)', () => {
  const levelPanel = (): HTMLElement => document.querySelector<HTMLElement>('[data-settings-panel="level"]')!;
  const customize = (): HTMLDetailsElement => levelPanel().querySelector<HTMLDetailsElement>('#settingsCustomize')!;

  beforeEach(() => {
    initI18n();
    localStorage.removeItem(SETTINGS_STORAGE_KEY);
    settingsStore.reset();
    resetLevelSectionUiState();
    document.body.innerHTML = '<div id="settingsModal" class="modal hidden"><div id="settingsModalBody"></div></div>';
    openSettingsModal('level');
  });

  afterEach(() => {
    closeSettingsModal();
    settingsStore.reset();
    document.body.innerHTML = '';
  });

  it('groups all 12 switches by workspace under a collapsed Customize section without Advanced/Preview tags', () => {
    expect(customize().open).toBe(false);
    const titles = Array.from(customize().querySelectorAll('.settings-group-title')).map((h) => h.textContent);
    expect(titles).toEqual(['Hardware & Pin Mapping', 'Code & Reference', 'Device Workspace', 'Shield PCB', 'Preview']);
    const keys = Array.from(customize().querySelectorAll<HTMLElement>('[data-settings-feature]')).map((b) => b.dataset.settingsFeature);
    expect([...keys].sort()).toEqual([...FEATURE_KEYS].sort());
    expect(levelPanel().querySelector('.settings-tag')).toBeNull();
    expect(levelPanel().querySelector('.settings-base-row')).toBeNull();
    expect(levelPanel().querySelector('[data-settings-preset="professional"] .sp-card-check')).not.toBeNull();
  });

  it('shows per feature in which presets it is on and outlines the base preset', () => {
    settingsStore.applyPreset('intermediate', false);
    openSettingsModal('level');
    for (const key of FEATURE_KEYS) {
      const row = levelPanel().querySelector<HTMLElement>(`[data-feature-row="${key}"]`)!;
      for (const lvl of ['beginner', 'intermediate', 'professional'] as const) {
        const dot = row.querySelector<HTMLElement>(`.settings-lvl-dot[data-lvl="${lvl}"]`)!;
        expect(dot.classList.contains('is-on'), `${key}/${lvl}`).toBe(SKILL_PRESETS[lvl][key]);
        expect(dot.classList.contains('is-base'), `${key}/${lvl} base`).toBe(lvl === 'intermediate');
      }
    }
    const fftDots = levelPanel().querySelector('[data-feature-row="plotterFft"] .settings-lvl-dots')!;
    expect(fftDots.getAttribute('aria-label')).toBe('On in: Professional');
    expect(Array.from(fftDots.children).map((d) => d.textContent)).toEqual(['B', 'I', 'P']);
  });

  it('marks overrides, keeps Customize open, shows "Based on … · n changes" and restores the base preset', () => {
    levelPanel().querySelector<HTMLButtonElement>('[data-settings-preset="beginner"]')!.click();
    customize().open = true;
    levelPanel().querySelector<HTMLButtonElement>('[data-settings-feature="i2cAddressSwitch"]')!.click();

    expect(settingsStore.getPreset()).toBe('custom');
    expect(customize().open).toBe(true);
    const row = levelPanel().querySelector<HTMLElement>('[data-feature-row="i2cAddressSwitch"]')!;
    expect(row.classList.contains('is-override')).toBe(true);
    expect(row.querySelector('.settings-override-tag')?.textContent).toBe('changed');
    expect(levelPanel().querySelectorAll('.settings-row.is-override').length).toBe(1);

    const card = levelPanel().querySelector<HTMLElement>('[data-settings-preset="beginner"]')!;
    expect(card.getAttribute('aria-pressed')).toBe('true');
    expect(card.classList.contains('is-modified')).toBe(true);
    expect(card.querySelector('.sp-card-mod')?.textContent).toBe('+1');
    expect(levelPanel().querySelector('.settings-base-txt')?.textContent).toBe('Based on Beginner · 1 change');

    levelPanel().querySelector<HTMLButtonElement>('[data-settings-feature="optionalPins"]')!.click();
    expect(levelPanel().querySelector('.settings-base-txt')?.textContent).toBe('Based on Beginner · 2 changes');

    levelPanel().querySelector<HTMLButtonElement>('#btnSettingsRestoreBase')!.click();
    expect(settingsStore.getPreset()).toBe('beginner');
    expect(settingsStore.getOverrides()).toEqual([]);
    expect(levelPanel().querySelector('.settings-base-row')).toBeNull();
    expect(levelPanel().querySelectorAll('.settings-row.is-override').length).toBe(0);
    expect(levelPanel().querySelector('[data-settings-preset="beginner"] .sp-card-check')).not.toBeNull();
  });

  it('opens Customize automatically for a customized level but remembers when the user collapses it', () => {
    settingsStore.applyPreset('beginner', false);
    settingsStore.setFeature('plotterFft', true, false);
    openSettingsModal('level');
    expect(customize().open).toBe(true);

    customize().open = false;
    customize().dispatchEvent(new Event('toggle'));
    openSettingsModal('level');
    expect(customize().open).toBe(false);
  });
});
