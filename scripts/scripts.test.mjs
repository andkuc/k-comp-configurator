// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Node 22 Regression Tests for CLI Maintainability Tools (inspect-pack.mjs, i18n-tool.mjs, boundary-rules.mjs & more)
import { execFileSync, spawnSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { deflateSync } from 'node:zlib';
import { dirname, join, normalize } from 'node:path';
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
  findUnusedI18nKeys,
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
import { PROJECT_MODULE, STATE_MODULE, detectBrowserTokens, detectWriteDetours, evaluateRatchets } from './boundary-rules.mjs';
import { COMPLEXITY_BASELINE, COMPLEXITY_LIMIT, evaluateComplexity, measureFunctions } from './complexity-rules.mjs';
import { DEFAULT_OUT_DIR, DEFAULT_PRESET, KNOWN_FILE, REPORT_SCHEMA, parseAuditArgs, readKnownList } from './mobile-audit.mjs';
import { CdpPage, chromeCandidates, findChrome } from './mobile-audit/browser.mjs';
import { seedScript } from './mobile-audit/driver.mjs';
import {
  THRESHOLDS,
  VIOLATION_KINDS,
  auditExitCode,
  diffReports,
  evaluateScenario,
  formatDiff,
  formatSummary,
  isUndersized,
  passesSpacingException,
  reachability,
  signatureDistance,
  summarize
} from './mobile-audit/evaluate.mjs';
import { KNOWN_SCHEMA, knownAsBaseline, knownFromReport, validateKnownList } from './mobile-audit/known.mjs';
import { decodePng, imageSignature, pngSignature } from './mobile-audit/png.mjs';
import { COMPACT_MAX_WIDTH, MATRIX, MEDIUM_MAX_WIDTH, SHORT_MAX_HEIGHT, VIEWS, buildScenarioGroups, isPhone, layoutOf } from './mobile-audit/scenarios.mjs';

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

test('i18n-tool: unused finds unreferenced keys, honours dynamic prefixes and skips dictionaries, tests and packs', () => {
  const real = findUnusedI18nKeys();
  assert.deepEqual(real.unused, [], `Unused i18n keys (remove via i18n-tool remove): ${real.unused.join(', ')}`);

  const root = mkdtempSync(join(tmpdir(), 'kcomp-i18n-unused-'));
  try {
    const i18nDir = join(root, 'src/i18n');
    mkdirSync(i18nDir, { recursive: true });
    const keys = ['a.literal', 'a.inIndex', 'dyn.one', 'cat.two', 'b.onlyTest', 'b.onlyPack', 'b.dead'];
    const dict = `const locale = {\n  strings: {\n${keys.map((k) => `    '${k}': 'x',`).join('\n')}\n  },\n};\n`;
    for (const l of ['en', 'de', 'sq']) writeFileSync(join(i18nDir, `${l}.ts`), dict, 'utf-8');
    writeFileSync(join(i18nDir, 'index.ts'), "t('a.inIndex');\n", 'utf-8');
    mkdirSync(join(root, 'src/ui'), { recursive: true });
    writeFileSync(join(root, 'src/ui/view.ts'), "t('a.literal'); t(`dyn.${id}`); t('cat.' + id);\n", 'utf-8');
    mkdirSync(join(root, 'src/__tests__'), { recursive: true });
    writeFileSync(join(root, 'src/__tests__/x.test.ts'), "t('b.onlyTest');\n", 'utf-8');
    mkdirSync(join(root, 'src/catalog/packs/p'), { recursive: true });
    writeFileSync(join(root, 'src/catalog/packs/p/pack-core.json'), '{"k":"b.onlyPack"}', 'utf-8');

    const res = findUnusedI18nKeys({ root });
    assert.deepEqual(res.unused, ['b.onlyTest', 'b.onlyPack', 'b.dead']);
    assert.deepEqual(res.dynamicPrefixes, ['cat.', 'dyn.']);
  } finally {
    rmSync(root, { recursive: true, force: true });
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
  assert.equal(patterns.length, 24);

  const dir = mkdtempSync(join(tmpdir(), 'kcomp-rag-test-'));
  try {
    const structuredOut = join(dir, 'structured');
    const { manifest } = exportRagDocs({ lang: 'de', outDir: structuredOut, flat: false });
    assert.equal(manifest.schema, 'kcomp-rag-export/1');
    assert.equal(manifest.locale, 'de');
    assert.equal(manifest.lockVerified, true);
    assert.equal(manifest.counts.patterns, 24);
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

test('sync-server-boards: server/compile-service/boards.json stays in sync with src/boards/*/board.json (#47)', async () => {
  const { buildServerBoardsManifest, syncServerBoards } = await import('./sync-server-boards.mjs');
  const manifest = buildServerBoardsManifest();
  assert.equal(manifest.schema, 'kcomp-compile-boards/2');
  assert.ok(manifest.toolchains.length >= 2);
  assert.ok(manifest.boards['kcomp-v2']);
  assert.ok(manifest.boards['esp32-s3-devkit']);
  const check = syncServerBoards({ checkOnly: true });
  assert.equal(check.inSync, true);
});

test('sync-sources: syncs standalone TinyArcBuddy board-bundle + pack locally and updates server boards.json (#48)', async () => {
  const { loadSyncSources, syncSource } = await import('./sync-sources.mjs');
  const rootManifest = loadSyncSources();
  assert.equal(rootManifest.schema, 'kcomp-sync-sources/1');
  assert.ok(rootManifest.sources.some((s) => s.id === 'kcomp-avr-v2' && s.kind === 'driver-pack'));
  assert.ok(rootManifest.sources.some((s) => s.id === 'tinyarcbuddy' && s.kind === 'board-bundle'));

  const tmpRoot = mkdtempSync(join(tmpdir(), 'kcomp-sync-litmus-'));
  try {
    const upstreamDir = join(tmpRoot, 'upstream-tinyarc', 'configurator');
    const upstreamPack = join(upstreamDir, 'pack');
    const targetApp = join(tmpRoot, 'target-app');
    mkdirSync(upstreamPack, { recursive: true });
    mkdirSync(join(targetApp, 'server', 'compile-service'), { recursive: true });

    const tinyBoard = {
      schema: 'kcomp-board/1',
      id: 'tiny-arc-buddy',
      name: 'TinyArcBuddy (ATtiny85)',
      shortName: 'TinyArcBuddy',
      badge: 'TAB',
      author: 'Andreas Kucher',
      license: 'PolyForm-Noncommercial-1.0.0',
      mcu: { id: 'attiny85', family: 'avr', adcBits: 10, adcRefV: 5 },
      viewBox: { width: 200, height: 140 },
      canvasPlacement: { tx: 400, ty: 150, scale: 1.5 },
      electrical: { logicVoltage: 5, sramBytes: 512, sramBaseOverheadBytes: 64, flashBytes: 8192, usbMaxMa: 500, baseCurrentMa: 25 },
      capabilities: { hasPinMux: false, hardwareUartCount: 0, hasDipSwitches: false, hasBreadboard: false, hasWirelessSlot: false, hasOnboardPeripherals: true, supportsExternalModules: false },
      powerPinPriority: { GND: [], POWER_5V: [], POWER_3V3: [], RESET: [] },
      i2cHeaderOrder: [],
      i2cHeaders: {},
      dipSwitches: [],
      onboardPeripherals: [],
      defaultCodeProfile: 'board-driver-cpp',
      supportedCodeProfiles: ['board-driver-cpp'],
      defaultDriverPackId: 'tinyarc-avr-v1',
      compile: {
        core: 'tinyarc:avr',
        coreVersion: '1.0.0',
        packageIndexUrl: 'https://github.com/andkuc/TinyArcBuddy/releases/download/v1.0.0/package_tinyarc_index.json',
        toolchainGroup: 'tiny',
        fqbn: 'tinyarc:avr:tinyarcbuddy',
        artifactFormat: 'ihex',
        outputFilename: 'tiny-arc-buddy.hex',
        flashMax: 8192,
        ramMax: 512,
        timeoutMs: 30000,
        prewarmSketch: 'void setup(){}\nvoid loop(){}\n'
      },
      pins: { PB0: { label: 'PB0', group: 'i2c', caps: ['I2C_SDA'], x: 40, y: 40 } }
    };
    const tinyPackCore = {
      schema: 'kcomp-driver-pack/3',
      packId: 'tinyarc-avr-v1',
      packVersion: '1.0.0',
      codeProfileId: 'board-driver-cpp',
      language: 'cpp',
      ecosystem: 'tinyarc',
      license: 'PolyForm-Noncommercial-1.0.0',
      sourceRepo: 'andkuc/TinyArcBuddy',
      sourceRef: 'v1.0.0',
      locales: ['en'],
      supportedMcus: ['attiny85'],
      drivers: []
    };
    const tinyPackL10nEn = {
      schema: 'kcomp-driver-pack-l10n/3',
      packId: 'tinyarc-avr-v1',
      locale: 'en',
      drivers: {}
    };

    writeFileSync(join(upstreamDir, 'board.json'), JSON.stringify(tinyBoard, null, 2), 'utf-8');
    writeFileSync(join(upstreamDir, 'board.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 140"></svg>\n', 'utf-8');
    writeFileSync(join(upstreamDir, 'presets.json'), '[]\n', 'utf-8');
    writeFileSync(join(upstreamPack, 'pack-core.json'), JSON.stringify(tinyPackCore, null, 2), 'utf-8');
    writeFileSync(join(upstreamPack, 'pack-l10n.en.json'), JSON.stringify(tinyPackL10nEn, null, 2), 'utf-8');

    const res = await syncSource(
      {
        id: 'tiny-arc-buddy',
        kind: 'board-bundle',
        repo: 'andkuc/TinyArcBuddy',
        ref: 'v1.0.0',
        boardId: 'tiny-arc-buddy',
        packId: 'tinyarc-avr-v1',
        sourcePath: 'configurator'
      },
      { rootDir: targetApp, localDir: join(tmpRoot, 'upstream-tinyarc') }
    );

    assert.equal(res.board.boardId, 'tiny-arc-buddy');
    assert.equal(res.pack.packId, 'tinyarc-avr-v1');
    assert.equal(existsSync(join(targetApp, 'src/boards/tiny-arc-buddy/board.json')), true);
    assert.equal(existsSync(join(targetApp, 'src/boards/tiny-arc-buddy/board.svg')), true);
    assert.equal(existsSync(join(targetApp, 'src/boards/tiny-arc-buddy/sync.lock')), true);
    assert.equal(existsSync(join(targetApp, 'src/catalog/packs/tinyarc-avr-v1/pack-lock.json')), true);

    const genBoards = JSON.parse(readFileSync(join(targetApp, 'server/compile-service/boards.json'), 'utf-8'));
    assert.equal(genBoards.boards['tiny-arc-buddy'].fqbn, 'tinyarc:avr:tinyarcbuddy');
    assert.equal(genBoards.toolchains[0].group, 'tiny');
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('sync-sources: syncs a driver-pack source locally with normalized files and a local:-stamped lock (#52 part 2b)', async () => {
  const { syncSource } = await import('./sync-sources.mjs');
  const tmpRoot = mkdtempSync(join(tmpdir(), 'kcomp-sync-pack-'));
  try {
    const upstreamPackDir = join(tmpRoot, 'upstream', 'dist', 'packs', 'demo-pack');
    const targetApp = join(tmpRoot, 'target-app');
    mkdirSync(upstreamPackDir, { recursive: true });
    mkdirSync(targetApp, { recursive: true });
    const core = {
      schema: 'kcomp-driver-pack/3',
      packId: 'demo-pack',
      packVersion: '1.0.0',
      sourceRepo: 'andkuc/demo',
      sourceRef: 'abc1234',
      locales: ['en', 'de'],
      drivers: []
    };
    writeFileSync(join(upstreamPackDir, 'pack-core.json'), JSON.stringify(core), 'utf-8');
    for (const locale of core.locales) {
      writeFileSync(
        join(upstreamPackDir, `pack-l10n.${locale}.json`),
        JSON.stringify({ schema: 'kcomp-driver-pack-l10n/3', packId: 'demo-pack', locale, drivers: {} }),
        'utf-8'
      );
    }

    const source = { id: 'demo-pack', kind: 'driver-pack', repo: 'andkuc/demo', ref: 'v1.0.0', packId: 'demo-pack' };
    const res = await syncSource(source, { rootDir: targetApp, localDir: join(tmpRoot, 'upstream') });
    assert.equal(res.pack.packId, 'demo-pack');
    assert.equal(res.pack.driverCount, 0);

    const outDir = join(targetApp, 'src', 'catalog', 'packs', 'demo-pack');
    const lock = JSON.parse(readFileSync(join(outDir, 'pack-lock.json'), 'utf-8'));
    assert.equal(lock.schema, 'kcomp-driver-pack-lock/1');
    assert.equal(lock.sourceRef, 'local:abc1234', 'local syncs must never look like a pinned release');
    assert.deepEqual(Object.keys(lock.files).sort(), ['pack-core.json', 'pack-l10n.de.json', 'pack-l10n.en.json']);
    const written = readFileSync(join(outDir, 'pack-core.json'), 'utf-8');
    assert.equal(written, `${JSON.stringify(core, null, 2)}\n`, 'pack-core.json is normalized to 2-space JSON + LF');
    assert.equal(lock.files['pack-core.json'].bytes, Buffer.byteLength(written, 'utf8'));

    const dryTarget = join(tmpRoot, 'dry-target');
    const dry = await syncSource(source, { rootDir: dryTarget, localDir: join(tmpRoot, 'upstream'), dryRun: true });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.pack.driverCount, 0);
    assert.equal(existsSync(dryTarget), false, '--dry-run must not write anything');
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('sync-sources: release-tag driver packs come from the stamped release assets, never from the "unreleased" tree', async () => {
  const { packStampProblem, sourceFileUrls, syncSource } = await import('./sync-sources.mjs');
  const base = { repo: 'o/next', ref: 'v2.0.0-rc7', basePaths: ['dist/packs/p', ''], filename: 'pack-core.json' };
  const release = 'https://github.com/o/next/releases/download/v2.0.0-rc7/pack-core.json';
  const tree = 'https://raw.githubusercontent.com/o/next/v2.0.0-rc7/dist/packs/p/pack-core.json';
  assert.deepEqual(sourceFileUrls({ ...base, releaseFirst: true }).slice(0, 2), [release, tree]);
  assert.deepEqual(sourceFileUrls(base).slice(0, 1), [tree]);
  assert.equal(sourceFileUrls(base).at(-1), release);

  const stamped = { sourceRef: 'v2.0.0-rc7', packVersion: '2.0.0-rc7' };
  assert.equal(packStampProblem(stamped, 'v2.0.0-rc7'), null);
  assert.equal(packStampProblem({ sourceRef: 'main', packVersion: 'x' }, '9f9929a'), null, 'commit pins are not stamp-checked');
  assert.match(packStampProblem({ ...stamped, sourceRef: 'unreleased' }, 'v2.0.0-rc7'), /sourceRef is "unreleased", expected "v2\.0\.0-rc7"/);
  assert.match(packStampProblem({ ...stamped, sourceRef: '5be5665' }, 'v2.0.0-rc7'), /sourceRef is "5be5665"/);
  assert.match(packStampProblem({ ...stamped, packVersion: '2.0.0' }, 'v2.0.0-rc7'), /packVersion is "2\.0\.0", expected "2\.0\.0-rc7"/);

  const core = (sourceRef) => ({
    schema: 'kcomp-driver-pack/3',
    packId: 'p',
    packVersion: '2.0.0-rc7',
    sourceRef,
    locales: ['en'],
    drivers: []
  });
  const l10n = { schema: 'kcomp-driver-pack-l10n/3', packId: 'p', locale: 'en', drivers: {} };
  const realFetch = globalThis.fetch;
  const fetched = [];
  const serve = (files) => {
    globalThis.fetch = async (url) => {
      fetched.push(url);
      const body = files[url];
      return body ? { ok: true, status: 200, text: async () => JSON.stringify(body) } : { ok: false, status: 404 };
    };
  };
  const source = { id: 'p', kind: 'driver-pack', repo: 'o/next', ref: 'v2.0.0-rc7', packId: 'p', sourcePath: 'dist/packs/p' };
  const tmpRoot = mkdtempSync(join(tmpdir(), 'kcomp-sync-release-'));
  try {
    serve({
      [release]: core('v2.0.0-rc7'),
      'https://github.com/o/next/releases/download/v2.0.0-rc7/pack-l10n.en.json': l10n,
      [tree]: core('unreleased')
    });
    const ok = await syncSource(source, { rootDir: tmpRoot, dryRun: true });
    assert.equal(ok.pack.packVersion, '2.0.0-rc7');
    assert.equal(fetched[0], release, 'release-tag pins read the release asset first');

    serve({ [tree]: core('unreleased'), 'https://raw.githubusercontent.com/o/next/v2.0.0-rc7/dist/packs/p/pack-l10n.en.json': l10n });
    await assert.rejects(syncSource(source, { rootDir: tmpRoot, dryRun: true }), /sourceRef is "unreleased".*read from https:\/\/raw/);
  } finally {
    globalThis.fetch = realFetch;
    rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('sync-sources: resolveSyncTargets pins every run to sync-sources.json and pack:sync is only an alias (#52 part 2b)', async () => {
  const { resolveSyncTargets } = await import('./sync-sources.mjs');
  const manifest = {
    sources: [
      { id: 'a', kind: 'driver-pack', repo: 'o/a', ref: 'v1.0.0', packId: 'a' },
      { id: 'b', kind: 'board-bundle', repo: 'o/b', ref: 'abc1234', enabled: false },
      { id: 'c', kind: 'driver-pack', repo: 'o/c', packId: 'c' }
    ]
  };

  assert.deepEqual(resolveSyncTargets(manifest, { sourceId: 'a' }), { targets: [manifest.sources[0]], warnings: [] });
  assert.throws(() => resolveSyncTargets(manifest, { ref: 'v2.0.0' }), /--ref requires --source/);
  assert.throws(() => resolveSyncTargets(manifest, { sourceId: 'zzz' }), /Unknown sync source "zzz"/);
  assert.throws(() => resolveSyncTargets(manifest, {}), /"c" has no pinned "ref"/);
  assert.equal(resolveSyncTargets(manifest, { sourceId: 'a', ref: 'v1.0.0' }).warnings.length, 0);
  const drift = resolveSyncTargets(manifest, { sourceId: 'a', ref: 'main' });
  assert.equal(drift.warnings.length, 1);
  assert.match(drift.warnings[0], /--ref main differs from sync-sources\.json \(a: v1\.0\.0\)/);

  const pkg = JSON.parse(readFileSync('package.json', 'utf-8'));
  assert.equal(pkg.scripts['pack:sync'], 'node scripts/sync-sources.mjs --source kcomp-avr-v2');
  assert.equal(existsSync('scripts/sync-manifest.mjs'), false, 'legacy unpinned sync-manifest.mjs must stay retired');
});

test('verify-compile-smoke: builds golden + @KTEST cases for all boards and verifies mocked compile server (#48)', async () => {
  const { buildSmokeTestCases, runCompileSmoke } = await import('./verify-compile-smoke.mjs');
  const cases = buildSmokeTestCases();
  assert.ok(cases.some((c) => c.id === 'kcomp-v2:golden'));
  assert.ok(cases.some((c) => c.id === 'kcomp-v2:ktest'));
  assert.ok(cases.some((c) => c.id === 'esp32-s3-devkit:golden'));
  assert.ok(cases.some((c) => c.id === 'esp32-s3-devkit:ktest'));
  assert.ok(cases.some((c) => c.id === 'tinyarcbuddy:golden'));

  const dry = await runCompileSmoke({ dryRun: true });
  assert.equal(dry.ok, true);
  assert.equal(dry.total, cases.length);

  const uniqueBoards = [...new Set(cases.map((c) => c.boardId))];
  const mockFetch = async (url) => {
    if (String(url).endsWith('/api/v1/health')) {
      return { ok: true, status: 200, async json() { return { ok: true, boards: uniqueBoards }; } };
    }
    return {
      ok: true,
      status: 200,
      async json() { return { ok: true, durationMs: 42, memory: { flashUsed: 1200, flashMax: 32256, ramUsed: 200, ramMax: 2048 } }; }
    };
  };
  const live = await runCompileSmoke({ fetchImpl: mockFetch });
  assert.equal(live.ok, true);
  assert.equal(live.passed, cases.length);
});

/**
 * Living docs that must match the repo as it is today. Audits, handoffs and BACKLOG.md are
 * historical records of earlier states and are deliberately excluded (#52 part 4).
 */
function listLivingDocs(rootDir) {
  const howtoDir = join(rootDir, 'docs', 'howto');
  const howtos = existsSync(howtoDir)
    ? readdirSync(howtoDir).filter((f) => f.endsWith('.md')).map((f) => `docs/howto/${f}`)
    : [];
  return ['AGENTS.md', 'CLAUDE.md', 'README.md', 'docs/ARCHITECTURE.md', ...howtos].filter((f) => existsSync(join(rootDir, f)));
}

/** Paths a living doc mentions on purpose although they do not exist (e.g. "no duplicate under X"). */
const DOC_PATH_ALLOWLIST = new Set(['public/assets/components/']);

/**
 * Builds an existence check over repository paths only (files plus their parent folders),
 * so local leftovers such as git-ignored folders cannot hide drift that CI would report.
 */
function makeTrackedExists(trackedFiles) {
  const known = new Set();
  for (const file of trackedFiles) {
    const parts = file.replaceAll('\\', '/').split('/');
    for (let i = 1; i <= parts.length; i++) known.add(parts.slice(0, i).join('/'));
  }
  return (rel) => known.has(normalize(rel).replaceAll('\\', '/').replace(/\/+$/, ''));
}

/**
 * Lightweight doc-drift linter: npm scripts, their flags, sync source / board IDs,
 * `node scripts/*.mjs` entry points, repo paths in backticks and relative Markdown links.
 * `exists` decides whether a repo-relative path exists (default: the file system).
 */
function lintLivingDocs(rootDir, docFiles, { pathAllowlist = DOC_PATH_ALLOWLIST, exists = (rel) => existsSync(join(rootDir, rel)) } = {}) {
  const read = (rel) => readFileSync(join(rootDir, rel), 'utf-8');
  const scripts = JSON.parse(read('package.json')).scripts || {};
  const sourceIds = new Set(JSON.parse(read('sync-sources.json')).sources.map((s) => s.id));
  const boardsDir = join(rootDir, 'src', 'boards');
  const boardIds = new Set(
    existsSync(boardsDir) ? readdirSync(boardsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : []
  );
  const problems = [];
  for (const doc of docFiles) {
    read(doc)
      .split(/\r?\n/)
      .forEach((line, idx) => {
        const at = `${doc}:${idx + 1}`;
        for (const m of line.matchAll(/npm run ([a-z0-9:_-]+)(?: -- ([^`|)]*))?/gi)) {
          const command = scripts[m[1]];
          if (!command) {
            problems.push(`${at} unknown npm script "${m[1]}"`);
            continue;
          }
          const args = m[2] || '';
          const target = /node (scripts\/[a-z0-9_-]+\.mjs)/.exec(command)?.[1];
          if (target && existsSync(join(rootDir, target))) {
            const code = read(target);
            for (const f of args.matchAll(/--([a-z][a-z-]*)/g)) {
              if (!code.includes(`'--${f[1]}`)) problems.push(`${at} "--${f[1]}" is not a flag of ${target}`);
            }
          }
          for (const s of args.matchAll(/--source[ =]([a-z0-9_-]+)/gi)) {
            if (!sourceIds.has(s[1])) problems.push(`${at} unknown sync source "${s[1]}"`);
          }
          for (const b of args.matchAll(/--board[ =]([a-z0-9_-]+)/gi)) {
            if (!boardIds.has(b[1])) problems.push(`${at} unknown board "${b[1]}"`);
          }
        }
        for (const m of line.matchAll(/node (scripts\/[a-z0-9_-]+\.mjs)/g)) {
          if (!exists(m[1])) problems.push(`${at} missing script ${m[1]}`);
        }
        for (const m of line.matchAll(/`((?:src|scripts|server|docs|catalog|public|e2e|deploy|\.github)\/[^`\s*<>{}|]+?)`/g)) {
          const rel = m[1].replace(/[.,;:)]+$/, '');
          if (!pathAllowlist.has(rel) && !exists(rel)) problems.push(`${at} missing path ${rel}`);
        }
        for (const m of line.matchAll(/\]\(((?!https?:|#|mailto:)[^)\s#]+)(?:#[^)]*)?\)/g)) {
          const rel = normalize(join(dirname(doc), decodeURIComponent(m[1])));
          if (!exists(rel)) problems.push(`${at} dead link ${m[1]}`);
        }
      });
  }
  return problems;
}

test('doc-drift: living docs only reference existing npm scripts, flags, sync sources, boards, paths and links (#52 part 4)', () => {
  const docs = listLivingDocs(process.cwd());
  assert.ok(docs.length >= 5, 'expected AGENTS/CLAUDE/README/ARCHITECTURE and howto docs');
  const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf-8' }).split('\0').filter(Boolean);
  assert.ok(tracked.includes('package.json'), 'git ls-files must list the repository files');
  assert.deepEqual(lintLivingDocs(process.cwd(), docs, { exists: makeTrackedExists(tracked) }), []);
});

test('doc-drift: linter reports every drift kind in a temp fixture', () => {
  const root = mkdtempSync(join(tmpdir(), 'kcomp-doc-drift-'));
  try {
    mkdirSync(join(root, 'scripts'), { recursive: true });
    mkdirSync(join(root, 'src', 'boards', 'real-board'), { recursive: true });
    mkdirSync(join(root, 'docs', 'howto'), { recursive: true });
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { sync: 'node scripts/sync.mjs' } }), 'utf-8');
    writeFileSync(join(root, 'sync-sources.json'), JSON.stringify({ sources: [{ id: 'real-src' }] }), 'utf-8');
    writeFileSync(join(root, 'scripts', 'sync.mjs'), "if (a === '--source' || a === '--board') {}\n", 'utf-8');
    writeFileSync(
      join(root, 'docs', 'howto', 'guide.md'),
      [
        'OK: `npm run sync -- --source real-src --board real-board` and [ok](../../package.json)',
        '`npm run gone`',
        '`npm run sync -- --source old-src`',
        '`npm run sync -- --board old-board --renamed-flag`',
        '`node scripts/removed.mjs`',
        'See `src/boards/missing.json` and `public/assets/components/` (allowlisted).',
        'Broken [link](./nope.md).',
        'Local-only leftover `public/assets/` is not part of the repo.'
      ].join('\n'),
      'utf-8'
    );
    mkdirSync(join(root, 'public', 'assets'), { recursive: true });
    const tracked = ['package.json', 'sync-sources.json', 'scripts/sync.mjs', 'src/boards/real-board/board.json', 'docs/howto/guide.md'];
    const problems = lintLivingDocs(root, listLivingDocs(root), { exists: makeTrackedExists(tracked) });
    assert.deepEqual(problems, [
      'docs/howto/guide.md:2 unknown npm script "gone"',
      'docs/howto/guide.md:3 unknown sync source "old-src"',
      'docs/howto/guide.md:4 "--renamed-flag" is not a flag of scripts/sync.mjs',
      'docs/howto/guide.md:4 unknown board "old-board"',
      'docs/howto/guide.md:5 missing script scripts/removed.mjs',
      'docs/howto/guide.md:6 missing path src/boards/missing.json',
      'docs/howto/guide.md:7 dead link ./nope.md',
      'docs/howto/guide.md:8 missing path public/assets/'
    ]);
    assert.deepEqual(lintLivingDocs(root, ['docs/howto/guide.md']).filter((p) => p.includes('public/assets/')), [],
      'the plain file-system check would miss the git-ignored leftover; that is why the real test uses git ls-files');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('boundary-rules: [STATE-RATCHET] caps core/state importers and forbids them in core, services and catalog (#53, #54)', () => {
  const rec = (rel, targets = [STATE_MODULE]) => ({ rel, layer: rel.split('/')[1], code: '', targets });
  const empty = { headlessBaseline: {} };

  const atCeiling = evaluateRatchets([rec('src/ui/a.ts'), rec('src/ui/b.ts')], { ...empty, stateCeiling: 2, stateZoneBaseline: new Set() });
  assert.deepEqual(atCeiling.errors, []);
  assert.deepEqual(atCeiling.hints, []);
  assert.equal(atCeiling.stateImporterCount, 2);

  const grown = evaluateRatchets([rec('src/ui/a.ts'), rec('src/ui/b.ts'), rec('src/ui/c.ts')], { ...empty, stateCeiling: 2, stateZoneBaseline: new Set() });
  assert.equal(grown.errors.length, 1);
  assert.match(grown.errors[0], /\[STATE-RATCHET\] 3 files import core\/state \(ratchet ceiling: 2\)/);

  const shrunk = evaluateRatchets([rec('src/ui/a.ts')], { ...empty, stateCeiling: 2, stateZoneBaseline: new Set() });
  assert.deepEqual(shrunk.errors, []);
  assert.match(shrunk.hints[0], /lower STATE_IMPORT_CEILING from 2/);

  for (const rel of ['src/core/hardware/new-rule.ts', 'src/core/codegen/new-emitter.ts', 'src/services/new-service.ts', 'src/catalog/new-loader.ts']) {
    const zoned = evaluateRatchets([rec(rel)], { ...empty, stateCeiling: 10, stateZoneBaseline: new Set() });
    assert.equal(zoned.errors.length, 1, rel);
    assert.match(zoned.errors[0], new RegExp(`\\[STATE-RATCHET\\] ${rel} must not import core/state`));
  }
  const legacyZone = evaluateRatchets([rec('src/core/codegen/old.ts')], { ...empty, stateCeiling: 1, stateZoneBaseline: new Set(['src/core/codegen/old.ts']) });
  assert.deepEqual(legacyZone.errors, []);
  const cleanedZone = evaluateRatchets([rec('src/core/codegen/old.ts', [])], { ...empty, stateCeiling: 0, stateZoneBaseline: new Set(['src/core/codegen/old.ts']) });
  assert.match(cleanedZone.hints[0], /old\.ts no longer imports core\/state — remove from STATE_ZONE_BASELINE/);
});

test('boundary-rules: [PROJECT-WRITE] only the project actions write to the project (#54)', () => {
  const base = { stateCeiling: 99, stateZoneBaseline: new Set(), headlessBaseline: {} };
  const rec = (rel, code, targets = []) => ({ rel, layer: rel.split('/')[1], code, targets });
  const check = (...records) => evaluateRatchets(records, base).errors;

  // The view to read and the actions may, and reading is free for all
  assert.deepEqual(check(
    rec(STATE_MODULE, 'export const state: WorkbenchState = Object.assign(project, ui);', [PROJECT_MODULE]),
    rec('src/store/project/change.ts', 'const p = x as ProjectState;', [PROJECT_MODULE]),
    rec('src/ui/view.ts', 'const dw = state.dragWire as WireDragState | null; Object.assign(own, state.active[0]);', [STATE_MODULE])
  ), []);

  const imported = check(rec('src/ui/view.ts', '', [PROJECT_MODULE]));
  assert.equal(imported.length, 1);
  assert.match(imported[0], /\[PROJECT-WRITE\] src\/ui\/view\.ts .* import of src\/core\/project-state\.ts/);
  assert.equal(check(rec('src/core/rule.ts', '', [PROJECT_MODULE])).length, 1);

  for (const [code, detour] of [
    ['Object.assign(state, { active: [] });', 'Object.assign() on state'],
    ['Object.assign(state.active[0], { rotation: 90 });', 'Object.assign() on state'],
    ['(state as any).projectName = "x";', 'a cast of state'],
    ['(state.active[0] as any).rotation = 90;', 'a cast of a part of state'],
    ['(state.circuit!.parts as unknown as Part[]).pop();', 'a cast of a part of state'],
    ['const inst = find(id) as EditableInstance;', 'a cast to a writable type'],
    ['const design = read() as EditableDesign;', 'a cast to a writable type']
  ]) {
    assert.deepEqual(detectWriteDetours(code), [detour], code);
    assert.match(check(rec('src/ui/view.ts', code))[0], /\[PROJECT-WRITE\]/);
  }
});

test('boundary-rules: [HEADLESS+] flags window./web storage/DOM element types/viewport queries in headless layers beyond the baseline (#53, #88)', () => {
  assert.deepEqual(detectBrowserTokens('const w = window.innerWidth; localStorage.getItem("k");'), ['localStorage', 'viewport', 'window']);
  // #88: viewport queries count without `window.` too (destructured or global access).
  assert.deepEqual(detectBrowserTokens('const { innerHeight } = globalThis; matchMedia("(max-width: 960px)");'), ['viewport']);
  assert.deepEqual(detectBrowserTokens('const vv = visualViewport; const r = devicePixelRatio; outerWidth;'), ['viewport']);
  assert.deepEqual(detectBrowserTokens('const innerWidthPx = 960; const viewport = { w: 1 };'), []);
  assert.deepEqual(detectBrowserTokens('let el: HTMLDivElement | SVGGElement; sessionStorage.clear();'), ['HTML*Element', 'SVG*Element', 'sessionStorage']);
  // Prose such as "the sync window." inside a string and a bare typeof guard are not browser access.
  assert.deepEqual(detectBrowserTokens('const msg = `tap RESET during the sync window.`; typeof window;'), []);

  const base = { stateCeiling: 0, stateZoneBaseline: new Set() };
  const headlessBaseline = { 'src/store/settings.ts': ['localStorage'] };
  const ok = evaluateRatchets([
    { rel: 'src/store/settings.ts', layer: 'store', code: 'localStorage.getItem("x")', targets: [] },
    { rel: 'src/ui/view.ts', layer: 'ui', code: 'window.alert(1); let e: HTMLElement;', targets: [] }
  ], { ...base, headlessBaseline });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.hints, []);

  const extraToken = evaluateRatchets([
    { rel: 'src/store/settings.ts', layer: 'store', code: 'localStorage.getItem("x"); window.location.search', targets: [] }
  ], { ...base, headlessBaseline });
  assert.equal(extraToken.errors.length, 1);
  assert.match(extraToken.errors[0], /\[HEADLESS\+\] Headless layer "store" \(src\/store\/settings\.ts\) must not use window/);

  const unlisted = evaluateRatchets([
    { rel: 'src/core/fresh.ts', layer: 'core', code: 'const el = {} as SVGPathElement;', targets: [] }
  ], { ...base, headlessBaseline: {} });
  assert.match(unlisted.errors[0], /src\/core\/fresh\.ts\) must not use SVG\*Element/);

  const tightened = evaluateRatchets([
    { rel: 'src/store/settings.ts', layer: 'store', code: 'const x = 1;', targets: [] }
  ], { ...base, headlessBaseline });
  assert.deepEqual(tightened.errors, []);
  assert.match(tightened.hints[0], /no longer uses localStorage — tighten HEADLESS_PLUS_BASELINE/);

  const removed = evaluateRatchets([], { ...base, headlessBaseline });
  assert.match(removed.hints[0], /settings\.ts no longer exists — remove from HEADLESS_PLUS_BASELINE/);
});

test('complexity-rules: counts the branches of every function by itself, under a key that names its owners (#150)', () => {
  const measured = (code) => Object.fromEntries(measureFunctions('src/a.ts', code).map((f) => [f.key.replace('src/a.ts#', ''), f.complexity]));
  assert.deepEqual(measured('function plain() { return 1; }'), { plain: 1 });
  assert.deepEqual(
    measured('function f(a, b) { if (a && b) return a ?? b; for (const x of a) while (x) a ||= b; try { b(); } catch { return a ? 1 : 2; } }'),
    { f: 9 }
  );
  // `default` adds no branch, an `else if` is one more `if`.
  assert.deepEqual(measured('const s = (x) => { switch (x) { case 1: case 2: return 1; default: return 2; } }'), { s: 3 });
  assert.deepEqual(measured('function e(x) { if (x === 1) return 1; else if (x === 2) return 2; else return 3; }'), { e: 3 });
  // A nested function counts for itself; methods, properties and callbacks are found under their owner.
  assert.deepEqual(
    measured('function outer(a) { if (a) a(); const inner = () => (a ? 1 : 2); return { update() { if (a) inner(); }, on: () => a.map((x) => x || 1) }; }'),
    { outer: 2, 'outer.inner': 2, 'outer.update': 2, 'outer.on': 1, 'outer.on.*': 2 }
  );
  assert.deepEqual(measured('class C { constructor(a) { this.a = a || 1; } get b() { return this.a ? 1 : 2; } }'), { 'C.constructor': 2, 'C.b': 2 });
  // Types and overload signatures have no body, text and comments do not count.
  assert.deepEqual(measured('type T = (a: string) => void; interface I { m(): void } function g(a: string): void; function g(a: any) { /* if (a) */ return "a ? b : c"; }'), { g: 1 });
});

test('complexity-rules: [COMPLEXITY] caps new functions, lets listed ones only shrink and hints at stale entries (#150)', () => {
  const fn = (name, complexity) => ({ key: `src/a.ts#${name}`, line: 7, complexity });
  const opts = { limit: 10, baseline: { 'src/a.ts#old': 20 } };
  const atLimit = evaluateComplexity([fn('fresh', 10), fn('old', 20)], opts);
  assert.deepEqual(atLimit, { errors: [], hints: [], overLimit: 1 });

  const fresh = evaluateComplexity([fn('fresh', 11), fn('old', 20)], opts);
  assert.equal(fresh.errors.length, 1);
  assert.match(fresh.errors[0], /^\[COMPLEXITY\] src\/a\.ts#fresh \(line 7\) has 11 branches \(limit: 10\)/);

  const grown = evaluateComplexity([fn('old', 21)], opts);
  assert.equal(grown.errors.length, 1);
  assert.match(grown.errors[0], /#old \(line 7\) grew to 21 branches \(ratchet ceiling: 20\)/);

  const shrunk = evaluateComplexity([fn('old', 15)], opts);
  assert.deepEqual(shrunk.errors, []);
  assert.match(shrunk.hints[0], /#old is down to 15 branches — lower its entry in COMPLEXITY_BASELINE from 20/);
  for (const functions of [[fn('old', 10)], []]) {
    const stale = evaluateComplexity(functions, opts);
    assert.deepEqual(stale.errors, []);
    assert.match(stale.hints[0], /#old is within the limit of 10 or gone — remove it from COMPLEXITY_BASELINE/);
  }
  // Two callbacks can share a key: the more complex one counts.
  assert.match(evaluateComplexity([fn('old', 21), fn('old', 12)], opts).errors[0], /grew to 21/);
  assert.ok(Object.values(COMPLEXITY_BASELINE).every((n) => n > COMPLEXITY_LIMIT), 'an entry at or below the limit has no effect');
});

test('boundary-rules: the real src/ tree passes all ratchets with exact, untightenable baselines (#53, #150)', () => {
  const out = execFileSync(process.execPath, ['scripts/check-boundaries.mjs'], { encoding: 'utf-8' });
  assert.match(out, /Architecture check PASSED/);
  assert.doesNotMatch(out, /\[(?:STATE-RATCHET|LAYER|HEADLESS\+)\]/, 'a ratchet baseline can be tightened — update scripts/boundary-rules.mjs');
  assert.doesNotMatch(out, /\[COMPLEXITY\]/, 'a function got simpler — update COMPLEXITY_BASELINE in scripts/complexity-rules.mjs');
});

// ---- mobile-audit (#83): pure scenario, argument, browser-discovery and evaluation logic (the browser run is its own CI job, #122)

const auditIds = (groups) => groups.flatMap((g) => g.scenarios.map((s) => s.id));

test('mobile-audit: matrix covers the concept §1 sizes, switches layouts at the size classes of the app and honours --only, --lang and --theme (#83)', () => {
  for (const id of ['360x640', '390x844', '412x915', '844x390', '768x1024', '1024x768-touch', '1024x768', '1023x768', '600x960']) {
    assert.ok(MATRIX.some((s) => s.id === id), `matrix lacks ${id}`);
  }
  assert.deepEqual([599, 600, 1023, 1024].map((width) => layoutOf({ width })), ['compact', 'medium', 'medium', 'expanded']);
  const breakpoints = readFileSync('src/ui/layout/breakpoints.ts', 'utf-8');
  for (const [name, value] of [['COMPACT_MAX_PX', COMPACT_MAX_WIDTH], ['MEDIUM_MAX_PX', MEDIUM_MAX_WIDTH], ['SHORT_MAX_HEIGHT_PX', SHORT_MAX_HEIGHT]]) {
    assert.ok(breakpoints.includes(`export const ${name} = ${value};`), `the audit and breakpoints.ts disagree on ${name}`);
  }
  assert.deepEqual([...new Set(MATRIX.map(layoutOf))].sort(), ['compact', 'expanded', 'medium'], 'every size class is measured');
  const all = buildScenarioGroups();
  assert.deepEqual(all.map((g) => g.size.id), MATRIX.map((s) => s.id), 'one page load per size');
  const ids = auditIds(all);
  for (const id of ['600x960/board', '1023x768/menu', '412x915/workspaces', '1024x768/hardware', '1024x768-touch/hardware', '844x390/device-flash', '768x1024/device-monitor', '1440x900/device', '844x390/shield-check', '360x640/shield-parts', '1440x900/shield', '360x640/info']) assert.ok(ids.includes(id), id);
  for (const id of ['1024x768/board', '1023x768/hardware', '1024x768/menu', '600x960/workspaces', '1024x768/workspaces', '1023x768/shield', '1024x768-touch/shield-board']) assert.ok(!ids.includes(id), id);
  assert.equal(new Set(ids).size, ids.length, 'scenario ids are unique');
  assert.deepEqual(MATRIX.filter(isPhone).map((s) => s.id), ['360x640', '390x844', '412x915', '844x390'], 'compact, and short in landscape');
  for (const view of ['onboard', 'warnings']) {
    assert.deepEqual(ids.filter((id) => id.endsWith(`/${view}`)), MATRIX.filter(isPhone).map((s) => `${s.id}/${view}`), 'folded stage chrome exists on phones only');
  }

  for (const view of ['placing', 'actions', 'pin-info', 'shield-selected']) {
    assert.deepEqual(ids.filter((id) => id.endsWith(`/${view}`)), MATRIX.filter((s) => s.touch).map((s) => `${s.id}/${view}`), 'a finger needs a touch screen (#95, #96)');
  }

  assert.deepEqual(ids.filter((id) => id.endsWith('/shield-section')), MATRIX.map((s) => `${s.id}/shield-section`), 'the section view is there at every size (#163)');

  const menuTopbar = auditIds(buildScenarioGroups({ only: 'menu|topbar' }));
  assert.ok(menuTopbar.length > 0 && menuTopbar.every((id) => /menu|topbar/.test(id)));
  assert.ok(menuTopbar.includes('844x390/menu') && menuTopbar.includes('1440x900/topbar'));
  assert.deepEqual(auditIds(buildScenarioGroups({ only: /^zzz/ })), []);
  assert.deepEqual(
    auditIds(buildScenarioGroups({ langs: ['en', 'de'], themes: ['dark', 'light'], only: /^360x640\/board/ })),
    ['360x640/board', '360x640/board.light', '360x640/board.de', '360x640/board.de.light']
  );
});

test('mobile-audit: parseAuditArgs reads every flag, keeps the defaults and rejects unknown values (#83)', () => {
  const defaults = parseAuditArgs([]);
  assert.equal(defaults.out, DEFAULT_OUT_DIR);
  assert.equal(defaults.preset, DEFAULT_PRESET);
  assert.deepEqual([defaults.langs, defaults.themes, defaults.strict, defaults.screenshots], [['en'], ['dark'], false, true]);
  const o = parseAuditArgs([
    '--strict', '--only=menu|topbar', '--lang=de,SQ,de', '--theme=light', '--preset=none', '--no-screenshots',
    '--out=tmp/audit', '--baseline=base.json', '--write-known=known.json', '--from-report=ci/report.json', '--url=http://127.0.0.1:4173/', '--chrome=/opt/chrome', '--list'
  ]);
  assert.equal(o.strict, true);
  assert.ok(o.only.test('360x640/menu') && !o.only.test('360x640/board'));
  assert.deepEqual([o.langs, o.themes, o.preset, o.screenshots, o.list], [['de', 'sq'], ['light'], null, false, true]);
  assert.deepEqual([o.out, o.baseline, o.writeKnown, o.fromReport, o.url, o.chrome], ['tmp/audit', 'base.json', 'known.json', 'ci/report.json', 'http://127.0.0.1:4173/', '/opt/chrome']);
  assert.throws(() => parseAuditArgs(['--lang=fr']), /--lang accepts en, de, sq/);
  assert.throws(() => parseAuditArgs(['--theme=']), /--theme accepts/);
  assert.throws(() => parseAuditArgs(['--bogus']), /Unknown option "--bogus"/);
});

test('mobile-audit: Chrome/Edge discovery per platform, CHROME_PATH first, explicit --chrome must exist (#83)', () => {
  const win = chromeCandidates('win32', {
    PROGRAMFILES: 'C:\\Program Files', 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local'
  });
  assert.equal(win[0], 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
  const lastChrome = win.findLastIndex((p) => p.endsWith('chrome.exe'));
  const firstEdge = win.findIndex((p) => p.endsWith('msedge.exe'));
  assert.ok(lastChrome < firstEdge && win.includes('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'), 'Chrome before Edge');
  const linux = chromeCandidates('linux', { PATH: '/opt/bin:/usr/bin' });
  assert.ok(linux.includes('/opt/bin/google-chrome') && linux.includes('/usr/bin/chromium') && linux.includes('/snap/bin/chromium'));
  assert.equal(new Set(linux).size, linux.length, 'no duplicate candidates');
  assert.equal(chromeCandidates('darwin', { CHROME_PATH: '/x/chrome' })[0], '/x/chrome');
  assert.ok(chromeCandidates('darwin', {}).includes('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'));

  assert.equal(findChrome(null, { platform: 'linux', env: { PATH: '/usr/bin' }, exists: (p) => p === '/usr/bin/chromium' }), '/usr/bin/chromium');
  assert.throws(() => findChrome(null, { platform: 'linux', env: { PATH: '' }, exists: () => false }), /No Chrome or Edge found/);
  assert.throws(() => findChrome('/nope/chrome', { exists: () => false }), /--chrome=\/nope\/chrome does not exist/);
});

/** Probe-shaped fixtures: rects are [left, top, right, bottom] in CSS px. */
const auditTarget = (sel, rect, extra = {}) => ({
  sel, label: sel, tag: 'button', rect, fraction: 1, screen: rect, clippedBy: null, scroller: null,
  covered: null, font: null, inline: false, disabled: false, anc: [], ...extra
});
const auditRaw = (targets, extra = {}) => ({
  viewport: { w: 360, h: 640 },
  media: { coarse: true, hoverNone: true },
  page: { scrollWidth: 360, scrollHeight: 640, canScrollX: false, canScrollY: false },
  extent: { left: 0, right: 360, leftSel: null, rightSel: null },
  targets, containers: [], truncated: [], clips: [], regionBoxes: [], metrics: {},
  switch: { tablist: [], button: null },
  ...extra
});
const kindsOf = (violations) => violations.map((v) => `${v.kind}:${v.sel ?? v.message ?? ''}`);

test('mobile-audit: reachability flags offscreen, clipped, covered and collapsed controls; clipped containers name what they hide (#83)', () => {
  const raw = auditRaw([
    auditTarget('#ok', [10, 10, 60, 50]),
    auditTarget('#half', [10, 60, 60, 100], { fraction: 0.5, clippedBy: 0 }),
    auditTarget('#offscreen', [10, 620, 60, 700], { fraction: 0.25, clippedBy: 'viewport' }),
    auditTarget('#plot', [10, 700, 60, 740], { fraction: 0, clippedBy: 0 }),
    auditTarget('#canvasHud', [10, 400, 60, 440], { fraction: 0, clippedBy: 1 }),
    auditTarget('#underNav', [100, 10, 160, 50], { covered: '#mobileNav' }),
    auditTarget('#squeezed', [200, 10, 200, 36])
  ], {
    containers: [
      { sel: '#workspaceStage', canvas: false, overflowX: 0, overflowY: 289, w: 360, h: 300 },
      { sel: '#canvasWrapper', canvas: true, overflowX: 0, overflowY: 40, w: 360, h: 300 }
    ]
  });
  const { violations, counts } = evaluateScenario(raw);
  const unreachable = Object.fromEntries(violations.filter((v) => v.kind === 'unreachable').map((v) => [v.sel, v.reason]));
  assert.deepEqual(unreachable, { '#offscreen': 'offscreen', '#plot': 'clipped', '#canvasHud': 'clipped', '#underNav': 'covered', '#squeezed': 'collapsed' });
  assert.equal(violations.find((v) => v.sel === '#underNav').by, '#mobileNav');
  assert.deepEqual(violations.filter((v) => v.kind === 'clipped'), [
    { kind: 'clipped', sel: '#workspaceStage', px: 289, overflowX: 0, overflowY: 289, targets: 1 }
  ], 'canvas containers clip on purpose; #half (exactly the threshold) stays reachable');
  assert.deepEqual([counts.targets, counts.reachable, counts.unreachable, counts.clippedMaxPx], [7, 2, 5, 289]);
});

test('mobile-audit: overlaps, region overflow, cut-off regions, page errors and the workspace-switch rule (#83)', () => {
  const card = auditTarget('#card', [0, 100, 200, 200]);
  const inner = auditTarget('#cardBtn', [150, 110, 190, 140], { anc: [0] });
  const raw = auditRaw([
    card, inner,
    auditTarget('#boardSelect', [46, 11, 170, 37]),
    auditTarget('#btnUndo', [144, 11, 173, 37]),
    auditTarget('#projectName', [178, 7, 340, 41], { covered: '#presetSelect' }),
    auditTarget('#presetSelect', [212, 7, 308, 41]),
    auditTarget('#sliver', [300, 300, 340, 340]),
    auditTarget('#sliverNext', [337, 300, 380, 340])
  ], {
    page: { scrollWidth: 400, scrollHeight: 640, canScrollX: true, canScrollY: false },
    extent: { left: -12, right: 641, leftSel: '#drawer', rightSel: '.shield-rail-slot' },
    regionBoxes: [{ sel: '#shortcutsPopover', rect: [0, -396, 300, 300], hidden: { top: 396, bottom: 0, left: 0, right: 0.5 } }]
  });
  const { violations } = evaluateScenario(raw, { checkSwitch: true, errors: ['TypeError: boom'] });
  assert.deepEqual(kindsOf(violations), [
    'page-error:TypeError: boom',
    'no-workspace-switch:',
    'page-overflow:',
    'overflow-x:#drawer',
    'overflow-x:.shield-rail-slot',
    'cut-off:#shortcutsPopover',
    'unreachable:#projectName',
    'overlap:#boardSelect <> #btnUndo',
    'overlap:#presetSelect <> #projectName'
  ], 'ancestor pairs never overlap, a 3 px sliver stays below overlapMinPx, a covered target still overlaps');
  assert.equal(violations.find((v) => v.kind === 'overflow-x' && v.side === 'right').px, 281);
  assert.deepEqual(violations.find((v) => v.kind === 'cut-off').sides, { top: 396 });
  assert.deepEqual(VIOLATION_KINDS.slice(0, 2), ['page-error', 'no-workspace-switch']);

  const button = auditTarget('#btnWorkspaceMenu', [74, 7, 178, 41]);
  const sw = (s) => evaluateScenario(auditRaw([], { switch: s }), { checkSwitch: true }).violations.map((v) => v.kind);
  assert.deepEqual(sw({ tablist: [], button }), []);
  assert.deepEqual(sw({ tablist: [], button: null }), ['no-workspace-switch']);
  assert.deepEqual(sw({ tablist: [], button: { ...button, covered: '#toast' } }), ['no-workspace-switch']);
  assert.deepEqual(sw({ tablist: [auditTarget('[data-ws-id="device"]', [0, 0, 80, 24])], button: null }), []);
});

test('mobile-audit: tap targets (WCAG 2.5.8 spacing exception) and input font size only count under touch (#83)', () => {
  const lone = auditTarget('#info', [100, 100, 115, 115]);
  const crowdedA = auditTarget('#chipA', [10, 300, 30, 320]);
  const crowdedB = auditTarget('#chipB', [32, 300, 52, 320]);
  const link = auditTarget('#docLink', [10, 400, 40, 414], { tag: 'a', inline: true });
  const big = auditTarget('#nav', [0, 560, 90, 640]);
  const input = auditTarget('#send', [10, 500, 200, 532], { tag: 'input', font: 13.5 });
  const okInput = auditTarget('#search', [10, 450, 200, 482], { tag: 'input', font: 16 });
  const raw = auditRaw([lone, crowdedA, crowdedB, link, big, input, okInput]);

  const touch = evaluateScenario(raw, { touch: true });
  assert.deepEqual(kindsOf(touch.violations), ['tap-target:#chipA', 'tap-target:#chipB', 'input-font:#send']);
  assert.deepEqual(touch.violations[0].size, [20, 20]);
  assert.deepEqual([touch.counts.below24, touch.counts.tapTargets, touch.counts.inputsBelow16], [4, 2, 1]);

  const mouse = evaluateScenario(raw, { touch: false });
  assert.deepEqual(mouse.violations, [], 'fine pointers: counted, not enforced');
  assert.deepEqual([mouse.counts.below24, mouse.counts.inputsBelow16], [4, 1]);

  // Two 20×20 targets: centres 24 px apart pass, 23 px apart fail (circles of undersized targets may not meet).
  const pair = (gap) => [auditTarget('#a', [0, 0, 20, 20]), auditTarget('#b', [gap, 0, gap + 20, 20])];
  assert.equal(passesSpacingException(0, pair(24)), true);
  assert.equal(passesSpacingException(0, pair(23)), false);
  assert.equal(THRESHOLDS.tapMin, 24);
  assert.equal(THRESHOLDS.inputMinFont, 16);
});

test('mobile-audit: a 24.0 px target from 0.1 px probe edges is not undersized (87.6 − 63.6 = 23.999…) (#87)', () => {
  const close = auditTarget('#btnCloseInfoModal', [309.5, 63.6, 363.5, 87.6]);
  assert.equal(isUndersized(close), false, 'exactly 24 px high passes');
  assert.equal(isUndersized(auditTarget('#thin', [309.5, 63.6, 363.5, 87.5])), true, '23.9 px stays undersized');
  assert.equal(isUndersized(auditTarget('#narrow', [0.3, 0, 24.2, 30])), true, '23.9 px wide stays undersized');

  // A crowding 20×20 chip right below: only the chip is undersized, counted and reported.
  const chip = auditTarget('#chip', [326.5, 88, 346.5, 108]);
  const { violations, counts } = evaluateScenario(auditRaw([close, chip]), { touch: true });
  assert.deepEqual(kindsOf(violations), ['tap-target:#chip']);
  assert.equal(counts.below24, 1);
});

test('mobile-audit: a control that peeks into the window by less than 2 px is not "covered", scrolling reaches it (#92)', () => {
  // 844x390/shield.de: the third part starts at 389.4 px in a 390 px high window; 1023x768/wiring on Linux showed 1 px.
  const peek = (top) => auditTarget('#part', [427, top, 818, top + 45.4], { screen: [427, top, 818, 390], covered: 'nothing' });
  assert.deepEqual(reachability(peek(389.4)), { ok: true });
  assert.deepEqual(reachability(peek(389)), { ok: true });
  assert.deepEqual(reachability(peek(388)), { ok: false, reason: 'covered', by: 'nothing' });
});

test('mobile-audit: report diff lists regressions, fixes, changed sizes and screenshots; --strict exit codes (#83)', () => {
  const v = (kind, sel) => ({ kind, sel });
  const sig = (value) => value.toString(16).padStart(2, '0').repeat(4);
  const shot = (sha, signature) => ({ file: 'screenshots/x.png', sha256: sha.repeat(64), signature });
  const scen = (id, violations, extra = {}) => ({
    id, counts: { below24: 10 }, metrics: { canvas: { w: 360, h: 302 } }, violations, screenshot: shot('a', sig(100)), ...extra
  });
  const base = {
    scenarios: [
      scen('360x640/board', [v('tap-target', '#a'), v('unreachable', '#b'), v('overlap', '#c <> #d')]),
      scen('360x640/menu', [v('unreachable', '#btnThemeToggle')]),
      scen('1440x900/hardware', [])
    ]
  };
  const cur = {
    summary: { violations: 4 },
    scenarios: [
      scen('360x640/board', [v('tap-target', '#a'), v('overlap', '#c <> #d'), v('overlap', '#c <> #d'), v('input-font', '#send')], {
        counts: { below24: 4 }, metrics: { canvas: { w: 360, h: 420 } }, screenshot: shot('b', sig(140))
      }),
      scen('1440x900/hardware', [], { screenshot: shot('c', sig(101)) }),
      scen('844x390/menu', [])
    ]
  };
  const diff = diffReports(base, cur);
  assert.deepEqual(diff.regressions.map((r) => `${r.id} ${r.kind} ${r.sel}`), [
    '360x640/board overlap #c <> #d',
    '360x640/board input-font #send'
  ], 'counted as a multiset: a second identical overlap is new');
  assert.deepEqual(diff.fixed.map((r) => `${r.id} ${r.kind} ${r.sel}`), ['360x640/board unreachable #b']);
  assert.deepEqual(diff.changed.map((c) => `${c.id} ${c.metric}:${c.delta ?? `${c.from}->${c.to}`}`), [
    '360x640/board below24:10->4', '360x640/board canvas.h:302->420', '360x640/board screenshot:40'
  ], 'a 1-level signature change (anti-aliasing) is no screenshot change, although the bytes differ');
  assert.equal(signatureDistance(sig(100), sig(101)), 1);
  assert.equal(signatureDistance(sig(100), 'ff'), null);
  const bytesOnly = diffReports({ scenarios: [scen('a', [], { screenshot: { sha256: '1' } })] }, { scenarios: [scen('a', [], { screenshot: { sha256: '2' } })] });
  assert.deepEqual(bytesOnly.changed, [], 'without signatures the (noisy) hashes are not compared');
  assert.deepEqual([diff.unmatched, diff.removed], [['844x390/menu'], ['360x640/menu']]);

  const text = formatDiff(diff);
  assert.match(text, /Regressions \(2\):/);
  assert.match(text, /Fixed \(1\):\n {2}360x640\/board {2}unreachable {2}#b/);
  assert.match(text, /Changed screenshots \(1\): 360x640\/board/);
  assert.match(text, /Not in baseline \(no known violations\): 844x390\/menu/);

  assert.equal(auditExitCode(cur, { strict: false }), 0);
  assert.equal(auditExitCode(cur, { strict: true }), 1);
  assert.equal(auditExitCode({ summary: { violations: 0 } }, { strict: true }), 0);
  assert.equal(auditExitCode(cur, { strict: true, diff }), 1);
  assert.equal(auditExitCode(cur, { strict: true, diff: { ...diff, regressions: [] } }), 0, 'with a baseline only regressions fail');
});

/** Report of one run as the known-violations tests need it: `{ '<scenario id>': [violations] | '<skip message>' }`. */
const auditReport = (byId) => {
  const scenarios = Object.entries(byId).map(([id, v]) => (typeof v === 'string'
    ? { id, skipped: v, counts: {}, violations: [{ kind: 'page-error', sel: null, message: v }], screenshot: null }
    : { id, counts: { below24: 3 }, metrics: {}, violations: v, screenshot: { file: 'x.png', signature: '00' } }));
  return { platform: 'linux', browser: 'Chrome/159', summary: summarize(scenarios), scenarios };
};
const knownList = (...violations) => ({ schema: KNOWN_SCHEMA, platform: 'linux', browser: 'Chrome/159', violations });
/** Compares a run with a list the way `--strict --baseline=<list>` does. */
const checkKnown = (list, report) => {
  const diff = diffReports(knownAsBaseline(list, report), report);
  const names = (items) => items.map((v) => `${v.id} ${v.kind} ${v.sel ?? v.message}`);
  return { diff, isNew: names(diff.regressions), fixed: names(diff.fixed), exit: auditExitCode(report, { strict: true, diff, known: true }) };
};

test('mobile-audit: known-violations list passes known violations and fails on new and on fixed ones (#122)', () => {
  const clipped = { kind: 'clipped', sel: '#panel', px: 6, targets: 1 };
  const overlap = { kind: 'overlap', sel: '#a <> #b', px: [5, 20] };
  const list = knownList(
    { kind: 'clipped', sel: '#panel', scenarios: ['360x640/info', '360x640/info.light', '390x844/info'] },
    { kind: 'overlap', sel: '#a <> #b', scenarios: ['360x640/board', '360x640/board'] }
  );
  const run = { '360x640/info': [clipped], '390x844/info': [{ ...clipped, px: 99 }], '360x640/board': [overlap, overlap], '360x640/menu': [] };

  const same = checkKnown(list, auditReport(run));
  assert.deepEqual([same.isNew, same.fixed, same.exit], [[], [], 0], 'other sizes are no change, scenarios outside the run (.light) are not "fixed"');
  assert.deepEqual([same.diff.changed, same.diff.unmatched], [[], []], 'the list has no metrics or screenshots to compare');

  const added = checkKnown(list, auditReport({ ...run, '360x640/board': [overlap, overlap, overlap], '360x640/menu': [clipped] }));
  assert.deepEqual(added.isNew, ['360x640/board overlap #a <> #b', '360x640/menu clipped #panel'],
    'a scenario missing from the list has no known violations, and a further identical overlap is new');
  assert.deepEqual([added.fixed, added.exit], [[], 1]);

  const fixed = checkKnown(list, auditReport({ ...run, '390x844/info': [], '360x640/board': [overlap] }));
  assert.deepEqual(fixed.fixed, ['390x844/info clipped #panel', '360x640/board overlap #a <> #b']);
  assert.deepEqual([fixed.isNew, fixed.exit], [[], 1], 'a fixed violation has to leave the list');
  assert.match(formatDiff(fixed.diff, { knownFile: KNOWN_FILE }), /Fixed, remove from scripts\/mobile-audit\/known-violations\.json \(2\):\n {2}390x844\/info/);
  assert.equal(auditExitCode(auditReport(run), { strict: true, diff: fixed.diff }), 0, 'against a full report a fix still passes');
});

test('mobile-audit: skipped scenarios and page errors always fail --strict, whatever the baseline says (#122)', () => {
  const list = knownList({ kind: 'clipped', sel: '#panel', scenarios: ['360x640/info'] });
  const skipped = auditReport({ '360x640/info': 'scenario setup failed: timed out' });
  const r = checkKnown(list, skipped);
  assert.deepEqual([r.fixed, r.exit], [[], 1], 'nothing was measured, so nothing is fixed');
  const diff = diffReports(skipped, skipped);
  assert.deepEqual(diff.regressions, []);
  assert.equal(auditExitCode(skipped, { strict: true, diff }), 1, 'skipped in the baseline report as well');
  assert.equal(auditExitCode(skipped, { strict: false, diff }), 0);
  assert.match(formatSummary(skipped.summary), /^1 scenario\(s\), 1 skipped, 1 with violations/);

  const crash = auditReport({ '360x640/board': [{ kind: 'page-error', sel: null, message: 'boom' }] });
  assert.deepEqual([checkKnown(knownList(), crash).isNew, checkKnown(knownList(), crash).exit], [['360x640/board page-error boom'], 1]);
  assert.throws(() => knownFromReport(skipped), /cannot be listed: 360x640\/info/);
  assert.throws(() => knownFromReport(crash), /cannot be listed: 360x640\/board/);

  const base = { scenarios: [] };
  const fresh = auditReport({ '360x640/new': [{ kind: 'clipped', sel: '#panel' }] });
  const freshDiff = diffReports(base, fresh);
  assert.deepEqual([freshDiff.unmatched, freshDiff.regressions.length], [['360x640/new'], 1], 'a full report without the scenario fails as well');
});

test('mobile-audit: --write-known list holds selectors only, is stable and keeps scenarios outside the run (#122)', () => {
  const report = auditReport({
    '390x844/info': [{ kind: 'unreachable', sel: '#b', label: 'B', reason: 'clipped' }, { kind: 'clipped', sel: '#panel', px: 6 }],
    '360x640/info': [{ kind: 'clipped', sel: '#panel', px: 7 }, { kind: 'page-overflow', sel: null, px: 12 }]
  });
  const list = knownFromReport(report, knownList(
    { kind: 'clipped', sel: '#panel', scenarios: ['360x640/info.light', '390x844/info'] },
    { kind: 'cut-off', sel: '#gone', scenarios: ['360x640/info'] }
  ));
  assert.deepEqual(list, knownList(
    { kind: 'page-overflow', sel: null, scenarios: ['360x640/info'] },
    { kind: 'clipped', sel: '#panel', scenarios: ['360x640/info', '360x640/info.light', '390x844/info'] },
    { kind: 'unreachable', sel: '#b', scenarios: ['390x844/info'] }
  ));
  assert.deepEqual(knownFromReport(report, list), list, 'writing twice changes nothing');
  assert.equal(checkKnown(list, report).exit, 0, 'the run a list was written from passes against it');

  const ids = ['360x640/info', '360x640/info.light', '390x844/info'];
  assert.deepEqual(validateKnownList(list, ids), []);
  assert.equal(validateKnownList({ schema: 'kcomp-mobile-audit/1' }, ids).length, 1);
  const broken = knownList(
    { kind: 'clipped', sel: '#panel', scenarios: ['360x640/renamed'] },
    { kind: 'clipped', sel: '#panel', scenarios: ['360x640/info'] },
    { kind: 'page-error', sel: null, scenarios: ['360x640/info'] },
    { kind: 'overlap', sel: '#a <> #b', scenarios: [] }
  );
  assert.deepEqual(validateKnownList(broken, ids).map((p) => p.replace(/^.*?: /, '')), [
    'unknown scenario 360x640/renamed', 'listed twice, merge the scenarios', 'this kind cannot be listed', 'no scenarios, remove the entry'
  ]);
});

test('mobile-audit: CLI exit codes for the list (new, known, fixed), a broken list and a missing browser (#122)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kcomp-audit-known-'));
  try {
    const cli = (...args) => {
      const r = spawnSync(process.execPath, ['scripts/mobile-audit.mjs', `--out=${dir}/out`, ...args], { encoding: 'utf-8' });
      return { code: r.status, text: r.stdout + r.stderr };
    };
    const save = (name, data) => { writeFileSync(join(dir, name), JSON.stringify(data)); return join(dir, name); };
    const report = (name, byId) => save(name, { schema: REPORT_SCHEMA, ...auditReport(byId) });
    const clipped = { kind: 'clipped', sel: '#panel', px: 6 };
    const first = report('dark.json', { '360x640/info': [clipped], '360x640/menu': [] });
    const second = report('light.json', { '360x640/info.light': [clipped] });
    const list = join(dir, 'known.json');
    assert.equal(cli(`--from-report=${first}`, `--write-known=${list}`).code, 0);
    assert.equal(cli(`--from-report=${second}`, `--write-known=${list}`).code, 0);
    assert.deepEqual(readKnownList(list).violations, [{ kind: 'clipped', sel: '#panel', scenarios: ['360x640/info', '360x640/info.light'] }],
      'the reports of both theme jobs end up in one list');

    const check = (file) => cli(`--from-report=${file}`, '--strict', `--baseline=${list}`);
    assert.equal(check(first).code, 0, 'known');
    const added = check(report('new.json', { '360x640/info': [clipped], '360x640/menu': [clipped] }));
    assert.equal(added.code, 1, 'new');
    assert.match(added.text, /Regressions \(1\):\n {2}360x640\/menu {2}clipped {2}#panel/);
    const fixed = check(report('fixed.json', { '360x640/info': [], '360x640/menu': [] }));
    assert.equal(fixed.code, 1, 'fixed');
    assert.match(fixed.text, /Fixed, remove from .*known\.json \(1\):\n {2}360x640\/info {2}clipped {2}#panel/);

    const broken = save('broken.json', knownList({ kind: 'clipped', sel: '#panel', scenarios: ['360x640/renamed'] }));
    const bad = cli(`--from-report=${first}`, `--baseline=${broken}`);
    assert.equal(bad.code, 2);
    assert.match(bad.text, /unknown scenario 360x640\/renamed/);
    const noBrowser = cli('--strict', `--baseline=${list}`, `--chrome=${dir}/no-chrome`);
    assert.equal(noBrowser.code, 2, 'a missing browser never passes');
    assert.match(noBrowser.text, /no-chrome does not exist/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('mobile-audit: the checked-in list is valid, recorded on Linux, and CI runs the audit against it (#122)', () => {
  const list = readKnownList(join(process.cwd(), KNOWN_FILE));
  assert.equal(list.platform, 'linux', 'fonts move single violations: record the list on Linux like the CI job');
  const ci = readFileSync(join(process.cwd(), '.github/workflows/ci.yml'), 'utf-8');
  const themes = /theme: \[(.*)\]/.exec(ci)?.[1].replaceAll(' ', '') ?? '';
  const command = /run: npm run audit:mobile -- (.*)/.exec(ci)?.[1] ?? '';
  const opts = parseAuditArgs(command.replace('${{ matrix.theme }}', themes).split(' '));
  assert.deepEqual([opts.strict, opts.baseline, opts.only, opts.preset], [true, KNOWN_FILE, null, DEFAULT_PRESET]);
  const checked = new Set(auditIds(buildScenarioGroups({ langs: opts.langs, themes: opts.themes })));
  for (const v of list.violations) for (const id of v.scenarios) assert.ok(checked.has(id), `CI never checks ${id}, so its entry would never be removed`);
});

test('mobile-audit: a browser crash rejects open and later DevTools calls instead of hanging the run (#122)', async () => {
  const ws = { send() {}, close() {} };
  const page = new CdpPage(ws);
  const open = page.send('Runtime.evaluate');
  ws.onclose();
  await assert.rejects(open, /Runtime\.evaluate: browser connection closed/);
  await assert.rejects(page.send('Page.enable'), /Page\.enable: browser connection closed/);
});

test('mobile-audit: seeded storage keys and view selectors still exist in the app (drift guard, #83)', () => {
  const read = (rel) => readFileSync(join(process.cwd(), rel), 'utf-8');
  const seed = seedScript({ lang: 'de', theme: 'light' });
  assert.match(seed, /localStorage\.clear\(\)/);
  const keys = [...seed.matchAll(/setItem\('([a-z0-9_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(keys, ['kcomp_settings_v1', 'kcomp_lang', 'kcomp_theme']);
  assert.match(read('src/store/settings-types.ts'), /SETTINGS_STORAGE_KEY = 'kcomp_settings_v1'/);
  assert.match(read('src/i18n/index.ts'), /STORAGE_KEY = 'kcomp_lang'/);
  assert.match(read('src/ui/chrome-prefs.ts'), /THEME_STORAGE_KEY = 'kcomp_theme'/);
  assert.match(seed, /"de"/);
  assert.match(seed, /basePreset/);

  const html = read('index.html');
  const idsIn = (text) => [...new Set([...text.matchAll(/#([A-Za-z][\w-]*)/g)].map((m) => m[1]))];
  const shellViews = VIEWS.filter((v) => !v.workspace);
  const shellIds = idsIn([JSON.stringify(shellViews), read('scripts/mobile-audit/driver.mjs'), read('scripts/mobile-audit/probe.mjs')].join('\n'));
  assert.ok(shellIds.length >= 15, 'expected the shell ids used by the views and the driver');
  for (const id of shellIds) assert.ok(html.includes(`id="${id}"`), `index.html lacks #${id}`);

  const srcFiles = readdirSync(join(process.cwd(), 'src'), { recursive: true })
    .map(String)
    .filter((f) => /\.(ts|html)$/.test(f) && !f.includes('__tests__') && !f.replaceAll('\\', '/').includes('catalog/packs'));
  const appText = html + srcFiles.map((f) => read(join('src', f))).join('\n');
  // A workspace view renders its own controls (#94)
  for (const id of idsIn(JSON.stringify(VIEWS))) assert.ok(appText.includes(`id="${id}"`), `no source renders #${id}`);
  const classes = [...new Set([...JSON.stringify(VIEWS).matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]))];
  for (const cls of classes) assert.ok(new RegExp(`[\\s"'\`.]${cls}[\\s"'\`]`).test(appText), `no source renders .${cls}`);
  assert.match(html, /<option[^>]*>|id="presetSelect"/);
  assert.match(read('src/boards/kcomp-v2/presets.json'), new RegExp(`"id": "${DEFAULT_PRESET}"`), 'default lab preset exists on the default board');
});

test('mobile-audit: PNG decoder undoes all five row filters; the luminance signature is coarse and stable (#83)', () => {
  const crc = (buf) => {
    let c = ~0;
    for (const byte of buf) { c ^= byte; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
    return ~c >>> 0;
  };
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'ascii');
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, sum]);
  };
  // 4×5 RGB image; row y uses filter y (0 None, 1 Sub, 2 Up, 3 Average, 4 Paeth), encoded here from known pixels.
  const w = 4;
  const h = 5;
  const px = Buffer.from(Array.from({ length: w * h * 3 }, (_, i) => (i * 37 + 11) % 256));
  const stride = w * 3;
  const rows = [];
  for (let y = 0; y < h; y++) {
    const out = Buffer.alloc(stride + 1);
    out[0] = y;
    for (let x = 0; x < stride; x++) {
      const v = px[y * stride + x];
      const a = x >= 3 ? px[y * stride + x - 3] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= 3 && y > 0 ? px[(y - 1) * stride + x - 3] : 0;
      const pa = Math.abs(b - c);
      const pb = Math.abs(a - c);
      const pc = Math.abs(a + b - 2 * c);
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      out[x + 1] = (v - [0, a, b, (a + b) >> 1, paeth][y] + 256) & 255;
    }
    rows.push(out);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))
  ]);
  const img = decodePng(png);
  assert.deepEqual([img.width, img.height, img.channels], [4, 5, 3]);
  assert.ok(img.pixels.equals(px), 'every filter type round-trips');
  assert.equal(pngSignature(png, 2).length, 8);
  assert.throws(() => decodePng(Buffer.from('nope')), /not a PNG/);

  // Left half black, right half white → 2×2 grid "00ff00ff"; one flipped pixel in a 50×25 cell is below one level.
  const half = { width: 100, height: 50, channels: 4, pixels: Buffer.alloc(100 * 50 * 4) };
  for (let y = 0; y < 50; y++) for (let x = 50; x < 100; x++) half.pixels.fill(255, (y * 100 + x) * 4, (y * 100 + x) * 4 + 3);
  assert.equal(imageSignature(half, 1).length, 2);
  const before = imageSignature(half, 2);
  assert.equal(before.slice(0, 2) + before.slice(2, 4), '00ff');
  half.pixels.fill(255, 0, 3);
  assert.equal(signatureDistance(before, imageSignature(half, 2)), 0, 'a single pixel stays below one level per cell');
});
