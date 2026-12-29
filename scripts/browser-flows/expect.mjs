// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Expectations about projects and pages: the message names the places that differ and not the whole project
import assert from 'node:assert/strict';
import { differences, formatDifference } from '../shared/differences.mjs';

const MAX_LINES = 12;

export function expectSame(now, expected) {
  const found = differences(expected, now);
  if (!found.length) return;
  const lines = found.slice(0, MAX_LINES).map((d) => `  ${formatDifference(d)}`);
  if (found.length > MAX_LINES) lines.push(`  … and ${found.length - MAX_LINES} more`);
  assert.fail(`not as expected (expected → found):\n${lines.join('\n')}`);
}

export function expectChanged(now, before, what) {
  if (!differences(before, now).length) assert.fail(`${what}: nothing has changed`);
}
