// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Random designs worked out by two versions of the app (`npm run compare:designs`, #210): the one to compare with rolls them, the
// working files repeat them, and every result that differs is listed. Zero dependencies apart from Vite.
import { fork } from 'node:child_process';
import { on, once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareBase } from './compare-designs/base.mjs';
import { ALL_RESULTS, checkIntendedList, compareDesign, groupByResult, judge } from './compare-designs/compare.mjs';
import { loadRecorder } from './compare-designs/recorder.mjs';
import { formatDifference } from './shared/differences.mjs';

export const DESIGNS = 500;
const ROLL_SCRIPT = 'scripts/compare-designs/roll.mjs';
const INTENDED_FILE = 'scripts/compare-designs/intended.json';
const EXAMPLES = 3;

const USAGE = `Usage: npm run compare:designs -- [options]

Works out ${DESIGNS} random designs with another version of the app and with the working files, and lists every result that differs.
Exit code 1 when a difference is not in ${INTENDED_FILE}.

  --base=<version>  What to compare with (default: origin/main): a commit or branch, a folder with a copy of the repo, or
                    "published" for the commit that is online (asks GitHub)
  --only=<number>   Only this design, with its steps and all its differences
  --help            Shows this help`;

export function parseCompareArgs(argv) {
  const opts = { base: 'origin/main', only: null, help: false };
  for (const arg of argv) {
    const value = arg.slice(arg.indexOf('=') + 1);
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg.startsWith('--base=') && value) opts.base = value;
    else if (arg.startsWith('--only=')) opts.only = Number(value);
    else throw new Error(`Unknown option "${arg}" (see --help)`);
  }
  if (opts.only !== null && (!Number.isInteger(opts.only) || opts.only < 1)) throw new Error('--only needs the number of a design');
  return opts;
}

const readIntended = (root) => {
  const file = join(root, INTENDED_FILE);
  return existsSync(file) ? checkIntendedList(JSON.parse(readFileSync(file, 'utf-8'))) : [];
};

/** Starts the other version. `designs` are its designs one by one, `{ plan, results }`, while it still works on the next ones. */
function rollInBase(dir, first, last) {
  const child = fork(join(dir, ROLL_SCRIPT), [String(first), String(last)], { cwd: dir, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  let stderr = '';
  child.stderr.on('data', (text) => { stderr = (stderr + text).slice(-4000); });
  const exited = once(child, 'exit');
  const messages = on(child, 'message', { close: ['disconnect'] });
  async function* designs() {
    let count = 0;
    for await (const [design] of messages) {
      count++;
      yield design;
    }
    const [code] = await exited;
    if (code !== 0 || count !== last - first + 1) throw new Error(`the other version stopped after ${count} designs (exit code ${code}):\n${stderr.trim()}`);
  }
  return { designs: designs(), stop: async () => { child.kill(); await exited; } };
}

async function compareAll(root, dir, [first, last]) {
  const base = rollInBase(dir, first, last);
  let recorder = null;
  const different = [];
  try {
    recorder = await loadRecorder(root);
    for await (const { plan, results } of base.designs) {
      const findings = compareDesign(results, await recorder.repeatDesign(plan));
      if (findings.length) different.push({ plan, findings });
    }
  } finally {
    await base.stop();
    await recorder?.close();
  }
  return different;
}

const count = (n) => `${n} design${n === 1 ? '' : 's'}`;

function printFindings({ plan, findings }, limit) {
  for (const { way, differences } of findings) {
    console.log(`    design ${plan.seed} (${plan.boardId}), ${way}:`);
    for (const difference of differences.slice(0, limit)) console.log(`      ${formatDifference(difference)}`);
    if (differences.length > limit) console.log(`      and ${differences.length - limit} more`);
  }
}

/** Prints the verdict on every result. Returns whether all differences are wanted. */
function report(verdicts) {
  for (const { result, designs, entry, isIntended } of verdicts) {
    const named = entry ? `${entry.ticket}: ${entry.reason}` : 'nobody has named this difference';
    const wrongNumber = entry && !isIntended ? ` (named for ${count(entry.designs)})` : '';
    console.log(`\n  ${isIntended ? 'ok  ' : 'FAIL'} ${result}: ${count(designs.length)}${wrongNumber}, ${named}`);
    for (const design of designs.slice(0, EXAMPLES)) printFindings(design, EXAMPLES);
  }
  const open = verdicts.filter((v) => !v.isIntended);
  if (!open.length) return true;
  console.log(`\nLook at one design with: npm run compare:designs -- --only=<number>`);
  console.log(`A fault? Then correct it. Wanted? Then these entries belong at the end of ${INTENDED_FILE}, with ticket and reason:\n`);
  for (const { result, designs } of open) if (designs.length) console.log(`  ${JSON.stringify({ ticket: '#', result, designs: designs.length, reason: '' })}`);
  for (const { result, designs } of open) if (!designs.length) console.log(`  Nothing differs in "${result}" any more: take its entry out`);
  return false;
}

/** The other version is from before this check. Somebody has to know that nothing is compared. */
function reportMissingRecorder(entry) {
  if (entry) console.log(`  ok   It cannot roll designs yet, nothing is compared. ${entry.ticket}: ${entry.reason}`);
  else console.log(`  FAIL It cannot roll designs, nothing can be compared. An entry for "${ALL_RESULTS}" in ${INTENDED_FILE} says that this is known`);
  return Boolean(entry);
}

async function compareWith(base, { root, only }) {
  const intended = readIntended(root);
  const intendedInBase = readIntended(base.dir);
  if (!existsSync(join(base.dir, ROLL_SCRIPT))) return reportMissingRecorder(intended.findLast((entry) => entry.result === ALL_RESULTS));
  const designs = await compareAll(root, base.dir, only ? [only, only] : [1, DESIGNS]);
  if (only) {
    for (const design of designs) {
      console.log(`\n  Steps: ${design.plan.steps.map((step) => JSON.stringify(step)).join('\n         ')}\n`);
      printFindings(design, Infinity);
    }
    console.log(designs.length ? '' : 'No difference');
    return !designs.length;
  }
  const isFine = report(judge(groupByResult(designs), { intended, intendedInBase }));
  console.log(`\n${count(DESIGNS)} compared, ${designs.length ? `${designs.length} differ` : 'no difference'}`);
  return isFine;
}

async function main() {
  const log = (line) => console.log(`[compare:designs] ${line}`);
  let base = null;
  try {
    const opts = parseCompareArgs(process.argv.slice(2));
    if (opts.help) { console.log(USAGE); return; }
    const root = process.cwd();
    base = await prepareBase(opts.base, { root, log });
    log(`Comparing the working files with ${base.name}`);
    process.exitCode = (await compareWith(base, { root, only: opts.only })) ? 0 : 1;
  } catch (err) {
    console.error(`[compare:designs] ${err.message}`);
    process.exitCode = 2;
  } finally {
    base?.remove();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
