// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The version to compare with: finds its commit and puts a copy of it next to the working files.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** What goes online. A run of it that succeeded names the commit that is published. */
const DEPLOY_WORKFLOW = 'deploy.yml';

function git(root, args, env = {}) {
  const { status, stdout, stderr } = spawnSync('git', args, { cwd: root, encoding: 'utf-8', env: { ...process.env, ...env } });
  return { ok: status === 0, out: stdout.trim(), err: stderr.trim() };
}

function mustGit(root, args, env) {
  const { ok, out, err } = git(root, args, env);
  if (!ok) throw new Error(`git ${args[0]} failed: ${err}`);
  return out;
}

/**
 * The commit that is online. Not simply the one before the push: after a red run that one was never published, and the next push
 * would be compared with the fault in it.
 */
export async function findPublishedCommit({ env = process.env, request = fetch } = {}) {
  if (!env.GITHUB_REPOSITORY) throw new Error('--base=published asks GitHub and needs GITHUB_REPOSITORY=<owner>/<name>, which GitHub Actions sets');
  const api = `${env.GITHUB_API_URL ?? 'https://api.github.com'}/repos/${env.GITHUB_REPOSITORY}/actions/workflows/${DEPLOY_WORKFLOW}/runs`;
  const headers = { Accept: 'application/vnd.github+json', ...(env.GITHUB_TOKEN ? { Authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}) };
  const response = await request(`${api}?branch=main&status=success&per_page=1`, { headers });
  if (!response.ok) throw new Error(`GitHub does not say which commit is published: ${response.status} ${response.statusText}`);
  const { workflow_runs: [run] } = await response.json();
  if (!run) throw new Error(`no run of ${DEPLOY_WORKFLOW} on main has succeeded yet, so nothing is published`);
  return run.head_sha;
}

function findCommit(root, name) {
  const { ok, out } = git(root, ['rev-parse', '--verify', '--quiet', `${name}^{commit}`]);
  return ok ? out : null;
}

/** CI only has the newest commits and gets this one alone. In a complete repo the same depth would cut off the history. */
function fetchCommit(root, sha) {
  const isShallow = mustGit(root, ['rev-parse', '--is-shallow-repository']) === 'true';
  mustGit(root, ['fetch', '--quiet', ...(isShallow ? ['--depth=1'] : []), 'origin', sha]);
  return sha;
}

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
  if (wanted !== 'published' && !findCommit(root, wanted) && existsSync(wanted)) {
    return { name: wanted, dir: resolve(root, wanted), remove: () => {} };
  }
  const commit = wanted === 'published' ? await findPublishedCommit(github) : findCommit(root, wanted);
  if (!commit) throw new Error(`--base=${wanted} is no commit, no branch and no folder`);
  const { dir, remove } = copyCommit(root, findCommit(root, commit) ?? fetchCommit(root, commit), log);
  return { name: `${commit.slice(0, 7)} (${wanted})`, dir, remove };
}
