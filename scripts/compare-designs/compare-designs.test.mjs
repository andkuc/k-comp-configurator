// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The tool behind `npm run compare:designs` without working out designs: which version it compares with, what counts as a
// difference and which ones are wanted. The designs are tested in src/__tests__/design-record.test.ts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { parseCompareArgs } from '../compare-designs.mjs';
import { findPublishedCommit, prepareBase } from './base.mjs';
import { checkIntendedList, compareDesign, groupByResult, judge } from './compare.mjs';

// Set in a Git hook, for example: with them, the repos of these tests would write into the index of the real one
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];

const entry = (result, designs, ticket = '#1') => ({ ticket, result, designs, reason: 'wanted' });
/** Designs that differ in the given results: `{ 'results.sram': 2 }` are two of them. */
const groupsOf = (counts) => groupByResult(Object.entries(counts).flatMap(([result, n]) =>
  Array.from({ length: n }, (_, i) => ({ plan: { seed: i + 1 }, findings: [{ result, way: 'built', differences: [] }] }))));
const verdicts = (counts, intended, intendedInBase = []) =>
  judge(groupsOf(counts), { intended, intendedInBase }).map((v) => [v.result, v.designs.length, v.isIntended]);

test('compare-designs: arguments, defaults and unknown values', () => {
  assert.deepEqual(parseCompareArgs([]), { base: 'origin/main', only: null, help: false });
  assert.deepEqual(parseCompareArgs(['--base=published', '--only=17']), { base: 'published', only: 17, help: false });
  assert.throws(() => parseCompareArgs(['--only=x']), /--only needs the number of a design/);
  assert.throws(() => parseCompareArgs(['--base=']), /Unknown option "--base="/);
});

test('compare-designs: a difference is named with its result, a new result is none, a missing one is', () => {
  const before = { built: { project: { a: 1 }, 'results.sram': 5 }, opened: { 'results.sram': 5, 'results.gone': 1 } };
  const now = { built: { project: { a: 1 }, 'results.sram': 6, 'results.new': 1 }, opened: { 'results.sram': 5 } };
  assert.deepEqual(compareDesign(before, now).map((f) => [f.result, f.way]), [['results.sram', 'built'], ['results.gone', 'opened']]);
  assert.deepEqual(compareDesign(before, before), []);
});

test('compare-designs: a design only one version breaks on is one difference, not one for every result', () => {
  const fine = { built: { project: {}, 'results.sram': 5 }, opened: {} };
  const broken = { built: { error: 'x is undefined' }, opened: {} };
  assert.deepEqual(compareDesign(fine, broken).map((f) => f.result), ['error']);
  assert.deepEqual(compareDesign(broken, fine).map((f) => f.result), ['error']);
  assert.deepEqual(compareDesign(broken, broken), []);
});

test('compare-designs: a design counts once for a result, whether built, opened or both differ', () => {
  const both = { plan: { seed: 1 }, findings: ['built', 'opened'].map((way) => ({ result: 'project', way, differences: [] })) };
  assert.equal(groupByResult([both]).get('project').length, 1);
});

test('compare-designs: wanted is what has an entry with the right number', () => {
  assert.deepEqual(verdicts({}, []), []);
  assert.deepEqual(verdicts({ project: 2 }, []), [['project', 2, false]]);
  assert.deepEqual(verdicts({ project: 2 }, [entry('project', 2)]), [['project', 2, true]]);
  assert.deepEqual(verdicts({ project: 3 }, [entry('project', 2)]), [['project', 3, false]], 'more than somebody has looked at');
  assert.deepEqual(verdicts({}, [entry('project', 2)]), [['project', 0, false]], 'an entry nothing belongs to');
});

test('compare-designs: entries the published version has are done, of several new ones the last one counts', () => {
  const old = entry('project', 2);
  assert.deepEqual(verdicts({}, [old], [old]), []);
  assert.deepEqual(verdicts({ project: 2 }, [old], [old]), [['project', 2, false]], 'the same number again is another difference');
  assert.deepEqual(verdicts({ project: 4 }, [old, entry('project', 3), entry('project', 4)], [old]), [['project', 4, true]]);
});

test('compare-designs: an entry for all results counts every design once and leaves those with an entry of their own alone', () => {
  assert.deepEqual(verdicts({ a: 2, b: 3 }, [entry('all', 3)]), [['a', 2, true], ['b', 3, true]]);
  assert.deepEqual(verdicts({ a: 2, b: 3 }, [entry('all', 2)]), [['a', 2, false], ['b', 3, false]]);
  assert.deepEqual(verdicts({ a: 2, b: 3 }, [entry('all', 2), entry('b', 3)]), [['b', 3, true], ['a', 2, true]]);
  assert.deepEqual(verdicts({}, [entry('all', 3)]), [['all', 0, false]]);
});

test('compare-designs: intended.json is complete, a ticket and a reason are a must', () => {
  checkIntendedList(JSON.parse(readFileSync('scripts/compare-designs/intended.json', 'utf-8')));
  for (const wrong of [{ ticket: '#' }, { reason: ' ' }, { designs: '3' }, { note: 'x' }]) {
    assert.throws(() => checkIntendedList([{ ...entry('project', 3), ...wrong }]), /an entry needs ticket/);
  }
});

test('compare-designs: published is the commit of the last deployment that succeeded', async () => {
  const asked = [];
  const github = (runs, ok = true) => async (url, { headers }) => {
    asked.push([url, headers.Authorization]);
    return { ok, status: ok ? 200 : 403, statusText: 'Forbidden', json: async () => ({ workflow_runs: runs }) };
  };
  const env = { GITHUB_REPOSITORY: 'a/b', GITHUB_TOKEN: 'secret' };
  assert.equal(await findPublishedCommit({ env, request: github([{ head_sha: 'abc' }]) }), 'abc');
  assert.deepEqual(asked, [['https://api.github.com/repos/a/b/actions/workflows/deploy.yml/runs?branch=main&status=success&per_page=1', 'Bearer secret']]);
  await assert.rejects(findPublishedCommit({ env, request: github([]) }), /nothing is published/);
  await assert.rejects(findPublishedCommit({ env, request: github([], false) }), /403 Forbidden/);
  await assert.rejects(findPublishedCommit({ env: {} }), /needs GITHUB_REPOSITORY/);
});

const githubEnv = { GITHUB_REPOSITORY: 'a/b' };
const published = (sha) => async () => ({ ok: true, json: async () => ({ workflow_runs: [{ head_sha: sha }] }) });

/** Runs `work` with a folder that has a repo in `origin`: a.txt is "old" in the first commit and "new" in the second. */
async function withRepo(work) {
  const dir = mkdtempSync(join(tmpdir(), 'kcomp-compare-'));
  const git = (folder, ...args) => {
    const { status, stdout, stderr } = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', '-c', 'commit.gpgsign=false', ...args], { cwd: join(dir, folder), encoding: 'utf-8' });
    assert.equal(status, 0, stderr);
    return stdout.trim();
  };
  const commit = (text) => {
    writeFileSync(join(dir, 'origin', 'a.txt'), text);
    git('origin', 'add', '.');
    git('origin', 'commit', '--quiet', '-m', text);
    return git('origin', 'rev-parse', 'HEAD');
  };
  try {
    git('.', 'init', '--quiet', 'origin');
    const old = commit('old');
    commit('new');
    await work({ dir, git, commit, old });
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

const textIn = (base) => readFileSync(join(base.dir, 'a.txt'), 'utf-8');

test('compare-designs: the copy has the files of the commit, and nothing changes in the working folder', () => withRepo(async ({ dir, git }) => {
  const root = join(dir, 'origin');
  writeFileSync(join(root, 'a.txt'), 'not committed');
  const before = git('origin', 'status', '--porcelain');
  const base = await prepareBase('HEAD~1', { root });
  assert.equal(textIn(base), 'old');
  assert.match(base.name, /^[0-9a-f]{7} \(HEAD~1\)$/);
  base.remove();
  assert.deepEqual([git('origin', 'status', '--porcelain'), readdirSync(root).sort()], [before, ['.git', 'a.txt']]);
  const folder = await prepareBase(root, { root });
  folder.remove();
  assert.ok(existsSync(root), 'a folder is somebody else’s and stays');
  await assert.rejects(prepareBase('nope', { root }), /--base=nope is no commit, no branch and no folder/);
}));

test('compare-designs: a published commit that is missing is fetched, and a complete history stays complete', () => withRepo(async ({ dir, git, commit, old }) => {
  const url = pathToFileURL(join(dir, 'origin')).href;
  git('.', 'clone', '--quiet', '--depth=1', url, 'ci');
  git('.', 'clone', '--quiet', url, 'local');
  const newest = commit('newest');
  for (const [folder, sha, text, isShallow] of [['ci', old, 'old', 'true'], ['local', newest, 'newest', 'false']]) {
    const base = await prepareBase('published', { root: join(dir, folder), env: githubEnv, request: published(sha) });
    assert.equal(textIn(base), text);
    base.remove();
    assert.equal(git(folder, 'rev-parse', '--is-shallow-repository'), isShallow, folder);
  }
}));

test('compare-designs: CI compares a pull request with its target and main with what is online (drift guard)', () => {
  const ci = readFileSync('.github/workflows/ci.yml', 'utf-8');
  assert.match(ci, /npm run compare:designs -- --base=\$\{\{ github\.event_name == 'pull_request' && 'HEAD\^1' \|\| 'published' \}\}/);
  assert.match(readFileSync('.github/workflows/deploy.yml', 'utf-8'), /uses: \.\/\.github\/workflows\/ci\.yml\n {4}permissions:\n {6}contents: read\n {6}actions: read/);
  assert.match(readFileSync('.gitignore', 'utf-8'), /^compare-designs-base-\*\/\r?$/m);
});
