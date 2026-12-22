// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #81 Mobile shell (≤ 960 px): no workspace dead end via the bottom nav, interim "Workspaces" group in the ⋯ popover
// #82 Desktop focus-mode collapse (kcomp_layout_v2 sc/ic) never blanks the ≤ 960 px panels; prefs stay untouched
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAYOUT_STORAGE_KEY, state } from '../core/state';
import { setLocaleAsync } from '../i18n';
import { settingsStore } from '../store';
import { bindUIEvents, type AppEventDeps } from '../ui/app-events';
import { loadLayoutPrefs, resetLayoutPrefs } from '../ui/chrome-prefs';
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

interface CssRule {
  file: string;
  selector: string;
  body: string;
  /** Enclosing `@media` preludes, outermost first, whitespace-normalised. */
  media: string[];
}

/** Flat list of style rules with their enclosing `@media` blocks; enough for the hand-written partials in src/styles. */
function cssRules(file: string, css: string): CssRule[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: CssRule[] = [];
  const stack: string[] = [];
  let buf = '';
  for (const ch of src) {
    if (ch === '{') {
      stack.push(buf.trim().replace(/\s+/g, ' '));
      buf = '';
    } else if (ch === '}') {
      const prelude = stack.pop() ?? '';
      if (!prelude.startsWith('@')) {
        rules.push({ file, selector: prelude, body: buf, media: stack.filter((p) => p.startsWith('@media')) });
      }
      buf = '';
    } else if (ch === ';' && (stack.length === 0 || stack[stack.length - 1].startsWith('@'))) {
      buf = '';
    } else {
      buf += ch;
    }
  }
  return rules;
}

const STYLES_DIR = resolve(process.cwd(), 'src/styles');
const allRules = (): CssRule[] =>
  readdirSync(STYLES_DIR)
    .filter((f) => f.endsWith('.css'))
    .flatMap((f) => cssRules(f, readFileSync(resolve(STYLES_DIR, f), 'utf-8')));
const selectors = (r: CssRule): string[] => r.selector.split(',').map((s) => s.trim());
const DESKTOP_MEDIA = '@media (min-width: 961px)';
const COLLAPSE_CLASS = /\.(sidebar|inspector)-collapsed\b/;
/** `.sidebar-collapsed .sidebar` / `.inspector-collapsed .inspector`: the panel itself, not its resizer or button. */
const PANEL_TARGET = /\.(sidebar|inspector)-collapsed\s+\.(sidebar|inspector)$/;

describe('#82 focus-mode collapse is scoped to ≥ 961 px (MF-03)', () => {
  it('hides .sidebar / .inspector for a saved collapse state only inside the min-width: 961px block', () => {
    const panelRules = allRules().filter((r) => selectors(r).some((s) => PANEL_TARGET.test(s)));
    expect(panelRules.map((r) => `${r.file} ${r.selector}`)).toEqual([
      '06-usability-info.css .workspace.sidebar-collapsed .sidebar',
      '06-usability-info.css .workspace.inspector-collapsed .inspector'
    ]);
    for (const r of panelRules) {
      expect(r.media, r.selector).toEqual([DESKTOP_MEDIA]);
      // ≥ 961 px unchanged: focus mode still hides the panel there
      expect(r.body, r.selector).toMatch(/display:\s*none/);
    }
  });

  it('keeps every other collapse rule display-neutral for the panels, resizers and buttons', () => {
    const globalCollapse = allRules().filter((r) => COLLAPSE_CLASS.test(r.selector) && !r.media.includes(DESKTOP_MEDIA));
    expect(globalCollapse.length).toBeGreaterThan(0);
    for (const r of globalCollapse) {
      expect(selectors(r).some((s) => PANEL_TARGET.test(s)), r.selector).toBe(false);
      // Only the resizer grip (::after) may be hidden globally; the strips themselves keep their display.
      if (/(^|[\s;])display\s*:/.test(r.body)) {
        expect(selectors(r).every((s) => s.endsWith('::after')), r.selector).toBe(true);
      }
    }
  });

  it('relies on 03-mobile.css hiding both resizers in the ≤ 960 px single-panel layout', () => {
    const hidden = allRules().filter(
      (r) =>
        r.file === '03-mobile.css' &&
        r.media.includes('@media (max-width: 960px)') &&
        /display:\s*none/.test(r.body)
    );
    const hiddenSelectors = hidden.flatMap(selectors);
    expect(hiddenSelectors).toContain('.sidebar-resizer');
    expect(hiddenSelectors).toContain('.inspector-resizer');
  });
});

describe('#82 compact session keeps the saved desktop layout prefs', () => {
  const DESKTOP_PREFS = { sw: 300, iw: 380, ah: 240, sc: true, ic: true, pl: false };
  const storedPrefs = (): unknown => JSON.parse(localStorage.getItem(LAYOUT_STORAGE_KEY) ?? 'null');

  beforeEach(() => {
    resetArchEnv('esp32-s3-devkit');
    settingsStore.applyPreset('professional', false);
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(DESKTOP_PREFS));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetLayoutPrefs();
  });

  it('leaves kcomp_layout_v2 unchanged after a 390 px session and reapplies focus mode on desktop', async () => {
    vi.stubGlobal('innerWidth', 390);
    expect(window.innerWidth).toBe(390);
    loadAppShell();
    initWorkspaceShell();
    bindUIEvents(stubDeps());
    loadLayoutPrefs();

    // Compact session: every panel, a workspace round trip and two prefs writes (pin legend off and on again).
    for (const view of MOBILE_VIEWS) {
      document.querySelector<HTMLElement>(`.mnav-btn[data-mview="${view}"]`)!.click();
      expect(document.body.dataset.mobileView).toBe(view);
    }
    await activateWorkspace('device');
    document.querySelector<HTMLElement>('.mnav-btn[data-mview="parts"]')!.click();
    const legendBtn = document.getElementById('btnPinLegendToggle')!;
    legendBtn.click();
    legendBtn.click();

    expect(storedPrefs()).toEqual(DESKTOP_PREFS);
    expect(state.sidebarCollapsed).toBe(true);
    expect(state.inspectorCollapsed).toBe(true);
    // The classes stay on: the CSS media scope, not the prefs, keeps the panels visible at ≤ 960 px.
    expect(hwMain().classList.contains('sidebar-collapsed')).toBe(true);
    expect(hwMain().classList.contains('inspector-collapsed')).toBe(true);

    // Next start on a desktop viewport: focus mode comes back as saved.
    vi.stubGlobal('innerWidth', 1280);
    loadAppShell();
    state.sidebarCollapsed = false;
    state.inspectorCollapsed = false;
    loadLayoutPrefs();
    expect(hwMain().classList.contains('sidebar-collapsed')).toBe(true);
    expect(hwMain().classList.contains('inspector-collapsed')).toBe(true);
    expect(document.getElementById('btnCollapseSidebar')?.textContent).toBe('▶');
    expect(document.getElementById('btnCollapseInspector')?.textContent).toBe('◀');
    expect(storedPrefs()).toEqual(DESKTOP_PREFS);
  });
});
