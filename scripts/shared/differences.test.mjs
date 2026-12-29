// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { differences, formatDifference } from './differences.mjs';

const lines = (before, after) => differences(before, after).map((d) => formatDifference(d, 20));

test('differences: names every place that differs, down to the value', () => {
  assert.deepEqual(lines({ a: { b: [1, { c: 2 }] }, d: 'x' }, { d: 'y', a: { b: [1, { c: 3 }] } }), ['a.b.1.c: 2 → 3', 'd: "x" → "y"']);
  assert.deepEqual(lines(1, '1'), ['(all): 1 → "1"']);
});

test('differences: the order of keys is none, the order of a list and a missing key are', () => {
  assert.deepEqual(lines({ a: 1, b: 2 }, { b: 2, a: 1 }), []);
  assert.deepEqual(lines([1, 2], [2, 1]), ['0: 1 → 2', '1: 2 → 1']);
  assert.deepEqual(lines({ a: null }, {}), ['a: null → nothing']);
});

test('differences: a list of another length says what is gone and what is new', () => {
  assert.deepEqual(lines({ l: [1, 2] }, { l: [1] }), ['l: gone [2]']);
  assert.deepEqual(lines({ l: [{ a: 1 }, 2] }, { l: [2, 3, 4] }), ['l: gone [{"a":1}], new [3,4]']);
  assert.deepEqual(lines({ l: [1] }, { l: [1, 1] }), ['l: [1] → [1,1]'], 'the same entry once more');
});

test('differences: another kind or a long text is one short line', () => {
  assert.deepEqual(lines({ l: [] }, { l: {} }), ['l: [] → {}']);
  assert.deepEqual(lines('', 'abcdefghijklmnopqrstuvwxyz'), ['(all): "" → "abcdefghijklmnopqrs… (28 characters)']);
});
