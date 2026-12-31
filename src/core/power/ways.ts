// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Follows the current through a circuit, from net to net. Which parts let it pass, and in which direction, is handed in (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance } from '../../types';

const GND = 'NET_GND';

/** A way through one part, from the net it is entered at. `stage` is what the caller wants to know about the part. */
export interface Step<S> {
  readonly to: string | undefined;
  readonly stage: S;
}

/** By part: the steps that are open to the current when it arrives at the net `from`. A part that is not listed lets nothing pass. */
export type StepTable<S> = Readonly<Record<string, (part: CircuitPartInstance, from: string) => ReadonlyArray<Step<S>>>>;

export interface Way<S, T> {
  readonly end: T;
  readonly stages: ReadonlyArray<S>;
  /** The net behind each of the stages. */
  readonly nets: ReadonlyArray<string>;
}

/** All steps the current can take from a net. */
export function stepsFrom<S>(circuit: CircuitDocument, steps: StepTable<S>, net: string): Array<Step<S> & { readonly to: string }> {
  return circuit.parts
    .flatMap((part) => steps[part.partDefId]?.(part, net) ?? [])
    .filter((step): step is Step<S> & { readonly to: string } => Boolean(step.to));
}

/** The shortest way to every net that `stepsAt` leads to, the nearest first and `start` itself included. */
export function walk<S>(start: string | undefined, stepsAt: (net: string) => ReadonlyArray<Step<S> & { readonly to: string }>): Array<Way<S, string>> {
  const ways: Array<Way<S, string>> = start ? [{ end: start, stages: [], nets: [] }] : [];
  const seen = new Set([start]);
  // The list grows while the loop runs: every new net is a place to go on from.
  for (const { end: net, stages, nets } of ways) {
    for (const { to, stage } of stepsAt(net)) {
      if (seen.has(to)) continue;
      seen.add(to);
      ways.push({ end: to, stages: [...stages, stage], nets: [...nets, to] });
    }
  }
  return ways;
}

/** The shortest way to every net the current reaches. Behind GND it is at home, so no way leads through that. */
export const listWays = <S>(circuit: CircuitDocument, start: string | undefined, steps: StepTable<S>): Array<Way<S, string>> =>
  walk(start, (net) => (net === GND ? [] : stepsFrom(circuit, steps, net)));

/** The shortest way from a net to one that `arrive` accepts. */
export function findWay<S, T>(
  circuit: CircuitDocument,
  start: string | undefined,
  steps: StepTable<S>,
  arrive: (netId: string) => T | undefined
): Way<S, T> | null {
  for (const { end: net, stages, nets } of listWays(circuit, start, steps)) {
    const end = arrive(net);
    if (end !== undefined) return { end, stages, nets };
  }
  return null;
}
