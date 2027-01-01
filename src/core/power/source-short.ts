// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Whether a supply and its way home are joined, and by which parts (100% DOM-Free)
import type { CircuitDocument, SupplyShort } from '../../types';
import { listClosed, listShorts, type Load, type Short, type Terminals } from './connector-loads';
import { isPartOf } from './ways';

/**
 * The short circuit of a supply between `feeds` and `homes`, first one that is closed all the time. A slide switch stays where somebody
 * left it, so every position of it counts. A button, a transistor or a relay counts when it closes the way alone. Two of them at once
 * are what every half of a motor bridge could do: there the program has to take care, and the wiring is right. Not so when one of the
 * `loads` can run only while the supply is shorted, as behind a relay in the plus and one in the minus wire.
 */
export function findShort(circuit: CircuitDocument, feeds: Terminals, homes: Terminals, loads: ReadonlyArray<Load> = []): SupplyShort | null {
  const shorts = listShorts(circuit, feeds, homes);
  const withEveryRun = loads.flatMap((load) => {
    const closed = listClosed(circuit, load, feeds, homes).map((run) => shorts.filter(({ positions }) => isPartOf(positions, run.positions)));
    return closed.every((together) => together.length > 0) ? closed.flat() : [];
  });
  const slides = new Set(circuit.parts.filter((p) => p.partDefId === 'switch').map((p) => p.id));
  const isMistake = (short: Short): boolean => withEveryRun.includes(short) || [...short.positions.keys()].filter((id) => !slides.has(id)).length < 2;
  const [first] = shorts.filter(isMistake)
    .sort((a, b) => a.positions.size - b.positions.size || a.refs.length - b.refs.length);
  return first ? { refs: first.refs, isClosed: first.positions.size === 0 } : null;
}
