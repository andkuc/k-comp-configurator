// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Mobile UI Audit (`npm run audit:mobile`, #83): drives a local Chrome/Edge over the DevTools
// protocol through the docs/MOBILE_UI_CONCEPT.md §1 viewport matrix and reports overflow, unreachable or clipped
// controls, overlaps, small tap targets, small form fonts under touch and the reachability of the workspace switch.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveApp } from './browser/app-server.mjs';
import { findChrome, launchChrome } from './browser/chrome.mjs';
import { CdpPage } from './browser/page.mjs';
import { prepareGroup, runScenario } from './mobile-audit/driver.mjs';
import { THRESHOLDS, auditExitCode, diffReports, formatDiff, formatScenarioLine, formatSummary, summarize } from './mobile-audit/evaluate.mjs';
import { isKnownList, knownAsBaseline, knownFromReport, validateKnownList } from './mobile-audit/known.mjs';
import { LANGS, THEMES, buildScenarioGroups } from './mobile-audit/scenarios.mjs';

export const REPORT_SCHEMA = 'kcomp-mobile-audit/1';
export const DEFAULT_OUT_DIR = 'mobile-audit-report';
export const DEFAULT_PRESET = 'driver_license';
/** Checked-in list of known violations, recorded on Linux like the CI job that uses it (#122). */
export const KNOWN_FILE = 'scripts/mobile-audit/known-violations.json';

const USAGE = `Usage: npm run audit:mobile -- [options]

Runs the mobile viewport matrix (docs/MOBILE_UI_CONCEPT.md §1) in a local Chrome or Edge and writes
<out>/report.json plus one screenshot per scenario. Scenario ids look like 360x640/board or 844x390/menu.de.

  --only=<regex>        Only scenarios whose id matches, e.g. --only="menu|topbar" or --only=^390x844/
  --strict              Exit 1 on any violation (with --baseline: only on regressions) or skipped scenario
  --baseline=<file>     Compare with an earlier report (regressions, fixes, changed sizes and screenshots).
                        Every run overwrites <out>/report.json: copy the baseline first, e.g. to
                        ${DEFAULT_OUT_DIR}/baseline.json
                        Also takes the list of known violations, as in CI: ${KNOWN_FILE}
                        With --strict, a listed violation that no longer occurs fails too (remove it)
  --write-known=<file>  Write the violations of this run as such a list; entries of scenarios outside this run
                        stay. The checked-in list has to come from Linux (fonts move single violations)
  --from-report=<file>  Compare or write an existing report.json (e.g. from the CI artifact) without a browser run
  --out=<dir>           Output folder (default: ${DEFAULT_OUT_DIR}/, git-ignored)
  --url=<url>           Audit a running server instead of reusing :5173 or starting Vite
  --chrome=<path>       Browser executable (default: CHROME_PATH, then Chrome, then Edge)
  --lang=<list>         Comma-separated UI languages (${LANGS.join(', ')}; default en)
  --theme=<list>        Comma-separated themes (${THEMES.join(', ')}; default dark)
  --preset=<id|none>    Lab preset loaded before measuring (default ${DEFAULT_PRESET}; none = empty project)
  --no-screenshots      Skip the PNG files
  --list                Print the scenario ids and exit
  --help                Show this help`;

function listValue(raw, allowed, flag) {
  const values = raw.split(',').map((v) => v.trim().toLowerCase()).filter(Boolean);
  const bad = values.filter((v) => !allowed.includes(v));
  if (bad.length || !values.length) throw new Error(`${flag} accepts ${allowed.join(', ')} (got "${raw}")`);
  return [...new Set(values)];
}

export function parseAuditArgs(argv) {
  const opts = {
    only: null, strict: false, baseline: null, writeKnown: null, fromReport: null, out: DEFAULT_OUT_DIR, url: null, chrome: null,
    langs: ['en'], themes: ['dark'], preset: DEFAULT_PRESET, screenshots: true, list: false, help: false
  };
  for (const arg of argv) {
    const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : '';
    if (arg === '--strict') opts.strict = true;
    else if (arg === '--list') opts.list = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--no-screenshots') opts.screenshots = false;
    else if (arg.startsWith('--only=')) opts.only = new RegExp(value);
    else if (arg.startsWith('--baseline=')) opts.baseline = value;
    else if (arg.startsWith('--write-known=')) opts.writeKnown = value;
    else if (arg.startsWith('--from-report=')) opts.fromReport = value;
    else if (arg.startsWith('--out=')) opts.out = value;
    else if (arg.startsWith('--url=')) opts.url = value;
    else if (arg.startsWith('--chrome=')) opts.chrome = value;
    else if (arg.startsWith('--lang=')) opts.langs = listValue(value, LANGS, '--lang');
    else if (arg.startsWith('--theme=')) opts.themes = listValue(value, THEMES, '--theme');
    else if (arg.startsWith('--preset=')) opts.preset = value === 'none' ? null : value;
    else throw new Error(`Unknown option "${arg}" (see --help)`);
  }
  return opts;
}

/** Runs every group on one page and returns the finished report (without writing it). */
async function runAudit(opts, groups, { root, log }) {
  const chromePath = findChrome(opts.chrome);
  const app = await resolveApp({ url: opts.url, root, log });
  let chrome = null;
  let page = null;
  const cleanup = async () => {
    page?.close();
    await chrome?.close().catch(() => {});
    await app.close().catch(() => {});
  };
  const onSigint = () => { void cleanup().finally(() => process.exit(130)); };
  process.once('SIGINT', onSigint);
  try {
    chrome = await launchChrome(chromePath);
    log(`Browser: ${chrome.version} (${chromePath})`);
    page = await CdpPage.open(chrome.port);
    const errors = [];
    page.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Animation.enable');
    await page.send('Animation.setPlaybackRate', { playbackRate: 10 });

    const outDir = resolve(root, opts.out);
    const shotDir = join(outDir, 'screenshots');
    mkdirSync(outDir, { recursive: true });
    rmSync(shotDir, { recursive: true, force: true });
    if (opts.screenshots) mkdirSync(shotDir, { recursive: true });

    const scenarios = [];
    for (const group of groups) {
      try {
        await prepareGroup(page, group, { url: app.url, preset: opts.preset });
      } catch (err) {
        for (const s of group.scenarios) {
          const message = `page setup failed: ${err.message}`;
          const result = { id: s.id, size: s.size.id, view: s.view.id, lang: s.lang, theme: s.theme, layout: s.layout, touch: s.size.touch,
            skipped: message, counts: {}, violations: [{ kind: 'page-error', sel: null, message }], screenshot: null };
          scenarios.push(result);
          log(formatScenarioLine(result));
        }
        continue;
      }
      for (const s of group.scenarios) {
        const result = await runScenario(page, s, { screenshotDir: opts.screenshots ? shotDir : null, errors });
        scenarios.push(result);
        log(formatScenarioLine(result));
      }
    }
    return {
      schema: REPORT_SCHEMA,
      createdAt: new Date().toISOString(),
      url: app.url,
      browser: chrome.version,
      node: process.version,
      platform: process.platform,
      options: { only: opts.only ? opts.only.source : null, langs: opts.langs, themes: opts.themes, preset: opts.preset },
      thresholds: THRESHOLDS,
      summary: summarize(scenarios),
      scenarios
    };
  } finally {
    process.removeListener('SIGINT', onSigint);
    await cleanup();
  }
}

const allScenarioIds = () => buildScenarioGroups({ langs: LANGS, themes: THEMES }).flatMap((g) => g.scenarios.map((s) => s.id));

function readReport(file) {
  const report = JSON.parse(readFileSync(file, 'utf-8'));
  if (report.schema !== REPORT_SCHEMA) throw new Error(`${file} is no ${REPORT_SCHEMA} report`);
  return { ...report, summary: summarize(report.scenarios) };
}

/** Reads a list of known violations; throws when it is broken or names scenarios that do not exist. */
export function readKnownList(file) {
  const list = JSON.parse(readFileSync(file, 'utf-8'));
  const problems = validateKnownList(list, allScenarioIds());
  if (problems.length) throw new Error(`${file}:\n  ${problems.join('\n  ')}`);
  return list;
}

function writeKnownList(file, report) {
  const list = knownFromReport(report, existsSync(file) ? readKnownList(file) : null);
  writeFileSync(file, `${JSON.stringify(list, null, 2)}\n`, 'utf-8');
  console.log(`Known violations: ${file} (${list.violations.length} entries)`);
}

/** `--baseline`: an earlier report or the list of known violations, told apart by their schema. */
function readBaseline(opts, root, reportFile) {
  const file = resolve(root, opts.baseline);
  if (file === reportFile && !opts.fromReport) {
    throw new Error(`--baseline=${opts.baseline} would be overwritten by this run; copy it first (e.g. to ${DEFAULT_OUT_DIR}/baseline.json)`);
  }
  if (!existsSync(file)) throw new Error(`--baseline=${opts.baseline} not found`);
  return isKnownList(JSON.parse(readFileSync(file, 'utf-8'))) ? readKnownList(file) : readReport(file);
}

async function main() {
  const root = process.cwd();
  const fail = (err) => { console.error(`[audit:mobile] ${err.message}`); process.exit(2); };
  let opts;
  try {
    opts = parseAuditArgs(process.argv.slice(2));
  } catch (err) {
    fail(err);
  }
  if (opts.help) { console.log(USAGE); return; }
  const groups = buildScenarioGroups({ langs: opts.langs, themes: opts.themes, only: opts.only });
  const count = groups.reduce((n, g) => n + g.scenarios.length, 0);
  if (opts.list) { for (const g of groups) for (const s of g.scenarios) console.log(s.id); return; }
  if (!count) { console.error('[audit:mobile] --only matches no scenario (see --list)'); process.exit(2); }

  const reportFile = join(resolve(root, opts.out), 'report.json');
  const log = (line) => console.log(line);
  let baseline = null;
  let report;
  try {
    if (opts.baseline) baseline = readBaseline(opts, root, reportFile);
    if (opts.fromReport) {
      report = readReport(resolve(root, opts.fromReport));
    } else {
      log(`[audit:mobile] ${count} scenario(s) in ${groups.length} page load(s)`);
      report = await runAudit(opts, groups, { root, log });
    }
  } catch (err) {
    fail(err);
  }
  const known = Boolean(baseline) && isKnownList(baseline);
  const diff = baseline ? diffReports(known ? knownAsBaseline(baseline, report) : baseline, report) : null;
  if (diff && !opts.fromReport) report.baseline = { file: opts.baseline, createdAt: baseline.createdAt ?? null, regressions: diff.regressions.length, fixed: diff.fixed.length };
  if (!opts.fromReport) writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');

  console.log(`\n${formatSummary(report.summary)}`);
  if (diff) console.log(`\nCompared with ${opts.baseline}:\n${formatDiff(diff, { knownFile: known ? opts.baseline : null })}`);
  console.log(`\nReport: ${opts.fromReport || reportFile}`);
  process.exitCode = auditExitCode(report, { strict: opts.strict, diff, known });
  if (opts.writeKnown) {
    try {
      writeKnownList(resolve(root, opts.writeKnown), report);
    } catch (err) {
      console.error(`[audit:mobile] --write-known: ${err.message}`);
      process.exitCode ||= 2;
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
