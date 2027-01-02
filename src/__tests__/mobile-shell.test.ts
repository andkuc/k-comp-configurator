// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #81 / #91 Mobile shell (< 1024 px): workspace button and sheet, bottom nav from the declared sections, narrow topbar
// #82 Desktop focus-mode collapse (kcomp_layout_v2 sc/ic) never blanks the panels below 1024 px; prefs stay untouched
// #87 Coarse pointers: tap tokens, one (pointer: coarse) block per partial, touch sizes at every width
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onLocaleChange, setLocaleAsync } from '../i18n';
import { settingsStore } from '../store';
import { appBus } from '../store/bus';
import { uiSessionStore } from '../store/ui-session';
import { bindUIEvents, type AppEventDeps } from '../ui/app-events';
import { LAYOUT_STORAGE_KEY, loadLayoutPrefs, resetLayoutPrefs } from '../ui/chrome-prefs';
import { bindHwHover, setMobileView, updateMobileNavIndicators } from '../ui/dom-utils';
import { bindCompactTopbar } from '../ui/layout/compact-topbar';
import { closeSheet } from '../ui/layout/sheet';
import { showPageTexts } from '../ui/page-texts';
import { WORKSPACES, activateWorkspace, getActiveWorkspace, initWorkspaceShell } from '../workspaces';
import {
  beats, cascade, cssRules, declarations, element, readStyle, selectors, specificity, stylePartials, topLevelPreludes, valueAt,
  type CssRule
} from './helpers/css-cascade';
import { resetArchEnv } from './helpers/test-env';
import { state } from './helpers/project-state';
import { until } from './helpers/waiting';
import { showPage } from './helpers/page';

const MOBILE_VIEWS = ['board', 'parts', 'wiring', 'code'] as const;

function loadAppShell(): void {
  showPage();
}

function stubDeps(): AppEventDeps {
  const noop = vi.fn();
  return {
    openPrintStopSheet: noop,
    openProjectCharterLazy: vi.fn(async () => {}),
    openSvgLibrary: noop,
    openAboutModal: noop,
    openSettingsModal: noop,
    closeSettingsModal: noop,
    exportMasterSvg: noop,
    applyViewBox: noop,
    setHoveredNet: noop,
    setHwHover: noop,
    flashTarget: noop
  };
}

const hwMain = (): HTMLElement => document.getElementById('workspace')!;
const stage = (): HTMLElement => document.getElementById('workspaceStage')!;
const nav = (): HTMLElement => document.getElementById('mobileNav')!;
const navBtn = (section: string): HTMLElement => nav().querySelector<HTMLElement>(`.mnav-btn[data-section="${section}"]`)!;
const navIds = (): string[] => Array.from(nav().querySelectorAll<HTMLElement>('[data-section]')).map((el) => el.dataset.section!);
const currentSections = (): string[] => Array.from(nav().querySelectorAll<HTMLElement>('[aria-current]')).map((el) => el.dataset.section!);
const wsBtn = (): HTMLElement => document.getElementById('btnWorkspaceMenu')!;
const sheet = (): HTMLElement | null => document.querySelector<HTMLElement>('.sheet');
const sheetIds = (): string[] => Array.from(document.querySelectorAll<HTMLElement>('.sheet [data-mws-id]')).map((el) => el.dataset.mwsId!);
const tabIds = (): string[] =>
  Array.from(document.querySelectorAll<HTMLElement>('#workspaceSwitchSlot [data-ws-id]')).map((el) => el.dataset.wsId!);
/** The way a phone user switches: workspace button, then the entry in the sheet. */
async function pickWorkspace(id: string): Promise<void> {
  wsBtn().click();
  document.querySelector<HTMLElement>(`.sheet [data-mws-id="${id}"]`)!.click();
  await until(() => {
    expect(document.body.dataset.workspace).toBe(id);
    if (id !== 'hardware') expect(stage().querySelector('.shield-loading-msg')).toBeNull();
  });
}
beforeAll(() => onLocaleChange(showPageTexts)); // as main.ts does

function startShell(): void {
  resetArchEnv('esp32-s3-devkit');
  settingsStore.applyPreset('professional', false);
  loadAppShell();
  initWorkspaceShell();
  bindUIEvents(stubDeps());
}

describe('#81 / #91 mobile shell: no workspace dead end', () => {
  beforeEach(startShell);

  it('reaches every workspace from every other one through the topbar button (MF-01, MF-02)', async () => {
    for (const from of WORKSPACES) {
      for (const to of WORKSPACES.filter((w) => w.id !== from.id)) {
        await activateWorkspace(from.id);
        await pickWorkspace(to.id);
        expect(getActiveWorkspace(), `${from.id} → ${to.id}`).toBe(to.id);
        expect(hwMain().classList.contains('hidden')).toBe(to.id !== 'hardware');
        expect(stage().classList.contains('hidden')).toBe(to.id === 'hardware');
      }
    }
  });

  it('returns from Device to the Hardware panel that was open before', async () => {
    navBtn('parts').click();
    await pickWorkspace('device');
    expect(hwMain().classList.contains('hidden')).toBe(true);
    await pickWorkspace('hardware');
    expect(hwMain().classList.contains('hidden')).toBe(false);
    expect(document.body.dataset.mobileView).toBe('parts');
    expect(currentSections()).toEqual(['parts']);
  });

  it('keeps switching panels inside Hardware without touching the workspace', () => {
    for (const view of MOBILE_VIEWS) {
      navBtn(view).click();
      expect(getActiveWorkspace()).toBe('hardware');
      expect(document.body.dataset.mobileView).toBe(view);
      expect(document.body.dataset.wsSection).toBe(view);
      expect(currentSections()).toEqual([view]);
      expect(hwMain().classList.contains('hidden')).toBe(false);
    }
  });
});

describe('#95 touch without hover', () => {
  beforeEach(startShell);
  afterEach(() => vi.unstubAllGlobals());

  it('the help lists the touch gestures only where there is a touch screen', () => {
    const open = (touch: boolean): boolean => {
      vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: touch && media === '(any-pointer: coarse)' }));
      const btn = document.getElementById('btnShortcutsHelp')!;
      btn.click();
      const shown = !document.getElementById('touchHelp')!.classList.contains('hidden');
      expect(document.getElementById('shortcutsPopover')!.classList.contains('hidden')).toBe(false);
      btn.click();
      return shown;
    };
    expect([open(true), open(false)]).toEqual([true, false]);
    expect(document.querySelectorAll('#touchHelp .sp-key')).toHaveLength(7);
  });

  it('a list entry lights up its hardware under mouse and pen; a finger leaves nothing lit', () => {
    const seen: Array<string | null> = [];
    const off = appBus.on('hover:hw', ({ hwId }) => seen.push(hwId));
    const el = document.createElement('div');
    bindHwHover(el, 'onboard_oled');
    for (const pointerType of ['touch', 'mouse', 'pen']) {
      for (const type of ['pointerenter', 'pointerleave']) el.dispatchEvent(Object.assign(new MouseEvent(type), { pointerType }));
    }
    off();
    expect(seen).toEqual(['onboard_oled', null, 'onboard_oled', null]);
  });
});

describe('#81 / #91 workspace button and sheet', () => {
  beforeEach(startShell);
  afterEach(() => closeSheet());

  it('sits in the topbar, names the active workspace and lists every registered one with aria-current', async () => {
    expect(wsBtn().parentElement?.classList.contains('topbar')).toBe(true);
    expect(wsBtn().classList.contains('hidden')).toBe(false);
    expect(wsBtn().getAttribute('aria-haspopup')).toBe('dialog');
    expect(wsBtn().querySelector('.mobile-ws-lbl')?.textContent).toBe('Hardware');
    expect(wsBtn().getAttribute('aria-label')).toBe('Workspaces: Hardware');

    wsBtn().click();
    expect(sheet()?.querySelector('.sheet-title')?.textContent).toBe('Workspaces');
    expect(sheetIds()).toEqual(WORKSPACES.map((w) => w.id));
    expect(Array.from(sheet()!.querySelectorAll<HTMLElement>('[aria-current="page"]')).map((el) => el.dataset.mwsId)).toEqual(['hardware']);
    expect((document.activeElement as HTMLElement).dataset.mwsId).toBe('hardware');
    // The interim group of #81 is gone from the ⋯ menu.
    expect(document.querySelector('#topbarActions [data-mws-id], #mobileWorkspaceSlot')).toBeNull();
  });

  it('switches like the tablist, closes the sheet and hands the focus back to the button', async () => {
    wsBtn().click();
    expect(wsBtn().getAttribute('aria-expanded')).toBe('true');
    document.querySelector<HTMLElement>('.sheet [data-mws-id="device"]')!.click();
    expect(sheet()).toBeNull();
    expect(wsBtn().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(wsBtn());
    expect(getActiveWorkspace()).toBe('device');
    expect(wsBtn().querySelector('.mobile-ws-lbl')?.textContent).toBe('Device');
    expect(document.querySelector('#workspaceSwitchSlot [aria-selected="true"]')?.getAttribute('data-ws-id')).toBe('device');
  });

  it('applies the same feature gating as the tablist', () => {
    for (const [preset, ids] of [['intermediate', ['hardware', 'device', 'shield']], ['beginner', ['hardware', 'device']]] as const) {
      settingsStore.applyPreset(preset, false);
      wsBtn().click();
      expect(sheetIds(), preset).toEqual([...ids]);
      expect(sheetIds(), preset).toEqual(tabIds());
      closeSheet();
    }
    settingsStore.setFeature('deviceWorkspace', false, false);
    expect(tabIds()).toEqual(['hardware']);
    expect(wsBtn().classList.contains('hidden'), 'nothing to switch to').toBe(true);
  });

  it('follows a language change', async () => {
    try {
      await setLocaleAsync('de');
      expect(wsBtn().getAttribute('aria-label')).toBe('Arbeitsbereiche: Hardware');
      expect(nav().getAttribute('aria-label')).toBe('Bereiche des Workspace');
      wsBtn().click();
      expect(sheet()?.querySelector('.sheet-title')?.textContent).toBe('Arbeitsbereiche');
      expect(sheet()?.querySelector('[data-mws-id="device"] .sheet-item-lbl')?.textContent).toBe('Gerät');
    } finally {
      await setLocaleAsync('en');
    }
  });

  it('closes the sheet when the window grows to the desktop layout', () => {
    try {
      vi.stubGlobal('innerWidth', 390);
      startShell();
      wsBtn().click();
      expect(sheet()).not.toBeNull();
      vi.stubGlobal('innerWidth', 1280);
      window.dispatchEvent(new Event('resize'));
      expect(sheet()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('#91 bottom nav from the declared sections', () => {
  beforeEach(startShell);
  afterEach(() => vi.unstubAllGlobals());

  it('shows the sections of the active workspace and hides where there is nothing to switch', async () => {
    for (const ws of WORKSPACES) {
      await activateWorkspace(ws.id);
      const ids = ws.mobile.sections.map((s) => s.id);
      expect(navIds(), ws.id).toEqual(ids);
      expect(nav().classList.contains('hidden'), ws.id).toBe(ids.length < 2);
      expect(currentSections(), ws.id).toHaveLength(ids.length ? 1 : 0);
      expect(document.body.hasAttribute('data-ws-section'), ws.id).toBe(ids.length > 0);
    }
  });

  it('switches the Device sections, never the workspace, and remembers the section of each workspace', async () => {
    vi.stubGlobal('innerWidth', 390);
    navBtn('code').click();
    await activateWorkspace('device');
    expect(currentSections(), 'the section Device starts with').toEqual(['monitor']);
    navBtn('plotter').click();
    expect(getActiveWorkspace()).toBe('device');
    expect(document.getElementById('devBodyGrid')?.classList.contains('mode-plotter')).toBe(true);
    expect(document.body.dataset.wsSection).toBe('plotter');
    expect(document.body.dataset.mobileView, 'Hardware keeps its own panel').toBe('code');

    await activateWorkspace('hardware');
    expect(currentSections()).toEqual(['code']);
    await activateWorkspace('device');
    expect(currentSections()).toEqual(['plotter']);
    expect(document.getElementById('devBodyGrid')?.classList.contains('mode-plotter')).toBe(true);
  });

  it('follows sections that are changed elsewhere: view buttons in Device, setMobileView() in Hardware', async () => {
    await activateWorkspace('device');
    document.querySelector<HTMLElement>('[data-dev-view-mode="monitor"]')!.click();
    expect(currentSections()).toEqual(['monitor']);
    expect(document.body.dataset.wsSection).toBe('monitor');
    // A preset load moves Hardware to the board while Device is open: only Hardware's own section changes.
    setMobileView('wiring');
    expect(currentSections()).toEqual(['monitor']);
    await activateWorkspace('hardware');
    expect(currentSections()).toEqual(['wiring']);
  });

  it('keeps clicks, module count and warning dot through language, settings and workspace changes', async () => {
    const indicators = (): [string | null | undefined, boolean, boolean] => [
      document.getElementById('mnavCountBadge')?.textContent,
      document.getElementById('mnavCountBadge')!.classList.contains('hidden'),
      document.getElementById('mnavWarnDot')!.classList.contains('hidden')
    ];
    state.active = [{ id: 'a' }, { id: 'b' }] as unknown as typeof state.active;
    updateMobileNavIndicators([{}] as unknown as Parameters<typeof updateMobileNavIndicators>[0]);
    const works = (label: string): void => {
      expect(indicators(), label).toEqual(['2', false, false]);
      navBtn('wiring').click();
      expect(document.body.dataset.mobileView, label).toBe('wiring');
      navBtn('board').click();
      expect(document.body.dataset.mobileView, label).toBe('board');
    };
    try {
      works('initial');
      const before = navBtn('board');
      settingsStore.setFeature('plotterFft', false, false);
      expect(navBtn('board'), 'an unrelated setting does not rebuild the nav').toBe(before);
      works('settings');
      await setLocaleAsync('de');
      expect(navBtn('parts').textContent).toContain('Bauteile');
      works('language');
      await activateWorkspace('device');
      expect(document.getElementById('mnavCountBadge')).toBeNull();
      await activateWorkspace('hardware');
      works('workspace');
      updateMobileNavIndicators([]);
      expect(indicators()[2], 'no warnings left').toBe(true);
    } finally {
      state.active = [];
      updateMobileNavIndicators([]);
      await setLocaleAsync('en');
    }
  });
});

describe('#91 narrow topbar (compact, < 600 px): the project name moves into the ⋯ menu', () => {
  let unbind = (): void => {};
  const input = (): HTMLInputElement => document.querySelector<HTMLInputElement>('#projectNameInput')!;
  const resizeTo = (width: number): void => {
    vi.stubGlobal('innerWidth', width);
    window.dispatchEvent(new Event('resize'));
  };
  beforeEach(() => {
    vi.stubGlobal('innerWidth', 390);
    startShell();
    unbind = bindCompactTopbar();
  });
  afterEach(() => {
    unbind();
    vi.unstubAllGlobals();
  });

  it('moves the one input with its value and listeners, and back at 600 px', () => {
    const name = input();
    expect(name.closest('#topbarNameSlot')).not.toBeNull();
    expect(document.querySelector('.topbar')!.classList.contains('is-narrow')).toBe(true);
    name.value = 'Robot';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    expect(state.projectName).toBe('Robot');

    resizeTo(600);
    expect(input()).toBe(name);
    expect(name.parentElement).toBe(document.querySelector('.brand'));
    expect(name.previousElementSibling?.className, 'its place in index.html').toBe('brand-sep');
    expect(name.value).toBe('Robot');
    expect(document.querySelector('.topbar')!.classList.contains('is-narrow')).toBe(false);
    resizeTo(599);
    expect(name.closest('#topbarNameSlot')).not.toBeNull();
    expect(document.querySelectorAll('#projectNameInput')).toHaveLength(1);
  });

  it('keeps the ⋯ menu open while the name is being edited', () => {
    const menu = document.getElementById('topbarActions')!;
    // Outside-click listeners of earlier tests are still on the document and know another menu.
    document.querySelector('.topbar')!.addEventListener('click', (e) => e.stopPropagation());
    document.getElementById('btnMobileMenu')!.click();
    input().click();
    expect(menu.classList.contains('open')).toBe(true);
    document.getElementById('btnOpenAbout')!.click();
    expect(menu.classList.contains('open')).toBe(false);
  });
});

describe('#97 names, landmarks and focus of the shell', () => {
  beforeEach(startShell);
  const menu = (): HTMLElement => document.getElementById('topbarActions')!;
  const dots = (): HTMLElement => document.getElementById('btnMobileMenu')!;

  it('shows screen readers one named main region, whichever workspace is open', async () => {
    const mains = (): HTMLElement[] =>
      Array.from(document.querySelectorAll<HTMLElement>('main, [role="main"]')).filter((el) => !el.classList.contains('hidden'));
    const names = new Set<string>();
    for (const ws of WORKSPACES) {
      await activateWorkspace(ws.id);
      expect(mains(), ws.id).toHaveLength(1);
      names.add(mains()[0].getAttribute('aria-label')!);
    }
    expect(names.size).toBe(WORKSPACES.length);
    for (const el of document.querySelectorAll('aside, nav')) expect(el.getAttribute('aria-label'), el.className).toBeTruthy();
  });

  it('reads out toasts, but not every change of a stage', () => {
    const live = Array.from(document.querySelectorAll('[aria-live], [role="status"], [role="alert"]'));
    expect(live).toContain(document.getElementById('statusToast')!.parentElement);
    expect(live).not.toContain(stage());
    expect(stage().hasAttribute('aria-live')).toBe(false);
  });

  it('names every button whose text is only a sign, in the language of the page', async () => {
    const unnamed = (): string[] =>
      Array.from(document.querySelectorAll<HTMLElement>('.topbar button, .zoom-hud button, #mobileNav button'))
        .filter((b) => !/[\p{L}\d]{2}/u.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))
        .map((b) => b.id || b.className);
    expect(unnamed()).toEqual([]);
    const undo = document.getElementById('btnUndo')!;
    await setLocaleAsync('en');
    const en = undo.getAttribute('aria-label');
    await setLocaleAsync('de');
    expect(undo.getAttribute('aria-label')).not.toBe(en);
    expect(undo.getAttribute('aria-label')).toBe(undo.title);
    await setLocaleAsync('en');
  });

  it('says that there are warnings, not only with a dot', () => {
    const dot = document.getElementById('mnavWarnDot')!;
    expect([dot.getAttribute('role'), dot.getAttribute('aria-label')]).toEqual(['img', expect.stringMatching(/\w/)]);
    expect(dot.classList.contains('hidden')).toBe(true);
  });

  it('moves the focus into the ⋯ menu and back to its button, but not away from anything else (MF-20)', () => {
    dots().click();
    expect([menu().classList.contains('open'), dots().getAttribute('aria-expanded')]).toEqual([true, 'true']);
    expect(document.activeElement).toBe(menu());
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect([menu().classList.contains('open'), dots().getAttribute('aria-expanded')]).toEqual([false, 'false']);
    expect(document.activeElement).toBe(dots());
    expect(menu().hasAttribute('tabindex')).toBe(false);
    dots().click();
    dots().click();
    expect(menu().classList.contains('open')).toBe(false);
    dots().click();
    navBtn('parts').focus();
    document.body.click();
    expect(menu().classList.contains('open')).toBe(false);
    expect(document.activeElement).toBe(navBtn('parts'));
  });
});

describe('#81 / #91 desktop (≥ 1024 px) stays unchanged', () => {
  it('shows button, name slot, banner and nav only inside the < 1024 px media block', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/03-mobile.css'), 'utf-8');
    const mobileStart = css.indexOf('@media (max-width: 1023px)');
    expect(mobileStart).toBeGreaterThan(0);
    const COMPACT_ONLY = ['.mobile-ws-btn', '.mobile-name-slot', '.mobile-banner', '.mobile-nav'];
    for (const sel of COMPACT_ONLY) {
      const el = element(`html body header.topbar div${sel}`);
      for (const w of [1024, 1440]) expect(valueAt(el, 'display', w), `${sel} @ ${w}px`).toBe('none');
    }
    for (const sel of ['.mobile-banner', '.mobile-nav']) {
      for (const w of [390, 600, 1023]) expect(valueAt(element(`html body div${sel}`), 'display', w), `${sel} @ ${w}px`).not.toBe('none');
    }
    expect(valueAt(element('html body header.topbar div.mobile-name-slot'), 'display', 1023)).toBe('none');
    expect(valueAt(element('html body header.topbar.is-narrow div.mobile-name-slot'), 'display', 390)).toBe('flex');
    expect(css).not.toMatch(/mobile-ws-(?:group|item)/);
  });
});

/** The mobile shell: compact and medium. */
const PHONE_MEDIA = '@media (max-width: 1023px)';
const DESKTOP_MEDIA = '@media (min-width: 1024px)';
const COLLAPSE_CLASS = /\.(sidebar|inspector)-collapsed\b/;
/** `.sidebar-collapsed .sidebar` / `.inspector-collapsed .inspector`: the panel itself, not its resizer or button. */
const PANEL_TARGET = /\.(sidebar|inspector)-collapsed\s+\.(sidebar|inspector)$/;

describe('#82 focus-mode collapse is scoped to ≥ 1024 px (MF-03)', () => {
  it('hides .sidebar / .inspector for a saved collapse state only inside the min-width: 1024px block', () => {
    const panelRules = cascade().filter((r) => selectors(r).some((s) => PANEL_TARGET.test(s)));
    expect(panelRules.map((r) => `${r.file} ${r.selector}`)).toEqual([
      '06-usability-info.css .workspace.sidebar-collapsed .sidebar',
      '06-usability-info.css .workspace.inspector-collapsed .inspector'
    ]);
    for (const r of panelRules) {
      expect(r.media, r.selector).toEqual([DESKTOP_MEDIA]);
      // ≥ 1024 px unchanged: focus mode still hides the panel there
      expect(r.body, r.selector).toMatch(/display:\s*none/);
    }
  });

  it('keeps every other collapse rule display-neutral for the panels, resizers and buttons', () => {
    const globalCollapse = cascade().filter((r) => COLLAPSE_CLASS.test(r.selector) && !r.media.includes(DESKTOP_MEDIA));
    expect(globalCollapse.length).toBeGreaterThan(0);
    for (const r of globalCollapse) {
      expect(selectors(r).some((s) => PANEL_TARGET.test(s)), r.selector).toBe(false);
      // Only the resizer grip (::after) may be hidden globally; the strips themselves keep their display.
      if (/(^|[\s;])display\s*:/.test(r.body)) {
        expect(selectors(r).every((s) => s.endsWith('::after')), r.selector).toBe(true);
      }
    }
  });

  it('relies on 03-mobile.css hiding both resizers below 1024 px', () => {
    const hidden = cascade().filter(
      (r) =>
        r.file === '03-mobile.css' &&
        r.media.includes(PHONE_MEDIA) &&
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
      navBtn(view).click();
      expect(document.body.dataset.mobileView).toBe(view);
    }
    await activateWorkspace('device');
    navBtn('plotter').click();
    await activateWorkspace('hardware');
    navBtn('parts').click();
    const legendBtn = document.getElementById('btnPinLegendToggle')!;
    legendBtn.click();
    legendBtn.click();

    expect(storedPrefs()).toEqual(DESKTOP_PREFS);
    expect(uiSessionStore.get()).toMatchObject({ sidebarCollapsed: true, inspectorCollapsed: true });
    // The classes stay on: the CSS media scope, not the prefs, keeps the panels visible below 1024 px.
    expect(hwMain().classList.contains('sidebar-collapsed')).toBe(true);
    expect(hwMain().classList.contains('inspector-collapsed')).toBe(true);

    // Next start on a desktop viewport: focus mode comes back as saved.
    vi.stubGlobal('innerWidth', 1280);
    loadAppShell();
    uiSessionStore.patch({ sidebarCollapsed: false, inspectorCollapsed: false });
    loadLayoutPrefs();
    expect(hwMain().classList.contains('sidebar-collapsed')).toBe(true);
    expect(hwMain().classList.contains('inspector-collapsed')).toBe(true);
    expect(document.getElementById('btnCollapseSidebar')?.textContent).toBe('▶');
    expect(document.getElementById('btnCollapseInspector')?.textContent).toBe('◀');
    expect(storedPrefs()).toEqual(DESKTOP_PREFS);
  });
});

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

describe('#84 compact topbar below 1024 px (MF-04)', () => {
  const COMPACT = [
    { file: '03-mobile.css', selector: '.topbar .brand', keys: ['.brand'] },
    { file: '03-mobile.css', selector: '.topbar .topbar-controls', keys: ['.topbar-controls'] },
    { file: '03-mobile.css', selector: '.topbar-actions .mobile-name-slot input', keys: ['.project-name-input', '#projectNameInput'] },
    { file: '03-mobile.css', selector: '.topbar.is-narrow .mobile-ws-btn', keys: ['.mobile-ws-btn', '#btnWorkspaceMenu'] },
    { file: '03-mobile.css', selector: '.topbar-controls #presetSelect', keys: ['#presetSelect', '.select-ctrl'] },
    { file: '04-workbench-themes.css', selector: '.brand .project-name-input', keys: ['.project-name-input', '#projectNameInput'] },
    { file: '07-multiboard-charter.css', selector: '.brand .board-select', keys: ['.board-select', '#boardSelect', '.select-ctrl'] }
  ];
  const compactRule = (file: string, selector: string): CssRule => {
    const found = cascade().filter((r) => r.file === file && r.selector === selector && r.media.join() === PHONE_MEDIA);
    expect(found, `${file} ${selector}`).toHaveLength(1);
    return found[0];
  };

  it('wins the cascade for every sizing property, also over the global desktop topbar block in 08-workspace-shell.css', () => {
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
      expect(evalClamp(decl.width, 1023)).toBe(full);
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
  const ruleOf = (file: string, selector: string, media: string[] = []): Record<string, string> => {
    const r = cascade().find((x) => x.file === file && x.selector === selector && x.media.join() === media.join());
    expect(r, `${file} ${selector}`).toBeDefined();
    return declarations(r!);
  };
  const zIndexOf = (...rule: Parameters<typeof ruleOf>): number => Number(ruleOf(...rule)['z-index']);
  const HELP = '.shortcuts-popover';
  const HELP_OPEN = '.zoom-hud-wrap:has(> .shortcuts-popover:not(.hidden))';

  it('derives --popover-max-h from 100dvh, the topbar and nav heights and both safe areas, in the phone layout only', () => {
    const root = phoneRule('03-mobile.css', ':root');
    expect(root['--popover-max-h']).toMatch(/^calc\(100dvh - var\(--topbar-h\) - var\(--mobile-nav-h\) - \d+px/);
    expect(root['--popover-max-h']).toContain('- var(--safe-top) - var(--safe-bottom)');
    expect(phoneRule('03-mobile.css', '.topbar').height).toBe('var(--topbar-h)');
    const definitions = cascade().filter((r) => POPOVER_VARS.some((v) => v in declarations(r)));
    const SHORT_MEDIA = '@media (max-width: 1023px) and (max-height: 500px)';
    expect(definitions.map((r) => `${r.file} ${r.selector} ${r.media.join()}`)).toEqual([`03-mobile.css :root ${PHONE_MEDIA}`, `03-mobile.css :root ${SHORT_MEDIA}`]);
    // The short mode (#92) only feeds the formula new heights.
    expect(Object.keys(declarations(definitions[1]))).toEqual(['--topbar-h', '--mobile-nav-h']);
  });

  it('caps both popovers: max-height, internal scroll, overscroll containment and width ≤ 100vw − 16px', () => {
    for (const [file, selector] of [['03-mobile.css', '.topbar-actions'], ['06-usability-info.css', HELP]]) {
      const d: Record<string, string> = { ...(selector === HELP ? ruleOf(file, HELP) : {}), ...phoneRule(file, selector) };
      expect(d['max-height'], selector).toBe('var(--popover-max-h)');
      expect(d['overflow-y'], selector).toBe('auto');
      expect(d['overscroll-behavior'], selector).toBe('contain');
      expect(d['max-width'], selector).toBe('calc(100vw - 16px)');
    }
    // The capped flex column scrolls instead of squeezing its groups.
    expect(phoneRule('03-mobile.css', '.topbar-actions > *')['flex-shrink']).toBe('0');
  });

  it('the help ends at the upper edge of the canvas and scrolls, with a mouse too (#277)', () => {
    expect(ruleOf('06-usability-info.css', HELP_OPEN)['max-height']).toBe('calc(100% - 20px)');
    expect(ruleOf('06-usability-info.css', HELP)).toMatchObject({ 'min-height': '0', 'overflow-y': 'auto', 'overscroll-behavior': 'contain' });
  });

  it('lifts the help popover out of the canvas only in the phone layout, above the hints on the stage and below the shell', () => {
    const help = phoneRule('06-usability-info.css', HELP);
    expect(help.position).toBe('fixed');
    expect(help.top).toContain('var(--topbar-h)');
    const lifted = zIndexOf('06-usability-info.css', HELP_OPEN);
    const stageChrome = [
      zIndexOf('06-usability-info.css', '.zoom-hud-wrap'),
      zIndexOf('12-circuit.css', '.circuit-wire-banner'),
      zIndexOf('04-workbench-themes.css', '.placement-hint')
    ];
    const shell = [zIndexOf('03-mobile.css', '.topbar', [PHONE_MEDIA]), zIndexOf('03-mobile.css', '.mobile-nav', [PHONE_MEDIA])];
    expect(lifted).toBeGreaterThan(Math.max(...stageChrome));
    expect(lifted).toBeLessThan(Math.min(...shell));
    // From 1024 px on no rule sizes or moves either popover.
    const moved = cascade().filter(
      (r) =>
        r.media.join() !== PHONE_MEDIA &&
        selectors(r).some((s) => targets(s, '.shortcuts-popover') || targets(s, '.topbar-actions')) &&
        ['position', 'max-height', 'max-width'].some((p) => p in declarations(r))
    );
    expect(moved.map((r) => `${r.file} ${r.selector}`)).toEqual([]);
  });
});

describe('#85 Device stage scrolls below 1024 px instead of clipping (MF-06)', () => {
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
  /** The §1 matrix below the desktop width: phones, tablet portrait, 1023. */
  const COMPACT = [360, 390, 412, 768, 844, 1023];
  const DESKTOP = [1024, 1440];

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
    // #85 sized these ahead of #87 at ≤ 1020 px; the #87 coarse block in 09 now sizes them at every width.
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

  it('leaves the desktop layout ≥ 1024 px unchanged', () => {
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

describe('#96 Shield below the desktop width: the canvas gets the room (MF-07, concept §8.4)', () => {
  const pathIn = (section: string): string =>
    `html body[data-workspace="shield"][data-ws-section="${section}"] section#workspaceStage.workspace-stage div.shield-ws-shell`;
  /** One element per part of the shell, inside a section of the bottom nav. */
  const at = (section: string, path = '') => element(`${pathIn(section)}${path && ` ${path}`}`);
  const WRAP_PATH = 'div.shield-body div.shield-canvas-wrap[data-shield-view="2d"]';
  const PICTURE_PATH = `${WRAP_PATH} div.shield-picture`;
  const HUD_PATH = `${PICTURE_PATH} div.shield-hud-layer[data-shield-hud-slot] div.shield-canvas-hud`;
  const PARTS = {
    header: 'div.shield-header-bar',
    bar: 'div.shield-mobile-slot[data-shield-mobile-slot]',
    rail: 'div.shield-body div.shield-rail-slot[data-shield-rail-slot]',
    palette: 'div.shield-body aside.shield-palette',
    canvas: WRAP_PATH,
    inspector: 'div.shield-body aside.shield-inspector'
  };
  const STAGE = element('html body[data-workspace="shield"][data-ws-section="board"] section#workspaceStage.workspace-stage');
  const BODY = at('board', 'div.shield-body');
  const BODY_COLLAPSED = at('board', 'div.shield-body.is-bom-collapsed');
  const RAIL = at('board', 'div.shield-body div.shield-rail-slot[data-shield-rail-slot] nav.shield-tool-rail');
  const RAIL_BTN = at('board', 'div.shield-body div.shield-rail-slot[data-shield-rail-slot] nav.shield-tool-rail button.shield-rail-btn');
  const STEPPER = at('phases', 'div.shield-header-bar div[data-shield-header-slot] div.shield-header-top nav.shield-stepper');
  const CANVAS = at('board', `${PICTURE_PATH} canvas.shield-canvas`);
  const TOUCH_SLOT = at('board', `${WRAP_PATH} div.shield-touch-slot[data-shield-touch-slot]`);
  const ZOOM_IN = at('board', `${HUD_PATH} button.shield-hud-btn[data-act="zoom-in"]`);
  const FIT = at('board', `${HUD_PATH} button.shield-hud-btn[data-act="fit"]`);
  const CLI_ROW = `${WRAP_PATH} div[data-shield-cli-slot] div.shield-cli-bar[data-shield-cli-bar] div.shield-cli-row`;
  const CLI_INPUT = at('board', `${CLI_ROW} input.shield-cli-input[data-shield-cli-input]`);
  const CLI_AUTOTYPE = at('board', `${CLI_ROW} button.btn.btn-xs.shield-cli-autotype[data-shield-cli-autotype]`);
  const CLI_CLOSE = at('board', `${CLI_ROW} button.btn.btn-xs.shield-cli-close[data-shield-cli-close]`);
  const STATUS_BTN = at('board', `${WRAP_PATH} div[data-shield-status-slot] div.shield-status-hud div.shield-status-left button.shield-status-btn`);
  const TOUCH = { coarse: true };
  /** Phones in portrait. */
  const COMPACT = [360, 390, 412, 599];
  /** Tablets and the last width before the desktop. */
  const MEDIUM = [600, 768, 860, 861, 1023];
  const SHORT: Array<[number, number]> = [[740, 360], [844, 390], [932, 430], [1023, 500]];
  const DESKTOP = [1024, 1440];
  /** Parts of the shell that are on screen. */
  const shown = (section: string, w: number, height = 900): string[] =>
    Object.entries(PARTS).filter(([, path]) => valueAt(at(section, path), 'display', w, { height }) !== 'none').map(([name]) => name);

  it('shows bar, canvas and tools on the board; phases and check take a phone over and open beside the canvas from 600 px on', () => {
    for (const w of COMPACT) {
      expect(shown('board', w), `${w}px`).toEqual(['bar', 'rail', 'canvas']);
      expect(shown('3d', w), `${w}px`).toEqual(['bar', 'rail', 'canvas']);
      expect(shown('phases', w), `${w}px`).toEqual(['header', 'inspector']);
      expect(shown('check', w), `${w}px`).toEqual(['inspector']);
      expect(valueAt(at('phases'), 'overflow-y', w), `${w}px`).toBe('auto');
    }
    for (const [w, height] of [...MEDIUM.map((x): [number, number] => [x, 900]), ...SHORT]) {
      const label = `${w}×${height}`;
      expect(shown('board', w, height), label).toEqual(['bar', 'rail', 'canvas']);
      expect(shown('phases', w, height), label).toEqual(['header', 'bar', 'rail', 'canvas', 'inspector']);
      expect(shown('check', w, height), label).toEqual(['bar', 'rail', 'canvas', 'inspector']);
      expect(valueAt(at('phases'), 'grid-template-columns', w, { height }), label).toContain('clamp(300px, 42vw, 400px)');
      expect(valueAt(at('board'), 'grid-template-columns', w, { height }) ?? '', label).not.toContain('clamp');
    }
  });

  it('gives the canvas every pixel the bars leave and never lets its bitmap size the row', () => {
    for (const w of [...COMPACT, ...MEDIUM]) {
      expect(valueAt(at('board'), 'grid-template', w), `${w}px`).toBe('53px auto minmax(0, 1fr) auto / minmax(0, 1fr)');
      expect(valueAt(at('board'), 'padding', w), `${w}px`).toBe('0');
      expect(valueAt(BODY, 'display', w), `${w}px`).toBe('contents');
      expect(valueAt(BODY_COLLAPSED, 'display', w), `${w}px`).toBe('contents');
      expect(valueAt(at('board', WRAP_PATH), 'contain', w), `${w}px`).toBe('size');
      expect(valueAt(at('board', PARTS.rail), 'min-width', w), `${w}px`).toBe('0');
    }
  });

  it('keeps every tool reachable: 44 px buttons in a strip that scrolls, at the left side in landscape', () => {
    for (const w of [...COMPACT, ...MEDIUM]) {
      expect(valueAt(RAIL, 'flex-direction', w), `${w}px`).toBe('row');
      expect(valueAt(RAIL, 'overflow-x', w), `${w}px`).toBe('auto');
      expect([valueAt(RAIL_BTN, 'width', w), valueAt(RAIL_BTN, 'height', w)], `${w}px`).toEqual(['44px', '44px']);
      expect(valueAt(STEPPER, 'flex-wrap', w), `${w}px`).toBe('wrap');
    }
    for (const [w, height] of SHORT) {
      expect(valueAt(RAIL, 'flex-direction', w, { height }), `${w}×${height}`).toBe('column');
      expect(valueAt(RAIL, 'overflow-y', w, { height }), `${w}×${height}`).toBe('auto');
    }
  });

  it('leaves pinch and pan on the canvas to the editor at every width; the overlay slot lets everything through', () => {
    for (const w of [...COMPACT, ...MEDIUM, ...DESKTOP]) {
      expect(valueAt(CANVAS, 'touch-action', w), `${w}px`).toBe('none');
      expect(valueAt(TOUCH_SLOT, 'position', w), `${w}px`).toBe('absolute');
      expect(valueAt(TOUCH_SLOT, 'pointer-events', w), `${w}px`).toBe('none');
    }
  });

  it('gives the HUD, CLI and status controls touch sizes (coarse pointers only; #87 block)', () => {
    for (const w of [...COMPACT, ...MEDIUM, ...DESKTOP]) {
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
    for (const w of [...COMPACT, ...MEDIUM, ...DESKTOP]) {
      expect(valueAt(STAGE, 'overflow-y', w), `${w}px`).toBe('hidden');
      expect(valueAt(STAGE, 'align-items', w), `${w}px`).toBe('stretch');
    }
  });

  it('leaves the desktop from 1024 px on unchanged, also a low window', () => {
    for (const [w, height] of [[1024, 768], [1024, 390], [1440, 900]]) {
      const label = `${w}×${height}`;
      const get = (el: ReturnType<typeof element>, prop: string): string | null => valueAt(el, prop, w, { height });
      expect(shown('phases', w, height), label).toEqual(['header', 'rail', 'palette', 'canvas', 'inspector']);
      expect(get(at('board'), 'display'), label).toBe('flex');
      expect(get(BODY, 'display'), label).toBe('grid');
      expect(get(BODY, 'grid-template-columns'), label).toBe(
        w > 1080 ? '44px 218px minmax(320px, 1fr) 244px' : '42px 192px minmax(280px, 1fr) 216px'
      );
      expect(get(BODY, 'grid-template-rows'), label).toBeNull();
      expect(get(at('board', PARTS.rail), 'min-width'), label).toBeNull();
      expect(get(at('board'), 'overflow-y'), label).toBeNull();
      expect(get(STEPPER, 'flex-wrap'), label).toBeNull();
      expect(get(at('board', WRAP_PATH), 'contain'), label).toBeNull();
      expect(get(at('board', HUD_PATH), 'position'), label).toBe('absolute');
      expect([get(RAIL_BTN, 'width'), get(RAIL_BTN, 'height')], label).toEqual(['34px', '30px']);
    }
  });
});

const COARSE_MEDIA = '@media (pointer: coarse)';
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
  /** Phones (≤ 400 / ≤ 560 / ≤ 860), tablets, both sides of 1024 and of the desktop topbar steps, 1440 px reference. */
  const WIDTHS = [360, 412, 768, 844, 1020, 1023, 1024, 1081, 1220, 1360, 1440];
  const SCALES = [0.86, 1, 1.3];
  /** valueAt() walks the whole cascade per lookup; these two sweeps make about 1 600 lookups. */
  const SWEEP_TIMEOUT_MS = 30_000;
  const TOPBAR = 'html body header.topbar';
  /** MF-13 and every other form control the partials give a font size (plus unstyled ones). */
  const FORM_CONTROLS: Record<string, string> = {
    boardSelect: `${TOPBAR} div.brand select#boardSelect.select-ctrl.board-select`,
    projectName: `${TOPBAR} div.brand input#projectNameInput.project-name-input[type="text"]`,
    projectNameInMenu: `${TOPBAR}.is-narrow div#topbarActions.topbar-actions div#topbarNameSlot.mobile-name-slot input#projectNameInput.project-name-input[type="text"]`,
    presetSelect: `${TOPBAR} div.topbar-controls select#presetSelect.select-ctrl`,
    codeProfile: 'html body div.code-toolbar select#codeProfileSelect.select-ctrl.code-profile-select',
    catalogSearch: 'html body aside.sidebar div.search-row input#searchInput[type="search"]',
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
    serverToken: 'html body input.settings-input[type="password"]',
    shieldPreset: 'html body div.shield-options-controls label.shield-opt-group select.shield-select.shield-opt-select',
    shieldSelect: 'html body select.shield-select.shield-select-full',
    shieldWidth: 'html body div.shield-options-controls label.shield-opt-group input.shield-opt-num[type="number"]',
    shieldText: 'html body input.shield-opt-text[type="text"]',
    shieldField: 'html body label.shield-field input[type="number"]',
    shieldPopNum: 'html body input.shield-pop-num[type="number"]',
    shieldSilk: 'html body input.shield-silk-input[type="text"]',
    shieldCli: 'html body div.shield-cli-bar div.shield-cli-row input.shield-cli-input[data-shield-cli-input]',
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
  tall('html body nav#mobileNav.mobile-nav button.mnav-btn[data-section="parts"]', 'var(--tap-comfort)');
  tall(`${TOPBAR} div#topbarActions.topbar-actions div#projectMenuPopover.project-menu-popover button#btnSaveProject.pm-item`, 'var(--tap-comfort)');
  tall(`${TOPBAR} div#topbarActions.topbar-actions div#langMenuPopover.lang-menu-popover button.pm-item.lang-item[data-lang="de"]`, 'var(--tap-comfort)');
  tall('html body div.sheet div.sheet-panel div.sheet-body button.sheet-item[data-mws-id="device"]', 'var(--tap-comfort)');
  both('html body div.sheet div.sheet-panel div.sheet-head button.sheet-close', 'var(--tap-comfort)');
  both('html body div#workspaceBanner.mobile-banner button.mobile-banner-close', 'var(--tap-comfort)');
  tall(`${TOPBAR} div#topbarActions.topbar-actions div#topbarNameSlot.mobile-name-slot input#projectNameInput.project-name-input`, 'var(--tap-comfort)');
  // The theme toggle is a topbar icon button on wide screens and an entry of the open ⋯ popover on phones.
  tall(`${TOPBAR} div#topbarActions.topbar-actions.open button#btnThemeToggle.btn.btn-ghost.btn-icon.theme-btn`, 'var(--tap-comfort)');

  it('defines the tap tokens in 01-base-layout.css (24 px minimum, 44 px comfort)', () => {
    const tokens = rootTokens();
    expect(tokens['--tap-min']).toBe('24px');
    expect(tokens['--tap-comfort']).toBe('44px');
  });

  it('ends every partial with exactly one @media (pointer: coarse) block and has no other coarse rules', () => {
    for (const file of stylePartials()) {
      const preludes = topLevelPreludes(readStyle(file));
      // No width-scoped coarse blocks either: the #85 interim rules live in the 09 and 11 blocks now.
      expect(preludes.filter((p) => /pointer:\s*coarse/.test(p)), file).toEqual([COARSE_MEDIA]);
      expect(preludes.pop(), file).toBe(COARSE_MEDIA);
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
    // The generic floor in 01 covers unstyled controls: input (text-like types), select and textarea.
    const generic = coarseFonts.filter((r) => r.file === '01-base-layout.css').flatMap(selectors);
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
