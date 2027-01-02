// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Tests of the [ANY] rule (#214): what counts as switching the type check off, and what does not
import assert from 'node:assert/strict';
import test from 'node:test';
import { judgeAny } from './any-rules.mjs';

const linesOf = (code, rel = 'src/a.ts') => judgeAny(rel, code).map((error) => Number(/^\[ANY\] src\/[\w/.]+:(\d+) /.exec(error)[1]));

test('any-rules: every way to write `any` is reported with its line, in tests, too', () => {
  for (const code of [
    'let a: any;',
    'const a = b as any;',
    'const list: any[] = [];',
    'const byId = new Map<string, any>();',
    'function f(a: string, ...rest: any[]): void {}',
    'interface A { [key: string]: any }',
    'type A<T = any> = T;',
    'const a = <T extends Record<string, any>>(value: T): T => value;'
  ]) {
    assert.deepEqual(linesOf(code), [1], code);
    assert.deepEqual(linesOf(code, 'src/__tests__/a.test.ts'), [1], code);
  }
  assert.deepEqual(linesOf('const a = 1;\n\nexport function f(\n  b: any\n): any {\n  return b;\n}'), [4, 5]);
});

test('any-rules: the word in a name, a text or a comment is fine, and so is `unknown`', () => {
  for (const code of ["const any = 'any'; // any: of them", 'const a: unknown = JSON.parse(text);', '/** Takes any part */\nconst anyPart = parts.find(isAny);', 'type A = { any: string };']) {
    assert.deepEqual(linesOf(code), [], code);
  }
});

test('any-rules: a comment that switches the check off is reported; only a test may expect an error', () => {
  for (const comment of ['// @ts-ignore', '//@ts-nocheck', '/* @ts-ignore */', '// @ts-ignore: wrong types', ' * @ts-nocheck']) {
    const code = comment.startsWith(' *') ? `/*\n${comment}\n */` : `\n${comment}`;
    for (const rel of ['src/a.ts', 'src/__tests__/a.test.ts']) assert.deepEqual(linesOf(code, rel), [2], comment);
  }
  const expected = '// @ts-expect-error a text is no number\nconst a: number = text;';
  assert.deepEqual(linesOf(expected), [1]);
  assert.deepEqual(linesOf(expected, 'src/__tests__/a.test.ts'), []);
});
