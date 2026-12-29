// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The configurator to look at: a server that runs already, the dev server or the finished build on a free port.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

/** True when `url` serves the configurator shell (index.html with `#workspace`). */
export async function isAppUp(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    return res.ok && (await res.text()).includes('id="workspace"');
  } catch {
    return false;
  }
}

function freePort() {
  return new Promise((res, rej) => {
    const srv = createServer();
    srv.once('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => res(port));
    });
  });
}

/**
 * `--url` must answer; otherwise a dev server on the default Vite port is reused, or Vite is started on a free port
 * (and stopped again by `close`).
 */
export async function resolveApp({ url = null, root = process.cwd(), log = () => {} } = {}) {
  if (url) {
    if (!(await isAppUp(url))) throw new Error(`--url=${url} does not serve the configurator`);
    return { url, started: false, close: async () => {} };
  }
  for (const guess of ['http://localhost:5173/', 'http://127.0.0.1:5173/']) {
    if (await isAppUp(guess)) {
      log(`Attached to the running dev server at ${guess}`);
      return { url: guess, started: false, close: async () => {} };
    }
  }
  return startVite({ root, log });
}

const viteBin = (root) => {
  const file = resolve(root, 'node_modules/vite/bin/vite.js');
  if (!existsSync(file)) throw new Error('node_modules/vite is missing: run "npm ci" first.');
  return file;
};

/** Starts a server of Vite on a free port; `close` stops it again. */
async function startServer(command, { root, log }) {
  const bin = viteBin(root);
  const port = await freePort();
  const url = `http://127.0.0.1:${port}/`;
  log(`Starting ${['vite', ...command].join(' ')} on ${url}`);
  const proc = spawn(process.execPath, [bin, ...command, '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
  });
  let output = '';
  const keep = (d) => { output = (output + d).slice(-4000); };
  proc.stdout.on('data', keep);
  proc.stderr.on('data', keep);
  const exited = new Promise((r) => proc.once('exit', r));
  const close = async () => {
    if (proc.exitCode === null && proc.signalCode === null) {
      proc.kill();
      await Promise.race([exited, sleep(5000, undefined, { ref: false })]);
    }
  };
  const deadline = Date.now() + 60000;
  while (!(await isAppUp(url))) {
    if (proc.exitCode !== null) throw new Error(`Vite exited (${proc.exitCode}): ${output.trim()}`);
    if (Date.now() > deadline) { await close(); throw new Error(`Vite did not answer on ${url} within 60 s`); }
    await sleep(300);
  }
  return { url, started: true, close };
}

/** The dev server. */
export const startVite = ({ root = process.cwd(), log = () => {} } = {}) => startServer([], { root, log });

/** The finished build in `dist/`, the files that go online. */
export const startPreview = ({ root = process.cwd(), log = () => {} } = {}) => startServer(['preview'], { root, log });

/** Builds `dist/` like `npm run build`, without the type check. */
export function buildApp({ root = process.cwd() } = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [viteBin(root), 'build'], { cwd: root, encoding: 'utf-8', windowsHide: true });
  if (status !== 0) throw new Error(`The build failed (${status}):\n${`${stdout}${stderr}`.trim()}`);
}
