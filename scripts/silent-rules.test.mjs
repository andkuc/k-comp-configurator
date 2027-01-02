// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Tests of the [SILENT] rule (#213): which swallowed errors are reported, and which are not
import assert from 'node:assert/strict';
import test from 'node:test';
import { judgeSilence } from './silent-rules.mjs';

const linesOf = (code) => judgeSilence('src/a.ts', code).map((error) => Number(/^\[SILENT\] src\/a\.ts:(\d+) swallows an error/.exec(error)[1]));

test('silent-rules: an error that is swallowed without a reason is reported with its line', () => {
  for (const code of [
    'try { a(); } catch {}',
    'try { a(); } catch (_) { }',
    'try { a(); } catch (err) { /* */ }',
    'try { a(); } catch { // ...\n}',
    'void a().catch(() => {});',
    'void a().catch(function () {});',
    'void a().catch(() => undefined);',
    'void a().then((x) => x, () => {});'
  ]) assert.deepEqual(linesOf(code), [1], code);
  assert.deepEqual(linesOf('a();\n\ntry {\n  a();\n} catch {}\nfunction b() {\n  void a().catch(() => {});\n}'), [5, 7]);
});

test('silent-rules: only one file uses the clipboard', () => {
  const copy = 'void navigator.clipboard?.writeText(text);';
  for (const code of [copy, `window.${copy.slice(5)}`]) assert.match(judgeSilence('src/a.ts', code).join(), /^\[SILENT\] src\/a\.ts:1 uses the clipboard itself; copyOrSay\(\)/);
  assert.deepEqual(judgeSilence('src/ui/clipboard.ts', copy), []);
  assert.deepEqual(judgeSilence('src/a.ts', "await copyOrSay(text); // navigator.clipboard\nconst kind = design.clipboard;"), []);
});

test('silent-rules: a reason, a result or a message is fine', () => {
  for (const code of [
    'try { a(); } catch {\n  // The port is closed already\n}',
    'try { a(); } catch { /* See above */ }',
    'try { a(); } catch { return null; }',
    'try { a(); } catch (err) { showToast(String(err)); }',
    'try { a(); } finally { b(); }',
    'void a().catch(() => { /* The next try says more */ });',
    'void a().catch(report);',
    'void a().catch(() => null);',
    'void a().then(() => {});',
    "const page = 'try { a(); } catch (e) {}';"
  ]) assert.deepEqual(linesOf(code), [], code);
});
