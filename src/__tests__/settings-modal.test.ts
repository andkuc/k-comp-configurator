// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #65/#66/#67/#68 Regression: Settings modal shell (section navigation, deep links, empty-Extensions rule), Experience Level, Display (theme & language),
// Compile (collapsed add form), Project (Auto-Save, layout reset, clear local data), per-section resets and the level badge
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAutoSaveDraft, scheduleAutoSave } from '../core/persistence';
import { state } from '../core/state';
import { getLocale, initI18n, setLocale } from '../i18n';
import { appBus, settingsStore } from '../store';
import { FEATURE_KEYS, SETTINGS_STORAGE_KEY, SKILL_PRESETS } from '../store/settings';
import { applyThemeToDom, resetLayoutPrefs } from '../ui/chrome-prefs';
import { resetLevelSectionUiState } from '../ui/modals/settings/level-section';
import { applyFeatureSettingsToDom } from '../ui/topbar-chrome';
import { closeSettingsModal, getActiveSettingsSection, openSettingsModal } from '../ui/modals/settings';
import { clearKcompBrowserData, setReloadHandlerForTests } from '../ui/modals/settings/project-section';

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
      .toEqual(['level', 'display', 'compile', 'project', 'extensions']);
    expect(visiblePanels()).toEqual(['level']);
    expect(navBtn('level').getAttribute('aria-selected')).toBe('true');
    expect(panel('level').getAttribute('aria-labelledby')).toBe('settingsTab-level');

    // Every section keeps its existing content (moved unchanged)
    expect(panel('level').querySelectorAll('[data-settings-preset]').length).toBe(3);
    expect(panel('level').querySelectorAll('[data-settings-feature]').length).toBe(13);
    expect(panel('display').querySelectorAll('[data-scale-row]').length).toBe(2);
    expect(panel('compile').querySelector('#settingsCompilerAddForm')).not.toBeNull();
    expect(panel('project').querySelector('#settingsAutoSaveSwitch')).not.toBeNull();
    expect(body().querySelector('#btnSettingsResetDefault')).toBeNull();

    navBtn('display').click();
    expect(visiblePanels()).toEqual(['display']);
    expect(navBtn('display').getAttribute('aria-selected')).toBe('true');
    expect(navBtn('level').tabIndex).toBe(-1);
    expect(getActiveSettingsSection()).toBe('display');
  });

  it('switches sections in place so a half-typed compile server URL survives', () => {
    navBtn('compile').click();
    body().querySelector<HTMLButtonElement>('#btnSettingsCompilerAddToggle')!.click();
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
    expect(getActiveSettingsSection()).toBe('project');
    key(navBtn('project'), 'ArrowDown');
    expect(getActiveSettingsSection()).toBe('level');
    key(navBtn('level'), 'ArrowUp');
    expect(getActiveSettingsSection()).toBe('project');
    key(navBtn('project'), 'ArrowUp');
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

  it('shows per feature in which presets it is on', () => {
    settingsStore.applyPreset('intermediate', false);
    openSettingsModal('level');
    for (const key of FEATURE_KEYS) {
      const row = levelPanel().querySelector<HTMLElement>(`[data-feature-row="${key}"]`)!;
      for (const lvl of ['beginner', 'intermediate', 'professional'] as const) {
        const dot = row.querySelector<HTMLElement>(`.settings-lvl-dot[data-lvl="${lvl}"]`)!;
        expect(dot.classList.contains('is-on'), `${key}/${lvl}`).toBe(SKILL_PRESETS[lvl][key]);
      }
    }
    const fftDots = levelPanel().querySelector('[data-feature-row="plotterFft"] .settings-lvl-dots')!;
    expect(fftDots.getAttribute('aria-label')).toBe('On in: Professional');
    expect(Array.from(fftDots.children).map((d) => d.textContent)).toEqual(['🌱', '🔧', '🚀']);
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
    expect(levelPanel().querySelector('.settings-base-row > span')?.textContent).toBe('Based on Beginner · 1 change');

    levelPanel().querySelector<HTMLButtonElement>('[data-settings-feature="optionalPins"]')!.click();
    expect(levelPanel().querySelector('.settings-base-row > span')?.textContent).toBe('Based on Beginner · 2 changes');

    levelPanel().querySelector<HTMLButtonElement>('#btnSettingsRestoreBase')!.click();
    expect(settingsStore.getPreset()).toBe('beginner');
    expect(settingsStore.getOverrides()).toEqual([]);
    expect(levelPanel().querySelector('.settings-base-row')).toBeNull();
    expect(levelPanel().querySelectorAll('.settings-row.is-override').length).toBe(0);
    expect(levelPanel().querySelector('[data-settings-preset="beginner"] .sp-card-check')).not.toBeNull();
  });

  it('keeps the toggled switch under the pointer and focused when the re-render shifts the layout', () => {
    // jsdom has no layout: simulate a scrollable panel where the "Based on …" row (50px) pushes the rows down
    const scrollTops = new WeakMap<Element, number>();
    Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
      configurable: true,
      get(this: HTMLElement) { return scrollTops.get(this) ?? 0; },
      set(this: HTMLElement, v: number) { scrollTops.set(this, v); }
    });
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const scroller = document.querySelector<HTMLElement>('.settings-panels');
      const shift = document.querySelector('.settings-base-row') ? 50 : 0;
      const top = this.matches('[data-feature-row]') ? 300 + shift - (scroller?.scrollTop ?? 0) : 0;
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    try {
      customize().open = true;
      document.querySelector<HTMLElement>('.settings-panels')!.scrollTop = 120;
      const rowTop = (): number => levelPanel().querySelector<HTMLElement>('[data-feature-row="i2cAddressSwitch"]')!.getBoundingClientRect().top;
      const before = rowTop();

      levelPanel().querySelector<HTMLButtonElement>('[data-settings-feature="i2cAddressSwitch"]')!.click();
      expect(levelPanel().querySelector('.settings-base-row')).not.toBeNull();
      expect(document.querySelector<HTMLElement>('.settings-panels')!.scrollTop).toBe(170);
      expect(rowTop()).toBe(before);
      expect((document.activeElement as HTMLElement | null)?.dataset.settingsFeature).toBe('i2cAddressSwitch');

      // Clicking the same spot again toggles the same feature back (and the "Based on …" row disappears)
      levelPanel().querySelector<HTMLButtonElement>('[data-settings-feature="i2cAddressSwitch"]')!.click();
      expect(settingsStore.getOverrides()).toEqual([]);
      expect(rowTop()).toBe(before);
    } finally {
      rectSpy.mockRestore();
      delete (HTMLElement.prototype as { scrollTop?: number }).scrollTop;
    }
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

describe('Settings › Display: theme & language next to the text sizes (#67)', () => {
  const displayPanel = (): HTMLElement => document.querySelector<HTMLElement>('[data-settings-panel="display"]')!;
  let unsubs: Array<() => void> = [];

  beforeEach(() => {
    initI18n();
    settingsStore.reset();
    applyThemeToDom('dark');
    document.body.innerHTML = '<div id="settingsModal" class="modal hidden"><div id="settingsModalBody"></div></div>';
    openSettingsModal('display');
  });

  afterEach(() => {
    for (const u of unsubs) u();
    unsubs = [];
    setLocale('en');
    applyThemeToDom('dark');
    closeSettingsModal();
    document.body.innerHTML = '';
  });

  it('puts Appearance & Language above the two text-size rows', () => {
    const titles = Array.from(displayPanel().querySelectorAll('.settings-group-title')).map((h) => h.textContent);
    expect(titles).toEqual(['Appearance & Language', 'Text Size & Readability']);
    expect(displayPanel().querySelectorAll('[data-settings-theme]').length).toBe(2);
    expect(Array.from(displayPanel().querySelectorAll<HTMLElement>('[data-settings-lang]')).map((b) => b.dataset.settingsLang)).toEqual(['en', 'de', 'sq']);
    expect(displayPanel().querySelector('[data-settings-lang="en"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(displayPanel().querySelectorAll('[data-scale-row]').length).toBe(2);
  });

  it('switches the theme through the shared ui:setTheme bus event and reflects it in place', () => {
    const requested: string[] = [];
    unsubs.push(appBus.on('ui:setTheme', ({ theme }) => {
      requested.push(theme);
      applyThemeToDom(theme);
    }));
    expect(displayPanel().querySelector('[data-settings-theme="dark"]')?.getAttribute('aria-pressed')).toBe('true');

    displayPanel().querySelector<HTMLButtonElement>('[data-settings-theme="light"]')!.click();
    expect(requested).toEqual(['light']);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(displayPanel().querySelector('[data-settings-theme="light"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(displayPanel().querySelector('[data-settings-theme="dark"]')?.classList.contains('active')).toBe(false);
  });

  it('switches the interface language and announces it, ignoring a click on the active language', async () => {
    const toasts: string[] = [];
    unsubs.push(appBus.on('ui:toast', ({ msg }) => toasts.push(msg)));

    displayPanel().querySelector<HTMLButtonElement>('[data-settings-lang="en"]')!.click();
    await Promise.resolve();
    expect(toasts).toEqual([]);

    displayPanel().querySelector<HTMLButtonElement>('[data-settings-lang="de"]')!.click();
    await vi.waitFor(() => expect(getLocale()).toBe('de'));
    await vi.waitFor(() => expect(toasts.length).toBe(1));
    expect(toasts[0]).toContain('Deutsch');
  });
});

describe('Project-menu level badge shows the base level with "*" for changes (#66)', () => {
  beforeEach(() => {
    initI18n();
    settingsStore.reset();
    document.body.innerHTML = '<span id="menuSettingsBadge"></span>';
  });
  afterEach(() => {
    settingsStore.reset();
    document.body.innerHTML = '';
  });

  it('renders Beginner → Beginner* with a "Based on" tooltip and back', () => {
    const badge = () => document.getElementById('menuSettingsBadge')!;
    applyFeatureSettingsToDom();
    expect(badge().textContent).toBe('Pro');
    expect(badge().title).toBe('Professional');

    settingsStore.applyPreset('beginner', false);
    applyFeatureSettingsToDom();
    expect(badge().textContent).toBe('Beginner');

    settingsStore.setFeature('plotterFft', true, false);
    applyFeatureSettingsToDom();
    expect(badge().textContent).toBe('Beginner*');
    expect(badge().title).toBe('Based on Beginner · 1 change');

    settingsStore.restoreBasePreset(false);
    applyFeatureSettingsToDom();
    expect(badge().textContent).toBe('Beginner');
  });
});

describe('Settings › Compile, Project and per-section resets (#68)', () => {
  const sec = (id: string): HTMLElement => document.querySelector<HTMLElement>(`[data-settings-panel="${id}"]`)!;
  let unsubs: Array<() => void> = [];

  beforeEach(() => {
    initI18n();
    localStorage.clear();
    sessionStorage.clear();
    settingsStore.reset();
    resetLevelSectionUiState();
    document.body.innerHTML = '<div id="settingsModal" class="modal hidden"><div id="settingsModalBody"></div></div>';
  });

  afterEach(() => {
    for (const u of unsubs) u();
    unsubs = [];
    vi.restoreAllMocks();
    vi.useRealTimers();
    setReloadHandlerForTests(() => window.location.reload());
    closeSettingsModal();
    settingsStore.reset();
    localStorage.clear();
    sessionStorage.clear();
    document.body.innerHTML = '';
  });

  it('keeps the add-server form collapsed until asked, closes it after a valid add and keeps it open on an invalid URL', () => {
    openSettingsModal('compile');
    const form = () => sec('compile').querySelector<HTMLFormElement>('#settingsCompilerAddForm')!;
    const toggle = () => sec('compile').querySelector<HTMLButtonElement>('#btnSettingsCompilerAddToggle')!;
    expect(form().classList.contains('hidden')).toBe(true);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');

    toggle().click();
    expect(form().classList.contains('hidden')).toBe(false);
    expect(toggle().classList.contains('hidden')).toBe(true);
    expect(document.activeElement).toBe(sec('compile').querySelector('#settingsCompilerUrl'));

    sec('compile').querySelector<HTMLInputElement>('#settingsCompilerUrl')!.value = 'not a url';
    form().dispatchEvent(new Event('submit', { cancelable: true }));
    expect(form().classList.contains('hidden')).toBe(false);
    expect(sec('compile').querySelector('.settings-srv-form-err')).not.toBeNull();

    sec('compile').querySelector<HTMLInputElement>('#settingsCompilerUrl')!.value = 'http://192.168.0.20:8787';
    form().dispatchEvent(new Event('submit', { cancelable: true }));
    expect(settingsStore.getCompilerServers().map((s) => s.url)).toContain('http://192.168.0.20:8787');
    expect(form().classList.contains('hidden')).toBe(true);
    expect(toggle().classList.contains('hidden')).toBe(false);

    // Reopening the modal starts collapsed again
    toggle().click();
    closeSettingsModal();
    openSettingsModal('compile');
    expect(form().classList.contains('hidden')).toBe(true);
  });

  it('toggles Auto-Save through the shared ui:setAutoSave bus event', () => {
    const prev = state.autoSaveEnabled;
    state.autoSaveEnabled = true;
    const requested: boolean[] = [];
    unsubs.push(appBus.on('ui:setAutoSave', ({ enabled }) => {
      requested.push(enabled);
      state.autoSaveEnabled = enabled;
    }));
    openSettingsModal('project');
    const sw = () => sec('project').querySelector<HTMLButtonElement>('#settingsAutoSaveSwitch')!;
    expect(sw().getAttribute('aria-checked')).toBe('true');
    sw().click();
    expect(requested).toEqual([false]);
    expect(sw().getAttribute('aria-checked')).toBe('false');
    expect(getActiveSettingsSection()).toBe('project');
    state.autoSaveEnabled = prev;
  });

  it('resets the panel layout: stored widths, CSS sizes and collapsed panels', () => {
    localStorage.setItem('kcomp_layout_v2', JSON.stringify({ sidebarW: 400 }));
    document.documentElement.style.setProperty('--sidebar-w', '400px');
    document.documentElement.style.setProperty('--inspector-w', '500px');
    state.sidebarCollapsed = true;
    state.inspectorCollapsed = true;
    const toasts: string[] = [];
    unsubs.push(appBus.on('ui:toast', ({ msg }) => toasts.push(msg)));

    openSettingsModal('project');
    sec('project').querySelector<HTMLButtonElement>('#btnSettingsResetLayout')!.click();
    expect(localStorage.getItem('kcomp_layout_v2')).toBeNull();
    expect(document.documentElement.style.getPropertyValue('--sidebar-w')).toBe('');
    expect(document.documentElement.style.getPropertyValue('--inspector-w')).toBe('');
    expect(state.sidebarCollapsed).toBe(false);
    expect(state.inspectorCollapsed).toBe(false);
    expect(toasts).toEqual(['Panel layout reset']);
    resetLayoutPrefs();
  });

  it('clears only kcomp_* browser data after confirmation and reloads; a cancelled confirm changes nothing', () => {
    localStorage.setItem('kcomp_settings_v1', '{}');
    localStorage.setItem('kcomp_autosave_v1', '{}');
    localStorage.setItem('other_app_key', 'keep');
    sessionStorage.setItem('kcomp_session', 'x');
    const reload = vi.fn();
    setReloadHandlerForTests(reload);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    openSettingsModal('project');
    sec('project').querySelector<HTMLButtonElement>('#btnSettingsClearData')!.click();
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('kcomp_settings_v1')).toBe('{}');
    expect(reload).not.toHaveBeenCalled();

    confirmSpy.mockReturnValue(true);
    sec('project').querySelector<HTMLButtonElement>('#btnSettingsClearData')!.click();
    expect(localStorage.getItem('kcomp_settings_v1')).toBeNull();
    expect(localStorage.getItem('kcomp_autosave_v1')).toBeNull();
    expect(sessionStorage.getItem('kcomp_session')).toBeNull();
    expect(localStorage.getItem('other_app_key')).toBe('keep');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(clearKcompBrowserData()).toEqual([]);
  });

  it('cancels a pending debounced Auto-Save write when the draft is cleared (no draft reappears)', () => {
    vi.useFakeTimers();
    const prev = { boot: state.bootComplete, auto: state.autoSaveEnabled };
    state.bootComplete = true;
    state.autoSaveEnabled = true;
    scheduleAutoSave();
    expect(vi.getTimerCount()).toBe(1);
    clearAutoSaveDraft();
    expect(vi.getTimerCount()).toBe(0);
    state.bootComplete = prev.boot;
    state.autoSaveEnabled = prev.auto;
  });

  it('replaces the global footer reset with a level reset and a text-size reset that leave the other section alone', () => {
    settingsStore.applyPreset('beginner', false);
    settingsStore.setFeature('plotterFft', true, false);
    const bigUi = settingsStore.setUiFontScale(1.25, false).uiFontScale;
    expect(bigUi).toBeGreaterThan(1);
    openSettingsModal('level');
    const levelBtn = () => sec('level').querySelector<HTMLButtonElement>('#btnSettingsResetLevel')!;
    expect(levelBtn().textContent).toContain('Reset to default level (Professional)');
    expect(levelBtn().disabled).toBe(false);
    levelBtn().click();
    expect(settingsStore.getPreset()).toBe('professional');
    expect(settingsStore.get().uiFontScale).toBe(bigUi);
    expect(levelBtn().disabled).toBe(true);

    const textBtn = () => sec('display').querySelector<HTMLButtonElement>('#btnSettingsResetTextSizes')!;
    expect(textBtn().disabled).toBe(false);
    textBtn().click();
    expect(settingsStore.get().uiFontScale).toBe(1);
    expect(settingsStore.get().codeFontScale).toBe(1);
    expect(textBtn().disabled).toBe(true);
    expect(settingsStore.getPreset()).toBe('professional');
  });
});
