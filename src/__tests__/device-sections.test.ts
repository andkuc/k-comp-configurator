// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #94 Device sections below the desktop width: which panes Monitor / Plotter / Flash show at which size, where each
// control lives, that Flash stays open without USB, and that the desktop page keeps its own view switch.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deviceSession } from '../services';
import { settingsStore, uiSessionStore } from '../store';
import {
  DEVICE_SECTIONS, isDeviceSection, resolveDeviceLayout, sectionForViewMode, type DeviceLayoutInput
} from '../workspaces/views/device/device-sections';
import { WORKSPACES, activateWorkspace, initWorkspaceShell, resetWorkspaceShell } from '../workspaces';
import { element, valueAt } from './helpers/css-cascade';
import { resetArchEnv } from './helpers/test-env';
import { until } from './helpers/waiting';

const stage = (): HTMLElement => document.getElementById('workspaceStage')!;
const shell = (): HTMLElement => stage().querySelector<HTMLElement>('.dev-workspace-shell')!;
const layout = (): string => /mode-(\w+)/.exec(stage().querySelector('#devBodyGrid')!.className)![1];
const tap = (section: string): void => document.querySelector<HTMLElement>(`#mobileNav [data-section="${section}"]`)!.click();
const viewButton = (mode: string): HTMLElement => stage().querySelector<HTMLElement>(`[data-dev-view-mode="${mode}"]`)!;
function resizeTo(width: number, height = 900): void {
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', height);
  window.dispatchEvent(new Event('resize'));
}
async function openDevice(width: number, height = 900): Promise<void> {
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', height);
  resetArchEnv('kcomp-v2');
  uiSessionStore.patch({ workspaceSections: {} });
  settingsStore.applyPreset('professional', false);
  document.body.insertAdjacentHTML('beforeend', '<div id="workspaceBanner" class="hidden"></div><nav id="mobileNav"></nav>');
  initWorkspaceShell();
  await activateWorkspace('device');
}

afterEach(async () => {
  await deviceSession.resetForTests();
  resetWorkspaceShell();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('#94 layout of a section', () => {
  const at = (input: Partial<DeviceLayoutInput>): string =>
    resolveDeviceLayout({ size: 'compact', short: false, section: 'monitor', desktopMode: 'split', ...input });

  it('shows one section at a time on compact widths and in landscape', () => {
    for (const section of DEVICE_SECTIONS) {
      expect(at({ section })).toBe(section);
      expect(at({ section, size: 'medium', short: true })).toBe(section);
    }
  });

  it('keeps the plotter below the monitor on medium widths; Plotter and Flash stay alone', () => {
    expect(DEVICE_SECTIONS.map((section) => at({ section, size: 'medium' }))).toEqual(['split', 'plotter', 'flash']);
  });

  it('leaves the desktop to its own view switch, whatever section was open', () => {
    for (const desktopMode of ['monitor', 'split', 'plotter'] as const) {
      for (const section of DEVICE_SECTIONS) expect(at({ size: 'expanded', section, desktopMode })).toBe(desktopMode);
    }
  });

  it('knows exactly the sections the registry declares', () => {
    const declared = WORKSPACES.find((w) => w.id === 'device')!.mobile;
    expect(declared.sections.map((s) => s.id)).toEqual([...DEVICE_SECTIONS]);
    expect(declared.sections.every((s) => isDeviceSection(s.id))).toBe(true);
    expect(isDeviceSection('split')).toBe(false);
    expect((['monitor', 'split', 'plotter'] as const).map(sectionForViewMode)).toEqual(['monitor', 'monitor', 'plotter']);
  });
});

describe('#94 Device page below the desktop width', () => {
  it('starts with the monitor and follows the bottom nav', async () => {
    await openDevice(390);
    expect([layout(), shell().dataset.devSection]).toEqual(['monitor', 'monitor']);
    tap('flash');
    expect([layout(), shell().dataset.devSection]).toEqual(['flash', 'flash']);
    tap('plotter');
    expect([layout(), shell().dataset.devSection]).toEqual(['plotter', 'plotter']);
  });

  it('follows the window: size classes, and `short` inside one class (split screen)', async () => {
    await openDevice(390);
    const seen = ([[600, 960], [768, 1024], [768, 480], [768, 1024], [1023, 768], [599, 900]] as const).map(([w, h]) => {
      resizeTo(w, h);
      return layout();
    });
    expect(seen).toEqual(['split', 'split', 'monitor', 'split', 'split', 'monitor']);
  });

  it('gives the desktop its page back: Split at the start, its own choice later, no section attribute', async () => {
    await openDevice(390);
    tap('flash');
    resizeTo(1024);
    expect([layout(), shell().hasAttribute('data-dev-section')]).toEqual(['split', false]);
    viewButton('plotter').click();
    expect(layout()).toBe('plotter');
    expect(viewButton('plotter').getAttribute('aria-pressed')).toBe('true');
    resizeTo(390);
    expect(shell().dataset.devSection, 'the pane chosen on the desktop').toBe('plotter');
    tap('monitor');
    resizeTo(1440);
    expect(layout(), 'a section never changes the desktop mode').toBe('plotter');
  });

  it('keeps Flash open without USB: every section is enabled, and flashing into the Demo Stream works', async () => {
    expect('serial' in navigator || 'usb' in navigator).toBe(false);
    await openDevice(390);
    expect(document.querySelectorAll('#mobileNav [data-section]')).toHaveLength(3);
    expect(document.querySelectorAll('#mobileNav [aria-disabled]')).toHaveLength(0);
    tap('flash');
    expect(shell().dataset.devSection).toBe('flash');
    const flashFile = stage().querySelector<HTMLButtonElement>('#btnDevFlashFile')!;
    expect(flashFile.disabled, 'needs USB or the Demo Stream').toBe(true);
    stage().querySelector<HTMLButtonElement>('#btnDevSim')!.click();
    await until(() => expect(flashFile.disabled).toBe(false));
  });
});

describe('#94 what each section shows (CSS)', () => {
  const ROOT = 'html body[data-workspace="device"] section#workspaceStage.workspace-stage';
  /** An element of the page while `section` is open. The desktop has no attribute, but a stale one must not matter. */
  const inShell = (section: string, path: string) => element(`${ROOT} div.dev-workspace-shell[data-dev-section="${section}"] ${path}`);
  const MOBILE = [360, 390, 412, 600, 768, 844, 1023];
  const hidden = (section: string, path: string, width: number): boolean => valueAt(inShell(section, path), 'display', width) === 'none';

  beforeEach(async () => { await openDevice(390); });

  /** Path of a real element of the page, so a renamed class or a moved panel fails here. */
  function pathOf(sel: string): string {
    const parts: string[] = [];
    for (let el = shell().querySelector<HTMLElement>(sel)!; el !== shell(); el = el.parentElement!) {
      const classes = Array.from(el.classList).filter((c) => c !== 'hidden' && !c.startsWith('mode-')).map((c) => `.${c}`).join('');
      const group = el.dataset.devGroup ? `[data-dev-group="${el.dataset.devGroup}"]` : '';
      parts.unshift(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${classes}${group}`);
    }
    return parts.join(' ');
  }

  it('has the firmware tools in Flash only, Pause and Clear with the live data only', () => {
    for (const w of MOBILE) {
      for (const sel of ['.dev-tb-fw', '#devUploadPanel', '#devExtProgBanner', '#devMpFwBanner', '#devCompilePanel', '#devSelfTestPanel']) {
        expect(DEVICE_SECTIONS.map((s) => hidden(s, pathOf(sel), w)), `${sel} at ${w}px`).toEqual([true, true, false]);
      }
      expect(DEVICE_SECTIONS.map((s) => hidden(s, pathOf('.dev-tb-view'), w)), `${w}px`).toEqual([false, false, true]);
      expect(DEVICE_SECTIONS.map((s) => hidden(s, pathOf('.dev-view-switch'), w)), `${w}px`).toEqual([true, true, true]);
    }
  });

  it('keeps connection, errors, the link confirmation and a running upload in every section', () => {
    for (const w of MOBILE) {
      for (const sel of ['[data-dev-group="conn"]', '#devErrorBanner', '#devCompilerUrlBanner', '#devFlashBanner']) {
        expect(DEVICE_SECTIONS.some((s) => hidden(s, pathOf(sel), w)), `${sel} at ${w}px`).toBe(false);
      }
    }
  });

  it('breaks a long address in the hint of a `?compiler=` link inside its box (#171)', () => {
    for (const w of [...MOBILE, 1440]) expect(valueAt(inShell('flash', pathOf('#devPendingCompilerUrl')), 'overflow-wrap', w), `${w}px`).toBe('anywhere');
  });

  it('shows the log with filter and export below the flash tools, without plotter and send bar', () => {
    const inGrid = (path: string): string => path.replace('.dev-body-grid', '.dev-body-grid.mode-flash');
    for (const w of MOBILE) {
      for (const sel of ['#devPlotterPane', '#devSendForm', '#devQuickSendRow']) expect(hidden('flash', inGrid(pathOf(sel)), w), sel).toBe(true);
      for (const sel of ['#devLogViewport', '#devFilterInput', '#btnDevExportLog']) expect(hidden('flash', inGrid(pathOf(sel)), w), sel).toBe(false);
    }
  });

  it('wraps the flash message, so "Press RESET now" is readable on a phone', () => {
    const msg = pathOf('#devFlashMsg');
    for (const w of MOBILE) expect(valueAt(inShell('flash', msg), 'white-space', w), `${w}px`).toBe('normal');
    expect(valueAt(inShell('flash', msg), 'white-space', 1024)).toBe('nowrap');
  });

  it('hides nothing on the desktop, not even with a stale section', () => {
    for (const w of [1024, 1440]) {
      for (const sel of ['.dev-tb-fw', '.dev-tb-view', '.dev-view-switch', '#devUploadPanel', '#devSendForm', '#devPlotterPane', '.dev-next-hint']) {
        expect(DEVICE_SECTIONS.some((s) => hidden(s, pathOf(sel), w)), `${sel} at ${w}px`).toBe(false);
      }
    }
  });
});
