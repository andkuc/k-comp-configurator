// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Skill-Level Presets, Base Preset + Overrides (#64), Feature Gating, Font Scales & CSS Typography Token Contract (v0.4.3, split from architecture.test.ts in #53)
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { state } from '../core/state';
import { SKILL_PRESETS, UI_SCALE_FACTORS, settingsStore } from '../store';
import { SETTINGS_STORAGE_KEY } from '../store/settings';
import { applyUiScaleToDom } from '../ui/chrome-prefs';
import { renderCatalogList } from '../ui/inspector';
import { getActiveWorkspace, initWorkspaceShell, setActiveWorkspace } from '../workspaces';
import { getShieldSkillCapabilities } from '../workspaces/views/shield/skill-capabilities';
import { resetArchEnv } from './helpers/test-env';

describe('Skill-Level Presets & Granular Feature Settings (v0.4.3)', () => {
  beforeEach(() => resetArchEnv('esp32-s3-devkit'));

  it('defaults to Professional preset, switches presets cleanly, and auto-detects Custom vs exact preset matches', () => {
    expect(settingsStore.getPreset()).toBe('professional');
    expect(settingsStore.getFeature('optionalPins')).toBe(true);
    expect(settingsStore.getFeature('powerRailSwitch')).toBe(true);
    expect(settingsStore.getFeature('i2cAddressSwitch')).toBe(true);
    expect(settingsStore.getFeature('plotterFft')).toBe(true);
    expect(settingsStore.getFeature('shieldWorkspace')).toBe(true);
    expect(settingsStore.getFeature('discreteCircuits')).toBe(true);
    expect(settingsStore.getFeature('previewWorkspaces')).toBe(true);
    expect(settingsStore.getFeature('codeProfiles')).toBe(true);
    expect(settingsStore.getFeature('deviceWorkspace')).toBe(true);

    // Beginner hides advanced pin, power, address, FFT, Shield PCB, Discrete Circuits & preview controls for a clutter-free start
    settingsStore.applyPreset('beginner', false);
    expect(settingsStore.getPreset()).toBe('beginner');
    expect(settingsStore.getFeature('optionalPins')).toBe(false);
    expect(settingsStore.getFeature('powerRailSwitch')).toBe(false);
    expect(settingsStore.getFeature('i2cAddressSwitch')).toBe(false);
    expect(settingsStore.getFeature('plotterFft')).toBe(false);
    expect(settingsStore.getFeature('shieldWorkspace')).toBe(false);
    expect(settingsStore.getFeature('discreteCircuits')).toBe(false);
    expect(settingsStore.getFeature('previewWorkspaces')).toBe(false);
    expect(settingsStore.getFeature('deviceWorkspace')).toBe(true);

    // Intermediate unlocks optional pins, I2C address switcher & Shield PCB Editor without Discrete Circuits, power rail, FFT or Program preview
    settingsStore.applyPreset('intermediate', false);
    expect(settingsStore.getPreset()).toBe('intermediate');
    expect(settingsStore.getFeature('optionalPins')).toBe(true);
    expect(settingsStore.getFeature('i2cAddressSwitch')).toBe(true);
    expect(settingsStore.getFeature('shieldWorkspace')).toBe(true);
    expect(settingsStore.getFeature('discreteCircuits')).toBe(false);
    expect(settingsStore.getFeature('previewWorkspaces')).toBe(false);
    expect(settingsStore.getFeature('powerRailSwitch')).toBe(false);
    expect(settingsStore.getFeature('plotterFft')).toBe(false);

    // Flipping an individual toggle transitions preset to 'custom'
    settingsStore.setFeature('plotterFft', true, false);
    expect(settingsStore.getPreset()).toBe('custom');
    expect(settingsStore.getFeature('plotterFft')).toBe(true);
  });

  it('gates Workspace tabs in the topbar switcher across Beginner, Intermediate & Professional presets', () => {
    initWorkspaceShell();
    const getTabIds = () =>
      Array.from(document.querySelectorAll<HTMLElement>('#workspaceSwitchSlot [data-ws-id]')).map((el) => el.dataset.wsId);

    // Professional default shows all 4 workspace tabs (including Program preview)
    expect(getTabIds()).toEqual(['hardware', 'program', 'device', 'shield']);

    // Intermediate graduates Shield PCB while keeping Program v0.6 preview hidden
    settingsStore.applyPreset('intermediate', false);
    expect(getTabIds()).toEqual(['hardware', 'device', 'shield']);

    // Beginner hides Shield PCB & Program preview so topbar stays compact on small monitors
    settingsStore.applyPreset('beginner', false);
    expect(getTabIds()).toEqual(['hardware', 'device']);

    // Disabling Shield PCB while active returns safely to Hardware
    settingsStore.applyPreset('intermediate', false);
    setActiveWorkspace('shield');
    settingsStore.setFeature('shieldWorkspace', false, false);
    expect(getActiveWorkspace()).toBe('hardware');

    // Disabling Device while active returns safely to Hardware
    setActiveWorkspace('device');
    settingsStore.setFeature('deviceWorkspace', false, false);
    expect(getActiveWorkspace()).toBe('hardware');
  });

  it('persists and restores uiFontScale & codeFontScale (86%-130%, 2% steps), migrates legacy uiScale, and syncs DOM CSS vars', () => {
    localStorage.removeItem(SETTINGS_STORAGE_KEY);
    settingsStore.reset();
    expect(settingsStore.getUiFontScale()).toBe(1);
    expect(settingsStore.getCodeFontScale()).toBe(1);

    // Independent UI (106%) and Code (124%) scales with 2% snapping & bounds clamping
    settingsStore.setUiFontScale(1.061);
    settingsStore.setCodeFontScale(1.24);
    expect(settingsStore.getUiFontScale()).toBe(1.06);
    expect(settingsStore.getCodeFontScale()).toBe(1.24);

    applyUiScaleToDom();
    expect(document.documentElement.style.getPropertyValue('--ui-font-scale')).toBe('1.06');
    expect(document.documentElement.style.getPropertyValue('--code-font-scale')).toBe('1.24');
    expect(document.documentElement.getAttribute('data-ui-scale')).toBe('custom');

    // Persisted in localStorage and restored on init()
    settingsStore.reset();
    settingsStore.init();
    expect(settingsStore.getUiFontScale()).toBe(1.06);
    expect(settingsStore.getCodeFontScale()).toBe(1.24);

    // Clamping at boundaries (0.5 -> 0.86, 2.0 -> 1.30) and preset tag detection
    settingsStore.setUiFontScale(0.5);
    settingsStore.setCodeFontScale(2.0);
    expect(settingsStore.getUiFontScale()).toBe(0.86);
    expect(settingsStore.getCodeFontScale()).toBe(1.3);

    settingsStore.setUiFontScale(UI_SCALE_FACTORS.large);
    applyUiScaleToDom();
    expect(document.documentElement.getAttribute('data-ui-scale')).toBe('large');

    // Legacy `uiScale` string migrates cleanly, invalid values safely fall back to 1
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ uiScale: 'compact', codeFontScale: 'broken' }));
    settingsStore.reset();
    settingsStore.init();
    expect(settingsStore.getUiFontScale()).toBe(UI_SCALE_FACTORS.compact);
    expect(settingsStore.getCodeFontScale()).toBe(1);
    localStorage.removeItem(SETTINGS_STORAGE_KEY);
  });

  it('keeps the CSS typography token contract: SSOT tokens defined in 01-base-layout.css and no font-size below 10px', () => {
    const stylesDir = resolve(process.cwd(), 'src/styles');
    const baseCss = readFileSync(join(stylesDir, '01-base-layout.css'), 'utf-8');
    for (const token of ['--ui-font-scale', '--code-font-scale', '--fs-2xs', '--fs-xs', '--fs-sm', '--fs-md', '--fs-lg', '--fs-xl', '--fs-2xl', '--fs-code']) {
      expect(baseCss, `Missing typography token ${token} in 01-base-layout.css`).toContain(`${token}:`);
    }

    // No rogue tiny (< 10px) font-size literals in any CSS partial (readability floor; .dev-caret is the only exception)
    const cssFiles = readdirSync(stylesDir).filter((f) => f.endsWith('.css') && f !== 'style.css');
    const rogueTiny: string[] = [];
    for (const f of cssFiles) {
      const lines = readFileSync(join(stylesDir, f), 'utf-8').split(/\r?\n/);
      let sel = '';
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes('{')) sel = lines[i].split('{')[0].trim();
        const m = lines[i].match(/font-size\s*:\s*([0-9.]+)px/);
        if (m && parseFloat(m[1]) < 10 && !sel.includes('.dev-caret')) {
          rogueTiny.push(`${f}:${i + 1} (${m[1]}px)`);
        }
      }
    }
    expect(rogueTiny).toEqual([]);
  });
});

describe('Base Preset + Overrides: one extra switch never changes the experience level (#64)', () => {
  beforeEach(() => {
    resetArchEnv('kcomp-v2');
    localStorage.removeItem(SETTINGS_STORAGE_KEY);
    settingsStore.reset();
  });
  afterEach(() => {
    localStorage.removeItem(SETTINGS_STORAGE_KEY);
    settingsStore.reset();
  });

  it('keeps the base preset through feature overrides, reports them and restores the base on demand', () => {
    settingsStore.applyPreset('beginner', false);
    expect(settingsStore.getBasePreset()).toBe('beginner');
    expect(settingsStore.getOverrides()).toEqual([]);

    settingsStore.setFeature('i2cAddressSwitch', true, false);
    expect(settingsStore.getPreset()).toBe('custom');
    expect(settingsStore.getBasePreset()).toBe('beginner');
    expect(settingsStore.getOverrides()).toEqual(['i2cAddressSwitch']);
    expect(settingsStore.get().basePreset).toBe('beginner');

    // Toggling until the flags equal another preset still keeps the chosen base level
    for (const k of ['optionalPins', 'advancedWireTools', 'powerSources', 'shieldWorkspace'] as const) settingsStore.setFeature(k, true, false);
    expect(settingsStore.get().features).toEqual(SKILL_PRESETS.intermediate);
    expect(settingsStore.getPreset()).toBe('custom');
    expect(settingsStore.getBasePreset()).toBe('beginner');

    // Undoing every override brings the label back without a preset click
    for (const k of ['i2cAddressSwitch', 'optionalPins', 'advancedWireTools', 'powerSources', 'shieldWorkspace'] as const) settingsStore.setFeature(k, false, false);
    expect(settingsStore.getPreset()).toBe('beginner');

    settingsStore.setFeature('plotterFft', true, false);
    settingsStore.restoreBasePreset(false);
    expect(settingsStore.getPreset()).toBe('beginner');
    expect(settingsStore.getOverrides()).toEqual([]);
  });

  it('gives a customized Beginner the Beginner Shield tools and catalog, not the Professional ones', () => {
    settingsStore.applyPreset('beginner', false);
    settingsStore.setFeature('i2cAddressSwitch', true, false);
    expect(getShieldSkillCapabilities(settingsStore.getBasePreset()).isBeginner).toBe(true);

    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    document.body.innerHTML = html.slice(html.indexOf('<main'), html.lastIndexOf('</div>') + 6);
    state.category = 'All';
    state.search = '';
    renderCatalogList();
    // K-Comp V2 Beginner hides external duplicates of onboard peripherals (#40) — also after a single override
    expect(document.querySelector('#catalogList .cat-item[data-add="oled-ssd1306"]')).toBeNull();
    expect(document.querySelectorAll('#catalogList .cat-item').length).toBeGreaterThan(0);
  });

  it('persists basePreset and migrates legacy kcomp_settings_v1 entries', () => {
    const load = (stored: unknown) => {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(stored));
      settingsStore.reset();
      settingsStore.init();
      return { preset: settingsStore.getPreset(), base: settingsStore.getBasePreset(), overrides: settingsStore.getOverrides() };
    };

    // Round trip: a customized Beginner is stored with its base level
    settingsStore.applyPreset('beginner');
    settingsStore.setFeature('plotterFft', true);
    expect(JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || '{}').basePreset).toBe('beginner');
    settingsStore.reset();
    settingsStore.init();
    expect(settingsStore.getBasePreset()).toBe('beginner');
    expect(settingsStore.getOverrides()).toEqual(['plotterFft']);

    // Legacy named preset becomes the base
    expect(load({ preset: 'intermediate', features: { ...SKILL_PRESETS.intermediate } })).toEqual({ preset: 'intermediate', base: 'intermediate', overrides: [] });

    // Legacy "custom" takes the nearest preset by differing flags
    expect(load({ preset: 'custom', features: { ...SKILL_PRESETS.beginner, i2cAddressSwitch: true } }))
      .toEqual({ preset: 'custom', base: 'beginner', overrides: ['i2cAddressSwitch'] });

    // Beginner + 3 of the 5 flags that Intermediate adds is nearer to Intermediate
    const between = { ...SKILL_PRESETS.beginner, optionalPins: true, i2cAddressSwitch: true, powerSources: true };
    expect(load({ preset: 'custom', features: between })).toEqual({ preset: 'custom', base: 'intermediate', overrides: ['advancedWireTools', 'shieldWorkspace'] });

    // Ties go to the higher level: 2 flags of Intermediate and 3 of Professional are 5 away from Beginner and from Professional
    const tie = { ...SKILL_PRESETS.beginner, optionalPins: true, i2cAddressSwitch: true, powerRailSwitch: true, discreteCircuits: true, codeProfiles: true };
    expect(load({ preset: 'custom', features: tie }).base).toBe('professional');

    // Stored basePreset wins over the label
    expect(load({ preset: 'custom', basePreset: 'intermediate', features: { ...SKILL_PRESETS.intermediate, plotterFft: true } }))
      .toEqual({ preset: 'custom', base: 'intermediate', overrides: ['plotterFft'] });
  });
});
