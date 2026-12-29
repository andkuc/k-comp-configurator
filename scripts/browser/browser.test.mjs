// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The shared browser helpers without a browser: discovery, waiting, a crash, a server that is not the configurator
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { resolveApp } from './app-server.mjs';
import { chromeCandidates, findChrome, launchChrome } from './chrome.mjs';
import { CdpPage, callText, waitFor } from './page.mjs';

test('browser: Chrome/Edge discovery per platform, CHROME_PATH first, explicit --chrome must exist (#83)', () => {
  const win = chromeCandidates('win32', {
    PROGRAMFILES: 'C:\\Program Files', 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local'
  });
  assert.equal(win[0], 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
  const lastChrome = win.findLastIndex((p) => p.endsWith('chrome.exe'));
  const firstEdge = win.findIndex((p) => p.endsWith('msedge.exe'));
  assert.ok(lastChrome < firstEdge && win.includes('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'), 'Chrome before Edge');
  const linux = chromeCandidates('linux', { PATH: '/opt/bin:/usr/bin' });
  assert.ok(linux.includes('/opt/bin/google-chrome') && linux.includes('/usr/bin/chromium') && linux.includes('/snap/bin/chromium'));
  assert.equal(new Set(linux).size, linux.length, 'no duplicate candidates');
  assert.equal(chromeCandidates('darwin', { CHROME_PATH: '/x/chrome' })[0], '/x/chrome');
  assert.ok(chromeCandidates('darwin', {}).includes('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'));

  assert.equal(findChrome(null, { platform: 'linux', env: { PATH: '/usr/bin' }, exists: (p) => p === '/usr/bin/chromium' }), '/usr/bin/chromium');
  assert.throws(() => findChrome(null, { platform: 'linux', env: { PATH: '' }, exists: () => false }), /No Chrome or Edge found/);
  assert.throws(() => findChrome('/nope/chrome', { exists: () => false }), /--chrome=\/nope\/chrome does not exist/);
});

test('browser: one that ends at once is reported with its last words (#210)', async () => {
  // Node knows none of the options of a browser
  await assert.rejects(launchChrome(process.execPath), /Browser exited early \(9\): .*bad option/);
});

test('browser: a function runs in the page with its arguments as data (#210)', () => {
  const text = callText((a, b, c) => [a.name, b, c], { name: `it's "x"` }, undefined, 3);
  assert.deepEqual((0, eval)(text), [`it's "x"`, undefined, 3]);
});

test('browser: a crash rejects open and later DevTools calls instead of hanging the run (#122)', async () => {
  const ws = { send() {}, close() {} };
  const page = new CdpPage(ws);
  const open = page.send('Runtime.evaluate');
  ws.onclose();
  await assert.rejects(open, /Runtime\.evaluate: browser connection closed/);
  await assert.rejects(page.send('Page.enable'), /Page\.enable: browser connection closed/);
});

test('browser: waitFor goes on as soon as the page says yes, survives a page that is just loading, and names what is missing (#210)', async () => {
  const answers = [new Error('Execution context was destroyed'), false, true, false];
  const page = { evaluate: async () => { const a = answers.shift(); if (a instanceof Error) throw a; return a; } };
  await waitFor(page, 'ready', 5000);
  assert.deepEqual(answers, [false], 'asked until the first yes and not once more');
  await assert.rejects(waitFor({ evaluate: async () => false }, '1 > 2', 0, 'the module catalog'), /timed out after 0 ms waiting for the module catalog/);
});

test('browser: --url must serve the configurator, not just anything (#210)', async () => {
  const server = createServer((_req, res) => res.end('<p>something else</p>'));
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${server.address().port}/`;
  try {
    await assert.rejects(resolveApp({ url }), new RegExp(`--url=${url} does not serve the configurator`));
  } finally {
    server.close();
  }
});
