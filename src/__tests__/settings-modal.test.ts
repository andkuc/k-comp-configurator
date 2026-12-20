// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #65 Regression: Settings modal shell with left section navigation, deep links and the empty-Extensions rule
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initI18n } from '../i18n';
import { appBus, settingsStore } from '../store';
import { SETTINGS_STORAGE_KEY } from '../store/settings';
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
    expect(body().querySelector('.settings-custom-pill')).not.toBeNull();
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
