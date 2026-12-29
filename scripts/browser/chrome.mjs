// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Finds a local Chrome or Edge and starts it with a throw-away profile. Shared by everything that drives a real browser.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { CdpPage } from './page.mjs';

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

/**
 * Starts a headless browser on a free DevTools port with a throw-away profile. `webgl`: also where there is no graphics card, like
 * on the CI runner. Chrome then draws 3D with the processor, which it does only when asked. The app offers its 3D view only if that works.
 */
export async function launchChrome(executable, { headless = true, webgl = false, timeoutMs = 20000 } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'kcomp-browser-'));
  const args = [
    headless ? '--headless=new' : null,
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--disable-component-update', '--mute-audio', '--disable-gpu',
    webgl ? '--enable-unsafe-swiftshader' : null,
    typeof process.getuid === 'function' && process.getuid() === 0 ? '--no-sandbox' : null,
    'about:blank'
  ].filter(Boolean);
  const proc = spawn(executable, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
  const exited = new Promise((r) => proc.once('exit', r));
  const isRunning = () => proc.exitCode === null && proc.signalCode === null;
  let browserUrl = null;
  const close = async () => {
    // Asked to close, the browser ends its helper processes first: a killed one leaves them writing into the profile
    if (browserUrl) void askToClose(browserUrl);
    else proc.kill();
    await Promise.race([exited, sleep(5000, undefined, { ref: false })]);
    if (isRunning()) {
      proc.kill('SIGKILL');
      await exited;
    }
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch (err) {
      // Does no harm: every run has a new profile, and this one is in the temp folder of the system
      console.warn(`The browser profile ${profile} could not be removed: ${err.message}`);
    }
  };
  const portFile = join(profile, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  let port = 0;
  while (!port) {
    if (!isRunning()) { await close(); throw new Error(`Browser exited early (${proc.exitCode}): ${stderr.trim()}`); }
    if (Date.now() > deadline) { await close(); throw new Error(`Browser did not open a DevTools port within ${timeoutMs} ms`); }
    if (existsSync(portFile)) port = Number(readFileSync(portFile, 'utf-8').split(/\r?\n/)[0]) || 0;
    if (!port) await sleep(100);
  }
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  browserUrl = version.webSocketDebuggerUrl;
  return { port, version: version.Browser || 'unknown', close };
}

/** Nobody waits for the answer: the browser may be gone before it comes, and one that hangs never gives it. */
async function askToClose(browserUrl) {
  const browser = await CdpPage.connect(browserUrl).catch(() => null);
  await browser?.send('Browser.close').catch(() => {});
  browser?.close();
}
