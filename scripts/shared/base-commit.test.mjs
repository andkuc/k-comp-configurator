// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which commit a check compares with (#210, #216). Fetching one is tested in compare-designs.test.mjs, with real repos.
import assert from 'node:assert/strict';
import test from 'node:test';
import { findPublishedCommit, resolveCommit } from './base-commit.mjs';

test('base-commit: published is the commit of the last deployment that succeeded', async () => {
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

test('base-commit: a name no commit has is null, not an error', async () => {
  assert.equal(await resolveCommit('no-such-branch', { root: process.cwd() }), null);
});
