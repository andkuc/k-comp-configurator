// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Runs one flow: its steps in order, up to the first one that fails, because the next ones build on it.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { Configurator } from './configurator.mjs';

/** IDs hold the time and a random number (`cpart_r1_my8lvudd_0`): two runs differ in nothing else. */
const withoutTimes = (text) => text.replace(/_[0-9a-z]{8}_\d+/g, '');

const fingerprint = (project) => createHash('sha256').update(withoutTimes(JSON.stringify(project))).digest('hex').slice(0, 12);

/**
 * `trace`: each step with a fingerprint of the project after it, to compare one run with another. `failure`: the step that
 * failed and why, `null` when all went well.
 */
export async function runFlow(flow, { port, url, screenshotFile = null, log = () => {}, openApp = Configurator.open }) {
  const apps = [];
  const trace = [];
  let failure = null;
  const startedAt = Date.now();
  const open = async (opts) => {
    const app = await openApp(port, url, opts);
    apps.push(app);
    return app;
  };
  const step = async (name, run) => {
    try {
      await run();
      const errors = apps.flatMap((app) => app.errors);
      if (errors.length) throw new Error(`the browser reports:\n${errors.join('\n')}`);
    } catch (err) {
      failure = { step: name, message: err.message };
      throw err;
    }
    const app = apps.at(-1);
    trace.push({ step: name, project: app?.isOpen ? fingerprint(await app.project()) : null });
    log(name);
  };
  try {
    await flow.run({ open, step });
  } catch (err) {
    failure ??= { step: null, message: err.stack ?? String(err) };
    if (screenshotFile) await takeScreenshot(apps.at(-1), screenshotFile).catch((e) => { failure.message += `\n(no screenshot: ${e.message})`; });
  } finally {
    for (const app of apps) app.close();
  }
  return { id: flow.id, trace, failure, ms: Date.now() - startedAt };
}

async function takeScreenshot(app, file) {
  if (!app) throw new Error('the app was never open');
  const { data } = await app.page.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(file, Buffer.from(data, 'base64'));
}

/** The first step at which a run saw another project than the first run, `null` when all are the same. */
export function firstDifference(runs) {
  const [first, ...others] = runs;
  for (const [i, other] of others.entries()) {
    for (const [n, { step, project }] of first.trace.entries()) {
      if (other.trace[n]?.step !== step || other.trace[n]?.project !== project) return { run: i + 2, step };
    }
  }
  return null;
}
