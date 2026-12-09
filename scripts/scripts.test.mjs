// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Node 22 Regression Tests for CLI Maintainability Tools (inspect-pack.mjs & i18n-tool.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  diffPackWithCatalog,
  findDriver,
  formatDriverDetail,
  formatDriverList,
  formatPackSummary,
  loadPack,
  loadPackL10n,
  verifyPackLock
} from './inspect-pack.mjs';
import {
  checkI18nParity,
  escapeSingleQuoted,
  getI18nEntries,
  removeI18nKey,
  setI18nKey,
  unescapeSingleQuoted
} from './i18n-tool.mjs';
import {
  exportRagDocs,
  htmlToMarkdown,
  loadBoardProfiles,
  loadPatternSpecs
} from './export-rag-docs.mjs';
import {
  checkStaleModuleGuides,
  computeGuideSourceHash,
  formatStaleReport,
  loadModularCatalog
} from './l10n-stale.mjs';

test('inspect-pack: verifies installed kcomp-avr-v2 lockfile and summary', () => {
  const lock = verifyPackLock('kcomp-avr-v2');
  assert.equal(lock.ok, true, `Lockfile mismatch: ${lock.mismatches?.join(', ')}`);

  const summary = formatPackSummary();
  assert.match(summary, /Pack: kcomp-avr-v2/);
  assert.match(summary, /Lockfile: OK \(SHA-256 verified\)/);
});

test('inspect-pack: resolves drivers by driverId, header, and componentId + formats detail & --full', () => {
  const { core } = loadPack('kcomp-avr-v2');
  const byId = findDriver(core, 'bmp280');
  const byHeader = findDriver(core, 'kcomp_bmp280.h');
  const byComp = findDriver(core, 'soil-moisture');
  assert.ok(byId && byHeader && byComp);
  assert.equal(byId.driverId, byHeader.driverId);
  assert.equal(byComp.driverId, 'soil_sensor');

  const l10nDe = loadPackL10n('kcomp-avr-v2', 'de');
  const compact = formatDriverDetail(core, byId, l10nDe, { full: false });
  assert.match(compact, /Macros \(2\): BMP280_ADDR_DEFAULT, BMP280_ADDR_ALT/);
  assert.match(compact, /Cardinality: maxInstances=1 \(singleton/);
  assert.match(compact, /Sections: \d+ \| Example: \d+ lines \(CI-compiled\)/);
  assert.doesNotMatch(compact, /CodeTemplates:/);

  const full = formatDriverDetail(core, byId, l10nDe, { full: true });
  assert.match(full, /CodeTemplates:/);
  assert.match(full, /Example \(/);
  assert.match(full, /Pitfall Details:/);

  const loopList = formatDriverList(core, { loopRequired: true });
  assert.match(loopList, /Total: \d+ driver\(s\)/);
});

test('inspect-pack: diffPackWithCatalog passes with 0 SRAM/duplicate code/portableApi mismatches', () => {
  const { core } = loadPack('kcomp-avr-v2');
  const diff = diffPackWithCatalog(core);
  assert.equal(diff.ok, true, diff.text);
  assert.match(diff.text, /SRAM mismatches: 0/);
  assert.match(diff.text, /Duplicate catalog code blocks: 0/);
  assert.match(diff.text, /Duplicate catalog portableApi blocks: 0/);
});

test('l10n-stale: real catalog/modules passes with 0 stale/missing guides and catches stale/missing/noHash in temp dir', () => {
  const catalog = loadModularCatalog();
  assert.equal(catalog.components.length, 50);

  const realRes = checkStaleModuleGuides();
  assert.equal(realRes.ok, true, formatStaleReport(realRes));
  assert.equal(realRes.totalModules, 50);
  assert.equal(realRes.checkedFiles, 100);

  const dir = mkdtempSync(join(tmpdir(), 'kcomp-l10n-stale-test-'));
  try {
    const modDir = join(dir, 'catalog/modules/demo-sensor');
    mkdirSync(modDir, { recursive: true });
    const enMd = '---\nsummary: Demo EN\n---\n\nPrinciple body.\n';
    const enHash = computeGuideSourceHash(enMd);
    writeFileSync(join(modDir, 'guide.en.md'), enMd, 'utf-8');
    writeFileSync(join(modDir, 'guide.de.md'), `---\nsourceHash: ${enHash}\nsummary: Demo DE\n---\n\nPrinzip.\n`, 'utf-8');
    // sq missing -> detected as missing
    const missRes = checkStaleModuleGuides({ root: dir });
    assert.equal(missRes.ok, false);
    assert.equal(missRes.missing.length, 1);
    assert.equal(missRes.stale.length, 0);

    // sq with outdated hash -> detected as stale
    writeFileSync(join(modDir, 'guide.sq.md'), '---\nsourceHash: deadbeef\nsummary: Demo SQ\n---\n\nParimi.\n', 'utf-8');
    const staleRes = checkStaleModuleGuides({ root: dir });
    assert.equal(staleRes.ok, false);
    assert.equal(staleRes.stale.length, 1);
    assert.equal(staleRes.stale[0].expectedHash, enHash);

    // sq without sourceHash -> detected as noHash
    writeFileSync(join(modDir, 'guide.sq.md'), '---\nsummary: Demo SQ\n---\n\nParimi.\n', 'utf-8');
    const noHashRes = checkStaleModuleGuides({ root: dir });
    assert.equal(noHashRes.ok, false);
    assert.equal(noHashRes.noHash.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('i18n-tool: real EN/DE/SQ files pass 100% key and placeholder parity', () => {
  const res = checkI18nParity();
  assert.equal(res.ok, true, res.errors.join('\n'));
  assert.ok(res.keyCount > 900);

  const found = getI18nEntries('common.on', { exact: true });
  assert.equal(found.total, 1);
  assert.equal(found.rows[0].en, 'ON');
});

test('i18n-tool: atomic set, update, escaping, placeholder check & remove work cleanly in temp dir', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kcomp-i18n-test-'));
  try {
    const template = (code, hello) =>
      [
        `const locale = {`,
        `  code: '${code}',`,
        `  strings: {`,
        `    'greet.hello': '${hello}',`,
        `    'greet.count': 'Count: {n}',`,
        `  },`,
        `};`,
        `export default locale;`
      ].join('\r\n');

    writeFileSync(join(dir, 'en.ts'), template('en', 'Hello'), 'utf-8');
    writeFileSync(join(dir, 'de.ts'), template('de', 'Hallo'), 'utf-8');
    writeFileSync(join(dir, 'sq.ts'), template('sq', 'Përshëndetje'), 'utf-8');

    assert.equal(checkI18nParity(dir).ok, true);

    // Insert new key with single quote and placeholder after greet.hello
    const ins = setI18nKey(
      'greet.quoted',
      { en: "It's {n} ms", de: "Es sind '{n}' ms", sq: "Janë '{n}' ms" },
      { after: 'greet.hello', i18nDir: dir }
    );
    assert.deepEqual(ins, { en: 'inserted', de: 'inserted', sq: 'inserted' });
    assert.equal(checkI18nParity(dir).ok, true);

    const fetched = getI18nEntries('greet.quoted', { exact: true, i18nDir: dir });
    assert.equal(fetched.rows[0].en, "It's {n} ms");

    // Update existing key with mismatched placeholder -> parity check must catch it
    setI18nKey(
      'greet.quoted',
      { en: 'Value {n}', de: 'Wert {wrong}', sq: 'Vlera {n}' },
      { i18nDir: dir }
    );
    const bad = checkI18nParity(dir);
    assert.equal(bad.ok, false);
    assert.match(bad.errors[0], /Placeholder mismatch/);

    // Remove key -> back to clean parity
    const rem = removeI18nKey('greet.quoted', { i18nDir: dir });
    assert.deepEqual(rem, { en: true, de: true, sq: true });
    assert.equal(checkI18nParity(dir).ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('i18n-tool: escape/unescape roundtrip preserves quotes, backslashes, and newlines', () => {
  const raw = "Board's path C:\\tmp\\test\nLine 2";
  assert.equal(unescapeSingleQuoted(escapeSingleQuoted(raw)), raw);
});

test('export-rag-docs: htmlToMarkdown converts headings, tables, lists, entities, and code blocks cleanly', () => {
  const html =
    '<h3>Sensor &amp; Pegel</h3><p>Spannung: <strong>3.3 V</strong> (&plusmn;5%)</p>' +
    '<ul><li>Pin <code>SDA</code></li><li>Pin <code>SCL</code></li></ul>' +
    '<table><tr><th>Pin</th><th>Wert</th></tr><tr><td><code>A4</code></td><td><code>&lt;SDA&gt;</code></td></tr></table>' +
    '<pre><code class="language-cpp">if (x &lt; 10) {\n  run();\n}</code></pre>';
  const md = htmlToMarkdown(html);
  assert.match(md, /#### Sensor & Pegel/);
  assert.match(md, /\*\*3\.3 V\*\* \(±5%\)/);
  assert.match(md, /- Pin `SDA`/);
  assert.match(md, /\| Pin \| Wert \|/);
  assert.match(md, /\| `A4` \| `<SDA>` \|/);
  assert.match(md, /```cpp\nif \(x < 10\) \{\n  run\(\);\n\}\n```/);
});

test('export-rag-docs: exports full structured & flat German RAG bundles from SSOT with zero Arduino mentions', () => {
  const boards = loadBoardProfiles();
  assert.ok(boards.length >= 2);
  const patterns = loadPatternSpecs();
  assert.equal(patterns.length, 23);

  const dir = mkdtempSync(join(tmpdir(), 'kcomp-rag-test-'));
  try {
    const structuredOut = join(dir, 'structured');
    const { manifest } = exportRagDocs({ lang: 'de', outDir: structuredOut, flat: false });
    assert.equal(manifest.schema, 'kcomp-rag-export/1');
    assert.equal(manifest.locale, 'de');
    assert.equal(manifest.lockVerified, true);
    assert.equal(manifest.counts.patterns, 23);
    assert.ok(manifest.counts.boards >= 2);
    assert.ok(manifest.counts.markdownFiles >= 70);

    assert.equal(existsSync(join(structuredOut, '01-boards/01-board-kcomp-v2.md')), true);
    assert.equal(existsSync(join(structuredOut, '01-boards/01-board-esp32-s3-devkit.md')), true);
    assert.equal(existsSync(join(structuredOut, '02-catalog-overview.md')), true);
    assert.equal(existsSync(join(structuredOut, '03-modules/03-module-bmp280.md')), true);
    assert.equal(existsSync(join(structuredOut, '04-structure-patterns/04-pattern-timer.md')), true);
    assert.equal(existsSync(join(structuredOut, '05-troubleshooting-and-selftest.md')), true);
    assert.equal(existsSync(join(structuredOut, 'SYSTEM_PROMPT.txt')), true);
    assert.equal(existsSync(join(structuredOut, '00-rag-manifest.json')), true);

    const bmpMd = readFileSync(join(structuredOut, '03-modules/03-module-bmp280.md'), 'utf-8');
    assert.match(bmpMd, /kcomp_bmp280\.h/);
    assert.match(bmpMd, /`#include <kcomp_bmp280\.h>`/);
    assert.match(bmpMd, /initBMP280/);
    assert.match(bmpMd, /0x76/);
    assert.match(bmpMd, /BMP280_ADDR_DEFAULT/);
    assert.doesNotMatch(bmpMd, /<span\b/i);
    assert.doesNotMatch(bmpMd, /<svg\b/i);

    // Non-pack module exported cleanly from catalog/modules/<id>/guide.de.md
    const cardkbMd = readFileSync(join(structuredOut, '03-modules/03-module-cardkb.md'), 'utf-8');
    assert.match(cardkbMd, /0x5F/);
    assert.match(cardkbMd, /Tastatur-Controller|Matrix/);

    const timerMd = readFileSync(join(structuredOut, '04-structure-patterns/04-pattern-timer.md'), 'utf-8');
    assert.match(timerMd, /millis\(\)/);
    assert.match(timerMd, /Anti-Pattern/);

    // Hygiene check across every exported markdown file
    for (const f of manifest.files) {
      const txt = readFileSync(join(structuredOut, f.path), 'utf-8');
      assert.doesNotMatch(txt, /\bArduino\b/i, `Found forbidden Arduino mention in ${f.path}`);
      assert.doesNotMatch(txt, /<span\s+class="tok-/i, `Found leaked syntax-highlight span in ${f.path}`);
    }

    // Flat mode puts all .md files directly in the output directory
    const flatOut = join(dir, 'flat');
    const flatRes = exportRagDocs({ lang: 'de', outDir: flatOut, flat: true });
    assert.equal(flatRes.manifest.counts.markdownFiles, manifest.counts.markdownFiles);
    assert.equal(existsSync(join(flatOut, '03-module-bmp280.md')), true);
    assert.equal(existsSync(join(flatOut, '04-pattern-timer.md')), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
