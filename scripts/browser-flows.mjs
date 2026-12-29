// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Flows in a real browser (`npm run test:browser`, #210): builds the app, starts a local Chrome or Edge and does with mouse and
// keyboard what a person does. Zero dependencies, on the helpers in scripts/browser/.
import { mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildApp, resolveApp, startPreview } from './browser/app-server.mjs';
import { findChrome, launchChrome } from './browser/chrome.mjs';
import { FLOWS } from './browser-flows/flows/index.mjs';
import { firstDifference, runFlow } from './browser-flows/run.mjs';

export const DEFAULT_OUT_DIR = 'browser-flows-report';

const USAGE = `Usage: npm run test:browser -- [options]

Builds the app and runs the flows of scripts/browser-flows/flows/ against it in a local Chrome or Edge. Exit code 1 when a
step fails; a picture of the page at that moment is in <out>/<flow>.png.

  --only=<regex>    Only flows whose id matches, e.g. --only=shield
  --repeat=<n>      Runs every flow n times. All runs have to pass and to end every step with the same project
  --no-build        Takes dist/ as it is
  --url=<url>       Takes a running server instead of building, e.g. the dev server
  --chrome=<path>   Browser executable (default: CHROME_PATH, then Chrome, then Edge)
  --out=<dir>       Folder for the pictures (default: ${DEFAULT_OUT_DIR}/, git-ignored)
  --list            Prints the ids of the flows and exits
  --help            Shows this help`;

export function parseFlowArgs(argv) {
  const opts = { only: null, repeat: 1, build: true, url: null, chrome: null, out: DEFAULT_OUT_DIR, list: false, help: false };
  for (const arg of argv) {
    const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : '';
    if (arg === '--no-build') opts.build = false;
    else if (arg === '--list') opts.list = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg.startsWith('--only=')) opts.only = new RegExp(value);
    else if (arg.startsWith('--repeat=')) opts.repeat = Number(value);
    else if (arg.startsWith('--url=')) opts.url = value;
    else if (arg.startsWith('--chrome=')) opts.chrome = value;
    else if (arg.startsWith('--out=')) opts.out = value;
    else throw new Error(`Unknown option "${arg}" (see --help)`);
  }
  if (!Number.isInteger(opts.repeat) || opts.repeat < 1) throw new Error('--repeat needs a whole number from 1');
  return opts;
}

const indent = (text) => text.split('\n').map((line) => `       ${line}`).join('\n');

/** One flow as often as wanted. Returns whether all is well. */
async function runRepeatedly(flow, { repeat, outDir, ...where }) {
  const runs = [];
  for (let n = 1; n <= repeat; n++) {
    const screenshotFile = join(outDir, `${flow.id}.png`);
    const run = await runFlow(flow, { ...where, screenshotFile, log: n === 1 ? (step) => console.log(`  ok   ${step}`) : undefined });
    runs.push(run);
    if (run.failure) {
      console.log(`  FAIL ${run.failure.step ?? 'outside of a step'}${repeat > 1 ? ` (run ${n} of ${repeat})` : ''}`);
      console.log(indent(run.failure.message));
      console.log(indent(`Picture: ${screenshotFile}`));
      return false;
    }
  }
  const other = firstDifference(runs);
  if (other) console.log(`  FAIL run ${other.run} has another project than run 1 after: ${other.step}`);
  else if (repeat > 1) console.log(`  ${repeat} runs, the same project after every step`);
  console.log(`  ${runs[0].trace.length} steps, ${runs.map((r) => (r.ms / 1000).toFixed(1)).join(' + ')} s`);
  return !other;
}

async function startApp(opts, root) {
  const log = (line) => console.log(`[test:browser] ${line}`);
  if (opts.url) return resolveApp({ url: opts.url, root, log });
  if (opts.build) {
    log('Building the app');
    buildApp({ root });
  }
  return startPreview({ root, log });
}

async function runFlows(opts, flows, root) {
  const outDir = resolve(root, opts.out);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const chromePath = findChrome(opts.chrome);
  const app = await startApp(opts, root);
  let chrome = null;
  const cleanup = async () => {
    await chrome?.close();
    await app.close();
  };
  const onSigint = () => { void cleanup().finally(() => process.exit(130)); };
  process.once('SIGINT', onSigint);
  try {
    chrome = await launchChrome(chromePath, { webgl: true });
    console.log(`[test:browser] ${chrome.version}`);
    const failed = [];
    for (const flow of flows) {
      console.log(`\n${flow.id}`);
      if (!(await runRepeatedly(flow, { port: chrome.port, url: app.url, repeat: opts.repeat, outDir }))) failed.push(flow.id);
    }
    return failed;
  } finally {
    process.removeListener('SIGINT', onSigint);
    await cleanup();
  }
}

async function main() {
  try {
    const opts = parseFlowArgs(process.argv.slice(2));
    if (opts.help) { console.log(USAGE); return; }
    const flows = FLOWS.filter((f) => !opts.only || opts.only.test(f.id));
    if (opts.list) { for (const f of flows) console.log(f.id); return; }
    if (!flows.length) throw new Error('--only matches no flow (see --list)');
    const failed = await runFlows(opts, flows, process.cwd());
    console.log(failed.length ? `\n${failed.length} of ${flows.length} flows failed: ${failed.join(', ')}` : `\nAll ${flows.length} flows passed`);
    process.exitCode = failed.length ? 1 : 0;
  } catch (err) {
    console.error(`[test:browser] ${err.message}`);
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
