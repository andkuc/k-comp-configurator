// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Mobile audit (#83): local Chrome/Edge discovery and launch, a minimal CDP page client (Node 22 fetch + WebSocket)
// and attaching to or starting the Vite dev server. Zero dependencies.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, posix, resolve, win32 } from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Candidate browser executables in search order: `CHROME_PATH`, then Chrome, then Edge (Chromium on Linux/macOS). */
export function chromeCandidates(platform = process.platform, env = process.env) {
  const list = [];
  if (env.CHROME_PATH) list.push(env.CHROME_PATH);
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    for (const r of roots) list.push(win32.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    for (const r of roots) list.push(win32.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
  } else if (platform === 'darwin') {
    list.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
    );
  } else {
    const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable'];
    const dirs = [...(env.PATH || '').split(':').filter(Boolean), '/usr/bin', '/snap/bin'];
    for (const n of names) for (const d of dirs) list.push(posix.join(d, n));
  }
  return [...new Set(list)];
}

export function findChrome(explicit, { platform = process.platform, env = process.env, exists = existsSync } = {}) {
  if (explicit) {
    if (!exists(explicit)) throw new Error(`--chrome=${explicit} does not exist`);
    return explicit;
  }
  const hit = chromeCandidates(platform, env).find((p) => exists(p));
  if (!hit) throw new Error('No Chrome or Edge found. Install one, or pass --chrome=<path> (or set CHROME_PATH).');
  return hit;
}

/** Starts a headless browser on a free DevTools port with a throw-away profile. */
export async function launchChrome(executable, { headless = true, timeoutMs = 20000 } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'kcomp-mobile-audit-'));
  const args = [
    headless ? '--headless=new' : null,
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--disable-component-update', '--mute-audio', '--disable-gpu',
    typeof process.getuid === 'function' && process.getuid() === 0 ? '--no-sandbox' : null,
    'about:blank'
  ].filter(Boolean);
  const proc = spawn(executable, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
  const exited = new Promise((r) => proc.once('exit', r));
  const close = async () => {
    if (proc.exitCode === null && proc.signalCode === null) {
      proc.kill();
      await Promise.race([exited, sleep(5000)]);
    }
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  const portFile = join(profile, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  let port = 0;
  while (!port) {
    if (proc.exitCode !== null) { await close(); throw new Error(`Browser exited early (${proc.exitCode}): ${stderr.trim()}`); }
    if (Date.now() > deadline) { await close(); throw new Error(`Browser did not open a DevTools port within ${timeoutMs} ms`); }
    if (existsSync(portFile)) port = Number(readFileSync(portFile, 'utf-8').split(/\r?\n/)[0]) || 0;
    if (!port) await sleep(100);
  }
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  return { port, version: version.Browser || 'unknown', close };
}

/** One page target over the DevTools protocol: `send`, events via `on`, `evaluate` and `navigate`. */
export class CdpPage {
  static async open(port) {
    if (typeof WebSocket !== 'function') throw new Error('This Node.js has no global WebSocket; use Node 22 or newer.');
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('DevTools WebSocket failed')); });
    return new CdpPage(ws);
  }

  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
    // A crashed browser must end the run: an answer that never comes would hang it, or let Node exit with code 0.
    ws.onclose = () => {
      this.closed = true;
      for (const { reject, method } of this.pending.values()) reject(new Error(`${method}: browser connection closed`));
      this.pending.clear();
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(typeof e.data === 'string' ? e.data : String(e.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: ok, reject, method } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
        else ok(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params);
      }
    };
  }

  send(method, params = {}) {
    if (this.closed) return Promise.reject(new Error(`${method}: browser connection closed`));
    return new Promise((res, rej) => {
      const id = ++this.seq;
      this.pending.set(id, { resolve: res, reject: rej, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  once(method, timeoutMs) {
    return new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error(`Timed out waiting for ${method}`)), timeoutMs);
      const list = this.listeners.get(method) || [];
      const fn = (params) => { clearTimeout(timer); list.splice(list.indexOf(fn), 1); res(params); };
      list.push(fn);
      this.listeners.set(method, list);
    });
  }

  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'evaluation failed');
    }
    return r.result.value;
  }

  async navigate(url, timeoutMs = 60000) {
    const loaded = this.once('Page.loadEventFired', timeoutMs);
    await this.send('Page.navigate', { url });
    await loaded;
  }

  close() {
    try { this.ws.close(); } catch (_) {}
  }
}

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

/** Starts `vite` (dev server) on a free port; `close` stops it again. */
export async function startVite({ root = process.cwd(), log = () => {} } = {}) {
  const viteBin = resolve(root, 'node_modules/vite/bin/vite.js');
  if (!existsSync(viteBin)) throw new Error('No dev server found and node_modules/vite is missing: run "npm ci" first.');
  const port = await freePort();
  const devUrl = `http://127.0.0.1:${port}/`;
  log(`Starting Vite on ${devUrl}`);
  const proc = spawn(process.execPath, [viteBin, '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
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
      await Promise.race([exited, sleep(5000)]);
    }
  };
  const deadline = Date.now() + 60000;
  while (!(await isAppUp(devUrl))) {
    if (proc.exitCode !== null) throw new Error(`Vite exited (${proc.exitCode}): ${output.trim()}`);
    if (Date.now() > deadline) { await close(); throw new Error(`Vite did not answer on ${devUrl} within 60 s`); }
    await sleep(300);
  }
  return { url: devUrl, started: true, close };
}
