// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Node 22 Regression Tests for CLI Maintainability Tools (inspect-pack.mjs & i18n-tool.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
  assert.doesNotMatch(compact, /CodeTemplates:/);

  const full = formatDriverDetail(core, byId, l10nDe, { full: true });
  assert.match(full, /CodeTemplates:/);
  assert.match(full, /Pitfall Details:/);

  const loopList = formatDriverList(core, { loopRequired: true });
  assert.match(loopList, /Total: \d+ driver\(s\)/);
});

test('inspect-pack: diffPackWithCatalog passes with 0 SRAM/header mismatches', () => {
  const { core } = loadPack('kcomp-avr-v2');
  const diff = diffPackWithCatalog(core);
  assert.equal(diff.ok, true, diff.text);
  assert.match(diff.text, /SRAM mismatches: 0/);
  assert.match(diff.text, /Header mismatches: 0/);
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
