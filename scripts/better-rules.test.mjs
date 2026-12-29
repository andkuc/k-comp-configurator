// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// [BETTER] of check:arch (#216): old debt that is changed gets smaller. The last tests have a repo of their own.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkBetter, checkExceptions, findNotBetter, judgeNotBetter, shapesOf } from './better-rules.mjs';
import { withThrowawayRepo } from './shared/throwaway-repo.mjs';

const FILE = 'src/a.ts';
const CODE = `import { b } from './b';
/** Says what f does */
export function f(n: number) { return n > 1 ? b(n) : [1].map((y) => y + n); }
export const g = () => 1;
`;

test('better-rules: names, imports, exports and comments do not change what code does, everything else does', () => {
  const shape = (code, key = `${FILE}#f`) => shapesOf(FILE, code).get(key);
  const same = {
    'a name': CODE.replaceAll(/\bn\b/g, 'width').replaceAll('b(', 'other('),
    'an import': `import type { T } from './t';\nexport * from './u';\n${CODE.replace("'./b'", "'../lib/b'")}`,
    'an export': `${CODE.replace('export function', 'function')}export { f };\n`,
    'a comment': CODE.replace('Says what f does', 'Says more').replace('return', '// Why\n  return /* so */'),
    'line ends and indents': CODE.replaceAll('\n', '\r\n').replace('{ return', '{\r\n\r\n    return')
  };
  for (const [what, code] of Object.entries(same)) {
    assert.notEqual(code, CODE);
    assert.equal(shape(code), shape(CODE), what);
    assert.equal(shape(code, FILE), shape(CODE, FILE), `${what}, for the file`);
  }
  assert.equal(shape("export function f() { return import('./a'); }"), shape("export function f() { return import('../b'); }"));
  assert.equal(shape("export function f(a: import('./a').A) {}"), shape("export function f(a: import('../b').A) {}"));

  for (const [from, to] of [['n > 1', 'n > 2'], ['n > 1', 'n < 1'], ['b(n)', 'b(n, n)'], ['return n', 'n++; return n']]) {
    assert.notEqual(shape(CODE.replace(from, to)), shape(CODE), to);
  }
  // What stands in a function of its own counts there
  const inner = CODE.replace('y + n', 'y - n');
  assert.equal(shape(inner), shape(CODE));
  assert.notEqual(shape(inner, `${FILE}#f.*`), shape(CODE, `${FILE}#f.*`));
  assert.notEqual(shape(inner, FILE), shape(CODE, FILE));
});

/** What is found between two versions, each `{ list, files }`, as `what: why`. */
const find = (before, now) => {
  const all = new Set([...Object.keys(before.files), ...Object.keys(now.files)]);
  const side = ({ list, files }) => ({ list, read: (file) => files[file] ?? null });
  return findNotBetter({ before: side(before), now: side(now), changed: new Set([...all].filter((file) => before.files[file] !== now.files[file])) })
    .map(({ what, why }) => `${what}: ${why}`);
};
const CHANGED = CODE.replace('n > 1', 'n > 2');
const RENAMED = CODE.replace('function f', 'function h');

test('better-rules: a listed function that changes gets fewer branches', () => {
  const list = (branches, key = `${FILE}#f`) => ({ complexity: { [key]: branches } });
  const old = { list: list(90), files: { [FILE]: CODE } };
  assert.deepEqual(find(old, { list: list(90), files: { [FILE]: CHANGED } }), [`${FILE}#f: has changed and still has 90 branches`]);
  assert.deepEqual(find(old, { list: list(91), files: { [FILE]: CHANGED } }), [`${FILE}#f: went from 90 to 91 branches`]);
  assert.deepEqual(find(old, { list: list(89), files: { [FILE]: CHANGED } }), []);
  assert.deepEqual(find(old, { list: {}, files: { [FILE]: CHANGED } }), []);
  // Another function of the file, or only names
  assert.deepEqual(find(old, { list: list(90), files: { [FILE]: CODE.replace('=> 1', '=> 2') } }), []);
  assert.deepEqual(find(old, { list: list(90), files: { [FILE]: CODE.replaceAll(/\bn\b/g, 'width') } }), []);
});

test('better-rules: a function that gets another name or file is still the same one', () => {
  const old = { list: { complexity: { [`${FILE}#f`]: 90 } }, files: { [FILE]: CODE } };
  const move = (key, files, branches = 90) => find(old, { list: { complexity: { [key]: branches } }, files });
  assert.deepEqual(move(`${FILE}#h`, { [FILE]: RENAMED }), []);
  assert.deepEqual(move('src/c.ts#f', { 'src/c.ts': CODE }), []);
  assert.deepEqual(move('src/c.ts#f', { 'src/c.ts': CHANGED }), ['src/c.ts#f: has changed and still has 90 branches']);
  assert.deepEqual(move('src/c.ts#f', { 'src/c.ts': CHANGED }, 80), []);
  // With a new name and a new body nobody can tell
  assert.deepEqual(move(`${FILE}#h`, { [FILE]: RENAMED.replace('n > 1', 'n > 2') }, 80), [`${FILE}#h: is new in the list with 80 branches`]);
});

test('better-rules: a lower limit brings functions into the list, which is no fault of those that did not change', () => {
  const old = { list: {}, files: { [FILE]: CODE } };
  const list = { complexity: { [`${FILE}#f`]: 30 } };
  assert.deepEqual(find(old, { list, files: { [FILE]: CODE } }), []);
  assert.deepEqual(find(old, { list, files: { [FILE]: CHANGED } }), [`${FILE}#f: is new in the list with 30 branches`]);
});

test('better-rules: for a file that changes any of its numbers will do', () => {
  const list = (lines, values, branches) => ({ lines: { [FILE]: lines }, 'markup.values': { [FILE]: values }, ...(branches && { complexity: { [`${FILE}#g`]: branches } }) });
  const old = { list: list(600, 5, 50), files: { [FILE]: CODE } };
  const to = (next, code = CHANGED) => find(old, { list: next, files: { [FILE]: code } });
  assert.deepEqual(to(list(600, 5, 50)), [`${FILE}: has changed and none of its numbers is lower (lines 600, markup.values 5, complexity 50)`]);
  for (const better of [list(599, 5, 50), list(600, 4, 50), list(600, 5, 49), list(600, 5), { lines: { [FILE]: 600 } }]) assert.deepEqual(to(better), []);
  assert.deepEqual(to(list(601, 4, 50)), [`${FILE}: went from 600 to 601 lines`]);
  assert.deepEqual(to(list(600, 5, 50), `${CODE}// A comment\n`), []);
  // Moved, with and without a change
  const moved = { lines: { 'src/b/a.ts': 600 }, 'markup.values': { 'src/b/a.ts': 5 } };
  assert.deepEqual(find({ ...old, list: list(600, 5) }, { list: moved, files: { 'src/b/a.ts': CODE } }), []);
  assert.equal(find({ ...old, list: list(600, 5) }, { list: moved, files: { 'src/b/a.ts': CHANGED } }).length, 1);
});

test('better-rules: an exception says for how many it is, and ends with the commit it is in', () => {
  const notBetter = ['src/ui/a.ts#f', 'src/ui/b.ts', 'src/core/c.ts#g'].map((what) => ({ what, why: 'has changed' }));
  const exception = (what, count) => ({ ticket: '#1', what, count, reason: 'The same change everywhere' });
  const judge = (exceptions, exceptionsBefore = []) => judgeNotBetter(notBetter, { exceptions, exceptionsBefore, commit: 'abc1234' });

  assert.deepEqual(judge([]).errors.length, 3);
  assert.match(judge([]).errors[0], /^\[BETTER\] src\/ui\/a\.ts#f has changed since abc1234; make it a bit simpler than it was, or give the reason in scripts\/baseline-exceptions\.json$/);
  assert.deepEqual(judge([exception('src/ui/', 2), exception('src/core/c.ts#g', 1)]), { errors: [], hints: [] });
  assert.deepEqual(judge([exception('src/', 2), exception('src/ui/b.ts', 1)]).errors, [], 'the closest one counts');

  const tooMany = judge([exception('src/', 2)]).errors;
  assert.equal(tooMany.length, 1);
  assert.match(tooMany[0], /the exception of #1 for src\/ is for 2, but there are 3: src\/ui\/a\.ts#f, /);
  assert.match(judge([exception('src/', 3), exception('src/x/', 1)]).errors.join(), /for src\/x\/ is for 1, but there are 0; correct it/);

  const done = judge([exception('src/', 3)], [exception('src/', 3)]);
  assert.equal(done.errors.length, 3);
  assert.match(done.hints[0], /^\[BETTER\] the exception of #1 for src\/ is in abc1234 already — remove it/);
});

test('better-rules: an exception without a ticket, a reason or a number is refused', () => {
  const good = { ticket: '#216', what: 'src/ui/', count: 2, reason: 'Because' };
  assert.deepEqual(checkExceptions([good]), [good]);
  for (const bad of [{ ticket: '216' }, { what: 'scripts/' }, { count: '2' }, { reason: ' ' }, { more: 1 }, { reason: undefined }]) {
    assert.throws(() => checkExceptions([{ ...good, ...bad }]), /an entry needs ticket/, JSON.stringify(bad));
  }
  checkExceptions(JSON.parse(readFileSync('scripts/baseline-exceptions.json', 'utf-8')));
});

test('better-rules: the CI compares a pull request with its target, and main with what is online', () => {
  const ci = readFileSync('.github/workflows/ci.yml', 'utf-8');
  const job = ci.slice(ci.indexOf('\n  check:'), ci.indexOf('\n  mobile-audit:'));
  assert.match(job, /npm run check:arch -- --base=\$\{\{ github\.event_name == 'pull_request' && 'HEAD\^1' \|\| 'published' \}\}/);
  assert.match(job, /permissions:\n {6}contents: read\n {6}actions: read/);
  assert.match(job, /fetch-depth: 2/);
  assert.match(job, /GITHUB_TOKEN: \$\{\{ github\.token \}\}/);
});

// ---- With a repo of its own, where src/a.ts#f has 50 branches

const complex = (branches, name = 'f') => `export function ${name}(a: number): number {\n${'  if (a) a++;\n'.repeat(branches - 1)}  return a;\n}\n`;
const [LISTED, EXCEPTIONS] = ['scripts/baselines.json', 'scripts/baseline-exceptions.json'];
const LIST = { complexity: { [`${FILE}#f`]: 50 } };
/** The commit before the list, and the one all changes start from. */
const commitStart = (commit) => ({
  beforeList: commit({ [FILE]: complex(50), [EXCEPTIONS]: '[]' }),
  start: commit({ [LISTED]: JSON.stringify(LIST) })
});

test('better-rules: compares the working files with a commit', () => withThrowawayRepo(async ({ root, put, commit }) => {
  const { start } = commitStart(commit);
  const name = start.slice(0, 7);
  const compare = (list = LIST, base = start) => checkBetter(list, { root, base });
  assert.deepEqual(await compare(), { errors: [], hints: [], note: `compared with ${name}` });

  const changed = complex(50).replace('a++', 'a--');
  put({ [FILE]: changed });
  assert.match((await compare()).errors.join(), new RegExp(`^\\[BETTER\\] src/a\\.ts#f has changed and still has 50 branches since ${name}; `));
  put({ [FILE]: complex(49).replace('a++', 'a--') });
  assert.deepEqual((await compare({ complexity: { [`${FILE}#f`]: 49 } })).errors, []);

  // An exception counts until it is in the commit it is compared with
  const exception = { ticket: '#1', what: `${FILE}#f`, count: 1, reason: 'A repair without room for more' };
  put({ [FILE]: changed, [EXCEPTIONS]: JSON.stringify([exception]) });
  assert.deepEqual((await compare()).errors, []);
  const repaired = commit({});
  assert.deepEqual((await compare()).errors, [], 'committed, but not in the commit it is compared with');
  assert.match((await compare(LIST, repaired)).hints.join(), /the exception of #1 .* is in .* already/);
  put({ [FILE]: complex(50).replace('a++', 'a -= 2') });
  assert.equal((await compare(LIST, repaired)).errors.length, 1);

  put({ [EXCEPTIONS]: '[{}]' });
  assert.match((await compare()).errors.join(), /^\[BETTER\] scripts\/baseline-exceptions\.json: an entry needs ticket/);
}));

test('better-rules: without a base it takes the start of the work, and says when there is nothing to compare with', () => withThrowawayRepo(async ({ root, git, commit }) => {
  const { beforeList, start } = commitStart(commit);
  const none = { errors: [], hints: [] };
  assert.deepEqual(await checkBetter(LIST, { root }), { ...none, note: 'not compared, there is no origin/main here' });
  git('origin', 'update-ref', 'refs/remotes/origin/main', start);
  assert.deepEqual(await checkBetter(LIST, { root }), { ...none, note: `compared with ${start.slice(0, 7)}` });
  assert.deepEqual(await checkBetter(LIST, { root, base: beforeList }), { ...none, note: `not compared, ${beforeList.slice(0, 7)} has no list like this one` });
  assert.deepEqual((await checkBetter(LIST, { root, base: 'nope' })).errors, ['[BETTER] --base=nope is no commit and no branch']);
}));
