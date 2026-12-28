// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #92 Stage chrome below 1024 px: warnings counter with its sheet, foldable onboard strip, wrapping top row, side sheet
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocaleAsync } from '../i18n';
import { projectStore } from '../store';
import { appBus } from '../store/bus';
import { uiSessionStore } from '../store/ui-session';
import type { WarningItem } from '../types';
import { LAYOUT_STORAGE_KEY, saveLayoutPrefs } from '../ui/chrome-prefs';
import { renderOnboardBar, renderWarnings } from '../ui/inspector';
import { closeSheet } from '../ui/layout/sheet';
import { cascade, declarations, element, selectors, valueAt } from './helpers/css-cascade';
import { resetArchEnv } from './helpers/test-env';
import { state } from './helpers/project-state';
import { canvasSelection } from '../store/canvas-selection';

const byId = (id: string): HTMLElement => document.getElementById(id)!;
const sheet = (): HTMLElement | null => document.querySelector<HTMLElement>('.sheet');
const rows = (root: ParentNode): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('.warn-item'));
const ADVISORY = { text: 'Timing <advisory>', advisory: true, target: { instanceId: 'servo_1' } } as unknown as WarningItem;
const CONFLICT = { text: 'Address collision' } as unknown as WarningItem;
const ACTION = { text: 'Needs a free pin', actionNeeded: true } as unknown as WarningItem;

function loadStage(): void {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
  document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '');
}

beforeEach(async () => {
  resetArchEnv('kcomp-v2');
  await setLocaleAsync('en');
  loadStage();
});
afterEach(() => closeSheet());

describe('#92 warnings counter and sheet', () => {
  it('shows bar and counter for the same list, with the most urgent icon, and hides both without warnings', () => {
    const chip = byId('btnWarnings');
    renderWarnings([ADVISORY, CONFLICT, ACTION]);
    expect(rows(byId('warningsBar'))).toHaveLength(3);
    expect(chip.textContent).toBe('⚡3');
    expect(chip.getAttribute('aria-label')).toBe('Warnings and notes: 3');
    expect([byId('warningsBar'), chip].map((el) => el.classList.contains('is-advisory-only'))).toEqual([false, false]);

    renderWarnings([ADVISORY, CONFLICT]);
    expect(chip.textContent).toBe('⚠2');
    renderWarnings([ADVISORY]);
    expect(chip.textContent).toBe('ℹ1');
    expect([byId('warningsBar'), chip].map((el) => el.classList.contains('is-advisory-only'))).toEqual([true, true]);

    renderWarnings([]);
    expect([byId('warningsBar'), chip].map((el) => el.className.includes('hidden'))).toEqual([true, true]);
  });

  it('opens the current list as a sheet and closes it before "locate", with the focus back on the counter', () => {
    const chip = byId('btnWarnings');
    const flash = vi.fn(() => expect(sheet(), 'the board is in view when it flashes').toBeNull());
    const off = appBus.on('target:flash', flash);
    renderWarnings([CONFLICT]);
    renderWarnings([ADVISORY, CONFLICT]);
    chip.click();
    expect(sheet()!.querySelector('.sheet-title')!.textContent).toBe('Warnings and notes: 2');
    expect(chip.getAttribute('aria-expanded')).toBe('true');
    expect(rows(sheet()!).map((r) => r.querySelector('.warn-text')!.textContent)).toEqual(['Timing <advisory>', 'Address collision']);

    // A real button per target: reachable by keyboard and screen reader, unlike the icon in the desktop bar.
    const locate = sheet()!.querySelectorAll<HTMLElement>('button.warn-locate-btn[aria-label]');
    expect(locate).toHaveLength(1);
    expect(document.activeElement).toBe(locate[0]);
    expect(byId('warningsBar').querySelector('button.warn-locate-btn')).toBeNull();
    locate[0].click();
    expect(flash).toHaveBeenCalledOnce();
    expect(canvasSelection.moduleId()).toBe('servo_1');
    expect(chip.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(chip);
    off();
  });

  it('runs a quick action from the sheet once, after closing it', () => {
    const onboardId = 'onboard_buzzer';
    state.onboard[onboardId] = true;
    renderWarnings([{ ...ACTION, quickActions: [{ label: 'Free the pin', onboardId }] } as unknown as WarningItem]);
    byId('btnWarnings').click();
    sheet()!.querySelector<HTMLElement>('[data-quick-free]')!.click();
    expect(sheet()).toBeNull();
    expect(state.onboard[onboardId]).toBe(false);
  });
});

describe('#92 foldable onboard strip', () => {
  it('starts folded, counts what is on, unfolds on tap and stays that way over a re-render', () => {
    const bar = document.querySelector<HTMLElement>('.onboard-bar')!;
    const toggle = byId('btnOnboardToggle');
    const render = (): void => renderOnboardBar(projectStore.getDerived().onboardStates);
    render();
    const total = bar.querySelectorAll('.ob-pill').length;
    expect(byId('onboardCount').textContent).toBe(`${bar.querySelectorAll('.ob-pill.active').length}/${total}`);
    expect(total).toBeGreaterThan(5);
    expect([bar.classList.contains('is-open'), toggle.getAttribute('aria-expanded')]).toEqual([false, 'false']);
    expect(toggle.getAttribute('aria-controls')).toBe('onboardStrip');

    toggle.click();
    render();
    expect([bar.classList.contains('is-open'), toggle.getAttribute('aria-expanded')]).toEqual([true, 'true']);
    toggle.click();
    expect([bar.classList.contains('is-open'), toggle.getAttribute('aria-expanded')]).toEqual([false, 'false']);
  });

  it('is a session state: the saved desktop layout prefs do not know it', () => {
    uiSessionStore.patch({ onboardStripOpen: true });
    saveLayoutPrefs();
    expect(localStorage.getItem(LAYOUT_STORAGE_KEY) ?? '').not.toMatch(/onboard/i);
    uiSessionStore.reset();
    expect(uiSessionStore.get().onboardStripOpen).toBe(false);
  });
});

/** [width, height]: phones fold the stage chrome, tablets and every desktop window keep it. */
const PHONES: Array<[number, number]> = [[360, 640], [599, 900], [600, 500], [844, 390], [1023, 500]];
const OTHERS: Array<[number, number]> = [[600, 501], [768, 1024], [1023, 768], [1024, 390], [1440, 900]];

describe('#92 stage chrome CSS', () => {
  const displayAt = (chain: string, [w, height]: [number, number]): string | null => valueAt(element(chain), 'display', w, { height });

  it('swaps bar and label for counter and toggle on phones only (compact or short)', () => {
    const PHONE_ONLY = ['html body div.onboard-bar button.onboard-toggle', 'html body div.onboard-bar button.warn-chip'];
    const ELSEWHERE_ONLY = ['html body section.stage-area div.warnings-bar', 'html body div.onboard-bar div.onboard-strip'];
    for (const at of PHONES) {
      for (const el of PHONE_ONLY) expect(displayAt(el, at), `${el} ${at}`).toBe('inline-flex');
      for (const el of ELSEWHERE_ONLY) expect(displayAt(el, at), `${el} ${at}`).toBe('none');
      expect(displayAt('html body div.onboard-bar.is-open div.onboard-strip', at), String(at)).toBe('flex');
    }
    for (const at of OTHERS) {
      for (const el of PHONE_ONLY) expect(displayAt(el, at), `${el} ${at}`).toBe('none');
      for (const el of ELSEWHERE_ONLY) expect(displayAt(el, at), `${el} ${at}`).toBe('flex');
    }
  });

  it('folds the strip next to an open pane on a small tablet too, by the width of the bar itself', () => {
    const strip = 'html body div.onboard-bar div.onboard-strip';
    const fold = (width: number, bar: number): Array<string | null> =>
      [strip, 'html body div.onboard-bar button.onboard-toggle'].map((el) => valueAt(element(el), 'display', width, { containers: { onboard: bar } }));
    expect(fold(600, 300)).toEqual(['none', 'inline-flex']);
    expect(fold(768, 446)).toEqual(['flex', 'none']);
    // No container on desktop, so nothing there can fold.
    expect(valueAt(element('html body div.onboard-bar'), 'container', 768)).toBe('onboard / inline-size');
    expect(valueAt(element('html body div.onboard-bar'), 'container', 1024)).toBeNull();
  });

  it('lets legend, stage switch and resource pills share one wrapping row below 1024 px, and leaves desktop alone', () => {
    const row = document.querySelector<HTMLElement>('#canvasWrapper > .stage-top')!;
    expect(Array.from(row.children).map((el) => el.id)).toEqual(['pinLegend', 'hwStageModeSwitch', 'stageResourceHud']);
    const chain = 'html body div#canvasWrapper.canvas-wrapper div.stage-top';
    const children = ['div#pinLegend.pin-legend', 'div#hwStageModeSwitch.hw-stage-mode-switch', 'div#stageResourceHud.stage-resource-hud'];
    for (const w of [360, 768, 1023]) {
      expect(valueAt(element(chain), 'display', w)).toBe('flex');
      expect(valueAt(element(chain), 'flex-wrap', w)).toBe('wrap');
      for (const child of children) expect(valueAt(element(`${chain} ${child}`), 'position', w), `${child} @ ${w}px`).toBe('static');
      expect(valueAt(element(`${chain} ${children[1]}`), 'order', w), 'the switch keeps its place in schematic mode').toBe('-1');
    }
    for (const w of [1024, 1440]) {
      expect(valueAt(element(chain), 'display', w)).toBe('contents');
      for (const child of children) expect(valueAt(element(`${chain} ${child}`), 'position', w), `${child} @ ${w}px`).toBe('absolute');
    }
    // A stacking context here would lift the pills above the schematic overlay or hide the switch below it.
    const own = cascade().filter((r) => selectors(r).includes('.stage-top')).flatMap((r) => Object.keys(declarations(r)));
    for (const prop of ['z-index', 'transform', 'opacity', 'filter', 'isolation', 'contain', 'container-type']) expect(own).not.toContain(prop);
  });

  it('brings the sheet from the bottom on compact and from the right on medium widths', () => {
    const root = element('html body div.sheet');
    const panel = element('html body div.sheet div.sheet-panel');
    expect(valueAt(root, 'flex-direction', 599)).toBe('column');
    for (const w of [600, 844, 1023]) {
      expect([valueAt(root, 'flex-direction', w), valueAt(root, 'justify-content', w), valueAt(root, 'align-items', w)]).toEqual(['row', 'flex-end', 'stretch']);
      expect(valueAt(panel, 'width', w)).toBe('calc(min(400px, 100% - 56px) + var(--safe-right))');
      expect(valueAt(panel, 'max-height', w)).toBe('none');
    }
  });
});

describe('#92 short mode (phone in landscape, ≤ 500 px high and < 1024 px wide)', () => {
  const SHORT_MEDIA = '@media (max-width: 1023px) and (max-height: 500px)';
  const LANDSCAPE: Array<[number, number]> = [[568, 320], [844, 390], [1023, 500]];
  const NOT_SHORT: Array<[number, number]> = [[390, 844], [844, 501], [1024, 390]];
  const at = (chain: string, prop: string, [w, height]: [number, number]): string | null => valueAt(element(chain), prop, w, { height });

  it('lowers the topbar and gives the nav height back through the shared shell metrics', () => {
    const vars = cascade().filter((r) => r.selector === ':root' && r.media.join() === SHORT_MEDIA).map(declarations);
    expect(vars).toEqual([{ '--topbar-h': '44px', '--mobile-nav-h': '0px' }]);
    // calc() adds the nav height to other lengths: a unitless 0 would void the popover height.
    expect(vars[0]['--mobile-nav-h']).toMatch(/px$/);
  });

  it('puts the section nav on the left as a column that scrolls, next to banners and stage', () => {
    for (const size of LANDSCAPE) {
      expect(at('html body', 'display', size), String(size)).toBe('grid');
      expect(at('html body', 'grid-template-rows', size)).toBe('auto auto auto minmax(0, 1fr)');
      expect(at('html body header.topbar', 'grid-area', size)).toBe('1 / 1 / 2 / -1');
      expect(at('html body nav.mobile-nav', 'grid-area', size)).toBe('2 / 1 / -1 / 2');
      expect(at('html body nav.mobile-nav', 'grid-auto-flow', size)).toBe('row');
      expect(at('html body nav.mobile-nav', 'overflow-y', size)).toBe('auto');
      for (const main of ['main.workspace', 'section.workspace-stage']) expect(at(`html body ${main}`, 'grid-area', size), main).toBe('4 / 2');
    }
    for (const size of NOT_SHORT) {
      expect(at('html body', 'display', size), String(size)).not.toBe('grid');
      expect(at('html body nav.mobile-nav', 'grid-area', size)).toBeNull();
    }
  });

  it('places every child of <body> that takes part in the layout', () => {
    const FLOATING = /(?:^|\s)(?:modal|toast-region)(?:\s|$)/;
    const inFlow = Array.from(document.body.children).filter((el) => !['SCRIPT', 'STYLE', 'TEMPLATE'].includes(el.tagName) && !FLOATING.test(el.className));
    expect(inFlow.length).toBeGreaterThanOrEqual(6);
    for (const el of inFlow) {
      const own = [...el.classList].filter((c) => c !== 'hidden').map((c) => `.${c}`).join('');
      expect(at(`html body ${el.tagName.toLowerCase()}${own}`, 'grid-area', [844, 390]), own).not.toBeNull();
    }
  });
});
