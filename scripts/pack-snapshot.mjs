// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Clean Repository Snapshot Packager (`npm run pack:snapshot`)
// Uses `git archive` so node_modules/, dist/, .env, and untracked clutter are never included.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const OUT_DIR = resolve(ROOT, 'dist-snapshots');

function git(args) {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  }).trim();
}

function main() {
  let pkgVersion = '0.0.0';
  try {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf-8'));
    if (typeof pkg.version === 'string' && pkg.version) pkgVersion = pkg.version;
  } catch {
    // Keep fallback version
  }

  let shortSha = 'head';
  try {
    shortSha = git(['rev-parse', '--short', 'HEAD']);
  } catch (err) {
    console.error('[pack:snapshot] This command requires a Git repository with at least one commit.');
    console.error('  Details:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  const dirty = git(['status', '--porcelain']);
  if (dirty) {
    console.warn('\n[pack:snapshot] WARNING: Working tree has uncommitted changes.');
    console.warn('  `git archive HEAD` only packs committed files — commit your changes first if you want them included.\n');
  }

  mkdirSync(OUT_DIR, { recursive: true });
  const filename = `k-comp-configurator-v${pkgVersion}-${shortSha}-snapshot.zip`;
  const outPath = resolve(OUT_DIR, filename);

  execFileSync(
    'git',
    ['archive', '--format=zip', '--prefix=k-comp-configurator/', '-o', outPath, 'HEAD'],
    { cwd: ROOT, stdio: 'inherit', windowsHide: true }
  );

  const bytes = statSync(outPath).size;
  console.log(`\n[pack:snapshot] Created clean snapshot: dist-snapshots/${filename} (${bytes.toLocaleString('en-US')} bytes)`);
  console.log('  Upload this ZIP to start a fresh, clean development chat.\n');
}

main();
