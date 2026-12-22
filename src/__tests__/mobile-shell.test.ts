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

const PHONE_MEDIA = '@media (max-width: 960px)';
/** Rules in cascade order (style.css imports the partials 01–08 alphabetically). */
const cascade = (): CssRule[] =>
  readdirSync(STYLES_DIR)
    .filter((f) => f.endsWith('.css'))
    .sort()
    .flatMap((f) => cssRules(f, readFileSync(resolve(STYLES_DIR, f), 'utf-8')));
/** `{ property: value }` of a rule body (last declaration wins, like the browser). */
const declarations = (r: CssRule): Record<string, string> =>
  Object.fromEntries(
    r.body
      .split(';')
      .map((d) => [d.slice(0, d.indexOf(':')).trim().toLowerCase(), d.slice(d.indexOf(':') + 1).trim()])
      .filter(([p]) => p.length > 0)
  );
/** [ids, classes + attributes + pseudo-classes, types]; enough for the hand-written partials. */
function specificity(selector: string): [number, number, number] {
  const s = selector.replace(/::[\w-]+/g, '');
  const ids = s.match(/#[\w-]+/g)?.length ?? 0;
  const classes =
    (s.match(/\.[\w-]+/g)?.length ?? 0) +
    (s.match(/\[[^\]]*\]/g)?.length ?? 0) +
    (s.match(/:(?!not\(|is\(|has\(|where\()[\w-]+/g)?.length ?? 0);
  const types = s.replace(/\[[^\]]*\]|[#.:][\w-]+/g, ' ').match(/(^|[\s>+~(])[a-z][\w-]*/gi)?.length ?? 0;
  return [ids, classes, types];
}
const beats = (a: [number, number, number], b: [number, number, number]): number =>
  a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const LONGHANDS: Record<string, string[]> = {
  flex: ['flex-grow', 'flex-shrink', 'flex-basis'],
  padding: ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'],
  margin: ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'],
  gap: ['row-gap', 'column-gap']
};
const overlaps = (a: string, b: string): boolean =>
  a === b || Boolean(LONGHANDS[a]?.includes(b)) || Boolean(LONGHANDS[b]?.includes(a));
/** A state-free selector whose subject (last compound) carries `key`, e.g. `.board-select` but not `:focus`. */
const targets = (selector: string, key: string): boolean => {
  const subject = selector.trim().split(/[\s>+~]+/).pop() ?? '';
  return !subject.includes(':') && new RegExp(`${key.replace(/[.#]/g, '\\$&')}(?![\\w-])`).test(subject);
};
/** Media blocks that also apply in the phone layout (no desktop or print scope). */
const appliesOnPhones = (r: CssRule): boolean => r.media.every((m) => !/min-width|print/.test(m));
const evalClamp = (value: string, vw: number): number => {
  const m = value.match(/^clamp\(\s*([\d.]+)px\s*,\s*([\d.]+)vw\s*-\s*([\d.]+)px\s*,\s*([\d.]+)px\s*\)$/);
  if (!m) throw new Error(`unexpected clamp(): ${value}`);
  const [min, slope, offset, max] = m.slice(1).map(Number);
  return Math.min(max, Math.max(min, (slope * vw) / 100 - offset));
};

describe('#84 compact topbar at ≤ 960 px (MF-04)', () => {
  const COMPACT = [
    { file: '03-mobile.css', selector: '.topbar .brand', keys: ['.brand'] },
    { file: '03-mobile.css', selector: '.topbar .topbar-controls', keys: ['.topbar-controls'] },
    { file: '03-mobile.css', selector: '.topbar-controls #presetSelect', keys: ['#presetSelect', '.select-ctrl'] },
    { file: '04-workbench-themes.css', selector: '.brand .project-name-input', keys: ['.project-name-input', '#projectNameInput'] },
    { file: '07-multiboard-charter.css', selector: '.brand .board-select', keys: ['.board-select', '#boardSelect', '.select-ctrl'] }
  ];
  const compactRule = (file: string, selector: string): CssRule => {
    const found = cascade().filter((r) => r.file === file && r.selector === selector && r.media.join() === PHONE_MEDIA);
    expect(found, `${file} ${selector}`).toHaveLength(1);
    return found[0];
  };

  it('wins the cascade for every sizing property, also over the global desktop topbar block in 08-workspaces.css', () => {
    const rules = cascade();
    for (const { file, selector, keys } of COMPACT) {
      const own = compactRule(file, selector);
      const ownIndex = rules.findIndex((r) => r.file === own.file && r.selector === own.selector && r.body === own.body);
      const ownSpec = specificity(selector);
      const ownProps = Object.keys(declarations(own));
      rules.forEach((rival, index) => {
        if (index === ownIndex || !appliesOnPhones(rival)) return;
        const rivalSelectors = selectors(rival).filter((s) => keys.some((k) => targets(s, k)));
        for (const rivalSelector of rivalSelectors) {
          for (const prop of Object.keys(declarations(rival)).filter((p) => ownProps.some((o) => overlaps(o, p)))) {
            const order = beats(ownSpec, specificity(rivalSelector)) || ownIndex - index;
            expect(order > 0, `${file} "${selector}" loses ${prop} to ${rival.file} "${rivalSelector}"`).toBe(true);
          }
        }
      });
    }
  });

  it('keeps the controls at their size and lets the project name take the rest (min-width: 0 + ellipsis)', () => {
    expect(declarations(compactRule('03-mobile.css', '.topbar .topbar-controls')).flex).toBe('none');
    expect(declarations(compactRule('03-mobile.css', '.topbar .brand'))['min-width']).toBe('0');
    const name = declarations(compactRule('04-workbench-themes.css', '.brand .project-name-input'));
    expect(name.flex).toBe('1 1 0');
    expect(name['min-width']).toBe('0');
    expect(name['text-overflow']).toBe('ellipsis');
  });

  it('makes the board and preset selects compact below 400 px and grows them back to their former width', () => {
    const board = declarations(compactRule('07-multiboard-charter.css', '.brand .board-select'));
    const preset = declarations(compactRule('03-mobile.css', '.topbar-controls #presetSelect'));
    for (const [decl, compact, full] of [[board, 60, 118], [preset, 64, 130]] as const) {
      expect(decl['min-width']).toBe('0');
      expect(decl['text-overflow']).toBe('ellipsis');
      for (const vw of [360, 390, 400]) expect(evalClamp(decl.width, vw)).toBe(compact);
      expect(evalClamp(decl.width, 412)).toBeLessThan(compact + 5);
      expect(evalClamp(decl.width, 960)).toBe(full);
    }
  });
});

describe('#84 ⋯ and help popovers fit between topbar and bottom nav (MF-05, MF-19)', () => {
  const POPOVER_VARS = ['--topbar-h', '--mobile-nav-h', '--popover-max-h'];
  const phoneRule = (file: string, selector: string): Record<string, string> => {
    const found = cascade().filter((r) => r.file === file && r.selector === selector && r.media.join() === PHONE_MEDIA);
    expect(found, `${file} ${selector}`).toHaveLength(1);
    return declarations(found[0]);
  };
  const zIndexOf = (file: string, selector: string, media: string[] = []): number => {
    const r = cascade().find((x) => x.file === file && x.selector === selector && x.media.join() === media.join());
    expect(r, `${file} ${selector}`).toBeDefined();
    return Number(declarations(r!)['z-index']);
  };

  it('derives --popover-max-h from 100dvh, the topbar and nav heights and both safe areas, in the phone layout only', () => {
    const root = phoneRule('03-mobile.css', ':root');
    expect(root['--popover-max-h']).toMatch(/^calc\(100dvh - var\(--topbar-h\) - var\(--mobile-nav-h\) - \d+px/);
    expect(root['--popover-max-h']).toContain('env(safe-area-inset-top, 0px)');
    expect(root['--popover-max-h']).toContain('env(safe-area-inset-bottom, 0px)');
    expect(phoneRule('03-mobile.css', '.topbar').height).toBe('var(--topbar-h)');
    const definitions = cascade().filter((r) => POPOVER_VARS.some((v) => v in declarations(r)));
    expect(definitions.map((r) => `${r.file} ${r.selector} ${r.media.join()}`)).toEqual([`03-mobile.css :root ${PHONE_MEDIA}`]);
  });

  it('caps both popovers: max-height, internal scroll, overscroll containment and width ≤ 100vw − 16px', () => {
    for (const [file, selector] of [['03-mobile.css', '.topbar-actions'], ['06-usability-info.css', '.shortcuts-popover']]) {
      const d = phoneRule(file, selector);
      expect(d['max-height'], selector).toBe('var(--popover-max-h)');
      expect(d['overflow-y'], selector).toBe('auto');
      expect(d['overscroll-behavior'], selector).toBe('contain');
      expect(d['max-width'], selector).toBe('calc(100vw - 16px)');
    }
    // The capped flex column scrolls instead of squeezing its groups.
    expect(phoneRule('03-mobile.css', '.topbar-actions > *')['flex-shrink']).toBe('0');
  });

  it('lifts the help popover out of the canvas only in the phone layout, above the stage chrome and below the shell', () => {
    const help = phoneRule('06-usability-info.css', '.shortcuts-popover');
    expect(help.position).toBe('fixed');
    expect(help.top).toContain('var(--topbar-h)');
    const lifted = Number(phoneRule('06-usability-info.css', '.zoom-hud-wrap:has(> .shortcuts-popover:not(.hidden))')['z-index']);
    const stageChrome = [
      zIndexOf('06-usability-info.css', '.zoom-hud-wrap'),
      zIndexOf('08-workspaces.css', '.hw-stage-mode-switch'),
      zIndexOf('08-workspaces.css', '.circuit-wire-banner'),
      zIndexOf('02-catalog-inspector.css', '.guided-panel')
    ];
    const shell = [zIndexOf('03-mobile.css', '.topbar', [PHONE_MEDIA]), zIndexOf('03-mobile.css', '.mobile-nav', [PHONE_MEDIA])];
    expect(lifted).toBeGreaterThan(Math.max(...stageChrome));
    expect(lifted).toBeLessThan(Math.min(...shell));
    // ≥ 961 px unchanged: no rule outside the phone block sizes, scrolls or moves either popover.
    const moved = cascade().filter(
      (r) =>
        r.media.join() !== PHONE_MEDIA &&
        selectors(r).some((s) => targets(s, '.shortcuts-popover') || targets(s, '.topbar-actions')) &&
        ['position', 'max-height', 'max-width', 'overflow-y', 'overscroll-behavior'].some((p) => p in declarations(r))
    );
    expect(moved.map((r) => `${r.file} ${r.selector}`)).toEqual([]);
  });
});
