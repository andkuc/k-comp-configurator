// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #254: tests that wait take longer on a busy computer, but they do not fail
import { expect, it } from 'vitest';
import { until, WAIT_MS } from './helpers/waiting';

it('waits longer than the second Vitest gives, and gives what was found', async () => {
  const start = performance.now();
  const late = await until(() => {
    expect(performance.now() - start).toBeGreaterThan(1_200);
    return 'here';
  });
  expect(late).toBe('here');
});

it('gives up before the test does, so the failure names what is missing', ({ task }) => {
  expect(WAIT_MS).toBeLessThan(task.timeout);
});
