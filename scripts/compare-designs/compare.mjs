// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What of the results differs, sorted by result: `results.usbCurrent` in 214 designs. And whether somebody has named it.
import { differences } from '../shared/differences.mjs';

/** A design the app breaks on has no results. The message is what there is to compare. */
function namesToCompare(before, now) {
  if ('error' in before || 'error' in now) return ['error'];
  return Object.keys(before);
}

/**
 * Differences of one design: `{ result, way, differences }`. `way`: `built` step by step, or `opened` from the file. A result
 * only the new version knows is none, nobody could have relied on it.
 */
export function compareDesign(before, now) {
  return ['built', 'opened'].flatMap((way) => namesToCompare(before[way], now[way]).flatMap((result) => {
    const found = differences(before[way][result], now[way][result]);
    return found.length ? [{ result, way, differences: found }] : [];
  }));
}

/** Result → the designs in which it differs, `[{ plan, findings }]`. */
export function groupByResult(designs) {
  const groups = new Map();
  for (const { plan, findings } of designs) {
    for (const result of new Set(findings.map((f) => f.result))) {
      if (!groups.has(result)) groups.set(result, []);
      groups.get(result).push({ plan, findings: findings.filter((f) => f.result === result) });
    }
  }
  return new Map([...groups].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Stands for every result, when a change touches all of them or the base has no recorder. */
export const ALL_RESULTS = 'all';

const FIELDS = { ticket: 'string', result: 'string', designs: 'number', reason: 'string' };

export function checkIntendedList(list) {
  for (const entry of list) {
    const isComplete = Object.entries(FIELDS).every(([field, type]) => typeof entry[field] === type) && Object.keys(entry).length === 4;
    if (!isComplete || !/^#\d+$/.test(entry.ticket) || !entry.reason.trim()) {
      throw new Error(`intended.json: an entry needs ticket ("#123"), result, designs (a number) and reason: ${JSON.stringify(entry)}`);
    }
  }
  return list;
}

/**
 * Compares the differences with the list of those somebody wants. Entries the base has, too, are done: it was published with them.
 * Of several for one result the last one counts. Returns `[{ result, designs, entry, isIntended }]`, also for an entry nothing
 * belongs to any more.
 */
export function judge(groups, { intended, intendedInBase }) {
  const done = new Set(intendedInBase.map((entry) => JSON.stringify(entry)));
  const open = new Map(intended.filter((entry) => !done.has(JSON.stringify(entry))).map((entry) => [entry.result, entry]));
  const forAll = open.get(ALL_RESULTS) ?? null;
  open.delete(ALL_RESULTS);

  const named = [...open].map(([result, entry]) => {
    const designs = groups.get(result) ?? [];
    return { result, designs, entry, isIntended: entry.designs === designs.length };
  });
  const others = [...groups].filter(([result]) => !open.has(result));
  const seeds = new Set(others.flatMap(([, designs]) => designs.map(({ plan }) => plan.seed)));
  const isIntended = forAll?.designs === seeds.size;
  const rest = others.length || !forAll ? others : [[ALL_RESULTS, []]];
  return [...named, ...rest.map(([result, designs]) => ({ result, designs, entry: forAll, isIntended }))];
}
