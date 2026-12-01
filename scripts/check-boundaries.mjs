// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Architectural Boundary, Acyclic DAG, SPDX, Strict-TS, DOM-Free & LOC-Ratchet Verification Script
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const ROOT = process.cwd();
const SRC_DIR = resolve(ROOT, 'src');

const SOFT_LOC_LIMIT = 450;
const HARD_LOC_LIMIT = 550;

// Explicit ratchet baselines for legacy runtime files exceeding HARD_LOC_LIMIT (may only shrink over time).
const MAX_LINES_BASELINE = {
  'src/workspaces/views/device-plotter.ts': 1332,
  'src/ui/workbench/wire-layer.ts': 986,
  'src/core/codegen.ts': 974,
  'src/ui/workbench/component-cards.ts': 871,
  'src/main.ts': 846,
  'src/ui/api-browser.ts': 760,
  'src/core/routing.ts': 743,
  'src/core/carrier-breadboard.ts': 713,
  'src/services/device-session.ts': 648,
  'src/ui/charter.ts': 612,
  'src/services/compiler-http.ts': 595,
  'src/ui/inspector/wiring-panel.ts': 590
};

// Explicit ratchet allowlist for legacy files not yet in tsconfig.strict.json (new files MUST be strict).
const LEGACY_NON_STRICT_FILES = new Set([
  'src/catalog/component-guide-data.ts',
  'src/catalog/lazy-data.ts',
  'src/catalog/library-api-data.ts',
  'src/core/breadboard.ts',
  'src/core/carrier-breadboard.ts',
  'src/main.ts',
  'src/ui/api-browser.ts',
  'src/ui/block-guide.ts',
  'src/ui/charter.ts',
  'src/ui/modals.ts',
  'src/ui/modals/component-info.ts',
  'src/ui/modals/labsheet.ts',
  'src/ui/workbench.ts',
  'src/ui/workbench/board-layer.ts',
  'src/ui/workbench/component-cards.ts',
  'src/ui/workbench/events.ts',
  'src/ui/workbench/layout.ts',
  'src/ui/workbench/svg-export.ts',
  'src/ui/workbench/wire-layer.ts'
]);

// Headless layers that must stay 100% DOM-free (plus 4 legacy core files tracked for cleanup).
const HEADLESS_LAYERS = new Set(['types', 'boards', 'catalog', 'store', 'services', 'core']);
const LEGACY_DOM_IN_CORE_FILES = new Set([
  'src/core/breadboard.ts',
  'src/core/carrier-breadboard.ts',
  'src/core/persistence.ts',
  'src/core/state.ts'
]);

// Strict dependency boundaries: lower domain/data layers must NEVER import UI or Workspaces.
const FORBIDDEN_LAYER_DEPS = {
  types: new Set(['boards', 'catalog', 'core', 'store', 'services', 'i18n', 'workspaces', 'ui']),
  boards: new Set(['catalog', 'core', 'store', 'services', 'i18n', 'workspaces', 'ui']),
  catalog: new Set(['boards', 'core', 'store', 'services', 'i18n', 'workspaces', 'ui']),
  services: new Set(['core', 'store', 'i18n', 'workspaces', 'ui']),
  core: new Set(['workspaces', 'ui']),
  store: new Set(['workspaces', 'ui'])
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
    /^src\/boards\/[^/]+\/pinmap\.ts$/.test(relPath) ||
    relPath === 'src/catalog/library-api-data.ts' ||
    relPath === 'src/catalog/component-guide-data.ts' ||
    relPath === 'src/vite-env.d.ts'
  );
}

function matchesStrictPattern(relPath, pattern) {
  if (pattern.endsWith('/**/*.ts')) {
    const prefix = pattern.slice(0, -'/**/*.ts'.length) + '/';
    return relPath.startsWith(prefix);
  }
  return relPath === pattern;
}

function stripComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

const strictConfig = JSON.parse(readFileSync(resolve(ROOT, 'tsconfig.strict.json'), 'utf-8'));
const strictIncludes = strictConfig.include || [];

const files = walkTsFiles(SRC_DIR);
const errors = [];
const softWarnings = [];
const tightenHints = [];
const graph = new Map();
const seenRuntimeFiles = new Set();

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

  // 3. Strict-TS ratchet (all non-test TS files must be in tsconfig.strict.json unless in legacy allowlist)
  if (layer !== 'test') {
    seenRuntimeFiles.add(rel);
    const isStrict = strictIncludes.some((pat) => matchesStrictPattern(rel, pat));
    if (!isStrict && !LEGACY_NON_STRICT_FILES.has(rel)) {
      errors.push(`[STRICT-TS] ${rel} is not covered by tsconfig.strict.json (all new TS files must be strict)`);
    } else if (isStrict && LEGACY_NON_STRICT_FILES.has(rel)) {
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

  // 5. LOC budget ratchet (450 soft warning, 550 hard limit; baseline ceilings for legacy monoliths)
  if (!isLocExempt(rel)) {
    const baseline = MAX_LINES_BASELINE[rel];
    if (typeof baseline === 'number') {
      if (lineCount > baseline) {
        errors.push(`[LOC] ${rel} grew to ${lineCount} lines (ratchet ceiling: ${baseline})`);
      } else if (lineCount <= HARD_LOC_LIMIT) {
        tightenHints.push(`[LOC] ${rel} shrank to ${lineCount} lines (<= ${HARD_LOC_LIMIT}) — remove from MAX_LINES_BASELINE`);
      } else if (baseline - lineCount >= 50) {
        tightenHints.push(`[LOC] ${rel} shrank to ${lineCount} lines (baseline ${baseline}) — tighten MAX_LINES_BASELINE`);
      }
    } else if (lineCount > HARD_LOC_LIMIT) {
      errors.push(`[LOC] ${rel} has ${lineCount} lines (hard limit: ${HARD_LOC_LIMIT} lines)`);
    } else if (lineCount > SOFT_LOC_LIMIT) {
      softWarnings.push(`[LOC-SOFT] ${rel}: ${lineCount} lines (target <= ${SOFT_LOC_LIMIT}, hard limit ${HARD_LOC_LIMIT})`);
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
  }
  if (layer !== 'test') {
    graph.set(rel, targets);
  }
}

// 7. Acyclic Module Graph (DAG) check across non-test runtime modules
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
  `Architecture check PASSED: ${files.length} TS files verified (0 boundary violations, 0 cycles, 100% SPDX, strict ${strictCount}/${seenRuntimeFiles.size}, LOC ratchet OK).`
);
if (softWarnings.length > 0) {
  console.log(`Soft LOC advisories (${softWarnings.length} file(s) in ${SOFT_LOC_LIMIT + 1}-${HARD_LOC_LIMIT} lines):`);
  for (const w of softWarnings) console.log('  -', w);
}
if (tightenHints.length > 0) {
  console.log(`Ratchet tighten hints (${tightenHints.length}):`);
  for (const h of tightenHints) console.log('  -', h);
}
