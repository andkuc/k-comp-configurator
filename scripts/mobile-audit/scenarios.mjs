// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Mobile audit (#83): declarative viewport matrix and views (docs/MOBILE_UI_CONCEPT.md §1), pure scenario builder

/** Size classes of src/ui/layout/breakpoints.ts (#92; scripts.test.mjs compares the values): the last width of each. */
export const COMPACT_MAX_WIDTH = 599;
export const MEDIUM_MAX_WIDTH = 1023;
/** `short`: a mobile-shell window up to this height (phone in landscape). */
export const SHORT_MAX_HEIGHT = 500;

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
  { id: '1023x768', width: 1023, height: 768, touch: false, mobile: false, label: 'last medium width (mouse)' },
  { id: '600x960', width: 600, height: 960, touch: true, mobile: true, label: 'first medium width, small tablet' },
  { id: '1440x900', width: 1440, height: 900, touch: false, mobile: false, label: 'desktop reference' }
]);

/** Layouts with the mobile shell (⋯ menu, section nav). Only `compact` has the workspace button, the others the tablist. */
const MOBILE = Object.freeze(['compact', 'medium']);
const ALL = Object.freeze([...MOBILE, 'expanded']);
/** Everything on screen except the topbar, which has its own `topbar` view. */
const MAIN_REGION = Object.freeze({ include: ['body'], exclude: ['.topbar'] });
/** Drawn canvases clip on purpose; their overflow is no finding. */
const CANVAS = Object.freeze(['#canvasWrapper', '.shield-canvas', 'canvas']);

/**
 * Views per layout. Fields the runner understands:
 * - `layouts`: the size classes that have this view (`compact`, `medium`, `expanded`);
 * - `phone`: only where the stage chrome folds (`compact` or `short`, see `isPhone`);
 * - `touch`: only at sizes with a touch screen;
 * - `workspace`: activate this workspace first (default `hardware`);
 * - `mobileView`: tap this bottom-nav entry first (mobile shell only);
 * - `open`: click the first element matching this selector, or one after the other of a list (a switch in a sheet);
 *   `ready`: wait until it is visible;
 * - `tap` / `taps`: touch it with a finger instead, this many times (default 1): the canvas and the placement tell
 *   finger and mouse apart (#95); together with `open` it comes after it (#96: choose a part, then place it);
 * - `close` / `closeWhen`: undo `open` afterwards (only if `closeWhen` matches);
 * - `region`: which part of the page is measured; `canvas`: containers whose clipping is intended;
 * - `metrics`: named element sizes for the report; `checkSwitch`: a workspace switch must be reachable.
 */
export const VIEWS = Object.freeze([
  { id: 'topbar', layouts: ALL, region: { include: ['.topbar'] } },
  {
    id: 'board', layouts: MOBILE, mobileView: 'board', region: MAIN_REGION, canvas: CANVAS,
    metrics: { canvas: '#canvasWrapper' }, checkSwitch: true
  },
  {
    id: 'onboard', layouts: MOBILE, phone: true, mobileView: 'board', open: '#btnOnboardToggle', ready: '.onboard-bar.is-open .ob-pill',
    close: '#btnOnboardToggle', closeWhen: '.onboard-bar.is-open', region: MAIN_REGION, canvas: CANVAS,
    metrics: { canvas: '#canvasWrapper' }
  },
  {
    id: 'warnings', layouts: MOBILE, phone: true, mobileView: 'board', open: '#btnWarnings', ready: '.sheet-panel .warn-text',
    close: '.sheet-close', closeWhen: '.sheet', region: { include: ['.sheet-panel'] }
  },
  { id: 'parts', layouts: MOBILE, mobileView: 'parts', region: MAIN_REGION, canvas: CANVAS, checkSwitch: true },
  { id: 'wiring', layouts: MOBILE, mobileView: 'wiring', region: MAIN_REGION, canvas: CANVAS, checkSwitch: true },
  { id: 'code', layouts: MOBILE, mobileView: 'code', region: MAIN_REGION, canvas: CANVAS, checkSwitch: true },
  {
    id: 'hardware', layouts: ['expanded'], region: MAIN_REGION, canvas: CANVAS,
    metrics: { canvas: '#canvasWrapper' }, checkSwitch: true
  },
  {
    id: 'menu', layouts: MOBILE, open: '#btnMobileMenu', ready: '#topbarActions.open',
    close: '#btnMobileMenu', closeWhen: '#topbarActions.open', region: { include: ['#topbarActions'] }
  },
  {
    id: 'workspaces', layouts: ['compact'], open: '#btnWorkspaceMenu', ready: '.sheet-panel',
    close: '.sheet-close', closeWhen: '.sheet', region: { include: ['.sheet-panel'] }
  },
  {
    id: 'help', layouts: ALL, mobileView: 'board', open: '#btnShortcutsHelp', ready: '#shortcutsPopover',
    close: '#btnShortcutsHelp', closeWhen: '#btnShortcutsHelp[aria-expanded="true"]', region: { include: ['#shortcutsPopover'] }
  },
  {
    id: 'device', layouts: ['expanded'], workspace: 'device', ready: '.dev-body-grid', region: MAIN_REGION,
    canvas: CANVAS, metrics: { stage: '#workspaceStage' }, checkSwitch: true
  },
  ...['monitor', 'plotter', 'flash'].map((section) => ({
    id: `device-${section}`, layouts: MOBILE, workspace: 'device', mobileView: section, ready: '.dev-body-grid', region: MAIN_REGION,
    canvas: CANVAS, metrics: { stage: '#workspaceStage' }, checkSwitch: true
  })),
  {
    id: 'device-upload', layouts: MOBILE, workspace: 'device', mobileView: 'flash', open: '#btnDevUploadOpts',
    ready: '#devUploadPanel:not(.hidden)', close: '#btnDevUploadPanelClose', closeWhen: '#devUploadPanel:not(.hidden)',
    region: MAIN_REGION, canvas: CANVAS, metrics: { stage: '#workspaceStage' }
  },
  {
    id: 'shield', layouts: ['expanded'], workspace: 'shield', ready: '.shield-body', region: MAIN_REGION,
    canvas: CANVAS, metrics: { stage: '#workspaceStage', shieldBody: '.shield-body' }, checkSwitch: true
  },
  // Sections and sheets of the shield editor below the desktop width (#96). Without 3D: the CI runner has no WebGL2
  ...[['board', '.shield-mobile-bar'], ['phases', '.shield-stepper'], ['check', '.shield-coach-card']].map(([section, ready]) => ({
    id: `shield-${section}`, layouts: MOBILE, workspace: 'shield', mobileView: section, ready, region: MAIN_REGION,
    canvas: CANVAS, metrics: { stage: '#workspaceStage', canvas: '.shield-canvas-wrap' }, checkSwitch: true
  })),
  ...[['options', '[data-shield-sheet="options"]'], ['grid', '[data-shield-sheet="grid"]'], ['view', '[data-shield-sheet="view"]'], ['parts', '.shield-rail-slot [data-toggle-bom]']].map(([sheet, open]) => ({
    id: `shield-${sheet}`, layouts: MOBILE, workspace: 'shield', mobileView: 'board', open, ready: '.sheet-panel .shield-sheet',
    close: '.sheet-close', closeWhen: '.sheet', region: { include: ['.sheet-panel'] }
  })),
  // The section view (#163): beside the canvas on the desktop, below it in the view sheet, with its own way back
  ...[
    [['expanded'], '.shield-canvas-hud [data-view-mode="section"]', '.shield-canvas-hud [data-view-mode="2d"]'],
    [MOBILE, ['[data-shield-sheet="view"]', '.sheet-panel [data-view-mode="section"]'], '[data-cut-back]']
  ].map(([layouts, open, close]) => ({
    id: 'shield-section', layouts, workspace: 'shield', mobileView: 'board', open, ready: '[data-cut-faces] path', close,
    region: MAIN_REGION, canvas: CANVAS, metrics: { section: '[data-cut-svg="section"]', plan: '[data-cut-svg="plan"]' }, checkSwitch: true
  })),
  {
    // Places a wire jumper with a finger: context bar and nudge pad of the new part; undo takes it away again
    id: 'shield-selected', layouts: ALL, touch: true, workspace: 'shield', mobileView: 'board',
    open: '.shield-palette [data-place-fp="Jumper_Wire_RM10.16mm"]', tap: '.shield-canvas', ready: '.shield-nudge-pad [data-nudge]',
    close: '.shield-header-bar [data-act="undo"]', region: MAIN_REGION, canvas: CANVAS, metrics: { bar: '.shield-touch-bar', pad: '.shield-nudge-pad' }
  },
  { id: 'program', layouts: ALL, workspace: 'program', region: MAIN_REGION, canvas: CANVAS, checkSwitch: true },
  {
    id: 'settings', layouts: ALL, open: '#btnOpenSettings', ready: '#settingsModal:not(.hidden)',
    close: '#btnCloseSettingsModal', closeWhen: '#settingsModal:not(.hidden)', region: { include: ['#settingsModal'] }
  },
  {
    id: 'info', layouts: ALL, mobileView: 'parts', open: '.cat-info-btn', ready: '#compInfoModal:not(.hidden)',
    close: '#btnCloseInfoModal', closeWhen: '#compInfoModal:not(.hidden)', region: { include: ['#compInfoModal'] }
  },
  // Last, because the selection of the card and the pinned info stay after them
  {
    id: 'placing', layouts: ALL, touch: true, mobileView: 'parts', tap: '.cat-item[data-add]:not(.added)',
    ready: '#btnPlacementRotate:not(.hidden)', close: '#btnPlacementCancel', closeWhen: '#placementHint:not(.hidden)',
    region: { include: ['#placementHint', '.zoom-hud'] }, metrics: { hint: '#placementHint' }
  },
  {
    id: 'actions', layouts: ALL, touch: true, mobileView: 'board', tap: '#componentsLayer .comp-svg-inner', taps: 2,
    ready: '.sheet-panel .sheet-item', close: '.sheet-close', closeWhen: '.sheet', region: { include: ['.sheet-panel'] }
  },
  {
    id: 'pin-info', layouts: ALL, touch: true, mobileView: 'board', tap: '#boardMount .kcomp-pin-hit',
    ready: '#boardTooltip.is-pinned', region: { include: ['#boardTooltip'] }, metrics: { info: '#boardTooltip' }
  }
]);

export const LANGS = Object.freeze(['en', 'de', 'sq']);
export const THEMES = Object.freeze(['dark', 'light']);

export function layoutOf(size) {
  if (size.width <= COMPACT_MAX_WIDTH) return 'compact';
  return size.width <= MEDIUM_MAX_WIDTH ? 'medium' : 'expanded';
}

/** Phones in both orientations: `compact`, or `short` below the desktop width. */
export function isPhone(size) {
  const layout = layoutOf(size);
  return layout === 'compact' || (layout === 'medium' && size.height <= SHORT_MAX_HEIGHT);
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
          .filter((view) => view.layouts.includes(layout) && (!view.phone || isPhone(size)) && (!view.touch || size.touch))
          .map((view) => ({ id: scenarioId(size, view, lang, theme), size, view, lang, theme, layout }))
          .filter((s) => !filter || filter.test(s.id));
        if (scenarios.length) groups.push({ size, lang, theme, scenarios });
      }
    }
  }
  return groups;
}
