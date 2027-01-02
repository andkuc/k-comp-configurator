// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The tool behind `npm run test:browser` without a browser: arguments, a step that fails, the comparison of runs, and whether the
// selectors and storage keys still exist in the app. The flows themselves are a CI job of their own.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { DEFAULT_OUT_DIR, parseFlowArgs } from '../browser-flows.mjs';
import { callText } from '../browser/page.mjs';
import { sortKeys } from './configurator.mjs';
import { expectChanged, expectSame } from './expect.mjs';
import { FLOWS } from './flows/index.mjs';
import { watchIdle } from './idle.mjs';
import { firstDifference, runFlow } from './run.mjs';
import { CLICK_GUARD_MS, User } from './user.mjs';

const read = (file) => readFileSync(file, 'utf-8');
const fakeApp = (projects = [null], errors = []) => ({ errors, isOpen: true, close() { this.isOpen = false; }, project: async () => (projects.length > 1 ? projects.shift() : projects[0]) });
const runWith = (flow, app = fakeApp()) => runFlow({ id: 'x', run: flow }, { port: 0, url: '', openApp: async () => app });

/** A page without a browser: what a flow puts into it really runs there. `own` is what the page has instead of the usual. */
function fakePage(own = {}) {
  const listeners = {};
  const window = { setTimeout, clearTimeout, requestAnimationFrame: setImmediate, Blob: class {}, FileReader: class {}, ...own };
  window.window = window;
  const inPage = createContext(window);
  return {
    window,
    on: (name, fn) => { listeners[name] = fn; },
    report: (name, params) => listeners[name](params),
    send: async (_method, { source } = {}) => { if (source) runInContext(source, inPage); },
    call: async (fn, ...args) => runInContext(callText(fn, ...args), inPage)
  };
}

test('browser-flows: arguments, defaults and unknown values', () => {
  assert.deepEqual(parseFlowArgs([]), { only: null, repeat: 1, build: true, url: null, chrome: null, out: DEFAULT_OUT_DIR, list: false, help: false });
  const opts = parseFlowArgs(['--only=shield', '--repeat=5', '--no-build', '--url=http://127.0.0.1:1/', '--chrome=/x', '--out=y']);
  assert.ok(opts.only.test('shield') && !opts.only.test('undo-redo'));
  assert.deepEqual([opts.repeat, opts.build, opts.url, opts.chrome, opts.out], [5, false, 'http://127.0.0.1:1/', '/x', 'y']);
  assert.throws(() => parseFlowArgs(['--repeat=0']), /--repeat needs a whole number/);
  assert.throws(() => parseFlowArgs(['--bogus']), /Unknown option "--bogus"/);
});

test('browser-flows: exit code 2 when nothing can run', () => {
  const run = (...args) => spawnSync(process.execPath, ['scripts/browser-flows.mjs', ...args], { encoding: 'utf-8' });
  const none = run('--only=nope');
  assert.deepEqual([none.status, /--only matches no flow/.test(none.stderr)], [2, true]);
  const chrome = run('--chrome=/nope/chrome', `--out=${DEFAULT_OUT_DIR}`);
  assert.deepEqual([chrome.status, /--chrome=\/nope\/chrome does not exist/.test(chrome.stderr)], [2, true]);
});

test('browser-flows: every file in flows/ runs, under a name of its own', () => {
  const files = readdirSync('scripts/browser-flows/flows').filter((f) => f !== 'index.mjs').map((f) => f.replace('.mjs', ''));
  assert.deepEqual(FLOWS.map((f) => f.id).sort(), files.sort());
});

test('browser-flows: a step that fails ends the flow and is named, an error of the browser fails the step', async () => {
  const seen = [];
  const failed = await runWith(async ({ open, step }) => {
    await open();
    await step('one', async () => { seen.push(1); });
    await step('two', async () => { assert.equal(1, 2); });
    await step('three', async () => { seen.push(3); });
  });
  assert.deepEqual([seen, failed.trace.map((t) => t.step), failed.failure.step], [[1], ['one'], 'two']);
  assert.match(failed.failure.message, /1 !== 2/);

  const app = fakeApp([null], ['TypeError: x is undefined']);
  const { failure } = await runWith(async ({ open, step }) => { await open(); await step('quiet', async () => {}); }, app);
  assert.match(failure.message, /the browser reports:\nTypeError: x is undefined/);
  assert.equal(app.isOpen, false, 'the window is closed after a failure, too');
});

test('browser-flows: runs are the same when only the times in the IDs differ', async () => {
  const flow = async ({ open, step }) => { await open(); await step('a', async () => {}); await step('b', async () => {}); };
  const run = (...projects) => runWith(flow, fakeApp(projects));
  const one = await run({ id: 'cpart_r1_my8lvudd_0' }, { x: 1 });
  const same = await run({ id: 'cpart_r1_my8lwabc_0' }, { x: 1 });
  const other = await run({ id: 'cpart_r1_my8lvudd_0' }, { x: 2 });
  assert.equal(firstDifference([one, same]), null);
  assert.deepEqual(firstDifference([one, same, other]), { run: 3, step: 'b' });
});

test('browser-flows: projects are compared without the order of their keys, but with the order of lists', () => {
  assert.equal(JSON.stringify(sortKeys({ b: [{ d: 1, c: null }], a: 2 })), '{"a":2,"b":[{"c":null,"d":1}]}');
  assert.throws(() => expectChanged({ a: [1] }, { a: [1] }, 'the project'), /the project: nothing has changed/);
  expectChanged([1, 2], [2, 1], 'the list');
  expectSame({ a: 1, b: [2] }, { b: [2], a: 1 });
  assert.throws(() => expectSame({ nodes: [{ rotation: 90 }] }, { nodes: [{ rotation: 0 }] }), /expected → found\):\n {2}nodes\.0\.rotation: 0 → 90$/);
});

test('browser-flows: waits for timers that are due soon, but not for later ones', async () => {
  const page = fakePage();
  const untilIdle = await watchIdle(page);
  const done = [];
  const later = page.window.setTimeout(() => done.push('message away'), 5000);
  page.window.clearTimeout(page.window.setTimeout(() => done.push('never'), 900));
  page.window.setTimeout((what) => done.push(what), 40, 'saved');
  await assert.rejects(untilIdle(0), /still busy after 0 ms: a timer of 40 ms/);
  await untilIdle();
  assert.deepEqual(done, ['saved']);
  page.window.clearTimeout(later);
});

test('browser-flows: waits for what comes over the network', async () => {
  const page = fakePage();
  const untilIdle = await watchIdle(page);
  page.report('Network.requestWillBeSent', { requestId: 1, request: { url: '/chunk.js' } });
  await assert.rejects(untilIdle(0), /still busy after 0 ms: \/chunk\.js/);
  page.report('Network.loadingFinished', { requestId: 1 });
  await untilIdle(0);
});

test('browser-flows: waits for a file the app is reading, however long the disk takes', async () => {
  let arrive;
  class Blob {
    text() { return new Promise((done) => { arrive = () => done('{}'); }); }
    arrayBuffer() { return new Promise((_, fail) => { arrive = () => fail(new Error('gone')); }); }
  }
  class FileReader extends EventTarget {
    readAsText() { arrive = () => { this.result = '<svg/>'; this.dispatchEvent(new Event('load')); this.dispatchEvent(new Event('loadend')); }; }
  }
  const page = fakePage({ Blob, FileReader });
  const untilIdle = await watchIdle(page);
  const seen = [];
  const file = Object.assign(new Blob(), { name: 'station.kcomp.json' });
  const reader = new FileReader();
  reader.addEventListener('load', () => seen.push(reader.result));
  const ways = [
    () => { void file.text().then((text) => seen.push(text)); },
    () => { file.arrayBuffer().catch((err) => seen.push(err.message)); },
    () => reader.readAsText(file)
  ];
  for (const read of ways) {
    read();
    await assert.rejects(untilIdle(0), /still busy after 0 ms: reading station\.kcomp\.json/);
    arrive();
    await untilIdle();
  }
  assert.deepEqual(seen, ['{}', 'gone', '<svg/>']);
});

test('browser-flows: a drag holds the button until the drop, a double click counts to two', async () => {
  const events = [];
  const user = new User({ send: async (_method, e) => { events.push(e); } }, async () => {});
  await user.pull({ x: 0, y: 0 }, { x: 80, y: 40 }, { alt: true });
  assert.deepEqual(events.slice(1).map((e) => e.buttons), Array(9).fill(1));
  assert.deepEqual([events.at(-1).x, events.at(-1).y, events.at(-1).modifiers], [80, 40, 1]);
  await user.drop();
  assert.deepEqual([events.at(-1).type, events.at(-1).buttons], ['mouseReleased', 0]);
  events.length = 0;
  await user.doubleClick({ x: 5, y: 5 });
  assert.deepEqual(events.filter((e) => e.type === 'mousePressed').map((e) => e.clickCount), [1, 2]);
  await assert.rejects(user.press('F13'), /unknown key F13/);
});

test('browser-flows: IDs, storage keys and waiting times are those of the app (drift guard)', () => {
  const ours = ['configurator.mjs', 'in-page.mjs', ...FLOWS.map((f) => `flows/${f.id}.mjs`)].map((f) => read(`scripts/browser-flows/${f}`)).join('\n');
  // The page of the app with its language menu and its box for errors, and the two pages it writes, which the flow `policy` opens
  const pages = ['index.html', 'src/ui/language-switcher.ts', 'src/ui/error-box.ts', 'src/core/shield/export/paper-template.ts', 'src/core/shield/export/ibom.ts'].map(read).join('\n');
  const ids = new Set([...ours.matchAll(/(?:['"`\s]#|getElementById\(')([A-Za-z][\w-]*)/g)].map((m) => m[1]));
  assert.ok(ids.size >= 15, 'expected the IDs the flows use');
  for (const id of ids) assert.ok(pages.includes(`id="${id}"`) || pages.includes(`.id = '${id}'`), `no page has #${id}`);
  assert.match(read('src/ui/draft.ts'), /DRAFT_KEY = 'kcomp_autosave_v1'/);
  assert.match(read('src/ui/chrome-prefs.ts'), /AUTOSAVE_PREF_KEY = 'kcomp_autosave_enabled'/);
  assert.match(read('src/store/settings-types.ts'), /SETTINGS_STORAGE_KEY = 'kcomp_settings_v1'/);
  assert.match(read('src/ui/workbench/click-guard.ts'), new RegExp(`CLICK_GUARD_MS = ${CLICK_GUARD_MS};`));
});

test('browser-flows: CI runs them against the production build', () => {
  assert.match(read('.github/workflows/ci.yml'), /run: npm run test:browser\n/);
});
