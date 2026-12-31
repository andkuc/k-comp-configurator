// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #208 Where the parts of a circuit lie on the Hardware canvas, and the room each of them takes
import { describe, expect, it } from 'vitest';
import { listPartBounds, placeOfPart } from '../core/circuit-part-places';
import type { CircuitPartInstance } from '../types';

const part = (more: Partial<CircuitPartInstance> = {}): CircuitPartInstance => ({ id: 'p', refDes: 'R1', partDefId: 'resistor', valueLabel: '', params: {}, pinNets: {}, ...more });

describe('the places of parts', () => {
  it('parts nobody has moved stand in two columns, in the order of the circuit', () => {
    expect([0, 1, 2, 5].map((index) => placeOfPart(part(), index))).toEqual([{ x: 960, y: 120 }, { x: 1098, y: 120 }, { x: 960, y: 214 }, { x: 1098, y: 308 }]);
    expect(placeOfPart(part({ workbenchPos: null }), 0)).toEqual({ x: 960, y: 120 });
    expect(placeOfPart(part({ workbenchPos: { x: -40, y: 900 } }), 3)).toEqual({ x: -40, y: 900 });
  });

  it('a part that stands upright takes the room of its turned box', () => {
    const at = { workbenchPos: { x: 100, y: 200 } };
    expect(listPartBounds([part(at), part({ ...at, rotation: 90 }), part({ ...at, rotation: 180 }), part()])).toEqual([
      { minX: 100, minY: 200, maxX: 204, maxY: 252 },
      { minX: 126, minY: 174, maxX: 178, maxY: 278 },
      { minX: 100, minY: 200, maxX: 204, maxY: 252 },
      { minX: 1098, minY: 214, maxX: 1202, maxY: 266 }
    ]);
  });
});
