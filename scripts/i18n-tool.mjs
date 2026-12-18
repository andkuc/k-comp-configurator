// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency CLI to inspect, validate, and atomically update EN/DE/SQ i18n keys without loading 225 KB into context.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const LOCALES = ['en', 'de', 'sq'];
const ENTRY_RE = /^(\s*)'([^']+)'\s*:\s*'((?:\\.|[^'\\])*)'(,?)\s*$/;
const BLOCK_RE = /(strings:\s*\{)([\s\S]*?)(\r?\n  \},)/;

export function unescapeSingleQuoted(raw) {
  return raw.replace(/\\(.)/g, (_m, ch) => {
    if (ch === 'n') return '\n';
    if (ch === 'r') return '\r';
    if (ch === 't') return '\t';
    return ch;
  });
}

export function escapeSingleQuoted(val) {
  return String(val)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

export function extractPlaceholders(str) {
  const matches = str.match(/\{[a-zA-Z0-9_]+\}/g) || [];
  return [...new Set(matches)].sort();
}

export function parseLocaleFile(filePath) {
  const content = readFileSync(filePath, 'utf-8');
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const m = content.match(BLOCK_RE);
  if (!m) {
    throw new Error(`Could not locate "strings: { ... }" block in ${filePath}`);
  }
  const blockText = m[2];
  const lines = blockText.split(/\r?\n/);
  const map = new Map();
  const duplicates = [];
  const unparsed = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('//')) continue;
    const em = lines[i].match(ENTRY_RE);
    if (!em) {
      unparsed.push({ lineIndex: i, text: lines[i] });
      continue;
    }
    const key = em[2];
    const value = unescapeSingleQuoted(em[3]);
    if (map.has(key)) duplicates.push(key);
    map.set(key, { value, lineIndex: i, indent: em[1], comma: em[4] });
  }
  return { filePath, content, eol, match: m, lines, map, duplicates, unparsed };
}

export function checkI18nParity(i18nDir = resolve(process.cwd(), 'src/i18n')) {
  const parsed = {};
  const errors = [];

  for (const lang of LOCALES) {
    const filePath = join(i18nDir, `${lang}.ts`);
    const info = parseLocaleFile(filePath);
    parsed[lang] = info;
    if (info.unparsed.length > 0) {
      errors.push(`[${lang}] ${info.unparsed.length} unparseable line(s) in strings block (first: ${info.unparsed[0].text.trim()})`);
    }
    if (info.duplicates.length > 0) {
      errors.push(`[${lang}] Duplicate key(s): ${info.duplicates.join(', ')}`);
    }
  }

  const baseKeys = [...parsed.en.map.keys()];
  const baseSet = new Set(baseKeys);

  for (const lang of ['de', 'sq']) {
    const langSet = new Set(parsed[lang].map.keys());
    const missing = baseKeys.filter((k) => !langSet.has(k));
    const extra = [...langSet].filter((k) => !baseSet.has(k));
    if (missing.length > 0) errors.push(`[${lang}] Missing ${missing.length} key(s): ${missing.slice(0, 10).join(', ')}`);
    if (extra.length > 0) errors.push(`[${lang}] Extra ${extra.length} key(s): ${extra.slice(0, 10).join(', ')}`);

    for (const k of baseKeys) {
      if (!parsed[lang].map.has(k)) continue;
      const enPh = extractPlaceholders(parsed.en.map.get(k).value);
      const langPh = extractPlaceholders(parsed[lang].map.get(k).value);
      if (enPh.join(',') !== langPh.join(',')) {
        errors.push(`[${lang}] Placeholder mismatch for "${k}": en=[${enPh.join(',')}] vs ${lang}=[${langPh.join(',')}]`);
      }
    }
  }

  return { ok: errors.length === 0, keyCount: baseKeys.length, errors };
}

export function getI18nEntries(query, { exact = false, all = false, i18nDir = resolve(process.cwd(), 'src/i18n') } = {}) {
  const parsed = Object.fromEntries(LOCALES.map((l) => [l, parseLocaleFile(join(i18nDir, `${l}.ts`))]));
  const allKeys = [...parsed.en.map.keys()];
  const q = query.toLowerCase();
  const matched = exact
    ? allKeys.filter((k) => k === query)
    : allKeys.filter((k) => k.toLowerCase().includes(q));
  const shown = all ? matched : matched.slice(0, 40);
  const rows = shown.map((key) => ({
    key,
    en: parsed.en.map.get(key)?.value ?? null,
    de: parsed.de.map.get(key)?.value ?? null,
    sq: parsed.sq.map.get(key)?.value ?? null
  }));
  return { total: matched.length, truncated: matched.length > shown.length, rows };
}

export function setI18nKey(key, values, { after = null, i18nDir = resolve(process.cwd(), 'src/i18n') } = {}) {
  if (!key || /['\r\n]/.test(key)) throw new Error(`Invalid i18n key: "${key}"`);
  for (const lang of LOCALES) {
    if (typeof values[lang] !== 'string') {
      throw new Error(`Missing --${lang} string value for key "${key}"`);
    }
  }

  const actions = {};
  for (const lang of LOCALES) {
    const filePath = join(i18nDir, `${lang}.ts`);
    const info = parseLocaleFile(filePath);
    const escaped = escapeSingleQuoted(values[lang]);
    const lines = [...info.lines];

    if (info.map.has(key)) {
      const existing = info.map.get(key);
      lines[existing.lineIndex] = `${existing.indent}'${key}': '${escaped}',`;
      actions[lang] = 'updated';
    } else {
      const newLine = `    '${key}': '${escaped}',`;
      if (after && info.map.has(after)) {
        const idx = info.map.get(after).lineIndex;
        // Ensure previous line ends with a comma if it did not
        if (lines[idx] && !lines[idx].trimEnd().endsWith(',')) {
          lines[idx] = `${lines[idx].trimEnd()},`;
        }
        lines.splice(idx + 1, 0, newLine);
      } else {
        // Ensure last key line ends with comma
        for (let i = lines.length - 1; i >= 0; i--) {
          const t = lines[i].trim();
          if (t && !t.startsWith('//')) {
            if (!lines[i].trimEnd().endsWith(',')) lines[i] = `${lines[i].trimEnd()},`;
            break;
          }
        }
        lines.push(newLine);
      }
      actions[lang] = 'inserted';
    }

    const updatedBlock = lines.join(info.eol);
    const updatedContent = info.content.replace(BLOCK_RE, `$1${updatedBlock}$3`);
    writeFileSync(filePath, updatedContent, 'utf-8');
  }
  return actions;
}

export function removeI18nKey(key, { i18nDir = resolve(process.cwd(), 'src/i18n') } = {}) {
  const removed = {};
  for (const lang of LOCALES) {
    const filePath = join(i18nDir, `${lang}.ts`);
    const info = parseLocaleFile(filePath);
    if (!info.map.has(key)) {
      removed[lang] = false;
      continue;
    }
    const lines = [...info.lines];
    lines.splice(info.map.get(key).lineIndex, 1);
    const updatedContent = info.content.replace(BLOCK_RE, `$1${lines.join(info.eol)}$3`);
    writeFileSync(filePath, updatedContent, 'utf-8');
    removed[lang] = true;
  }
  return removed;
}

const USAGE_SCAN_DIRS = ['src', 'catalog'];
const USAGE_SCAN_FILES = ['index.html'];
const USAGE_SCAN_EXT_RE = /\.(?:ts|mjs|js|html|json|md)$/;
const USAGE_SKIP_DIRS = new Set(['node_modules', '__tests__', 'packs']);
// `prefix.${...}` template literals and 'prefix.' + concatenation build keys at runtime.
const DYNAMIC_PREFIX_RE = /[`'"]([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)*\.)(?:\$\{|['"]\s*\+)/g;

function collectUsageSources(root, skipFiles) {
  const out = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (!USAGE_SKIP_DIRS.has(e.name)) walk(p);
      } else if (USAGE_SCAN_EXT_RE.test(e.name) && !skipFiles.has(resolve(p))) {
        out.push(p);
      }
    }
  };
  for (const d of USAGE_SCAN_DIRS) walk(join(root, d));
  for (const f of USAGE_SCAN_FILES) if (existsSync(join(root, f))) out.push(join(root, f));
  return out;
}

/**
 * Lists EN keys that no runtime source references, neither literally nor via a dynamic key prefix.
 * Scans src/ (minus the locale dictionaries, tests and synced driver packs), catalog/ and index.html.
 */
export function findUnusedI18nKeys({ root = process.cwd(), i18nDir = resolve(root, 'src/i18n') } = {}) {
  const keys = [...parseLocaleFile(join(i18nDir, 'en.ts')).map.keys()];
  const dictionaries = new Set(LOCALES.map((l) => resolve(i18nDir, `${l}.ts`)));
  const corpus = collectUsageSources(root, dictionaries)
    .map((f) => readFileSync(f, 'utf-8'))
    .join('\n');
  const prefixes = [...new Set([...corpus.matchAll(DYNAMIC_PREFIX_RE)].map((m) => m[1]))];
  const unused = keys.filter((k) => !corpus.includes(k) && !prefixes.some((p) => k.startsWith(p)));
  return { keyCount: keys.length, dynamicPrefixes: prefixes.sort(), unused };
}

function parseCliArgs(argv) {
  const opts = { dir: resolve(process.cwd(), 'src/i18n'), exact: false, all: false, after: null, strict: false };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--exact') opts.exact = true;
    else if (a === '--all') opts.all = true;
    else if (a === '--strict') opts.strict = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a.startsWith('--dir=')) opts.dir = resolve(a.slice(6));
    else if (a === '--en' || a === '--de' || a === '--sq' || a === '--after') {
      opts[a.slice(2)] = argv[++i];
    } else if (a.startsWith('--en=')) opts.en = a.slice(5);
    else if (a.startsWith('--de=')) opts.de = a.slice(5);
    else if (a.startsWith('--sq=')) opts.sq = a.slice(5);
    else if (a.startsWith('--after=')) opts.after = a.slice(8);
    else positional.push(a);
  }
  return { opts, positional };
}

function main() {
  const { opts, positional } = parseCliArgs(process.argv.slice(2));
  const cmd = positional[0] || 'check';
  if (opts.help) {
    console.log([
      'Usage: node scripts/i18n-tool.mjs <command> [args]',
      '  check                                            Verify EN/DE/SQ key & placeholder parity',
      '  get <keyOrSubstr> [--exact] [--all]              Inspect matching keys across EN/DE/SQ',
      '  set <key> --en "..." --de "..." --sq "..." [--after <key>]  Add/update key atomically',
      '  remove <key>                                     Remove key across EN/DE/SQ',
      '  unused [--strict]                                List keys no source references (--strict: exit 1 if any)'
    ].join('\n'));
    return;
  }

  if (cmd === 'unused') {
    const res = findUnusedI18nKeys({ i18nDir: opts.dir });
    if (res.unused.length === 0) {
      console.log(`i18n unused PASSED: all ${res.keyCount} keys are referenced (${res.dynamicPrefixes.length} dynamic prefixes).`);
      return;
    }
    const log = opts.strict ? console.error : console.log;
    log(`i18n unused: ${res.unused.length} of ${res.keyCount} key(s) are not referenced anywhere:`);
    for (const k of res.unused) log('  -', k);
    log('Remove them with: node scripts/i18n-tool.mjs remove <key>');
    if (opts.strict) process.exit(1);
    return;
  }

  if (cmd === 'check') {
    const res = checkI18nParity(opts.dir);
    if (!res.ok) {
      console.error(`i18n check FAILED (${res.errors.length} issue(s)):`);
      for (const e of res.errors) console.error('  -', e);
      process.exit(1);
    }
    console.log(`i18n check PASSED: ${res.keyCount} keys verified across EN/DE/SQ (100% key & placeholder parity).`);
    return;
  }

  if (cmd === 'get') {
    const query = positional[1];
    if (!query) {
      console.error('Missing query: node scripts/i18n-tool.mjs get <keyOrSubstr>');
      process.exit(1);
    }
    const res = getI18nEntries(query, { exact: opts.exact, all: opts.all, i18nDir: opts.dir });
    if (res.total === 0) {
      console.log(`No i18n keys matching "${query}".`);
      return;
    }
    for (const r of res.rows) {
      console.log(`${r.key}`);
      console.log(`  EN: ${r.en}`);
      console.log(`  DE: ${r.de}`);
      console.log(`  SQ: ${r.sq}`);
    }
    if (res.truncated) console.log(`... showing ${res.rows.length} of ${res.total} matches (pass --all to see all).`);
    return;
  }

  if (cmd === 'set') {
    const key = positional[1];
    const actions = setI18nKey(key, { en: opts.en, de: opts.de, sq: opts.sq }, { after: opts.after, i18nDir: opts.dir });
    const parity = checkI18nParity(opts.dir);
    console.log(`i18n set "${key}": en=${actions.en}, de=${actions.de}, sq=${actions.sq} (parity: ${parity.ok ? 'OK' : 'WARN'})`);
    if (!parity.ok) {
      for (const e of parity.errors) console.error('  -', e);
      process.exit(1);
    }
    return;
  }

  if (cmd === 'remove') {
    const key = positional[1];
    if (!key) {
      console.error('Missing key: node scripts/i18n-tool.mjs remove <key>');
      process.exit(1);
    }
    const removed = removeI18nKey(key, { i18nDir: opts.dir });
    console.log(`i18n remove "${key}": en=${removed.en}, de=${removed.de}, sq=${removed.sq}`);
    return;
  }

  console.error(`Unknown command "${cmd}". Use --help.`);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
