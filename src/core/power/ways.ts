// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Follows the current through a circuit, from net to net. Which parts let it pass, and in which direction, is handed in (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance } from '../../types';

const GND = 'NET_GND';

/**
 * A part that opens and closes (by its ID) and the position it has to stand in, as `closedIn` in `part-paths.ts` counts them: 1 is a
 * relay that is on, a transistor that conducts or a button somebody presses. A signal pin of the board (by the ID of its net) is one, too: 1 is HIGH.
 */
export interface Position {
  readonly partId: string;
  readonly at: 0 | 1;
}

/** A way through one part, from the net it is entered at. `stage` is what the caller wants to know about the part. */
export interface Step<S> {
  readonly to: string | undefined;
  readonly stage: S;
  /** Only for a part that opens and closes. */
  readonly needs?: Position;
}

/** By the ID of a part: the position it stands in while the current takes a way. */
export type Positions = ReadonlyMap<string, 0 | 1>;

/** By part: the steps that are open to the current when it arrives at the net `from`. A part that is not listed lets nothing pass. */
export type StepTable<S> = Readonly<Record<string, (part: CircuitPartInstance, from: string) => ReadonlyArray<Step<S>>>>;

export interface Way<S, T> {
  readonly end: T;
  readonly stages: ReadonlyArray<S>;
  /** The net behind each of the stages. */
  readonly nets: ReadonlyArray<string>;
  readonly positions: Positions;
}

/** Whether two ways are open at the same time: no part has to stand in both of its positions for that. */
export const areOpenTogether = (a: Positions, b: Positions): boolean => [...a].every(([partId, at]) => (b.get(partId) ?? at) === at);

/** Whether everything that is open to the current in `a` is so in `b`, too. */
export const isPartOf = (a: Positions, b: Positions): boolean => [...a].every(([partId, at]) => b.get(partId) === at);

/** All steps the current can take from a net. */
export function stepsFrom<S>(circuit: CircuitDocument, steps: StepTable<S>, net: string): Array<Step<S> & { readonly to: string }> {
  return circuit.parts
    .flatMap((part) => steps[part.partDefId]?.(part, net) ?? [])
    .filter((step): step is Step<S> & { readonly to: string } => Boolean(step.to));
}

/** So many ways to one net are followed at most, so that no circuit takes too long. */
const WAYS_PER_NET = 16;

/**
 * The ways to every net that `stepsAt` leads to, the shortest first and `start` itself included. No way needs a part in both of its
 * positions. A longer way to a net is in the list only when it does without a position that each shorter one needs: it can lead on
 * where those cannot. `given` are the positions of the parts before `start`.
 */
export function walk<S>(
  start: string | undefined,
  stepsAt: (net: string) => ReadonlyArray<Step<S> & { readonly to: string }>,
  given: Positions = new Map()
): Array<Way<S, string>> {
  if (!start) return [];
  const ways: Array<Way<S, string>> = [{ end: start, stages: [], nets: [], positions: given }];
  const known = new Map<string, Positions[]>([[start, [given]]]);
  // The list grows while the loop runs: every new way is one to go on from.
  for (const { end: net, stages, nets, positions: before } of ways) {
    for (const { to, stage, needs } of stepsAt(net)) {
      if (needs && (before.get(needs.partId) ?? needs.at) !== needs.at) continue;
      const positions: Positions = needs ? new Map([...before, [needs.partId, needs.at]]) : before;
      const others = known.get(to) ?? [];
      if (others.length >= WAYS_PER_NET || others.some((other) => isPartOf(other, positions))) continue;
      known.set(to, [...others, positions]);
      ways.push({ end: to, stages: [...stages, stage], nets: [...nets, to], positions });
    }
  }
  return ways;
}

/** All ways of the current from a net. Behind GND it is at home, so none leads through that. */
export const listWays = <S>(circuit: CircuitDocument, start: string | undefined, steps: StepTable<S>, given?: Positions): Array<Way<S, string>> =>
  walk(start, (net) => (net === GND ? [] : stepsFrom(circuit, steps, net)), given);

/** The shortest way from a net to one that `arrive` accepts. */
export function findWay<S, T>(
  circuit: CircuitDocument,
  start: string | undefined,
  steps: StepTable<S>,
  arrive: (netId: string) => T | undefined
): Way<S, T> | null {
  for (const way of listWays(circuit, start, steps)) {
    const end = arrive(way.end);
    if (end !== undefined) return { ...way, end };
  }
  return null;
}
