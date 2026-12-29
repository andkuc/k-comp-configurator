// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The version of the app a check compares with: which commit it is, and git to read from it.
import { spawnSync } from 'node:child_process';

/** What goes online. A run of it that succeeded names the commit that is published. */
const DEPLOY_WORKFLOW = 'deploy.yml';

export function git(root, args, env = {}) {
  const { status, stdout, stderr } = spawnSync('git', args, { cwd: root, encoding: 'utf-8', env: { ...process.env, ...env } });
  return { ok: status === 0, out: stdout.trim(), err: stderr.trim() };
}

export function mustGit(root, args, env) {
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

/** `wanted`: `published`, a commit or a branch. Returns the full name of a commit this repo has, or null when there is none. */
export async function resolveCommit(wanted, { root, ...github }) {
  const commit = wanted === 'published' ? await findPublishedCommit(github) : findCommit(root, wanted);
  return commit && (findCommit(root, commit) ?? fetchCommit(root, commit));
}

/** Where the work on the working files began: the newest commit of `origin/main` in them. Null without git or without that branch. */
export function findStart(root) {
  const { ok, out } = git(root, ['merge-base', 'HEAD', 'origin/main']);
  return ok ? out : null;
}

/** What stands in a commit, and which files in `folder` are others now. */
export function openCommit(root, commit, folder) {
  return {
    name: commit.slice(0, 7),
    changed: new Set(mustGit(root, ['diff', '--name-only', commit, '--', folder]).split('\n')),
    read: (file) => {
      const { ok, out } = git(root, ['show', `${commit}:${file}`]);
      return ok ? out : null;
    }
  };
}
