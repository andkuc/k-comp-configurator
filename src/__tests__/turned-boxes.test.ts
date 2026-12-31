// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The upright rectangle around a turned module or part: Fit, obstacles, placing and wires all take it from one function (#208)
import { describe, expect, it } from 'vitest';
import { getRotatedBoxBounds, rotatePoint } from '../core/routing';

describe('getRotatedBoxBounds()', () => {
  it('the box around a turned box touches all four of its corners', () => {
    const box = { x: 30, y: -20, w: 200, h: 90 };
    const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
    for (const angle of [0, 1, 30, 45, 90, 137.5, 180, 270, 359, 360, 450, -30, -90]) {
      const corners = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]].map(([x, y]) => rotatePoint(x, y, cx, cy, angle));
      const { minX, minY, maxX, maxY } = getRotatedBoxBounds(box, angle);
      expect(minX, `${angle}°`).toBeCloseTo(Math.min(...corners.map(({ x }) => x)), 9);
      expect(minY, `${angle}°`).toBeCloseTo(Math.min(...corners.map(({ y }) => y)), 9);
      expect(maxX, `${angle}°`).toBeCloseTo(Math.max(...corners.map(({ x }) => x)), 9);
      expect(maxY, `${angle}°`).toBeCloseTo(Math.max(...corners.map(({ y }) => y)), 9);
    }
  });

  it('a quarter turn has no rounding error', () => {
    expect(getRotatedBoxBounds({ x: 0.1, y: 0.2, w: 278, h: 193 }, 270)).toEqual(getRotatedBoxBounds({ x: 0.1, y: 0.2, w: 278, h: 193 }, 90));
    expect(getRotatedBoxBounds({ x: 0, y: 0, w: 200, h: 100 }, 90)).toEqual({ minX: 50, minY: -50, maxX: 150, maxY: 150 });
  });

  it('takes the turn of the module in the box, unless another one is given', () => {
    const box = { x: 0, y: 0, w: 200, h: 100, inst: { rotation: 90 } };
    expect(getRotatedBoxBounds(box)).toEqual({ minX: 50, minY: -50, maxX: 150, maxY: 150 });
    expect(getRotatedBoxBounds(box, 0)).toEqual({ minX: 0, minY: 0, maxX: 200, maxY: 100 });
    expect(getRotatedBoxBounds({ ...box, inst: null })).toEqual({ minX: 0, minY: 0, maxX: 200, maxY: 100 });
  });
});
