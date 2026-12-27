// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #54 C3 Self-contained WorkspaceDescriptor: feature gating, module loading and the live dot come from the descriptor row
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FEATURE_KEYS } from '../store/settings-types';
import { setLocale } from '../i18n';
import { settingsStore } from '../store';
import {
  WORKSPACES,
  activateWorkspace,
  getActiveWorkspace,
  initWorkspaceShell,
  registerWorkspaceLoader,
  renderActiveWorkspaceStage,
  renderWorkspaceSwitcher,
  resetWorkspaceShell,
  setActiveWorkspace,
  type WorkspaceDescriptor,
  type WorkspaceId,
  type WorkspaceModule
} from '../workspaces';
import { openWorkspaceSheet } from '../workspaces/workspace-sheet';
import { closeSheet } from '../ui/layout/sheet';
import { resetArchEnv } from './helpers/test-env';

const tabIds = (): string[] =>
  Array.from(document.querySelectorAll<HTMLElement>('#workspaceSwitchSlot [data-ws-id]')).map((el) => el.dataset.wsId!);
const stageText = (): string => document.getElementById('workspaceStage')!.textContent ?? '';
const byId = (id: WorkspaceId): WorkspaceDescriptor => WORKSPACES.find((w) => w.id === id)!;

function fakeModule(id: WorkspaceId, text: string): WorkspaceModule {
  return {
    id,
    mount: (container) => { container.textContent = text; },
    unmount: vi.fn()
  };
}

describe('#54 C3 workspace descriptors', () => {
  beforeEach(() => {
    resetArchEnv('esp32-s3-devkit');
    settingsStore.applyPreset('professional', false);
  });
  afterEach(() => {
    resetWorkspaceShell();
    document.body.innerHTML = '';
  });

  it('declares a feature flag and a loader for every workspace except Hardware', () => {
    for (const w of WORKSPACES) {
      if (w.id === 'hardware') {
        expect(w.featureKey).toBeUndefined();
        expect(w.load).toBeUndefined();
        continue;
      }
      expect(FEATURE_KEYS, w.id).toContain(w.featureKey);
      expect(w.load, w.id).toBeTypeOf('function');
    }
    const gated = WORKSPACES.map((w) => w.featureKey).filter(Boolean);
    expect(new Set(gated).size).toBe(gated.length);
  });

  it('creates Program and Device synchronously and Shield behind a dynamic import, each with its own id', async () => {
    for (const id of ['program', 'device'] as const) {
      const mod = byId(id).load!();
      expect(mod, id).not.toBeInstanceOf(Promise);
      expect((mod as WorkspaceModule).id).toBe(id);
    }
    const lazy = byId('shield').load!();
    expect(lazy).toBeInstanceOf(Promise);
    expect((await lazy).id).toBe('shield');
  });

  it('leaves a workspace for Hardware as soon as its own feature is switched off, and only then', async () => {
    initWorkspaceShell();
    for (const w of WORKSPACES.filter((d) => d.featureKey)) {
      settingsStore.applyPreset('professional', false);
      await activateWorkspace(w.id);
      for (const other of WORKSPACES.filter((d) => d.featureKey && d.id !== w.id)) {
        settingsStore.setFeature(other.featureKey!, false, false);
      }
      expect(getActiveWorkspace(), w.id).toBe(w.id);
      settingsStore.setFeature(w.featureKey!, false, false);
      expect(getActiveWorkspace(), w.id).toBe('hardware');
      expect(tabIds()).toEqual(['hardware']);
    }
  });

  it('keeps an active workspace in the switcher while its feature is off (opened through ?ws=)', () => {
    settingsStore.applyPreset('beginner', false);
    initWorkspaceShell();
    expect(tabIds()).toEqual(['hardware', 'device']);
    setActiveWorkspace('program');
    expect(tabIds()).toEqual(['hardware', 'program', 'device']);
  });

  it('keeps one module per workspace across switches and lets a registered loader replace load()', async () => {
    const load = vi.fn(async () => fakeModule('shield', 'replacement'));
    registerWorkspaceLoader('shield', load);
    initWorkspaceShell();
    await activateWorkspace('shield');
    expect(stageText()).toBe('replacement');
    setActiveWorkspace('hardware');
    await activateWorkspace('shield');
    expect(load).toHaveBeenCalledTimes(1);
  });

  describe('when loading a lazy workspace fails', () => {
    /** Fails until `online`; gives up failing after ten calls, so a load loop ends the test instead of hanging it. */
    const flakyLoader = () => {
      const link = { online: false };
      const load = vi.fn(async (): Promise<WorkspaceModule> => {
        if (!link.online && load.mock.calls.length <= 10) throw new Error('chunk not found');
        return fakeModule('shield', 'shield view');
      });
      return { link, load };
    };
    const retry = (): HTMLElement | null => document.querySelector<HTMLElement>('#workspaceStage [data-ws-retry]');
    const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

    beforeEach(() => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      initWorkspaceShell();
    });
    afterEach(() => vi.restoreAllMocks());

    it('tries once, says so and does not start again by itself', async () => {
      const { load } = flakyLoader();
      registerWorkspaceLoader('shield', load);
      await activateWorkspace('shield');
      await settle();
      expect(load).toHaveBeenCalledTimes(1);
      expect(getActiveWorkspace()).toBe('shield');
      expect(stageText()).toContain('Shield PCB could not be loaded.');
      expect(retry()).not.toBeNull();
      // Every project change redraws the stage; that must not count as a new attempt.
      renderActiveWorkspaceStage();
      renderActiveWorkspaceStage();
      await settle();
      expect(load).toHaveBeenCalledTimes(1);
      expect(stageText()).toContain('Shield PCB could not be loaded.');
    });

    it('ends the loading card of a start in that workspace the same way (?ws=)', async () => {
      const { load } = flakyLoader();
      registerWorkspaceLoader('shield', load);
      setActiveWorkspace('shield');
      expect(stageText()).toContain('Loading');
      await settle();
      expect(load).toHaveBeenCalledTimes(1);
      expect(retry()).not.toBeNull();
    });

    it('loads on "Try again" and on a new click on the tab', async () => {
      for (const again of [() => retry()!.click(), () => document.querySelector<HTMLElement>('[data-ws-id="shield"]')!.click()]) {
        resetWorkspaceShell();
        initWorkspaceShell();
        const { link, load } = flakyLoader();
        registerWorkspaceLoader('shield', load);
        await activateWorkspace('shield');
        again();
        await settle();
        expect(load, 'still offline: one more attempt, no loop').toHaveBeenCalledTimes(2);
        link.online = true;
        again();
        await settle();
        expect(load).toHaveBeenCalledTimes(3);
        expect(stageText()).toBe('shield view');
      }
    });

    it('leaves the other workspaces usable: the previous view is mounted again, Hardware is one click away', async () => {
      const { load } = flakyLoader();
      const device = fakeModule('device', 'device view');
      device.onProjectChange = vi.fn();
      registerWorkspaceLoader('device', () => device);
      registerWorkspaceLoader('shield', load);
      await activateWorkspace('device');
      await activateWorkspace('shield');
      expect(device.unmount).toHaveBeenCalledTimes(1);
      await activateWorkspace('device');
      expect(stageText()).toBe('device view');

      await activateWorkspace('shield');
      document.querySelector<HTMLElement>('#workspaceStage [data-ws-back]')!.click();
      await settle();
      expect(getActiveWorkspace()).toBe('hardware');
      expect(document.getElementById('workspaceStage')!.classList.contains('hidden')).toBe(true);
    });
  });

  it('registers a further workspace by its descriptor row alone', () => {
    const load = vi.fn(() => fakeModule('enclosure' as WorkspaceId, 'enclosure view'));
    let live = false;
    const row: WorkspaceDescriptor = {
      id: 'enclosure' as WorkspaceId,
      icon: '▣',
      labelKey: 'ws.shield',
      titleKey: 'ws.shieldTitle',
      status: 'active',
      featureKey: 'plotterFft',
      load,
      isLive: () => live,
      mobile: { support: { compact: 'full', medium: 'full' }, sections: [] }
    };
    WORKSPACES.push(row);
    try {
      initWorkspaceShell();
      expect(tabIds()).toEqual(['hardware', 'program', 'device', 'shield', 'enclosure']);
      expect(load).not.toHaveBeenCalled();

      setActiveWorkspace('enclosure');
      expect(stageText()).toBe('enclosure view');
      expect(document.querySelector('[data-ws-id="enclosure"] .ws-live-dot')).toBeNull();
      live = true;
      renderWorkspaceSwitcher();
      expect(document.querySelector('[data-ws-id="enclosure"] .ws-live-dot')).not.toBeNull();

      settingsStore.setFeature('plotterFft', false, false);
      expect(getActiveWorkspace()).toBe('hardware');
      expect(tabIds()).not.toContain('enclosure');
    } finally {
      WORKSPACES.splice(WORKSPACES.indexOf(row), 1);
    }
  });

  it.each(['en', 'de', 'sq'])('names the target version of the descriptor in the view, the tab and the sheet, not one of its own (#99, %s)', async (lang) => {
    const row = byId('program');
    const planned = row.targetVersion!;
    setLocale(lang);
    initWorkspaceShell();
    try {
      for (const version of [planned, 'v9.8']) {
        row.targetVersion = version;
        resetWorkspaceShell();
        renderWorkspaceSwitcher();
        await activateWorkspace('program');
        openWorkspaceSheet([row], 'hardware', () => {});
        const shown = [
          document.querySelector('#workspaceStage .ws-pill-tag')!.textContent!,
          document.querySelector<HTMLElement>('#workspaceSwitchSlot [data-ws-id="program"]')!.title,
          document.querySelector('.sheet-item-sub')!.textContent!
        ];
        closeSheet();
        for (const text of shown) expect(text.match(/v\d+\.\d+/g), text).toEqual([version]);
      }
    } finally {
      row.targetVersion = planned;
      setLocale('en');
    }
  });

  it('keeps the shell free of per-workspace cases', () => {
    const shell = readFileSync(resolve(process.cwd(), 'src/workspaces/shell.ts'), 'utf-8').replace(/\/\/.*$/gm, '');
    const ids = WORKSPACES.map((w) => w.id).filter((id) => id !== 'hardware');
    expect(ids.filter((id) => new RegExp(`['"]${id}['"]`).test(shell))).toEqual([]);
    expect(shell).not.toMatch(/views\//);
  });
});
