// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Waits until the app has nothing more to do, instead of guessing how long it needs: no timer is due soon (Auto-Save writes
// 380 ms after a change), nothing is on its way over the network, no file is being read, and two frames have been drawn.
import { callText } from '../browser/page.mjs';

/** Timers above this only tidy up what somebody has read: a message, a highlight. */
const SOON_MS = 1000;

/** Runs in the page before the app, and notes in words what the app has begun and not finished. */
function watchWork(soonMs) {
  const unfinished = new Map();
  window.__unfinished = () => [...unfinished.values()];

  const { setTimeout: start, clearTimeout: stop } = window;
  window.setTimeout = (run, ms = 0, ...args) => {
    const id = start.call(window, () => { unfinished.delete(id); run(...args); }, ms);
    if (ms <= soonMs) unfinished.set(id, `a timer of ${ms} ms`);
    return id;
  };
  window.clearTimeout = (id) => { unfinished.delete(id); stop.call(window, id); };

  // A file somebody picked comes from the disk, so the network says nothing about it (#246)
  const readingOf = (file) => `reading ${file.name ?? 'a file without a name'}`;
  for (const way of ['text', 'arrayBuffer']) {
    const read = Blob.prototype[way];
    Blob.prototype[way] = async function () {
      const key = Symbol(way);
      unfinished.set(key, readingOf(this));
      try { return await read.call(this); } finally { unfinished.delete(key); }
    };
  }
  const { readAsText } = FileReader.prototype;
  FileReader.prototype.readAsText = function (file, ...encoding) {
    unfinished.set(this, readingOf(file));
    this.addEventListener('loadend', () => unfinished.delete(this), { once: true });
    readAsText.call(this, file, ...encoding);
  };
}

/** Runs in the page: what is not finished before and after two frames. */
async function workAroundTwoFrames() {
  const before = window.__unfinished();
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  return [...before, ...window.__unfinished()];
}

/** Has to run before the page loads the app. Returns the function that waits. */
export async function watchIdle(page) {
  const requests = new Map();
  page.on('Network.requestWillBeSent', (p) => requests.set(p.requestId, p.request.url));
  for (const end of ['Network.loadingFinished', 'Network.loadingFailed']) page.on(end, (p) => requests.delete(p.requestId));
  await page.send('Network.enable');
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: callText(watchWork, SOON_MS) });

  return async function untilIdle(timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const busy = [...requests.values()];
      const work = await page.call(workAroundTwoFrames);
      if (!busy.length && !work.length && !requests.size) return;
      if (Date.now() > deadline) {
        const what = [...work, ...requests.values()].join(', ');
        throw new Error(`the app is still busy after ${timeoutMs} ms: ${what}`);
      }
    }
  };
}
