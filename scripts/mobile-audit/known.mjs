// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Mobile audit (#122): the checked-in list of known violations (`known-violations.json`), selectors only. CI compares
// every run with it: a new violation fails, and so does an entry that no longer occurs, so the list only shrinks.
import { VIOLATION_KINDS } from './evaluate.mjs';

export const KNOWN_SCHEMA = 'kcomp-mobile-audit-known/1';

/** Page errors and skipped scenarios are never accepted as known. */
const LISTABLE_KINDS = VIOLATION_KINDS.filter((k) => k !== 'page-error');

const ordinal = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const entryKey = (e) => `${e.kind}|${e.sel ?? ''}`;

export function isKnownList(data) {
  return data?.schema === KNOWN_SCHEMA;
}

/**
 * Problems of a list (empty = valid). `scenarioIds` are all ids the matrix can produce: an id of a renamed view would
 * otherwise stay in the list forever, because no run ever checks it.
 */
export function validateKnownList(list, scenarioIds) {
  if (!isKnownList(list) || !Array.isArray(list.violations)) return [`expected a ${KNOWN_SCHEMA} list with "violations"`];
  const known = new Set(scenarioIds);
  const seen = new Set();
  const problems = [];
  for (const e of list.violations) {
    const name = `${e.kind} ${e.sel ?? '(page)'}`;
    if (!LISTABLE_KINDS.includes(e.kind)) problems.push(`${name}: this kind cannot be listed`);
    if (e.sel !== null && typeof e.sel !== 'string') problems.push(`${name}: "sel" must be a selector or null`);
    if (seen.has(entryKey(e))) problems.push(`${name}: listed twice, merge the scenarios`);
    seen.add(entryKey(e));
    if (!Array.isArray(e.scenarios) || !e.scenarios.length) problems.push(`${name}: no scenarios, remove the entry`);
    else for (const id of new Set(e.scenarios)) if (!known.has(id)) problems.push(`${name}: unknown scenario ${id}`);
  }
  return problems;
}

/**
 * The list as a baseline for `diffReports`: one entry per scenario of the run. A scenario the list does not name has no
 * known violations; listed scenarios outside the run (`--only`, `--theme`) are left alone.
 */
export function knownAsBaseline(list, report) {
  const byId = new Map(report.scenarios.map((s) => [s.id, []]));
  for (const { kind, sel, scenarios } of list.violations) for (const id of scenarios) byId.get(id)?.push({ kind, sel });
  return { scenarios: [...byId].map(([id, violations]) => ({ id, violations })) };
}

/**
 * Builds the list from a finished run. Entries of `previous` survive for scenarios the run did not cover. A violation
 * that occurs twice in one scenario names that scenario twice.
 */
export function knownFromReport(report, previous = null) {
  const blocked = report.scenarios.filter((s) => s.skipped || s.violations.some((v) => !LISTABLE_KINDS.includes(v.kind)));
  if (blocked.length) throw new Error(`skipped scenarios and page errors cannot be listed: ${blocked.map((s) => s.id).join(', ')}`);
  const entries = new Map();
  const add = (kind, sel, id) => {
    const e = { kind, sel: sel ?? null, scenarios: [] };
    if (!entries.has(entryKey(e))) entries.set(entryKey(e), e);
    entries.get(entryKey(e)).scenarios.push(id);
  };
  const covered = new Set(report.scenarios.map((s) => s.id));
  for (const e of previous?.violations || []) for (const id of e.scenarios) if (!covered.has(id)) add(e.kind, e.sel, id);
  for (const s of report.scenarios) for (const v of s.violations) add(v.kind, v.sel, s.id);
  const violations = [...entries.values()].sort((a, b) =>
    VIOLATION_KINDS.indexOf(a.kind) - VIOLATION_KINDS.indexOf(b.kind) || ordinal(entryKey(a), entryKey(b)));
  for (const e of violations) e.scenarios.sort(ordinal);
  return { schema: KNOWN_SCHEMA, platform: report.platform, browser: report.browser, violations };
}
