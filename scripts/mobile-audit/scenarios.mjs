// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Mobile audit (#83): declarative viewport matrix and views (docs/MOBILE_UI_CONCEPT.md §1), pure scenario builder

/** Widths up to this value get the single-panel phone layout (`03-mobile.css`). */
export const PHONE_MAX_WIDTH = 960;

/**
 * The §1 matrix plus a 1440 px desktop reference (§9.1 keeps desktop screenshots at 1024 and 1440 unchanged).
 * `touch` turns on touch emulation, so `(pointer: coarse)` and `(hover: none)` match; `mobile` is the CDP flag.
 */
export const MATRIX = Object.freeze([
  { id: '360x640', width: 360, height: 640, touch: true, mobile: true, label: 'phone portrait' },
  { id: '390x844', width: 390, height: 844, touch: true, mobile: true, label: 'phone portrait' },
  { id: '412x915', width: 412, height: 915, touch: true, mobile: true, label: 'phone portrait' },
  { id: '844x390', width: 844, height: 390, touch: true, mobile: true, label: 'phone landscape' },
  { id: '768x1024', width: 768, height: 1024, touch: true, mobile: true, label: 'tablet portrait' },
  { id: '1024x768-touch', width: 1024, height: 768, touch: true, mobile: true, label: 'tablet landscape (touch)' },
  { id: '1024x768', width: 1024, height: 768, touch: false, mobile: false, label: 'desktop (mouse)' },
  { id: '961x768', width: 961, height: 768, touch: false, mobile: false, label: 'threshold, desktop layout' },
  { id: '960x768', width: 960, height: 768, touch: false, mobile: false, label: 'threshold, phone layout' },
  { id: '1440x900', width: 1440, height: 900, touch: false, mobile: false, label: 'desktop reference' }
]);

/** Everything on screen except the topbar, which has its own `topbar` view. */
const MAIN_REGION = Object.freeze({ include: ['body'], exclude: ['.topbar'] });
/** Drawn canvases clip on purpose; their overflow is no finding. */
const CANVAS = Object.freeze(['#canvasWrapper', '.shield-canvas', 'canvas']);

/**
 * Views per layout. Fields the runner understands:
 * - `layouts`: `phone` (≤ 960 px) and/or `desktop`;
 * - `workspace`: activate this workspace first (default `hardware`);
 * - `mobileView`: tap this bottom-nav entry first (phone layout only);
 * - `open`: click the first element matching this selector; `ready`: wait until it is visible;
 * - `close` / `closeWhen`: undo `open` afterwards (only if `closeWhen` matches);
 * - `region`: which part of the page is measured; `canvas`: containers whose clipping is intended;
 * - `metrics`: named element sizes for the report; `checkSwitch`: a workspace switch must be reachable.
 */
export const VIEWS = Object.freeze([
  { id: 'topbar', layouts: ['phone', 'desktop'], region: { include: ['.topbar'] } },
  {
    id: 'board', layouts: ['phone'], mobileView: 'board', region: MAIN_REGION, canvas: CANVAS,
    metrics: { canvas: '#canvasWrapper' }, checkSwitch: true
  },
  { id: 'parts', layouts: ['phone'], mobileView: 'parts', region: MAIN_REGION, canvas: CANVAS, checkSwitch: true },
  { id: 'wiring', layouts: ['phone'], mobileView: 'wiring', region: MAIN_REGION, canvas: CANVAS, checkSwitch: true },
  { id: 'code', layouts: ['phone'], mobileView: 'code', region: MAIN_REGION, canvas: CANVAS, checkSwitch: true },
  {
    id: 'hardware', layouts: ['desktop'], region: MAIN_REGION, canvas: CANVAS,
    metrics: { canvas: '#canvasWrapper' }, checkSwitch: true
  },
  {
    id: 'menu', layouts: ['phone'], open: '#btnMobileMenu', ready: '#topbarActions.open',
    close: '#btnMobileMenu', closeWhen: '#topbarActions.open', region: { include: ['#topbarActions'] }
  },
  {
    id: 'workspaces', layouts: ['phone'], open: '#btnWorkspaceMenu', ready: '.sheet-panel',
    close: '.sheet-close', closeWhen: '.sheet', region: { include: ['.sheet-panel'] }
  },
  {
    id: 'help', layouts: ['phone', 'desktop'], mobileView: 'board', open: '#btnShortcutsHelp', ready: '#shortcutsPopover',
    close: '#btnShortcutsHelp', closeWhen: '#btnShortcutsHelp[aria-expanded="true"]', region: { include: ['#shortcutsPopover'] }
  },
  {
    id: 'device', layouts: ['phone', 'desktop'], workspace: 'device', ready: '.dev-body-grid', region: MAIN_REGION,
    canvas: CANVAS, metrics: { stage: '#workspaceStage' }, checkSwitch: true
  },
  {
    id: 'shield', layouts: ['phone', 'desktop'], workspace: 'shield', ready: '.shield-body', region: MAIN_REGION,
    canvas: CANVAS, metrics: { stage: '#workspaceStage', shieldBody: '.shield-body' }, checkSwitch: true
  },
  { id: 'program', layouts: ['phone', 'desktop'], workspace: 'program', region: MAIN_REGION, canvas: CANVAS, checkSwitch: true },
  {
    id: 'settings', layouts: ['phone', 'desktop'], open: '#btnOpenSettings', ready: '#settingsModal:not(.hidden)',
    close: '#btnCloseSettingsModal', closeWhen: '#settingsModal:not(.hidden)', region: { include: ['#settingsModal'] }
  },
  {
    id: 'info', layouts: ['phone', 'desktop'], mobileView: 'parts', open: '.cat-info-btn', ready: '#compInfoModal:not(.hidden)',
    close: '#btnCloseInfoModal', closeWhen: '#compInfoModal:not(.hidden)', region: { include: ['#compInfoModal'] }
  }
]);

export const LANGS = Object.freeze(['en', 'de', 'sq']);
export const THEMES = Object.freeze(['dark', 'light']);

export function layoutOf(size) {
  return size.width <= PHONE_MAX_WIDTH ? 'phone' : 'desktop';
}

/** `360x640/board`, plus `.de` / `.light` when the run is not English / dark. */
export function scenarioId(size, view, lang = 'en', theme = 'dark') {
  return `${size.id}/${view.id}${lang === 'en' ? '' : `.${lang}`}${theme === 'dark' ? '' : `.${theme}`}`;
}

/**
 * All scenarios of a run, grouped per page load (one size × language × theme): `[{ size, lang, theme, scenarios }]`.
 * `only` is a RegExp (or source string) matched against the scenario id; empty groups are dropped.
 */
export function buildScenarioGroups({ matrix = MATRIX, views = VIEWS, langs = ['en'], themes = ['dark'], only = null } = {}) {
  const filter = only == null ? null : (only instanceof RegExp ? only : new RegExp(only));
  const groups = [];
  for (const lang of langs) {
    for (const theme of themes) {
      for (const size of matrix) {
        const layout = layoutOf(size);
        const scenarios = views
          .filter((view) => view.layouts.includes(layout))
          .map((view) => ({ id: scenarioId(size, view, lang, theme), size, view, lang, theme, layout }))
          .filter((s) => !filter || filter.test(s.id));
        if (scenarios.length) groups.push({ size, lang, theme, scenarios });
      }
    }
  }
  return groups;
}
