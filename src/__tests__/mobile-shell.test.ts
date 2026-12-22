// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #81 Mobile shell (≤ 960 px): no workspace dead end via the bottom nav, interim "Workspaces" group in the ⋯ popover
// #82 Desktop focus-mode collapse (kcomp_layout_v2 sc/ic) never blanks the ≤ 960 px panels; prefs stay untouched
// #87 Coarse pointers: tap tokens, one (pointer: coarse) block per partial 03–08, touch sizes at every width
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { state } from '../core/state';
import { setLocaleAsync } from '../i18n';
import { settingsStore } from '../store';
import { bindUIEvents, type AppEventDeps } from '../ui/app-events';
import { LAYOUT_STORAGE_KEY, loadLayoutPrefs, resetLayoutPrefs } from '../ui/chrome-prefs';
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
        // #87: under coarse pointers the touch block raises the font size on purpose (≥ 16 px, never below this rule).
        const touchFont = (p: string): boolean => p === 'font-size' && rival.media.some((m) => /pointer:\s*coarse/.test(m));
        const rivalSelectors = selectors(rival).filter((s) => keys.some((k) => targets(s, k)));
        for (const rivalSelector of rivalSelectors) {
          for (const prop of Object.keys(declarations(rival)).filter((p) => ownProps.some((o) => overlaps(o, p)) && !touchFont(p))) {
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

/** One element of the page as the cascade sees it: simple selectors of the element and of all its ancestors. */
interface CssElement {
  subject: Set<string>;
  ancestors: Set<string>;
}
/** `#id`, `.class`, `[attr]`, `:pseudo`, `tag` and `*` of one compound selector. */
const simples = (compound: string): string[] =>
  compound.match(/#[\w-]+|\.[\w-]+|\[[^\]]*\]|::?[\w-]+(?:\([^)]*\))?|^[a-z][\w-]*|\*/gi) ?? [];
/** `'html body[data-workspace="device"] div.dev-workspace-shell'`: compounds from the root down to the element. */
const element = (chain: string): CssElement => {
  const parts = chain.trim().split(/\s+/);
  return { subject: new Set(simples(parts.pop() ?? '')), ancestors: new Set(parts.flatMap(simples)) };
};
/** Combinators are ignored (descendant ≈ child); state pseudo-classes never match, like `targets()` above. */
const matchesElement = (selector: string, el: CssElement): boolean => {
  const compounds = selector.trim().split(/\s*[>+~]\s*|\s+/).filter(Boolean);
  const subject = compounds.pop() ?? '';
  const within = (compound: string, pool: Set<string>): boolean => {
    const parts = simples(compound);
    return parts.length > 0 && parts.every((p) => p === '*' || (!p.startsWith(':') && pool.has(p)));
  };
  return within(subject, el.subject) && compounds.every((c) => within(c, el.ancestors));
};
/** Media blocks in src/styles only test widths, the pointer, print and reduced motion (default: no preference). */
const mediaAppliesAt = (prelude: string, width: number, coarse: boolean): boolean =>
  !/print|prefers-/.test(prelude) &&
  (coarse || !/pointer:\s*coarse/.test(prelude)) &&
  (!coarse || !/pointer:\s*fine/.test(prelude)) &&
  [...prelude.matchAll(/max-width:\s*(\d+)px/g)].every((m) => width <= Number(m[1])) &&
  [...prelude.matchAll(/min-width:\s*(\d+)px/g)].every((m) => width >= Number(m[1]));
const SHORTHANDS: Record<string, string[]> = {
  overflow: ['overflow-x', 'overflow-y'],
  flex: ['flex-grow', 'flex-shrink', 'flex-basis'],
  inset: ['top', 'right', 'bottom', 'left'],
  border: ['border-width', 'border-style', 'border-color']
};
let parsedCascade: CssRule[] | null = null;
/** The value that wins `prop` for `el` at a viewport `width` (specificity, then source order), or null. */
function valueAt(el: CssElement, prop: string, width: number, { coarse = false } = {}): string | null {
  parsedCascade ??= cascade();
  let best: { value: string; spec: [number, number, number] } | null = null;
  for (const rule of parsedCascade) {
    if (!rule.media.every((m) => mediaAppliesAt(m, width, coarse))) continue;
    const decl = declarations(rule);
    const hit = Object.keys(decl).filter((p) => p === prop || SHORTHANDS[p]?.includes(prop)).pop();
    if (!hit) continue;
    for (const selector of selectors(rule).filter((s) => matchesElement(s, el))) {
      const spec = specificity(selector);
      // Rules come in cascade order, so an equally specific later rule wins.
      if (!best || beats(spec, best.spec) >= 0) best = { value: decl[hit], spec };
    }
  }
  return best?.value ?? null;
}

describe('#85 Device stage scrolls at ≤ 1020 px instead of clipping (MF-06)', () => {
  const ROOT = 'html body[data-workspace="device"] section#workspaceStage.workspace-stage';
  const STAGE = element(ROOT);
  const SHELL = element(`${ROOT} div.dev-workspace-shell`);
  const GRID = element(`${ROOT} div.dev-workspace-shell div#devBodyGrid.dev-body-grid.mode-split`);
  const IN_GRID = `${ROOT} div.dev-workspace-shell div#devBodyGrid.dev-body-grid.mode-split`;
  const MONITOR = element(`${IN_GRID} div.dev-monitor-card`);
  const PLOTTER = element(`${IN_GRID} div#devPlotterPane.dev-plotter-card`);
  const LOG_WRAP = element(`${IN_GRID} div.dev-monitor-card div.dev-log-wrap`);
  const PLOT_WRAP = element(`${IN_GRID} div#devPlotterPane.dev-plotter-card div.dev-plotter-canvas-wrap`);
  const PLOT_LEFT = `${IN_GRID} div#devPlotterPane.dev-plotter-card div.dev-plotter-subbar div.dev-plotter-subbar-left`;
  const PLOT_MODE = element(`${PLOT_LEFT} div.dev-plot-mode-switch button.dev-pmode-btn`);
  const TIMEBASE = element(`${PLOT_LEFT} select#devPlotTimebaseSel.dev-select.dev-select-sm`);
  const SEND_FORM = `${IN_GRID} div.dev-monitor-card form#devSendForm.dev-send-bar`;
  const LINE_ENDING = element(`${SEND_FORM} select#devLineEndingSelect.dev-select`);
  const SEND_INPUT = element(`${SEND_FORM} input#devSendInput.dev-send-input`);
  const TOUCH = { coarse: true };
  const MIN_INPUT_FONT = 'max(16px, var(--fs-md))';
  /** The §1 matrix up to the compact Device breakpoint: phones, tablet portrait, both threshold sides, 961–1020. */
  const COMPACT = [360, 390, 412, 768, 844, 960, 961, 1020];
  const DESKTOP = [1021, 1024, 1440];

  it('lets the stage scroll and the shell grow with its content while still filling the stage', () => {
    for (const w of COMPACT) {
      expect(valueAt(STAGE, 'overflow-y', w), `${w}px`).toBe('auto');
      // A stretched flex item is exactly as tall as the stage; flex-start lets min-height: 100% grow with the content.
      expect(valueAt(STAGE, 'align-items', w), `${w}px`).toBe('flex-start');
      expect(valueAt(SHELL, 'height', w), `${w}px`).toBe('auto');
      expect(valueAt(SHELL, 'min-height', w), `${w}px`).toBe('100%');
    }
  });

  it('sizes the stacked split rows from their panes: no fixed row minimums, the panes keep a min-height', () => {
    for (const w of COMPACT) {
      const rows = valueAt(GRID, 'grid-template-rows', w);
      // auto, not 1fr: in the content-sized grid 1fr makes both rows as tall as the taller pane, which pushed the
      // monitor's send bar below the fold at 360 × 640 once the plotter sub-bar wrapped.
      expect(rows, `${w}px`).toBe('auto auto');
      expect(rows, `${w}px`).not.toMatch(/\dpx|fr/);
      expect(valueAt(GRID, 'grid-template-columns', w), `${w}px`).toBe('1fr');
      // The former row minimums (220 / 240 px) moved onto the panes.
      expect(valueAt(MONITOR, 'min-height', w), `${w}px`).toBe('220px');
      expect(valueAt(PLOTTER, 'min-height', w), `${w}px`).toBe('240px');
    }
  });

  it('never lets the log lines or the plotter bitmap (clientHeight × dpr) size a pane', () => {
    for (const w of COMPACT) {
      expect(valueAt(LOG_WRAP, 'contain', w), `${w}px`).toBe('size');
      expect(valueAt(PLOT_WRAP, 'contain', w), `${w}px`).toBe('size');
      // The plotter keeps its canvas floor, so the content-sized row always holds a usable chart.
      expect(valueAt(PLOT_WRAP, 'min-height', w), `${w}px`).toBe('220px');
    }
  });

  it('gives the controls the scrolling stage makes reachable touch sizes (coarse pointers only; #87 block)', () => {
    // #85 sized these ahead of #87 at ≤ 1020 px; the #87 coarse block in 08 now sizes them at every width.
    for (const w of [...COMPACT, ...DESKTOP]) {
      expect(valueAt(PLOT_MODE, 'min-height', w, TOUCH), `${w}px`).toBe('var(--tap-min)');
      for (const input of [LINE_ENDING, TIMEBASE, SEND_INPUT]) {
        expect(valueAt(input, 'font-size', w, TOUCH), `${w}px`).toBe(MIN_INPUT_FONT);
      }
      // Mouse layouts keep their sizes.
      expect(valueAt(PLOT_MODE, 'height', w), `${w}px`).toBe('20px');
      expect(valueAt(PLOT_MODE, 'min-height', w), `${w}px`).toBeNull();
      expect(valueAt(LINE_ENDING, 'font-size', w), `${w}px`).toBe('var(--fs-sm)');
      expect(valueAt(TIMEBASE, 'font-size', w), `${w}px`).toBe('var(--fs-xs)');
      expect(valueAt(SEND_INPUT, 'font-size', w), `${w}px`).toBe('var(--fs-md)');
    }
  });

  it('leaves the desktop layout ≥ 1021 px unchanged', () => {
    for (const w of DESKTOP) {
      expect(valueAt(STAGE, 'overflow-y', w), `${w}px`).toBe('hidden');
      expect(valueAt(STAGE, 'align-items', w), `${w}px`).toBe('stretch');
      expect(valueAt(SHELL, 'height', w), `${w}px`).toBe('100%');
      expect(valueAt(SHELL, 'min-height', w), `${w}px`).toBe('0');
      expect(valueAt(GRID, 'grid-template-columns', w), `${w}px`).toBe('minmax(320px, 1fr) minmax(360px, 1.15fr)');
      expect(valueAt(GRID, 'grid-template-rows', w), `${w}px`).toBeNull();
      expect(valueAt(MONITOR, 'min-height', w), `${w}px`).toBe('0');
      expect(valueAt(PLOTTER, 'min-height', w), `${w}px`).toBe('0');
      expect(valueAt(LOG_WRAP, 'contain', w), `${w}px`).toBeNull();
      expect(valueAt(PLOT_WRAP, 'contain', w), `${w}px`).toBeNull();
    }
  });
});

describe('#85 Shield ≤ 860 px stays inside the viewport (MF-07)', () => {
  const ROOT = 'html body[data-workspace="shield"] section#workspaceStage.workspace-stage';
  const SHELL_PATH = `${ROOT} div.shield-ws-shell`;
  const STAGE = element(ROOT);
  const SHELL = element(SHELL_PATH);
  const BODY = element(`${SHELL_PATH} div.shield-body`);
  const BODY_COLLAPSED = element(`${SHELL_PATH} div.shield-body.is-bom-collapsed`);
  const RAIL_SLOT = element(`${SHELL_PATH} div.shield-body div.shield-rail-slot[data-shield-rail-slot]`);
  const STEPPER = element(`${SHELL_PATH} div.shield-header-bar div[data-shield-header-slot] div.shield-header-top nav.shield-stepper`);
  const WRAP_PATH = `${SHELL_PATH} div.shield-body div.shield-canvas-wrap.has-cli-open`;
  const CANVAS_WRAP = element(WRAP_PATH);
  const HUD_LAYER = element(`${WRAP_PATH} div.shield-hud-layer[data-shield-hud-slot]`);
  const HUD = element(`${WRAP_PATH} div.shield-hud-layer[data-shield-hud-slot] div.shield-canvas-hud`);
  const CLI_SLOT = element(`${WRAP_PATH} div[data-shield-cli-slot]`);
  const STATUS_SLOT = element(`${WRAP_PATH} div[data-shield-status-slot]`);
  const HUD_BTN = `${WRAP_PATH} div.shield-hud-layer[data-shield-hud-slot] div.shield-canvas-hud button.shield-hud-btn`;
  const ZOOM_IN = element(`${HUD_BTN}[data-act="zoom-in"]`);
  const FIT = element(`${HUD_BTN}[data-act="fit"]`);
  const CLI_ROW = `${WRAP_PATH} div[data-shield-cli-slot] div.shield-cli-bar[data-shield-cli-bar] div.shield-cli-row`;
  const CLI_INPUT = element(`${CLI_ROW} input.shield-cli-input[data-shield-cli-input]`);
  const CLI_AUTOTYPE = element(`${CLI_ROW} button.btn.btn-xs.shield-cli-autotype[data-shield-cli-autotype]`);
  const CLI_CLOSE = element(`${CLI_ROW} button.btn.btn-xs.shield-cli-close[data-shield-cli-close]`);
  const STATUS_BTN = element(`${WRAP_PATH} div[data-shield-status-slot] div.shield-status-hud div.shield-status-left button.shield-status-btn`);
  const TOUCH = { coarse: true };
  /** Phones (portrait and 844×390 landscape), tablet portrait and the breakpoint itself. */
  const COMPACT = [360, 390, 412, 768, 844, 860];
  const WIDER = [861, 960, 961, 1024, 1440];

  it('uses minmax(0, 1fr) and a shrinkable rail slot, so the body is never wider than the stage (grid blowout)', () => {
    for (const w of COMPACT) {
      expect(valueAt(BODY, 'grid-template-columns', w), `${w}px`).toBe('minmax(0, 1fr)');
      expect(valueAt(BODY_COLLAPSED, 'grid-template-columns', w), `${w}px`).toBe('minmax(0, 1fr)');
      expect(valueAt(RAIL_SLOT, 'min-width', w), `${w}px`).toBe('0');
    }
  });

  it('wraps the phase stepper so DE/SQ labels stay inside the viewport', () => {
    for (const w of COMPACT) {
      expect(valueAt(STEPPER, 'flex-wrap', w), `${w}px`).toBe('wrap');
      expect(valueAt(STEPPER, 'max-width', w), `${w}px`).toBe('100%');
    }
  });

  it('scrolls the stretched shell, keeps the canvas row ≥ 320 px and caps palette and inspector rows', () => {
    for (const w of COMPACT) {
      expect(valueAt(SHELL, 'overflow-y', w), `${w}px`).toBe('auto');
      expect(valueAt(SHELL, 'overflow-x', w), `${w}px`).toBe('hidden');
      expect(valueAt(BODY, 'flex-shrink', w), `${w}px`).toBe('0');
      expect(valueAt(BODY_COLLAPSED, 'flex-shrink', w), `${w}px`).toBe('0');
      // Rows: rail · palette · canvas · inspector; without the palette the canvas moves up to row 2.
      expect(valueAt(BODY, 'grid-template-rows', w), `${w}px`).toBe('auto fit-content(160px) minmax(320px, 1fr) fit-content(160px)');
      expect(valueAt(BODY_COLLAPSED, 'grid-template-rows', w), `${w}px`).toBe('auto minmax(320px, 1fr) fit-content(160px)');
      // The 2D/3D canvases size their bitmaps from clientHeight × dpr: their wrap must never size its row.
      expect(valueAt(CANVAS_WRAP, 'contain', w), `${w}px`).toBe('size');
    }
  });

  it('turns the floating HUD into an in-flow strip between canvas and the CLI / status bars', () => {
    for (const w of COMPACT) {
      expect(valueAt(HUD_LAYER, 'display', w), `${w}px`).toBe('contents');
      expect(valueAt(HUD, 'position', w), `${w}px`).toBe('static');
      expect(valueAt(HUD, 'flex-wrap', w), `${w}px`).toBe('wrap');
      expect(valueAt(HUD, 'box-shadow', w), `${w}px`).toBe('none');
      const hudOrder = Number(valueAt(HUD, 'order', w));
      expect(Number(valueAt(CLI_SLOT, 'order', w)), `${w}px`).toBeGreaterThan(hudOrder);
      expect(Number(valueAt(STATUS_SLOT, 'order', w)), `${w}px`).toBeGreaterThan(hudOrder);
    }
  });

  it('gives the HUD, CLI and status controls the scrolling shell makes reachable touch sizes (coarse pointers only; #87 block)', () => {
    // #85 sized these ahead of #87 at ≤ 860 px; the #87 coarse block in 08 now sizes them at every width.
    for (const w of [...COMPACT, ...WIDER]) {
      expect(valueAt(ZOOM_IN, 'min-width', w, TOUCH), `${w}px`).toBe('var(--tap-min)');
      // The whole HUD strip: DE/SQ labels wrap it into two rows, where 23 px buttons lose their spacing allowance.
      for (const btn of [ZOOM_IN, FIT]) expect(valueAt(btn, 'min-height', w, TOUCH), `${w}px`).toBe('var(--tap-min)');
      expect(valueAt(CLI_INPUT, 'font-size', w, TOUCH), `${w}px`).toBe('max(16px, var(--fs-md))');
      expect(valueAt(CLI_AUTOTYPE, 'min-height', w, TOUCH), `${w}px`).toBe('var(--tap-min)');
      expect(valueAt(CLI_CLOSE, 'min-width', w, TOUCH), `${w}px`).toBe('var(--tap-min)');
      expect(valueAt(CLI_CLOSE, 'min-height', w, TOUCH), `${w}px`).toBe('var(--tap-min)');
      expect(valueAt(STATUS_BTN, 'min-height', w, TOUCH), `${w}px`).toBe('var(--tap-min)');
      // Mouse layouts keep their sizes.
      expect(valueAt(FIT, 'height', w), `${w}px`).toBe('23px');
      expect(valueAt(FIT, 'min-height', w), `${w}px`).toBeNull();
      expect(valueAt(CLI_INPUT, 'font-size', w), `${w}px`).toBe('var(--fs-xs)');
      expect(valueAt(CLI_CLOSE, 'min-width', w), `${w}px`).toBe('22px');
      expect(valueAt(STATUS_BTN, 'height', w), `${w}px`).toBe('21px');
      expect(valueAt(STATUS_BTN, 'min-height', w), `${w}px`).toBeNull();
    }
  });

  it('keeps the stage contract that shield-cli-v3 asserts (overflow hidden, align-items stretch) at every width', () => {
    for (const w of [...COMPACT, ...WIDER]) {
      expect(valueAt(STAGE, 'overflow-y', w), `${w}px`).toBe('hidden');
      expect(valueAt(STAGE, 'align-items', w), `${w}px`).toBe('stretch');
    }
  });

  it('leaves the layouts above 860 px unchanged', () => {
    for (const w of WIDER) {
      const wide = w > 1080;
      expect(valueAt(BODY, 'grid-template-columns', w), `${w}px`).toBe(
        wide ? '44px 218px minmax(320px, 1fr) 244px' : '42px 192px minmax(280px, 1fr) 216px'
      );
      expect(valueAt(BODY, 'grid-template-rows', w), `${w}px`).toBeNull();
      expect(valueAt(BODY, 'flex-shrink', w), `${w}px`).toBe('1 1 auto');
      expect(valueAt(RAIL_SLOT, 'min-width', w), `${w}px`).toBeNull();
      expect(valueAt(SHELL, 'overflow-y', w), `${w}px`).toBeNull();
      expect(valueAt(STEPPER, 'flex-wrap', w), `${w}px`).toBeNull();
      expect(valueAt(CANVAS_WRAP, 'contain', w), `${w}px`).toBeNull();
      expect(valueAt(HUD_LAYER, 'display', w), `${w}px`).toBeNull();
      expect(valueAt(HUD, 'position', w), `${w}px`).toBe('absolute');
    }
  });
});

const COARSE_MEDIA = '@media (pointer: coarse)';
/** The partials that end with the #87 coarse block (01 holds the tokens; 02's controls are sized from 03). */
const TOUCH_PARTIALS = [
  '03-mobile.css', '04-workbench-themes.css', '05-blocks-api.css',
  '06-usability-info.css', '07-multiboard-charter.css', '08-workspaces.css'
];
/** Preludes of the top-level blocks of a stylesheet in source order (`@media …`, selectors). */
function topLevelPreludes(css: string): string[] {
  const preludes: string[] = [];
  let depth = 0;
  let buf = '';
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (ch === '{') {
      if (depth === 0) preludes.push(buf.trim().replace(/\s+/g, ' '));
      depth++;
      buf = '';
    } else if (ch === '}') {
      depth--;
      buf = '';
    } else if (ch === ';' && depth === 0) {
      buf = '';
    } else {
      buf += ch;
    }
  }
  return preludes;
}
const readStyle = (file: string): string => readFileSync(resolve(STYLES_DIR, file), 'utf-8');
const rootTokens = (): Record<string, string> =>
  declarations(cssRules('01-base-layout.css', readStyle('01-base-layout.css')).find((r) => r.selector === ':root')!);
/** `--fs-*` UI tokens in px at --ui-font-scale 1, from `calc(13.5px * var(--ui-font-scale))`. */
const FS_BASE: Record<string, number> = Object.fromEntries(
  Object.entries(rootTokens()).flatMap(([name, value]) => {
    const m = value.match(/^calc\(([\d.]+)px \* var\(--ui-font-scale\)\)$/);
    return name.startsWith('--fs-') && m ? [[name, Number(m[1])]] : [];
  })
);
/** Chrome's default text size of inputs, selects and textareas when no author rule sets one. */
const UA_FORM_FONT_PX = 13.333;
/** Rendered px of a font-size value at a --ui-font-scale (the settings allow 0.86–1.3). */
function fontPx(value: string | null, scale: number): number {
  if (value === null) return UA_FORM_FONT_PX;
  const v = value.trim();
  const max = v.match(/^max\((.*)\)$/);
  if (max) return Math.max(...max[1].split(',').map((part) => fontPx(part, scale)));
  const px = v.match(/^([\d.]+)px$/);
  if (px) return Number(px[1]);
  const token = v.match(/^var\((--fs-[\w-]+)\)$/);
  if (token && token[1] in FS_BASE) return FS_BASE[token[1]] * scale;
  throw new Error(`unexpected font-size: ${value}`);
}

describe('#87 coarse-pointer quick wins (MF-12, MF-13, MF-15 sizing)', () => {
  const TOUCH = { coarse: true };
  /** Phones (≤ 400 / ≤ 560 / ≤ 860), tablets, both sides of 960 and of the desktop topbar steps, 1440 px reference. */
  const WIDTHS = [360, 412, 768, 844, 960, 961, 1020, 1024, 1081, 1220, 1360, 1440];
  const SCALES = [0.86, 1, 1.3];
  /** valueAt() walks the whole cascade per lookup; these two sweeps make about 1 600 lookups. */
  const SWEEP_TIMEOUT_MS = 30_000;
  const TOPBAR = 'html body header.topbar';
  /** MF-13 and every other form control the partials give a font size (plus unstyled ones). */
  const FORM_CONTROLS: Record<string, string> = {
    boardSelect: `${TOPBAR} div.brand select#boardSelect.select-ctrl.board-select`,
    projectName: `${TOPBAR} div.brand input#projectNameInput.project-name-input[type="text"]`,
    presetSelect: `${TOPBAR} div.topbar-controls select#presetSelect.select-ctrl`,
    codeProfile: 'html body div.code-toolbar select#codeProfileSelect.select-ctrl.code-profile-select',
    catalogSearch: 'html body aside.sidebar div.search-row input#searchInput[type="search"]',
    pinSelect: 'html body div.pin-row select.pin-select',
    codeBuilderInput: 'html body label.cb-field input[type="text"]',
    codeBuilderSelect: 'html body label.cb-field select',
    apiSearch: 'html body input.api-search-input[type="search"]',
    charterInput: 'html body input.charter-input.charter-edit-ctrl[type="text"]',
    charterTextarea: 'html body textarea.charter-textarea.charter-edit-ctrl',
    charterSelect: 'html body select.charter-select.charter-edit-ctrl',
    baud: 'html body form.dev-toolbar select#devBaudSelect.dev-select',
    lineEnding: 'html body form#devSendForm.dev-send-bar select#devLineEndingSelect.dev-select',
    timebase: 'html body select#devPlotTimebaseSel.dev-select.dev-select-sm',
    filter: 'html body input#devFilterInput.dev-filter-input[type="search"]',
    send: 'html body form#devSendForm.dev-send-bar input#devSendInput.dev-send-input[type="text"]',
    deviceNumber: 'html body input.dev-num-input[type="number"]',
    settingsInput: 'html body input.settings-input[type="url"]',
    serverToken: 'html body input.settings-srv-input[type="password"]',
    shieldPreset: 'html body div.shield-options-controls label.shield-opt-group select.shield-select.shield-opt-select',
    shieldSelect: 'html body select.shield-select.shield-select-full',
    shieldWidth: 'html body div.shield-options-controls label.shield-opt-group input.shield-opt-num[type="number"]',
    shieldText: 'html body input.shield-opt-text[type="text"]',
    shieldField: 'html body label.shield-field input[type="number"]',
    shieldPopNum: 'html body input.shield-pop-num[type="number"]',
    shieldSilk: 'html body input.shield-silk-input[type="text"]',
    shieldCli: 'html body div.shield-cli-bar div.shield-cli-row input.shield-cli-input[data-shield-cli-input]',
    circuitMini: 'html body select.circuit-mini-select',
    circuitPin: 'html body select.circuit-select.circuit-pin-sel',
    circuitInput: 'html body input.circuit-input[type="number"]',
    plainText: 'html body input[type="text"]',
    plainSelect: 'html body select',
    plainTextarea: 'html body textarea'
  };
  /** [element, property, token]: MF-12 and every control the audit measured below 24 px; nav and menu entries 44 px. */
  const TAP_SIZES: Array<[string, 'min-width' | 'min-height', string]> = [];
  const both = (chain: string, token = 'var(--tap-min)'): void => {
    TAP_SIZES.push([chain, 'min-width', token], [chain, 'min-height', token]);
  };
  const tall = (chain: string, token = 'var(--tap-min)'): void => {
    TAP_SIZES.push([chain, 'min-height', token]);
  };
  both('html body div#onboardStrip.onboard-strip div.ob-pill button.ob-pill-info');
  both('html body div.cat-item div.cat-card-top div.cat-card-actions button.cat-info-btn');
  both('html body div.cat-item div.cat-card-top div.cat-card-actions button.cat-locate-btn');
  both('html body div.comp-card-main div.comp-card-actions button.card-info-btn');
  both('html body div.shield-palette div.shield-panel-head div.shield-panel-head-r button.btn.btn-xs.shield-panel-close');
  both('html body div.shield-canvas-hud button.shield-hud-btn[data-act="zoom-out"]');
  both('html body div.shield-cli-row button.btn.btn-xs.shield-cli-close[data-shield-cli-close]');
  TAP_SIZES.push(['html body div.panel-resizer button#btnCollapseSidebar.resizer-collapse-btn', 'min-width', 'var(--tap-min)']);
  tall('html body div#categoryTabs.category-tabs button.cat-btn');
  tall('html body div.group-mode-row button.grp-mode-btn');
  tall('html body button#btnOledMode.btn-oled-mode');
  tall('html body div.pin-legend button#btnPinLegendToggle.pin-legend-toggle');
  tall('html body div#codeJumpBar.code-jump-bar button.code-jump-btn');
  tall('html body div#statusToast.status-toast button.toast-action-btn');
  tall('html body div.comp-rail-toggle button.rail-opt-btn');
  tall('html body div.comp-addr-toggle button.addr-opt-btn');
  tall('html body div.comp-opt-pins button.opt-pin-chip');
  tall('html body div.api-comp-head button.api-hdr-chip');
  tall(`${TOPBAR} div.topbar-controls button#btnUndo.btn.btn-ghost.btn-icon`);
  tall('html body div.modal-card button#btnCloseInfoModal.btn.btn-ghost.btn-sm');
  tall('html body div.dev-view-switch button.dev-vmode-btn');
  tall('html body div.dev-plot-mode-switch button.dev-pmode-btn');
  tall('html body div.shield-canvas-hud button.shield-hud-btn[data-act="fit"]');
  tall('html body div.shield-status-left button.shield-status-btn');
  tall('html body div.shield-cli-row button.btn.btn-xs.shield-cli-autotype[data-shield-cli-autotype]');
  tall(`${TOPBAR} nav#workspaceSwitchSlot.workspace-switch button.ws-tab-btn[data-ws-id="shield"]`, 'var(--tap-comfort)');
  TAP_SIZES.push([`${TOPBAR} nav#workspaceSwitchSlot.workspace-switch button.ws-tab-btn[data-ws-id="shield"]`, 'min-width', 'var(--tap-min)']);
  tall('html body nav#mobileNav.mobile-nav button.mnav-btn[data-mview="parts"]', 'var(--tap-comfort)');
  tall(`${TOPBAR} div#topbarActions.topbar-actions div#projectMenuPopover.project-menu-popover button#btnSaveProject.pm-item`, 'var(--tap-comfort)');
  tall(`${TOPBAR} div#topbarActions.topbar-actions div#langMenuPopover.lang-menu-popover button.pm-item.lang-item[data-lang="de"]`, 'var(--tap-comfort)');
  tall(`${TOPBAR} div#topbarActions.topbar-actions div#mobileWorkspaceSlot.mobile-ws-group button.pm-item.mobile-ws-item[data-mws-id="device"]`, 'var(--tap-comfort)');
  // The theme toggle is a topbar icon button on wide screens and an entry of the open ⋯ popover on phones.
  tall(`${TOPBAR} div#topbarActions.topbar-actions.open button#btnThemeToggle.btn.btn-ghost.btn-icon.theme-btn`, 'var(--tap-comfort)');

  it('defines the tap tokens in 01-base-layout.css (24 px minimum, 44 px comfort)', () => {
    const tokens = rootTokens();
    expect(tokens['--tap-min']).toBe('24px');
    expect(tokens['--tap-comfort']).toBe('44px');
  });

  it('ends each partial 03–08 with exactly one @media (pointer: coarse) block and has no other coarse rules', () => {
    for (const file of readdirSync(STYLES_DIR).filter((f) => f.endsWith('.css')).sort()) {
      const coarse = topLevelPreludes(readStyle(file)).filter((p) => /pointer:\s*coarse/.test(p));
      if (TOUCH_PARTIALS.includes(file)) {
        // No width-scoped coarse blocks either: the #85 interim rules live in the 08 block now.
        expect(coarse, file).toEqual([COARSE_MEDIA]);
        expect(topLevelPreludes(readStyle(file)).pop(), file).toBe(COARSE_MEDIA);
      } else {
        expect(coarse, file).toEqual([]);
      }
    }
  });

  it('uses the tap tokens only inside the coarse blocks, and only tap tokens for sizes there (mouse layouts unchanged)', () => {
    for (const rule of cascade()) {
      const decl = declarations(rule);
      const coarse = rule.media.includes(COARSE_MEDIA);
      for (const [prop, value] of Object.entries(decl)) {
        const where = `${rule.file} ${rule.selector} { ${prop}: ${value} }`;
        if (!coarse) {
          expect(value, where).not.toMatch(/--tap-/);
        } else if (/^(min-)?(width|height)$/.test(prop)) {
          expect(['var(--tap-min)', 'var(--tap-comfort)'], where).toContain(value);
        }
      }
    }
  });

  it('sets font-size ≥ 16px for input, select and textarea in the coarse blocks, at every font scale', () => {
    const coarseFonts = cascade().filter((r) => r.media.includes(COARSE_MEDIA) && 'font-size' in declarations(r));
    expect(coarseFonts.length).toBeGreaterThan(0);
    for (const rule of coarseFonts) {
      for (const scale of SCALES) {
        expect(fontPx(declarations(rule)['font-size'], scale), `${rule.file} ${rule.selector} @ ${scale}`).toBeGreaterThanOrEqual(16);
      }
    }
    // The generic floor in 03 covers unstyled controls: input (text-like types), select and textarea.
    const generic = coarseFonts.filter((r) => r.file === '03-mobile.css').flatMap(selectors);
    for (const sel of ['input:not([type])', 'input[type="text"]', 'input[type="search"]', 'input[type="number"]', 'select', 'textarea']) {
      expect(generic, sel).toContain(sel);
    }
  });

  it('resolves every form control to ≥ 16 px text under touch at every width, never below its mouse size', () => {
    for (const [name, chain] of Object.entries(FORM_CONTROLS)) {
      const el = element(chain);
      for (const w of WIDTHS) {
        const touch = valueAt(el, 'font-size', w, TOUCH);
        const mouse = valueAt(el, 'font-size', w);
        for (const scale of SCALES) {
          const at = `${name} @ ${w}px × ${scale}`;
          expect(fontPx(touch, scale), at).toBeGreaterThanOrEqual(16);
          expect(fontPx(touch, scale), at).toBeGreaterThanOrEqual(fontPx(mouse, scale));
        }
      }
    }
  }, SWEEP_TIMEOUT_MS);

  it('gives undersized controls --tap-min and nav / menu entries --tap-comfort under touch at every width', () => {
    for (const [chain, prop, token] of TAP_SIZES) {
      const el = element(chain);
      for (const w of WIDTHS) {
        expect(valueAt(el, prop, w, TOUCH), `${chain} ${prop} @ ${w}px`).toBe(token);
        // Mouse layouts keep their own sizes (no tap token ever wins without a coarse pointer).
        expect(valueAt(el, prop, w) ?? '', `${chain} ${prop} @ ${w}px (mouse)`).not.toMatch(/--tap-/);
      }
    }
  }, SWEEP_TIMEOUT_MS);
});
