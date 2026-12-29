// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// For tests that need a Git repo with commits of its own (compare-designs.test.mjs, better-rules.test.mjs).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// Set in a Git hook, for example: with them, the repos of the tests would write into the index of the real one
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];

const SETTINGS = ['user.name=t', 'user.email=t@example.org', 'commit.gpgsign=false', 'core.autocrlf=false'].flatMap((it) => ['-c', it]);

/**
 * Runs `work` with a folder that has an empty repo in `origin`, and removes the folder afterwards. `work` gets
 * - `dir` and `root`: the folder, and the one of the repo in it,
 * - `git(folder, …args)`: runs git in a folder below `dir` and gives its output,
 * - `put(files)`: writes `{ path: text }` into the repo,
 * - `commit(files)`: the same with a commit of everything, gives its hash.
 */
export async function withThrowawayRepo(work) {
  const dir = mkdtempSync(join(tmpdir(), 'kcomp-repo-'));
  const root = join(dir, 'origin');
  const git = (folder, ...args) => {
    const { status, stdout, stderr } = spawnSync('git', [...SETTINGS, ...args], { cwd: join(dir, folder), encoding: 'utf-8' });
    assert.equal(status, 0, stderr);
    return stdout.trim();
  };
  const put = (files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
  };
  const commit = (files) => {
    put(files);
    git('origin', 'add', '.');
    git('origin', 'commit', '--quiet', '-m', 'x');
    return git('origin', 'rev-parse', 'HEAD');
  };
  try {
    git('.', 'init', '--quiet', 'origin');
    await work({ dir, root, git, put, commit });
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
