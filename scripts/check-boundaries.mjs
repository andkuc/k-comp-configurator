// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Architectural Boundary, Acyclic DAG, SPDX, Strict-TS, DOM-Free, LOC, Complexity, Markup, Policy & Rule-Based Ratchet Verification Script
// (no dependencies but `typescript`, which complexity-rules.mjs and markup-rules.mjs parse with)
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { BASELINES_FILE, RULES, formatList, judgeNumbers, lowered, parseList } from './baselines.mjs';
import { checkBetter } from './better-rules.mjs';
import { evaluateRatchets } from './boundary-rules.mjs';
import { countBranches } from './complexity-rules.mjs';
import { countMarkup, measureMarkup } from './markup-rules.mjs';
import { PAGE, TEMPLATES, evaluatePolicy } from './policy-rules.mjs';

const USAGE = `Usage: npm run check:arch -- [options]

  --base=<version>  Commit or branch that [BETTER] compares with (default: where the work on origin/main began), or "published"
                    for the commit that is online (asks GitHub)
  --lower           Writes numbers that are lower by now into ${BASELINES_FILE}. Never adds or raises one`;

const options = { base: null, lower: false };
for (const arg of process.argv.slice(2)) {
  if (arg === '--lower') options.lower = true;
  else if (arg.startsWith('--base=') && arg.length > 7) options.base = arg.slice(7);
  else {
    console.error(`${arg === '--help' ? '' : `Unknown option "${arg}"\n`}${USAGE}`);
    process.exit(2);
  }
}

const ROOT = process.cwd();
const readText = (file) => readFileSync(resolve(ROOT, file), 'utf-8');
const SRC_DIR = resolve(ROOT, 'src');

const SOFT_LOC_LIMIT = 450;

// 100% Strict TypeScript across the entire codebase (0 legacy non-strict exceptions remaining).
const LEGACY_NON_STRICT_FILES = new Set([]);

// Headless layers must stay 100% DOM-free (0 legacy exceptions remaining).
const HEADLESS_LAYERS = new Set(['types', 'boards', 'catalog', 'store', 'services', 'core']);
const LEGACY_DOM_IN_CORE_FILES = new Set([]);

// Strict dependency boundaries: lower domain/data layers must NEVER import UI or Workspaces,
// and NO core/UI/workspace layer may ever import optional extensions (clean-eject guarantee).
const FORBIDDEN_LAYER_DEPS = {
  types: new Set(['boards', 'catalog', 'core', 'store', 'services', 'i18n', 'workspaces', 'ui', 'extensions']),
  boards: new Set(['catalog', 'core', 'store', 'services', 'i18n', 'workspaces', 'ui', 'extensions']),
  catalog: new Set(['boards', 'core', 'store', 'services', 'i18n', 'workspaces', 'ui', 'extensions']),
  i18n: new Set(['core', 'store', 'services', 'workspaces', 'ui', 'extensions']), // a text gets the board it names handed in
  services: new Set(['core', 'store', 'i18n', 'workspaces', 'ui', 'extensions']),
  core: new Set(['store', 'workspaces', 'ui', 'extensions']),
  store: new Set(['workspaces', 'ui', 'extensions']),
  ui: new Set(['extensions']),
  workspaces: new Set(['extensions'])
};

function walkTsFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walkTsFiles(full, out);
    else if (entry.endsWith('.ts')) out.push(full);
  }
  return out.sort();
}

function resolveImport(fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), spec);
  for (const cand of [base, `${base}.ts`, join(base, 'index.ts')]) {
    try {
      if (statSync(cand).isFile()) return cand;
    } catch (_) {}
  }
  return null;
}

function extractRelativeImports(code) {
  const specs = [];
  const re = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    const spec = m[1] || m[2];
    if (spec && spec.startsWith('.')) specs.push(spec);
  }
  return specs;
}

function getLayer(relPath) {
  const norm = relPath.replaceAll('\\', '/');
  if (norm.startsWith('src/__tests__/')) return 'test';
  const parts = norm.split('/');
  return parts[1] || 'root';
}

function isLocExempt(relPath) {
  return (
    relPath.startsWith('src/__tests__/') ||
    relPath.startsWith('src/i18n/') ||
    relPath === 'src/vite-env.d.ts'
  );
}

function stripComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

const tsconfig = JSON.parse(readFileSync(resolve(ROOT, 'tsconfig.json'), 'utf-8'));
const compilerOpts = tsconfig.compilerOptions || {};
// Compiler checks that stay on for the whole repository: fix a finding, do not switch its check off (#150).
const missingTsChecks = [
  'strict', 'noImplicitAny', 'strictNullChecks', 'useUnknownInCatchVariables', 'noUnusedLocals',
  'noUnusedParameters', 'noImplicitReturns', 'noFallthroughCasesInSwitch', 'noImplicitOverride'
].filter((option) => compilerOpts[option] !== true);

const files = walkTsFiles(SRC_DIR);
const errors = [];
const softWarnings = [];
const tightenHints = [];
const graph = new Map();
const ratchetRecords = [];
/** What baselines.mjs judges: rule → file or function → `{ value, at }`. */
const measured = { lines: {}, complexity: {} };
const runtimeFiles = [];
const seenRuntimeFiles = new Set();

if (missingTsChecks.length > 0) {
  errors.push(`[STRICT-TS] tsconfig.json must set ${missingTsChecks.join(', ')} to true`);
}

for (const file of files) {
  const rel = relative(ROOT, file).replaceAll('\\', '/');
  const code = readFileSync(file, 'utf-8');
  const layer = getLayer(rel);
  const lineCount = code.split(/\r?\n/).length;

  // 1. SPDX license header check (except vite-env.d.ts)
  if (!rel.endsWith('vite-env.d.ts')) {
    if (!code.includes('SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0')) {
      errors.push(`[SPDX] Missing SPDX-License-Identifier header in ${rel}`);
    }
  }

  // 2. Zero window.* legacy globals
  if (/window\.(?:KCOMP_|__KCOMP_)/.test(code)) {
    errors.push(`[GLOBALS] Legacy window.KCOMP_/__KCOMP_ global found in ${rel}`);
  }

  // 3. Global Strict-TS guard (100% of runtime files are covered by strict tsconfig.json)
  if (layer !== 'test') {
    seenRuntimeFiles.add(rel);
    if (LEGACY_NON_STRICT_FILES.has(rel)) {
      tightenHints.push(`[STRICT-TS] ${rel} is now strict — remove from LEGACY_NON_STRICT_FILES`);
    }
  }

  // 4. DOM-free headless layer check
  if (HEADLESS_LAYERS.has(layer)) {
    const hasDomAccess = /\bdocument\s*\./.test(stripComments(code));
    if (hasDomAccess && !LEGACY_DOM_IN_CORE_FILES.has(rel)) {
      errors.push(`[HEADLESS] Headless layer "${layer}" (${rel}) must not access document.*`);
    } else if (!hasDomAccess && LEGACY_DOM_IN_CORE_FILES.has(rel)) {
      tightenHints.push(`[HEADLESS] ${rel} is now DOM-free — remove from LEGACY_DOM_IN_CORE_FILES`);
    }
  }

  // 5. Lines per file: [LOC] (hard limit in baselines.mjs)
  if (!isLocExempt(rel)) {
    measured.lines[rel] = { value: lineCount };
    if (lineCount > SOFT_LOC_LIMIT && lineCount <= RULES.lines.limit) {
      softWarnings.push(`[LOC-SOFT] ${rel}: ${lineCount} lines (target <= ${SOFT_LOC_LIMIT}, hard limit ${RULES.lines.limit})`);
    }
  }

  // 6. Import boundary & resolution checks
  const specs = extractRelativeImports(code);
  const targets = [];
  for (const spec of specs) {
    if (spec.endsWith('.css') || spec.endsWith('.json')) continue;
    const resolved = resolveImport(file, spec);
    if (!resolved) {
      errors.push(`[IMPORT] Unresolved relative import "${spec}" in ${rel}`);
      continue;
    }
    const targetRel = relative(ROOT, resolved).replaceAll('\\', '/');
    const targetLayer = getLayer(targetRel);
    targets.push(targetRel);

    const forbidden = FORBIDDEN_LAYER_DEPS[layer];
    if (forbidden && forbidden.has(targetLayer)) {
      errors.push(`[BOUNDARY] Layer "${layer}" (${rel}) must not import layer "${targetLayer}" (${targetRel})`);
    }

    // Lazy-Isolation Guard: keep heavy Shield PCB & Discrete Circuit engines strictly out of the always-loaded Hardware Workbench bundle
    const isLazyTarget =
      targetRel.startsWith('src/core/shield/') || targetRel.startsWith('src/core/circuit/');
    const isLazyConsumer =
      rel.startsWith('src/core/shield/') ||
      rel.startsWith('src/core/circuit/') ||
      rel.startsWith('src/workspaces/views/shield/') ||
      rel.startsWith('src/ui/circuit/');
    if (layer !== 'test' && isLazyTarget && !isLazyConsumer) {
      errors.push(
        `[LAZY-BOUNDARY] "${rel}" must not import lazy engine "${targetRel}" (use src/types/{shield,circuit}.ts or src/core/{shield,circuit}-summary.ts)`
      );
    }
  }
  if (
    layer !== 'test' &&
    !rel.startsWith('src/core/shield/') &&
    /(?:from\s+|import\s*\(\s*)['"]clipper2-ts(?:\/[^'"]*)?['"]/.test(stripComments(code))
  ) {
    errors.push(
      `[LAZY-BOUNDARY] "${rel}" must not import "clipper2-ts" outside src/core/shield/ (keep 0 KB overhead in Hardware Workbench)`
    );
  }
  if (
    layer !== 'test' &&
    !rel.startsWith('src/workspaces/views/shield/viewer3d/') &&
    /(?:from\s+|import\s*\(\s*)['"]three(?:\/[^'"]*)?['"]/.test(stripComments(code))
  ) {
    errors.push(
      `[LAZY-BOUNDARY] "${rel}" must not import "three" outside src/workspaces/views/shield/viewer3d/ (keep 0 KB overhead when 3D view is unused)`
    );
  }
  if (layer !== 'test') {
    graph.set(rel, targets);
    runtimeFiles.push({ rel, path: file });
    ratchetRecords.push({ rel, layer, code: stripComments(code), targets });
    if (layer !== 'i18n') Object.assign(measured.complexity, countBranches(rel, code));
  }
}

// 7. Rules with baselines in scripts/boundary-rules.mjs: [STATE-RATCHET], [HIDDEN-STATE], [PROJECT-WRITE], [HEADLESS+]
const ratchets = evaluateRatchets(ratchetRecords);
errors.push(...ratchets.errors);
tightenHints.push(...ratchets.hints);

// 8. How markup is written and gets into the page: [MARKUP] (scripts/markup-rules.mjs)
const markup = countMarkup(measureMarkup(runtimeFiles, compilerOpts));
errors.push(...markup.errors);
Object.assign(measured, markup.numbers);

// 9. Lines, branches and markup against their limits and the list of what is above them from earlier: [LOC], [COMPLEXITY], [MARKUP]
const baselines = parseList(readText(BASELINES_FILE));
if (!baselines) throw new Error(`${BASELINES_FILE} has to be { rule: { file or function: number } } with the rules ${Object.keys(RULES).join(', ')}`);
const exactBaselines = lowered(measured, baselines);
if (options.lower) writeFileSync(resolve(ROOT, BASELINES_FILE), formatList(exactBaselines));
errors.push(...judgeNumbers(measured, options.lower ? exactBaselines : baselines));

// 10. Whoever changes what stands in that list makes it better: [BETTER] (scripts/better-rules.mjs)
const better = await checkBetter(exactBaselines, { root: ROOT, base: options.base });
errors.push(...better.errors);
tightenHints.push(...better.hints);

// 11. What the page may run and load: [POLICY] (index.html and the templates in deploy/, scripts/policy-rules.mjs)
errors.push(...evaluatePolicy({ page: readText(PAGE), templates: Object.fromEntries(TEMPLATES.map((file) => [file, readText(file)])) }));

// 12. Acyclic Module Graph (DAG) check across non-test runtime modules
const stateMap = new Map(); // 0=unvisited, 1=visiting, 2=done
const stack = [];
function dfs(node) {
  stateMap.set(node, 1);
  stack.push(node);
  for (const next of graph.get(node) || []) {
    if (!graph.has(next)) continue;
    const st = stateMap.get(next) || 0;
    if (st === 1) {
      const idx = stack.indexOf(next);
      const cycle = [...stack.slice(idx), next].join(' -> ');
      errors.push(`[CYCLE] Circular module dependency detected: ${cycle}`);
    } else if (st === 0) {
      dfs(next);
    }
  }
  stack.pop();
  stateMap.set(node, 2);
}

for (const node of graph.keys()) {
  if (!stateMap.get(node)) dfs(node);
}

if (errors.length > 0) {
  console.error(`Architecture check failed with ${errors.length} violation(s):`);
  for (const err of errors) console.error('  -', err);
  process.exit(1);
}

const strictCount = seenRuntimeFiles.size - LEGACY_NON_STRICT_FILES.size;
console.log(
  `Architecture check PASSED: ${files.length} TS files verified (0 boundary violations, 0 cycles, 100% SPDX, strict ${strictCount}/${seenRuntimeFiles.size}, store/state importers ${ratchets.stateImporterCount}, above a limit from earlier: ${Object.entries(exactBaselines).map(([rule, entries]) => `${rule} ${Object.keys(entries).length}`).join(', ')}; [BETTER] ${better.note}).`
);
if (softWarnings.length > 0) {
  console.log(`Soft LOC advisories (${softWarnings.length} file(s) in ${SOFT_LOC_LIMIT + 1}-${RULES.lines.limit} lines):`);
  for (const w of softWarnings) console.log('  -', w);
}
if (tightenHints.length > 0) {
  console.log(`Ratchet tighten hints (${tightenHints.length}):`);
  for (const h of tightenHints) console.log('  -', h);
}
