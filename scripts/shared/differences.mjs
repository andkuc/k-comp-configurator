// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Where two pieces of JSON differ, as a list somebody can read: `nodes.0.modules.1.rotation: 0 → 90`

const isObject = (value) => value !== null && typeof value === 'object';

/** Lists of another length are one difference: behind an entry that is missing nothing would match any more. */
function canLookInside(a, b) {
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  return !Array.isArray(a) || a.length === b.length;
}

/** The order of keys is no difference, the order in a list is one. */
export function differences(before, after, path = '') {
  if (Object.is(before, after)) return [];
  if (!canLookInside(before, after)) return [{ path, before, after }];
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return keys.flatMap((key) => differences(before[key], after[key], path ? `${path}.${key}` : key));
}

function shorten(value, max) {
  const text = value === undefined ? 'nothing' : JSON.stringify(value);
  return text.length > max ? `${text.slice(0, max)}… (${Array.isArray(value) ? `${value.length} entries` : `${text.length} characters`})` : text;
}

/** What one list has and the other one has not, `null` when that is nothing. */
function entriesOnlyIn(list, other) {
  const known = new Set(other.map((entry) => JSON.stringify(entry)));
  const only = list.filter((entry) => !known.has(JSON.stringify(entry)));
  return only.length ? only : null;
}

export function formatDifference({ path, before, after }, max = 100) {
  const name = path || '(all)';
  if (Array.isArray(before) && Array.isArray(after)) {
    const [gone, added] = [entriesOnlyIn(before, after), entriesOnlyIn(after, before)];
    if (gone || added) return `${name}: ${[gone && `gone ${shorten(gone, max)}`, added && `new ${shorten(added, max)}`].filter(Boolean).join(', ')}`;
  }
  return `${name}: ${shorten(before, max)} → ${shorten(after, max)}`;
}
