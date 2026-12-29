// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// JSON for people: what fits on one line stays on one, so a list of 50 pins is 50 lines and a change of one pin is one line.

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** `[open, parts, close]` of a list or an object, `null` for a plain value. The order of keys means nothing, so it is always the same. */
function partsOf(value: Json, write: (inner: Json) => string): [string, string[], string] | null {
  if (Array.isArray(value)) return ['[', value.map(write), ']'];
  if (value === null || typeof value !== 'object') return null;
  return ['{', Object.keys(value).sort().map((key) => `${JSON.stringify(key)}: ${write(value[key])}`), '}'];
}

function onOneLine(value: Json): string {
  const found = partsOf(value, onOneLine);
  if (!found) return JSON.stringify(value);
  const [open, parts, close] = found;
  if (!parts.length) return open + close;
  const gap = open === '{' ? ' ' : '';
  return open + gap + parts.join(', ') + gap + close;
}

function lines(value: Json, width: number, indent: string): string {
  const line = onOneLine(value);
  const inner = `${indent}  `;
  const found = indent.length + line.length > width ? partsOf(value, (v) => lines(v, width, inner)) : null;
  if (!found?.[1].length) return line;
  const [open, parts, close] = found;
  return `${open}\n${parts.map((part) => inner + part).join(',\n')}\n${indent}${close}`;
}

export function jsonText(value: unknown, width = 150): string {
  return `${lines(JSON.parse(JSON.stringify(value)) as Json, width, '')}\n`;
}
