// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #81 Mobile shell (≤ 960 px): no workspace dead end via the bottom nav, interim "Workspaces" group in the ⋯ popover
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocaleAsync } from '../i18n';
import { settingsStore } from '../store';
import { bindUIEvents, type AppEventDeps } from '../ui/app-events';
import { WORKSPACES, activateWorkspace, getActiveWorkspace, initWorkspaceShell } from '../workspaces';
import { resetArchEnv } from './helpers/test-env';

const MOBILE_VIEWS = ['board', 'parts', 'wiring', 'code'] as const;

function loadAppShell(): void {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
  document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '');
}

function stubDeps(): AppEventDeps {
  const noop = vi.fn();
  return {
    recomputeAndRender: noop,
    switchBoard: vi.fn(async () => {}),
    openPrintStopSheet: noop,
    openProjectCharterLazy: vi.fn(async () => {}),
    openSvgLibrary: noop,
    openAboutModal: noop,
    openSettingsModal: noop,
    closeSettingsModal: noop,
    exportMasterSvg: noop,
    quickRotateComponent: noop,
    syncCarrierVisuals: noop,
    renderDockedComponentsAndWires: noop,
    resetViewFit: noop,
    applyViewBox: noop,
    setHoveredNet: noop,
    setHwHover: noop,
    flashTarget: noop
  };
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const hwMain = (): HTMLElement => document.getElementById('workspace')!;
const stage = (): HTMLElement => document.getElementById('workspaceStage')!;
const menuIds = (): string[] =>
  Array.from(document.querySelectorAll<HTMLElement>('#mobileWorkspaceSlot [data-mws-id]')).map((el) => el.dataset.mwsId!);
const tabIds = (): string[] =>
  Array.from(document.querySelectorAll<HTMLElement>('#workspaceSwitchSlot [data-ws-id]')).map((el) => el.dataset.wsId!);
const currentIds = (): string[] =>
  Array.from(document.querySelectorAll<HTMLElement>('#mobileWorkspaceSlot [aria-current]')).map((el) => el.dataset.mwsId!);

describe('#81 mobile shell: bottom nav leaves Device/Shield/Program', () => {
  beforeEach(() => {
    resetArchEnv('esp32-s3-devkit');
    settingsStore.applyPreset('professional', false);
    loadAppShell();
    initWorkspaceShell();
    bindUIEvents(stubDeps());
  });

  it('returns from Device to the Hardware Parts panel (MF-02 dead end)', async () => {
    await activateWorkspace('device');
    expect(hwMain().classList.contains('hidden')).toBe(true);

    document.querySelector<HTMLElement>('.mnav-btn[data-mview="parts"]')!.click();

    expect(getActiveWorkspace()).toBe('hardware');
    expect(hwMain().classList.contains('hidden')).toBe(false);
    expect(stage().classList.contains('hidden')).toBe(true);
    expect(document.body.dataset.workspace).toBe('hardware');
    expect(document.body.dataset.mobileView).toBe('parts');
  });

  it('every bottom-nav button leads from every other workspace to the matching Hardware panel', async () => {
    for (const ws of WORKSPACES.filter((w) => w.id !== 'hardware')) {
      for (const view of MOBILE_VIEWS) {
        await activateWorkspace(ws.id);
        expect(getActiveWorkspace()).toBe(ws.id);
        document.querySelector<HTMLElement>(`.mnav-btn[data-mview="${view}"]`)!.click();
        expect(getActiveWorkspace(), `${ws.id} → ${view}`).toBe('hardware');
        expect(hwMain().classList.contains('hidden')).toBe(false);
        expect(document.body.dataset.mobileView).toBe(view);
        expect(document.querySelector('.mnav-btn.active')?.getAttribute('data-mview')).toBe(view);
      }
    }
  });

  it('keeps switching panels inside Hardware without touching the workspace', () => {
    document.querySelector<HTMLElement>('.mnav-btn[data-mview="code"]')!.click();
    expect(getActiveWorkspace()).toBe('hardware');
    expect(document.body.dataset.mobileView).toBe('code');
    expect(hwMain().classList.contains('hidden')).toBe(false);
  });
});

describe('#81 mobile shell: interim "Workspaces" group in the ⋯ popover', () => {
  beforeEach(() => {
    resetArchEnv('esp32-s3-devkit');
    settingsStore.applyPreset('professional', false);
    loadAppShell();
    initWorkspaceShell();
    bindUIEvents(stubDeps());
  });

  it('sits inside the ⋯ popover (#topbarActions) and lists every registered workspace with aria-current on the active one', () => {
    const group = document.querySelector<HTMLElement>('#topbarActions > #mobileWorkspaceSlot');
    expect(group).not.toBeNull();
    expect(group!.classList.contains('hidden')).toBe(false);
    expect(group!.getAttribute('role')).toBe('group');
    expect(document.getElementById(group!.getAttribute('aria-labelledby')!)?.textContent).toBe('Workspaces');
    expect(menuIds()).toEqual(WORKSPACES.map((w) => w.id));
    expect(currentIds()).toEqual(['hardware']);
    expect(group!.querySelector('[data-mws-id="device"] .pm-label')?.textContent).toBe('Device');
  });

  it('switches workspace like the tablist, moves aria-current and closes the ⋯ menu', async () => {
    const menuBtn = document.getElementById('btnMobileMenu')!;
    const menuBox = document.getElementById('topbarActions')!;
    menuBtn.click();
    expect(menuBox.classList.contains('open')).toBe(true);

    document.querySelector<HTMLElement>('#mobileWorkspaceSlot [data-mws-id="device"]')!.click();
    await flush();
    expect(getActiveWorkspace()).toBe('device');
    expect(hwMain().classList.contains('hidden')).toBe(true);
    expect(currentIds()).toEqual(['device']);
    expect(menuBox.classList.contains('open')).toBe(false);
    expect(menuBtn.getAttribute('aria-expanded')).toBe('false');

    document.querySelector<HTMLElement>('#mobileWorkspaceSlot [data-mws-id="hardware"]')!.click();
    await flush();
    expect(getActiveWorkspace()).toBe('hardware');
    expect(hwMain().classList.contains('hidden')).toBe(false);
    expect(currentIds()).toEqual(['hardware']);
  });

  it('applies the same feature gating as the tablist', () => {
    settingsStore.applyPreset('intermediate', false);
    expect(menuIds()).toEqual(tabIds());
    expect(menuIds()).toEqual(['hardware', 'device', 'shield']);
    settingsStore.applyPreset('beginner', false);
    expect(menuIds()).toEqual(['hardware', 'device']);
  });

  it('re-renders the group label and entries on locale change', async () => {
    try {
      await setLocaleAsync('de');
      expect(document.getElementById('mobileWorkspaceLbl')?.textContent).toBe('Arbeitsbereiche');
      expect(document.querySelector('#mobileWorkspaceSlot [data-mws-id="device"] .pm-label')?.textContent).toBe('Gerät');
    } finally {
      await setLocaleAsync('en');
    }
  });
});

describe('#81 desktop (≥ 961 px) stays unchanged', () => {
  it('only shows the ⋯ workspace group inside the ≤ 960 px media block', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/03-mobile.css'), 'utf-8');
    const mobileStart = css.indexOf('@media (max-width: 960px)');
    expect(mobileStart).toBeGreaterThan(0);
    const desktop = css.slice(0, mobileStart);
    expect(desktop).toMatch(/\.mobile-ws-group,[^{]*\{\s*display:\s*none;\s*\}/);
    expect(desktop).not.toMatch(/\.mobile-ws-(group|item)[^,{]*\{[^}]*display:\s*(flex|block)/);
    expect(css.slice(mobileStart)).toMatch(/\.mobile-ws-group\s*\{[^}]*display:\s*flex/);
  });
});
