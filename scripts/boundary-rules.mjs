// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Rule-based boundary ratchets for check-boundaries.mjs (#53): pure functions over per-file records, unit-tested in scripts.test.mjs.
// Every baseline below may only shrink; growth is an error, shrinkage yields a tighten hint.

/** The project for everybody who reads it (#54); every ratchet below counts imports of it. */
export const STATE_MODULE = 'src/store/state.ts';

/**
 * [STATE-RATCHET] Ceiling for non-test files importing `store/state` (may only shrink). Calculations cannot import it at all:
 * the layer rules keep types, boards, catalog, services and core away from the store.
 */
export const STATE_IMPORT_CEILING = 48;

/** [PROJECT-WRITE] The project, open for writing (#54). Everybody else reads it through `store/state`. */
export const PROJECT_MODULE = 'src/store/project-state.ts';

/** [PROJECT-WRITE] Changes go through `changeProject()`, which adds the undo step, the drawing and the draft. */
const mayWriteProject = (rel) => rel === STATE_MODULE || rel.startsWith('src/store/project/');

/** [PROJECT-WRITE] What gets past the readonly types of `state`: `tsc` finds everything else. */
const WRITE_DETOURS = [
  ['Object.assign() on state', /\bObject\s*\.\s*assign\s*\(\s*state\b/],
  ['a cast of state', /\bstate\s+as\b(?!\s+const\b)/],
  ['a cast of a part of state', /\bstate(?:\s*\??\.\s*[\w$]+|\s*!|\s*\[[^\]]*\])+\s+as\s+(?:any|unknown)\b/],
  ['a cast to a writable type', /\bas\s+(?:unknown\s+as\s+)?(?:ProjectState|EditableDesign|EditableInstance)\b/]
];

/** [HIDDEN-STATE] Layers that remember nothing between two calls (#54): the board and the design are always handed in. */
export const STATELESS_LAYERS = new Set(['types', 'boards', 'catalog', 'core']);

/** [HIDDEN-STATE] A variable of the module that can get another value. A `const` cache of what never changes is fine. */
const MODULE_VARIABLE = /^(?:export\s+)?(?:let|var)\s+([\w$]+)/gm;

/** The module variables of a comment-stripped source. Code of the repo is indented, so column 0 is the module itself. */
export function detectModuleVariables(code) {
  return [...code.matchAll(MODULE_VARIABLE)].map(([, name]) => name);
}

/** [HEADLESS+] Layers that must stay free of browser globals, DOM element types and viewport queries. */
export const HEADLESS_PLUS_LAYERS = new Set(['types', 'boards', 'catalog', 'store', 'services', 'core']);

/**
 * [HEADLESS+] Explicit per-file token baseline. A listed file may drop tokens (tighten hint)
 * but never gain new ones; any unlisted headless file must stay at zero.
 */
export const HEADLESS_PLUS_BASELINE = {
  // Browser JS embedded in the generated standalone iBOM HTML, not executed by the app.
  'src/core/shield/export/ibom.ts': ['localStorage', 'window'],
  // Reads the search of the address when nobody hands one in
  'src/store/settings.ts': ['window']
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

/** The relative imports of a file. `isLoadedLater` marks `import('…')`: it brings nothing into the bundle of the file that has it. */
export function extractRelativeImports(code) {
  const specs = [];
  const re = /(?:import|export)\s+(?:type\s+)?(?:[^'";]*?from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    const spec = m[1] || m[2];
    if (spec && spec.startsWith('.')) specs.push({ spec, isLoadedLater: Boolean(m[2]) });
  }
  return specs;
}

/** The engines for Shield and circuit, and the views that need them from their first line on. */
const LAZY_ENGINES = ['src/core/shield/', 'src/core/circuit/'];
const ENGINE_VIEWS = ['src/workspaces/views/shield/', 'src/ui/circuit/'];

/** [LAZY-BOUNDARY] Everybody else pays nothing for an engine and loads it with `import()` when a project needs it. */
export function isEngineOutOfReach(rel, target) {
  const isIn = (folders, file) => folders.some((folder) => file.startsWith(folder));
  return isIn(LAZY_ENGINES, target) && !isIn([...LAZY_ENGINES, ...ENGINE_VIEWS], rel);
}

/** [WAITING] How tests wait stands in one file (#254). */
export const WAITING_MODULE = 'src/__tests__/helpers/waiting.ts';

/** [WAITING] Waits with a limit of their own, which on a busy computer is too short, and sleeps that hope the result is there by then. */
const OWN_WAITS = [
  ['waitFor()', /\bwaitFor\s*\(/],
  ['waitUntil()', /\bwaitUntil\s*\(/],
  ['expect.poll()', /\bexpect\s*\.\s*poll\s*\(/],
  ['setTimeout() in a promise', /\bnew\s+Promise\b(?:<[^>]*>)?\s*\(\s*\(?[^()]*\)?\s*=>\s*\{?\s*(?:\w+\s*\.\s*)?setTimeout\s*\(/]
];

/** The errors of one comment-stripped file of the tests. */
export function judgeWaiting(rel, code) {
  const found = rel === WAITING_MODULE ? [] : OWN_WAITS.filter(([, re]) => re.test(code)).map(([name]) => name);
  return found.length === 0 ? [] : [`[WAITING] ${rel} waits with ${found.join(', ')}; use until() for a result, or nextTask() or pause(), from ${WAITING_MODULE}`];
}

/** Evaluates the four rules over all runtime files and returns `{ errors, hints }`. */
export function evaluateRatchets(records, opts = {}) {
  const stateCeiling = opts.stateCeiling ?? STATE_IMPORT_CEILING;
  const headlessBaseline = opts.headlessBaseline ?? HEADLESS_PLUS_BASELINE;

  const errors = [];
  const hints = [];
  const stateImporters = [];
  const seenFiles = new Set(records.map((r) => r.rel));

  for (const { rel, layer, code, targets } of records) {
    if (targets.includes(STATE_MODULE)) stateImporters.push(rel);

    const variables = STATELESS_LAYERS.has(layer) ? detectModuleVariables(code) : [];
    if (variables.length > 0) {
      errors.push(`[HIDDEN-STATE] ${rel} remembers ${variables.join(', ')} between two calls; take it as a parameter or keep it in src/store/`);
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
    errors.push(`[STATE-RATCHET] ${stateImporters.length} files import store/state (ratchet ceiling: ${stateCeiling}); new code must take explicit inputs instead`);
  } else if (stateImporters.length < stateCeiling) {
    hints.push(`[STATE-RATCHET] ${stateImporters.length} files import store/state — lower STATE_IMPORT_CEILING from ${stateCeiling}`);
  }
  for (const rel of Object.keys(headlessBaseline)) {
    if (!seenFiles.has(rel)) hints.push(`[HEADLESS+] ${rel} no longer exists — remove from HEADLESS_PLUS_BASELINE`);
  }

  return { errors, hints, stateImporterCount: stateImporters.length };
}
