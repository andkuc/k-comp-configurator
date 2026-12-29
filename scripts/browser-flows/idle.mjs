// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Waits until the app has nothing more to do, instead of guessing how long it needs: no timer is due soon (Auto-Save writes
// 380 ms after a change), no file is on its way, and two frames have been drawn.
import { callText } from '../browser/page.mjs';

/** Timers above this only tidy up what somebody has read: a message, a highlight. */
const SOON_MS = 1000;

/** Runs in the page before the app. */
function watchTimers(soonMs) {
  const due = new Map();
  const { setTimeout: start, clearTimeout: stop } = window;
  window.setTimeout = (run, ms = 0, ...args) => {
    const id = start.call(window, () => { due.delete(id); run(...args); }, ms);
    if (ms <= soonMs) due.set(id, ms);
    return id;
  };
  window.clearTimeout = (id) => { due.delete(id); stop.call(window, id); };
  window.__timersDue = () => [...due.values()];
}

/** Runs in the page: the timers that are due before and after two frames. */
async function timersAroundTwoFrames() {
  const before = window.__timersDue();
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  return [...before, ...window.__timersDue()];
}

/** Has to run before the page loads the app. Returns the function that waits. */
export async function watchIdle(page) {
  const requests = new Map();
  page.on('Network.requestWillBeSent', (p) => requests.set(p.requestId, p.request.url));
  for (const end of ['Network.loadingFinished', 'Network.loadingFailed']) page.on(end, (p) => requests.delete(p.requestId));
  await page.send('Network.enable');
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: callText(watchTimers, SOON_MS) });

  return async function untilIdle(timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const busy = [...requests.values()];
      const timers = await page.call(timersAroundTwoFrames);
      if (!busy.length && !timers.length && !requests.size) return;
      if (Date.now() > deadline) {
        const what = [...timers.map((ms) => `a timer of ${ms} ms`), ...requests.values()].join(', ');
        throw new Error(`the app is still busy after ${timeoutMs} ms: ${what}`);
      }
    }
  };
}
