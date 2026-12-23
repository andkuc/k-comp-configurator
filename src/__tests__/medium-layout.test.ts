// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #92 Medium layout (600–1023 px): the canvas keeps its place next to one pane, workspace tabs in the topbar
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addComponent } from '../core/hardware';
import { state } from '../core/state';
import { appBus } from '../store/bus';
import { uiSessionStore } from '../store/ui-session';
import { setMobileView } from '../ui/dom-utils';
import { renderCatalogList } from '../ui/inspector';
import { bindMobileViewPolicy, openDefaultPane } from '../ui/layout/mobile-view';
import { isMobileShell, isSinglePanel } from '../ui/layout/viewport';
import { cascade, declarations, element, valueAt } from './helpers/css-cascade';
import { resetArchEnv } from './helpers/test-env';

const view = (): string => uiSessionStore.get().mobileView;
let cleanup: Array<() => void> = [];

function resizeTo(width: number, height: number): void {
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', height);
  window.dispatchEvent(new Event('resize'));
}
/** What main.ts does at start, in a window of this size. */
function startAt(width: number, height: number): void {
  resizeTo(width, height);
  cleanup.push(bindMobileViewPolicy());
  openDefaultPane();
}

beforeEach(() => {
  resetArchEnv('kcomp-v2');
  uiSessionStore.reset();
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
  document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '');
});
afterEach(() => {
  cleanup.forEach((off) => off());
  cleanup = [];
  vi.unstubAllGlobals();
});

describe('#92 which pane is open', () => {
  it('starts with Parts on a tablet, with the board alone on phones in both orientations and on desktop', () => {
    for (const [width, height, expected] of [
      [768, 1024, 'parts'], [600, 960, 'parts'], [1023, 768, 'parts'], [360, 640, 'board'], [844, 390, 'board'], [1024, 768, 'board'], [1440, 900, 'board']
    ] as const) {
      uiSessionStore.reset();
      startAt(width, height);
      expect(view(), `${width}×${height}`).toBe(expected);
    }
  });

  it('opens Parts when a desktop window shrinks to medium, and never over a section somebody chose', () => {
    startAt(1280, 800);
    resizeTo(900, 800);
    expect(view()).toBe('parts');

    setMobileView('code');
    resizeTo(1280, 800);
    resizeTo(900, 800);
    expect(view()).toBe('code');

    // A phone that turns to landscape shows what it showed before.
    setMobileView('board');
    resizeTo(390, 844);
    resizeTo(844, 390);
    expect(view()).toBe('board');
  });

  it('keeps the pane for "locate", placement and presets; compact switches to the board', async () => {
    startAt(768, 1024);
    expect([isMobileShell(), isSinglePanel()]).toEqual([true, false]);
    await addComponent('bmp280', { skipUndo: true });
    renderCatalogList();
    const flash = vi.fn();
    cleanup.push(appBus.on('target:flash', flash));
    const locate = (): void => document.querySelector<HTMLElement>('[data-cat-locate="bmp280"]')!.click();

    locate();
    appBus.emit('ui:showBoard');
    appBus.emit('preset:loaded', { presetId: 'x' } as never);
    expect(view()).toBe('parts');
    expect(flash).toHaveBeenCalledOnce();
    expect(uiSessionStore.get().needsMobileFit, 'the new module is in view already').toBe(false);

    resizeTo(390, 844);
    locate();
    expect(view()).toBe('board');
    expect(state.focusedId).toBe(state.active[0].instanceId);
  });

  it('refreshes the canvas when a pane takes or returns width', () => {
    startAt(768, 1024);
    const apply = vi.fn();
    cleanup.push(appBus.on('viewport:applyViewBox', apply));
    setMobileView('wiring');
    setMobileView('board');
    expect(apply).toHaveBeenCalledTimes(2);
    resizeTo(390, 844);
    setMobileView('parts');
    expect(apply, 'the canvas is hidden on compact widths').toHaveBeenCalledTimes(2);
  });
});

describe('#92 container queries: a component follows its own width', () => {
  const at = (chain: string, prop: string, width: number, containers: Record<string, number>): string | null =>
    valueAt(element(chain), prop, width, { containers });

  it('gives the catalog two columns in a pane and three on a wide phone', () => {
    const list = 'html body div.catalog-section div.catalog-list';
    for (const catalog of [276, 336, 479]) expect(at(list, 'grid-template-columns', 768, { catalog })).toBe('repeat(2, minmax(0, 1fr))');
    for (const catalog of [480, 575]) expect(at(list, 'grid-template-columns', 599, { catalog })).toBe('repeat(3, minmax(0, 1fr))');
  });

  it('folds the grids of a dialog by the width of its card', () => {
    const cols = (cls: string, dialog: number): string | null => at(`html body div.modal-card div.${cls}`, 'grid-template-columns', 768, { dialog });
    expect([cols('info-hero-grid', 600), cols('info-hero-grid', 601)]).toEqual(['1fr', '208px 1fr']);
    expect([cols('about-grid', 540), cols('about-grid', 558)]).toEqual(['1fr', '1fr 1fr']);
    expect([cols('settings-layout', 562), cols('settings-layout', 720)]).toEqual(['minmax(0, 1fr)', '188px minmax(0, 1fr)']);
  });

  it('puts the stacked Shield parts side by side with full-width headings', () => {
    const list = 'html body div.shield-palette div.shield-part-list';
    expect(at(list, 'grid-template-columns', 768, { 'shield-panel': 746 })).toBe('repeat(2, minmax(0, 1fr))');
    expect(at(list, 'grid-template-columns', 390, { 'shield-panel': 368 })).toBeNull();
  });

  it('sets up containers below the desktop width only, never around the fixed help popover or a printed page', () => {
    const defined = cascade().filter((r) => 'container' in declarations(r) || 'container-type' in declarations(r));
    const names = defined.map((r) => declarations(r).container?.split('/')[0].trim());
    const queried = [...new Set(cascade().flatMap((r) => r.container).map((c) => c.split(' ')[1]))].sort();
    expect([...new Set(names)].sort(), 'every query has its container').toEqual(queried);
    for (const r of defined) {
      // ≥ 1024 px stays free of containment (stacking contexts, fixed descendants).
      expect(r.media.join(), `${r.file} ${r.selector}`).toMatch(/max-width: (?:860|1023)px/);
      // A container may trap position: fixed (#84 popover inside the canvas), and the lab sheet has to break across pages.
      expect(r.selector).not.toMatch(/stage-area|canvas-wrapper|zoom-hud|\.workspace\b|print-modal|^\.modal/);
    }
  });
});

describe('#92 medium layout CSS', () => {
  const at = (chain: string, prop: string, width: number): string | null => valueAt(element(chain), prop, width);
  const body = (section: string): string => `html body[data-mobile-view="${section}"]`;
  const STAGE = 'main.workspace section.stage-area';
  const PANES: Array<[string, string]> = [['parts', 'main.workspace aside.sidebar'], ['wiring', 'main.workspace aside.inspector'], ['code', 'main.workspace aside.inspector']];

  it('shows the canvas with every section and one pane to its right; compact shows one of them', () => {
    for (const w of [600, 768, 1023]) {
      expect(at('html body main.workspace', 'flex-direction', w) ?? 'row').toBe('row');
      for (const [section, pane] of PANES) {
        expect(at(`${body(section)} ${STAGE}`, 'display', w), `${section} @ ${w}`).toBe('flex');
        expect(at(`${body(section)} ${pane}`, 'display', w), `${section} @ ${w}`).toBe('flex');
        expect(at(`${body(section)} ${pane}`, 'order', w), 'right of the canvas, whatever the DOM order').toBe('1');
        expect(at(`${body(section)} ${pane}`, 'flex-basis', w) ?? at(`${body(section)} ${pane}`, 'flex', w)).toContain('clamp(300px, 42vw, 400px)');
        expect(at(`${body('board')} ${pane}`, 'display', w), '"Board" closes the pane').toBe('none');
      }
    }
    for (const w of [360, 599]) {
      expect(at(`${body('board')} ${STAGE}`, 'display', w)).toBe('flex');
      for (const [section, pane] of PANES) {
        expect(at(`${body(section)} ${STAGE}`, 'display', w), `${section} @ ${w}`).toBe('none');
        expect(at(`${body(section)} ${pane}`, 'display', w), `${section} @ ${w}`).toBe('flex');
      }
    }
  });

  it('has exactly one workspace switch per width: button below 600 px, tablist from there on, icons only below 1181 px', () => {
    const TOPBAR = 'html body header.topbar';
    for (const w of [360, 599, 600, 1023, 1024, 1440]) {
      const button = at(`${TOPBAR} button.mobile-ws-btn`, 'display', w) !== 'none';
      const tabs = at(`${TOPBAR} nav.workspace-switch`, 'display', w) !== 'none';
      expect([button, tabs], `${w}px`).toEqual(w < 600 ? [true, false] : [false, true]);
    }
    for (const w of [600, 1023]) expect(at(`${TOPBAR} nav.workspace-switch button.ws-tab-btn span.ws-tab-lbl`, 'display', w)).toBe('none');
  });
});
