// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The numbers check-boundaries.mjs keeps down: one limit per rule for all code, and baselines.json with what was above it when the
// rule came. A listed number may only shrink, and the list says exactly what is there: with a number that is too high, the code could
// grow back up to it. Unit-tested in baselines.test.mjs.
import { MARKUP_KINDS } from './markup-rules.mjs';

export const BASELINES_FILE = 'scripts/baselines.json';

/** `counts`: what the number is, `todo`: what to do when it is too high. The key is a file, for branches `file#outer.inner`. */
export const RULES = {
  lines: { tag: 'LOC', limit: 550, counts: 'lines', todo: 'split it' },
  complexity: { tag: 'COMPLEXITY', limit: 25, counts: 'branches', todo: 'move a part of it into a function of its own' },
  ...Object.fromEntries(Object.entries(MARKUP_KINDS).map(([kind, says]) => [`markup.${kind}`, { tag: 'MARKUP', limit: 0, ...says }]))
};

/** Compares `measured`, rule → key → `{ value, at }`, with the list, rule → key → number. Returns the errors. */
export function judgeNumbers(measured, list) {
  const errors = [];
  for (const [rule, { tag, limit, counts, todo }] of Object.entries(RULES)) {
    for (const [key, { value, at }] of Object.entries(measured[rule] ?? {})) {
      const listed = list[rule]?.[key];
      const where = `[${tag}] ${key}${at ? ` (${at})` : ''}`;
      if (listed === undefined && value > limit) {
        errors.push(`${where} has ${value} ${counts} (limit: ${limit}); ${todo}. Only renamed or moved? Then rename its entry in ${BASELINES_FILE}`);
      } else if (value > listed) {
        errors.push(`${where} grew from ${listed} to ${value} ${counts}; ${todo}`);
      }
    }
  }
  const exact = lowered(measured, list);
  for (const { rule, key, value } of entriesOf(list)) {
    const now = exact[rule]?.[key];
    if (now === value) continue;
    const { limit, counts } = RULES[rule];
    const is = now === undefined ? `is within the limit of ${limit} ${counts}, or gone` : `is down to ${now} ${counts}`;
    errors.push(`[BASELINES] ${key} ${is}, but ${BASELINES_FILE} says ${value}; "npm run check:arch -- --lower" corrects the list`);
  }
  return errors;
}

/** The list with every number as low as the code is by now. It never gets a new entry or a higher number. */
export function lowered(measured, list) {
  const rules = Object.entries(list).map(([rule, entries]) => [rule, Object.fromEntries(Object.entries(entries)
    .map(([key, value]) => [key, Math.min(value, measured[rule]?.[key]?.value ?? 0)])
    .filter(([, value]) => value > RULES[rule].limit))]);
  return Object.fromEntries(rules.filter(([, entries]) => Object.keys(entries).length));
}

/** `[{ rule, key, file, value }]` */
export const entriesOf = (list) => Object.entries(list).flatMap(([rule, entries]) =>
  Object.entries(entries).map(([key, value]) => ({ rule, key, file: key.split('#')[0], value })));

/** The list in a text, or null when there is none this version understands: it is missing in a commit from before the list. */
export function parseList(text) {
  const list = text === null ? null : JSON.parse(text);
  const isList = list && Object.entries(list).every(([rule, entries]) => rule in RULES && Object.values(entries).every(Number.isInteger));
  return isList ? list : null;
}

export const formatList = (list) => `${JSON.stringify(list, null, 2)}\n`;
