// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The limits of check:arch and the list of what was above them before (#216)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BASELINES_FILE, RULES, entriesOf, formatList, judgeNumbers, lowered, parseList } from './baselines.mjs';

const { limit } = RULES.complexity;
const [OLD, NEW] = ['src/a.ts#old', 'src/a.ts#new'];
const branches = (numbers) => ({ complexity: Object.fromEntries(Object.entries(numbers).map(([key, value]) => [key, { value, at: 'line 7' }])) });
const list = { complexity: { [OLD]: limit + 20 } };

test('baselines: new code keeps the limit, a listed number does not grow', () => {
  assert.deepEqual(judgeNumbers(branches({ [OLD]: limit + 20, [NEW]: limit }), list), []);

  const [tooMuch, ...rest] = judgeNumbers(branches({ [OLD]: limit + 20, [NEW]: limit + 1 }), list);
  assert.equal(rest.length, 0);
  assert.equal(tooMuch, `[COMPLEXITY] ${NEW} (line 7) has ${limit + 1} branches (limit: ${limit}); move a part of it into a function of its own. Only renamed or moved? Then rename its entry in ${BASELINES_FILE}`);
  assert.match(judgeNumbers(branches({ [OLD]: limit + 21 }), list).join(), new RegExp(`^\\[COMPLEXITY\\] ${OLD} \\(line 7\\) grew from ${limit + 20} to ${limit + 21} branches; move [^,]*$`));

  // The same for a rule that allows none at all
  const markup = { 'markup.values': { 'src/ui/a.ts': { value: 1, at: 'lines 5' } } };
  assert.match(judgeNumbers(markup, {}).join(), /^\[MARKUP\] src\/ui\/a\.ts \(lines 5\) has 1 values in markup of ordinary strings \(limit: 0\); use html/);
});

test('baselines: the list says exactly what is there, so nothing grows back up to an old number', () => {
  assert.match(judgeNumbers(branches({ [OLD]: limit + 3 }), list).join(), new RegExp(`^\\[BASELINES\\] ${OLD} is down to ${limit + 3} branches, but .* says ${limit + 20}; "npm run check:arch -- --lower"`));
  for (const now of [{ [OLD]: limit }, {}]) assert.match(judgeNumbers(branches(now), list).join(), /^\[BASELINES\] .* is within the limit of \d+ branches, or gone/);
});

test('baselines: --lower corrects numbers that are too high and does nothing else', () => {
  assert.deepEqual(lowered(branches({ [OLD]: limit + 3, [NEW]: 99 }), list), { complexity: { [OLD]: limit + 3 } });
  assert.deepEqual(lowered(branches({ [OLD]: limit + 21 }), list), list, 'never raised');
  assert.deepEqual(lowered(branches({ [OLD]: limit }), list), {}, 'a rule without entries goes, too');
});

test('baselines.json: every number is above the limit of its rule, and the file looks as --lower writes it', () => {
  const text = readFileSync(BASELINES_FILE, 'utf-8').replaceAll('\r\n', '\n');
  const real = parseList(text);
  assert.equal(formatList(real), text);
  for (const { rule, key, value } of entriesOf(real)) assert.ok(value > RULES[rule].limit, key);
});

test('baselines: a commit without a list, or with one of another shape, has none to compare with', () => {
  assert.equal(parseList(null), null);
  assert.equal(parseList('{ "lines": {}, "markup": { "src/a.ts": { "values": 3 } } }'), null);
  assert.deepEqual(parseList('{ "lines": {} }'), { lines: {} });
});
