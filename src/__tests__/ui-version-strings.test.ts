// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #63 Regression: UI strings never promise an already shipped release phase, and the unsupported-protocol flash tooltip is version-free.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { KCOMP_V2_BOARD } from '../boards';
import { initI18n, t } from '../i18n';
import de from '../i18n/de';
import en from '../i18n/en';
import sq from '../i18n/sq';
import { deviceSession } from '../services';
import { projectStore } from '../store';
import type { BoardProfile } from '../types';
import type { WorkspaceContext } from '../workspaces';
import { createDeviceFlashControls } from '../workspaces/views/device/device-flash-controls';
import { resetArchEnv } from './helpers/test-env';

type Version = [number, number, number];

function parseVersion(raw: string): Version {
  const [maj = 0, min = 0, patch = 0] = raw.split('.').map((n) => Number.parseInt(n, 10));
  return [maj, min, patch];
}

function isAfter(a: Version, b: Version): boolean {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

describe('Version mentions in UI strings (#63)', () => {
  it('only references roadmap versions after the current package.json release in EN/DE/SQ', () => {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf-8')) as { version: string };
    const current = parseVersion(pkg.version);
    const stale: string[] = [];
    for (const [loc, dict] of [['en', en], ['de', de], ['sq', sq]] as const) {
      for (const [key, value] of Object.entries(dict.strings)) {
        for (const m of value.matchAll(/\bv(\d+\.\d+(?:\.\d+)?)/g)) {
          if (!isAfter(parseVersion(m[1]), current)) stale.push(`${loc}.${key}: "${m[0]}" <= v${pkg.version}`);
        }
      }
    }
    expect(stale).toEqual([]);
  });
});

describe('Device flash tooltip for boards without a browser upload protocol (#63)', () => {
  beforeEach(() => resetArchEnv('kcomp-v2'));

  it('disables the local flash button with a version-free explanation when the board protocol is "none"', () => {
    initI18n();
    const host = document.createElement('div');
    host.innerHTML = '<button id="btnDevFlashFile"></button><input id="devFlashFileInput" type="file">';
    const noProtocolBoard: BoardProfile = {
      ...KCOMP_V2_BOARD,
      flashProfile: KCOMP_V2_BOARD.flashProfile ? { ...KCOMP_V2_BOARD.flashProfile, protocol: 'none' } : undefined,
      targetMeta: KCOMP_V2_BOARD.targetMeta ? { ...KCOMP_V2_BOARD.targetMeta, flashProtocol: 'none' } : undefined
    };
    const derived = { ...projectStore.getDerived(), board: noProtocolBoard };
    const ctx = { t } as unknown as WorkspaceContext;
    const controls = createDeviceFlashControls({
      getHost: () => host,
      getContext: () => ctx,
      getDerived: () => derived,
      updateLiveDom: () => {},
      isCompileActive: () => false
    });

    controls.update(deviceSession.getSnapshot(), derived);

    const btn = host.querySelector<HTMLButtonElement>('#btnDevFlashFile')!;
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe(t('dev.flashUnsupportedBoard'));
    expect(btn.title).not.toMatch(/\bv\d+\.\d+|phase/i);
  });
});
