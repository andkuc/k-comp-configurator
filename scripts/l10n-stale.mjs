// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency CLI & Shared Helpers for Modular Hardware Catalog (catalog/modules/<id>/) & EN-First sourceHash Sync
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_ROOT = process.cwd();
const DEFAULT_TARGET_LOCALES = ['de', 'sq'];
const VALID_SEVERITIES = new Set(['critical', 'warning', 'tip']);

export function computeGuideSourceHash(rawContent) {
  const norm = `${String(rawContent || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trimEnd()}\n`;
  return createHash('sha256').update(norm, 'utf8').digest('hex').slice(0, 8);
}

function unquoteYamlScalar(raw) {
  const s = String(raw || '').trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      return JSON.parse(s);
    } catch {
      return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  return s;
}

export function parseGuideMarkdown(rawContent, moduleId = '', locale = 'en') {
  const normalized = String(rawContent || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  let fmRaw = '';
  let body = normalized.trim();
  if (normalized.startsWith('---\n')) {
    const endIdx = normalized.indexOf('\n---', 4);
    if (endIdx !== -1) {
      fmRaw = normalized.slice(4, endIdx);
      body = normalized.slice(endIdx + 4).replace(/^\s*\n/, '').trim();
    }
  }

  const scalars = {};
  const lists = {};
  const pitfalls = [];
  let activeListKey = null;

  for (const rawLine of fmRaw.split('\n')) {
    if (!rawLine.trim() || rawLine.trim().startsWith('#')) continue;
    const topMatch = rawLine.match(/^([a-zA-Z][a-zA-Z0-9_]*)\s*:\s*(.*)$/);
    if (topMatch) {
      const key = topMatch[1];
      const val = topMatch[2].trim();
      if (!val) {
        activeListKey = key;
        if (!lists[key]) lists[key] = [];
      } else if (val === '[]') {
        activeListKey = null;
        lists[key] = [];
      } else {
        activeListKey = null;
        scalars[key] = unquoteYamlScalar(val);
      }
      continue;
    }
    const itemMatch = rawLine.match(/^\s+-\s+(.*)$/);
    if (itemMatch && activeListKey) {
      const rest = itemMatch[1].trim();
      if (activeListKey === 'hardwarePitfalls') {
        const sm = rest.match(/^(critical|warning|tip)\s*:\s*(.+)$/);
        if (sm) {
          pitfalls.push({
            id: `${moduleId}-hw-${pitfalls.length + 1}`,
            severity: sm[1],
            text: unquoteYamlScalar(sm[2])
          });
        } else {
          pitfalls.push({
            id: `${moduleId}-hw-${pitfalls.length + 1}`,
            severity: 'warning',
            text: unquoteYamlScalar(rest)
          });
        }
      } else {
        const v = unquoteYamlScalar(rest);
        if (v) lists[activeListKey].push(v);
      }
    }
  }

  return {
    moduleId,
    locale,
    docQuality: scalars.docQuality || undefined,
    sourceHash: scalars.sourceHash || undefined,
    friendlyName: scalars.friendlyName || undefined,
    subtitle: scalars.subtitle || undefined,
    maxReason: scalars.maxReason || undefined,
    shortWarn: scalars.shortWarn || undefined,
    protoNote: scalars.protoNote || undefined,
    howToConnect: scalars.howToConnect || undefined,
    summary: scalars.summary || '',
    ideas: lists.ideas || [],
    flowDir: scalars.flowDir || 'in',
    flow: lists.flow || [],
    flowNote: scalars.flowNote || undefined,
    hardwarePitfalls: pitfalls.filter((p) => VALID_SEVERITIES.has(p.severity) && p.text),
    principleMarkdown: body
  };
}

export function loadModuleGuideWithFallback(moduleId, lang = 'en', root = DEFAULT_ROOT) {
  const modDir = resolve(root, 'catalog/modules', moduleId);
  const enPath = join(modDir, 'guide.en.md');
  const enDoc = existsSync(enPath) ? parseGuideMarkdown(readFileSync(enPath, 'utf-8'), moduleId, 'en') : null;
  if (lang === 'en') return enDoc;

  const locPath = join(modDir, `guide.${lang}.md`);
  const locDoc = existsSync(locPath) ? parseGuideMarkdown(readFileSync(locPath, 'utf-8'), moduleId, lang) : null;
  if (!locDoc) return enDoc;
  if (!enDoc) return locDoc;

  const pick = (a, b) => (a && String(a).trim().length > 0 ? a : b);
  return {
    ...enDoc,
    ...locDoc,
    friendlyName: pick(locDoc.friendlyName, enDoc.friendlyName),
    subtitle: pick(locDoc.subtitle, enDoc.subtitle),
    maxReason: pick(locDoc.maxReason, enDoc.maxReason),
    shortWarn: pick(locDoc.shortWarn, enDoc.shortWarn),
    protoNote: pick(locDoc.protoNote, enDoc.protoNote),
    howToConnect: pick(locDoc.howToConnect, enDoc.howToConnect),
    summary: pick(locDoc.summary, enDoc.summary) || '',
    ideas: locDoc.ideas.length ? locDoc.ideas : enDoc.ideas,
    flowDir: locDoc.flow.length ? locDoc.flowDir : enDoc.flowDir,
    flow: locDoc.flow.length ? locDoc.flow : enDoc.flow,
    flowNote: pick(locDoc.flowNote, enDoc.flowNote),
    hardwarePitfalls: locDoc.hardwarePitfalls.length ? locDoc.hardwarePitfalls : enDoc.hardwarePitfalls,
    principleMarkdown: pick(locDoc.principleMarkdown, enDoc.principleMarkdown) || ''
  };
}

export function loadModularCatalog(root = DEFAULT_ROOT) {
  const modulesDir = resolve(root, 'catalog/modules');
  const components = [];
  if (existsSync(modulesDir)) {
    const entries = readdirSync(modulesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    for (const id of entries) {
      const modPath = join(modulesDir, id, 'module.json');
      if (!existsSync(modPath)) continue;
      const spec = JSON.parse(readFileSync(modPath, 'utf-8'));
      const enGuide = loadModuleGuideWithFallback(id, 'en', root);
      components.push({
        ...spec,
        ...(enGuide?.friendlyName ? { friendlyName: enGuide.friendlyName } : {}),
        ...(enGuide?.subtitle ? { subtitle: enGuide.subtitle } : {})
      });
    }
  }
  const presets = [];
  const boardsDir = resolve(root, 'src/boards');
  if (existsSync(boardsDir)) {
    for (const entry of readdirSync(boardsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory()) continue;
      const pPath = join(boardsDir, entry.name, 'presets.json');
      if (!existsSync(pPath)) continue;
      const list = JSON.parse(readFileSync(pPath, 'utf-8'));
      if (Array.isArray(list)) presets.push(...list);
    }
  }
  return { version: '1.0.0', components, presets };
}

export function checkStaleModuleGuides({
  root = DEFAULT_ROOT,
  locales = DEFAULT_TARGET_LOCALES,
  moduleFilter = null
} = {}) {
  const modulesDir = resolve(root, 'catalog/modules');
  if (!existsSync(modulesDir)) {
    return {
      ok: false,
      totalModules: 0,
      checkedFiles: 0,
      stale: [],
      missing: [],
      noHash: [],
      missingCanonicalEn: ['catalog/modules directory not found']
    };
  }

  let modIds = readdirSync(modulesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  if (moduleFilter) {
    modIds = modIds.filter((id) => id === moduleFilter);
  }

  const stale = [];
  const missing = [];
  const noHash = [];
  const missingCanonicalEn = [];
  let checkedFiles = 0;

  for (const id of modIds) {
    const modDir = join(modulesDir, id);
    const enPath = join(modDir, 'guide.en.md');
    if (!existsSync(enPath)) {
      missingCanonicalEn.push(id);
      continue;
    }
    const enHash = computeGuideSourceHash(readFileSync(enPath, 'utf-8'));

    // Check requested locales plus any additional guide.<lang>.md present in the module folder
    const extraLocales = readdirSync(modDir)
      .map((f) => {
        const m = f.match(/^guide\.([a-z]{2}(?:-[A-Z]{2})?)\.md$/);
        return m && m[1] !== 'en' ? m[1] : null;
      })
      .filter(Boolean);
    const targetLocales = Array.from(new Set([...locales, ...extraLocales])).sort();

    for (const loc of targetLocales) {
      const locPath = join(modDir, `guide.${loc}.md`);
      if (!existsSync(locPath)) {
        missing.push({ moduleId: id, locale: loc, expectedHash: enHash, file: `catalog/modules/${id}/guide.${loc}.md` });
        continue;
      }
      checkedFiles++;
      const parsed = parseGuideMarkdown(readFileSync(locPath, 'utf-8'), id, loc);
      if (!parsed.sourceHash) {
        noHash.push({ moduleId: id, locale: loc, expectedHash: enHash, file: `catalog/modules/${id}/guide.${loc}.md` });
      } else if (parsed.sourceHash !== enHash) {
        stale.push({
          moduleId: id,
          locale: loc,
          actualHash: parsed.sourceHash,
          expectedHash: enHash,
          file: `catalog/modules/${id}/guide.${loc}.md`
        });
      }
    }
  }

  return {
    ok: stale.length === 0 && missing.length === 0 && noHash.length === 0 && missingCanonicalEn.length === 0,
    totalModules: modIds.length,
    checkedFiles,
    stale,
    missing,
    noHash,
    missingCanonicalEn
  };
}

export function formatStaleReport(res) {
  const lines = [
    `Module Guide L10N Sync Check (${res.totalModules} modules, ${res.checkedFiles} translated guides checked):`,
    `  Stale translations: ${res.stale.length}`,
    ...res.stale.map((s) => `    - ${s.file} (sourceHash=${s.actualHash}, expected=${s.expectedHash})`),
    `  Missing translations: ${res.missing.length}`,
    ...res.missing.map((m) => `    - ${m.file} (expected sourceHash=${m.expectedHash})`),
    `  Missing sourceHash header: ${res.noHash.length}`,
    ...res.noHash.map((n) => `    - ${n.file} (expected sourceHash=${n.expectedHash})`)
  ];
  if (res.missingCanonicalEn.length > 0) {
    lines.push(`  Missing canonical guide.en.md: ${res.missingCanonicalEn.length}`);
    for (const m of res.missingCanonicalEn) lines.push(`    - ${m}`);
  }
  if (res.ok) {
    lines.push('Status: ALL UP TO DATE (0 stale/missing guides).');
  }
  return lines.join('\n');
}

function parseCliArgs(argv) {
  const opts = { strict: false, json: false, help: false, locales: DEFAULT_TARGET_LOCALES, moduleFilter: null };
  for (const arg of argv) {
    if (arg === '--strict' || arg === '--check') opts.strict = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg.startsWith('--lang=')) {
      opts.locales = arg.slice(7).split(',').map((s) => s.trim().toLowerCase()).filter((s) => s && s !== 'en');
    } else if (arg.startsWith('--module=')) {
      opts.moduleFilter = arg.slice(9).trim();
    }
  }
  return opts;
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    console.log([
      'Usage: node scripts/l10n-stale.mjs [options]',
      '  --strict | --check     Exit with code 1 if any guide translation is stale or missing',
      '  --lang=de,sq           Target locales to verify against guide.en.md (default: de,sq)',
      '  --module=<id>          Check a single module folder under catalog/modules/<id>/',
      '  --json                 Output machine-readable JSON report'
    ].join('\n'));
    return;
  }

  const res = checkStaleModuleGuides({
    locales: opts.locales,
    moduleFilter: opts.moduleFilter
  });

  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    console.log(formatStaleReport(res));
  }

  if (opts.strict && !res.ok) {
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
