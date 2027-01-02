// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #213 What the app reads from the address and the storage of the browser, also when the storage is switched off or full
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectInitialBoardId, detectInitialCarrier, getBoardById } from '../boards';
import { detectInitialLocale } from '../i18n/index';
import { readStored, readStoredObject, readUrlParam, removeAllStored, removeStored, writeStored } from '../platform/browser';
import { letGo } from '../services/let-go';
import { settingsStore } from '../store';
import { uiSessionStore } from '../store/ui-session';
import { initAutoSave, initTheme, isAutoSaveEnabled, loadLayoutPrefs } from '../ui/chrome-prefs';
import { clearKcompBrowserData } from '../ui/modals/settings/project-section';
import { detectInitialWorkspaceId } from '../workspaces/registry';
import { loadPersistedGridConfig } from '../workspaces/views/shield/session-viewport';

const open = (search: string): void => window.history.replaceState(null, '', `/${search}`);

/** The browser does not let the page have its storage: even asking for it throws. */
function blockStorage(): void {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    vi.spyOn(window, name, 'get').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
  }
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); open(''); });
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); sessionStorage.clear(); open(''); });

describe('the address', () => {
  it('gives a parameter in small letters without spaces, the first one of several names, and nothing for one that is missing', () => {
    open('?board=%20ESP32-S3&preset=Pro&level=');
    expect(readUrlParam('board')).toBe('esp32-s3');
    expect(readUrlParam('level', 'preset')).toBe('pro');
    expect(readUrlParam('theme')).toBe('');
  });

  it('says what the app starts with', () => {
    open('?board=esp32-s3-devkit&carrier=off&lang=DE&theme=white&autosave=on&ws=device');
    expect([detectInitialBoardId(), detectInitialCarrier(getBoardById('esp32-s3-devkit')!)]).toEqual(['esp32-s3-devkit', false]);
    expect([detectInitialLocale(), detectInitialWorkspaceId()]).toEqual(['de', 'device']);
    initTheme();
    initAutoSave();
    expect([uiSessionStore.get().theme, isAutoSaveEnabled()]).toEqual(['light', true]);
  });

  it('with a board, a language or a workspace nobody knows the app starts as usual', () => {
    const usual = [detectInitialBoardId(), detectInitialLocale(), detectInitialWorkspaceId()];
    open('?board=x&lang=x&ws=x');
    expect([detectInitialBoardId(), detectInitialLocale(), detectInitialWorkspaceId()]).toEqual(usual);
  });
});

describe('the storage', () => {
  it('keeps the two kinds apart and removes only what starts with the prefix', () => {
    expect([writeStored('kcomp_a', '1'), writeStored('kcomp_a', '2', 'session'), writeStored('other', '3')]).toEqual([true, true, true]);
    expect([readStored('kcomp_a'), readStored('kcomp_a', 'session'), readStored('kcomp_b')]).toEqual(['1', '2', null]);
    removeStored('kcomp_a', 'session');
    expect([readStored('kcomp_a'), readStored('kcomp_a', 'session')]).toEqual(['1', null]);
    writeStored('kcomp_c', '4', 'session');
    expect(removeAllStored('kcomp_')).toEqual(['kcomp_a', 'kcomp_c']);
    expect(readStored('other')).toBe('3');
  });

  it.each(['{broken', '7', '"text"', 'null', ''])('a stored object that reads %j counts as missing', (text) => {
    localStorage.setItem('kcomp_x', text);
    expect(readStoredObject('kcomp_x')).toBeNull();
  });

  it('says when something was not stored', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    expect(writeStored('kcomp_x', '1')).toBe(false);
  });

  it('switched off it is empty, and the app starts with what it starts with on a new computer', () => {
    const start = (): unknown => {
      initTheme();
      initAutoSave();
      loadLayoutPrefs();
      const { theme, sidebarCollapsed, inspectorCollapsed } = uiSessionStore.get();
      return [detectInitialLocale(), settingsStore.init(), theme, isAutoSaveEnabled(), sidebarCollapsed, inspectorCollapsed, loadPersistedGridConfig()];
    };
    const fresh = start();
    blockStorage();
    expect(start()).toEqual(fresh);
    expect([readStored('kcomp_x'), readStoredObject('kcomp_x'), writeStored('kcomp_x', '1'), clearKcompBrowserData()]).toEqual([null, null, false, []]);
    expect(() => removeStored('kcomp_x')).not.toThrow();
  });
});

describe('letGo()', () => {
  it('runs at once, waits for the end, and an error of a port that is gone stops nobody', async () => {
    const steps: string[] = [];
    const ending = letGo(async () => { steps.push('begins'); await Promise.resolve(); steps.push('ends'); });
    expect(steps).toEqual(['begins']);
    await ending;
    expect(steps).toEqual(['begins', 'ends']);
    await expect(letGo(() => { throw new Error('unplugged'); })).resolves.toBeUndefined();
    await expect(letGo(() => Promise.reject(new Error('unplugged')))).resolves.toBeUndefined();
  });
});
