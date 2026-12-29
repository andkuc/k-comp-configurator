// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The version to compare with: puts a copy of its commit next to the working files.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { git, mustGit, resolveCommit } from '../shared/base-commit.mjs';

/** Another version of the libraries belongs to another version of the app. Otherwise the copy finds those of the working files. */
function installIfNeeded(root, commit, dir, log) {
  if (git(root, ['diff', '--quiet', commit, '--', 'package-lock.json']).ok) return;
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error('the libraries have changed since then: start this with "npm run compare:designs"');
  log('Its libraries are others: npm ci');
  const { status, stderr } = spawnSync(process.execPath, [npm, 'ci', '--no-audit', '--no-fund'], { cwd: dir, encoding: 'utf-8' });
  if (status !== 0) throw new Error(`npm ci failed in the copy:\n${stderr.trim()}`);
}

/** Through an index of its own: branch, index and files of the working folder stay as they are. */
function copyCommit(root, commit, log) {
  const dir = mkdtempSync(join(root, 'compare-designs-base-'));
  const remove = () => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  try {
    const env = { GIT_INDEX_FILE: join(dir, 'index') };
    mustGit(root, ['read-tree', commit], env);
    mustGit(root, ['checkout-index', '--all', `--prefix=${join(dir, 'app').replaceAll('\\', '/')}/`], env);
    installIfNeeded(root, commit, join(dir, 'app'), log);
  } catch (err) {
    remove();
    throw err;
  }
  return { dir: join(dir, 'app'), remove };
}

/** `wanted`: `published`, a commit or branch, or a folder with another version. `remove` deletes the copy, never a folder. */
export async function prepareBase(wanted, { root, log = () => {}, ...github }) {
  const commit = await resolveCommit(wanted, { root, ...github });
  if (!commit) {
    if (!existsSync(wanted)) throw new Error(`--base=${wanted} is no commit, no branch and no folder`);
    return { name: wanted, dir: resolve(root, wanted), remove: () => {} };
  }
  const { dir, remove } = copyCommit(root, commit, log);
  return { name: `${commit.slice(0, 7)} (${wanted})`, dir, remove };
}
