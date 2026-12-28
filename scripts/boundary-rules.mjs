// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Rule-based boundary ratchets for check-boundaries.mjs (#53): pure functions over per-file records, unit-tested in scripts.test.mjs.
// Every baseline below may only shrink; growth is an error, shrinkage yields a tighten hint.

/** The legacy global state singleton every ratchet below counts imports of. */
export const STATE_MODULE = 'src/core/state.ts';

/** [STATE-RATCHET] Ceiling for non-test files importing `core/state` (may only shrink). */
export const STATE_IMPORT_CEILING = 73;

/** [STATE-RATCHET] Zones where importing `core/state` is forbidden outright (pure codegen, headless services, catalog loaders). */
export const STATE_FORBIDDEN_ZONES = ['src/core/codegen/', 'src/services/', 'src/catalog/'];

/** [STATE-RATCHET] Legacy files inside a forbidden zone that still import `core/state`. */
export const STATE_ZONE_BASELINE = new Set([]);

/** [PROJECT-WRITE] The project, open for writing (#54). Everybody else reads it through `core/state`. */
export const PROJECT_MODULE = 'src/core/project-state.ts';

/** [PROJECT-WRITE] Changes go through `changeProject()`, which adds the undo step, the drawing and the draft. */
const mayWriteProject = (rel) => rel === STATE_MODULE || rel.startsWith('src/store/project/');

/** [PROJECT-WRITE] What gets past the readonly types of `state`: `tsc` finds everything else. */
const WRITE_DETOURS = [
  ['Object.assign() on state', /\bObject\s*\.\s*assign\s*\(\s*state\b/],
  ['a cast of state', /\bstate\s+as\b(?!\s+const\b)/],
  ['a cast of a part of state', /\bstate(?:\s*\??\.\s*[\w$]+|\s*!|\s*\[[^\]]*\])+\s+as\s+(?:any|unknown)\b/],
  ['a cast to a writable type', /\bas\s+(?:unknown\s+as\s+)?(?:ProjectState|EditableInstance)\b/]
];

/** [HEADLESS+] Layers that must stay free of browser globals, DOM element types and viewport queries. */
export const HEADLESS_PLUS_LAYERS = new Set(['types', 'boards', 'catalog', 'store', 'services', 'core']);

/**
 * [HEADLESS+] Explicit per-file token baseline. A listed file may drop tokens (tighten hint)
 * but never gain new ones; any unlisted headless file must stay at zero.
 */
export const HEADLESS_PLUS_BASELINE = {
  'src/boards/index.ts': ['window'],
  // Browser JS embedded in the generated standalone iBOM / paper-template HTML, not executed by the app.
  'src/core/shield/export/ibom.ts': ['localStorage', 'window'],
  'src/core/shield/export/paper-template.ts': ['window'],
  // #88: viewport check, theme / Auto-Save start detection and storage keys moved to src/ui/.
  'src/core/state.ts': ['SVG*Element'],
  'src/store/settings.ts': ['localStorage', 'window'],
  'src/types/state.ts': ['SVG*Element']
};

const BROWSER_TOKEN_PATTERNS = [
  // `window.` followed by an identifier, so prose like "sync window." in a string does not count.
  ['window', /\bwindow\s*\.\s*[A-Za-z_$]/],
  ['localStorage', /\blocalStorage\b/],
  ['sessionStorage', /\bsessionStorage\b/],
  ['HTML*Element', /\bHTML[A-Za-z]*Element\b/],
  ['SVG*Element', /\bSVG[A-Za-z]*Element\b/],
  // #88: window size and media queries belong to src/ui/layout/viewport.ts; no headless file may use them (zero baseline).
  ['viewport', /\b(?:innerWidth|innerHeight|outerWidth|outerHeight|matchMedia|visualViewport|devicePixelRatio)\b/]
];

/** Returns the sorted browser-global tokens a comment-stripped source uses. */
export function detectBrowserTokens(code) {
  return BROWSER_TOKEN_PATTERNS.filter(([, re]) => re.test(code))
    .map(([token]) => token)
    .sort();
}

/**
 * @typedef {{ rel: string, layer: string, code: string, targets: string[] }} FileRecord
 * `code` is comment-stripped source, `targets` are resolved repo-relative import paths. Test files are excluded by the caller.
 */

/** The detours of WRITE_DETOURS a comment-stripped source takes. */
export function detectWriteDetours(code) {
  return WRITE_DETOURS.filter(([, re]) => re.test(code)).map(([name]) => name);
}

/** Evaluates the three rules over all runtime files and returns `{ errors, hints }`. */
export function evaluateRatchets(records, opts = {}) {
  const stateCeiling = opts.stateCeiling ?? STATE_IMPORT_CEILING;
  const stateZoneBaseline = opts.stateZoneBaseline ?? STATE_ZONE_BASELINE;
  const headlessBaseline = opts.headlessBaseline ?? HEADLESS_PLUS_BASELINE;

  const errors = [];
  const hints = [];
  const stateImporters = [];
  const seenFiles = new Set(records.map((r) => r.rel));

  for (const { rel, layer, code, targets } of records) {
    if (targets.includes(STATE_MODULE)) {
      stateImporters.push(rel);
      if (STATE_FORBIDDEN_ZONES.some((zone) => rel.startsWith(zone)) && !stateZoneBaseline.has(rel)) {
        errors.push(`[STATE-RATCHET] ${rel} must not import core/state (forbidden in ${STATE_FORBIDDEN_ZONES.join(', ')}); pass data in explicitly`);
      }
    }

    if (!mayWriteProject(rel)) {
      const detours = detectWriteDetours(code);
      if (targets.includes(PROJECT_MODULE)) detours.unshift(`an import of ${PROJECT_MODULE}`);
      if (detours.length > 0) {
        errors.push(`[PROJECT-WRITE] ${rel} writes past the project actions with ${detours.join(', ')}; use an action of src/store/project/ or changeProject()`);
      }
    }

    if (HEADLESS_PLUS_LAYERS.has(layer)) {
      const found = detectBrowserTokens(code);
      const allowed = new Set(headlessBaseline[rel] || []);
      const extra = found.filter((tok) => !allowed.has(tok));
      if (extra.length > 0) {
        errors.push(`[HEADLESS+] Headless layer "${layer}" (${rel}) must not use ${extra.join(', ')}; inject it from src/ui/ or extend HEADLESS_PLUS_BASELINE only with maintainer approval`);
      }
      const dropped = [...allowed].filter((tok) => !found.includes(tok));
      if (dropped.length > 0) {
        hints.push(`[HEADLESS+] ${rel} no longer uses ${dropped.join(', ')} — tighten HEADLESS_PLUS_BASELINE`);
      }
    }
  }

  if (stateImporters.length > stateCeiling) {
    errors.push(`[STATE-RATCHET] ${stateImporters.length} files import core/state (ratchet ceiling: ${stateCeiling}); new code must take explicit inputs instead`);
  } else if (stateImporters.length < stateCeiling) {
    hints.push(`[STATE-RATCHET] ${stateImporters.length} files import core/state — lower STATE_IMPORT_CEILING from ${stateCeiling}`);
  }
  for (const rel of stateZoneBaseline) {
    if (!stateImporters.includes(rel)) hints.push(`[STATE-RATCHET] ${rel} no longer imports core/state — remove from STATE_ZONE_BASELINE`);
  }
  for (const rel of Object.keys(headlessBaseline)) {
    if (!seenFiles.has(rel)) hints.push(`[HEADLESS+] ${rel} no longer exists — remove from HEADLESS_PLUS_BASELINE`);
  }

  return { errors, hints, stateImporterCount: stateImporters.length };
}
