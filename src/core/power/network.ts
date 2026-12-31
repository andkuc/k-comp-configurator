// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The voltages of all nets, from the ways the current can take: Kirchhoff's current law at every net, solved exactly

/** The way of the current through a part, from one net to another. */
export interface CurrentPath {
  readonly from: string;
  readonly to: string;
  readonly ohm: number;
  /** What is lost on the way before any current flows: the forward voltage of a diode. A source adds its voltage, so it has a negative one. */
  readonly dropV: number;
  /** A diode: nothing flows back, and nothing before its forward voltage is there. */
  readonly oneWay?: true;
  /** A MOSFET: conducts only above this voltage between two nets, gate and source. */
  readonly gate?: { readonly plus: string; readonly minus: string; readonly volts: number };
}

export type Solution =
  | { readonly voltages: ReadonlyMap<string, number>; readonly conducting: ReadonlySet<CurrentPath> }
  /** A MOSFET that switches off when it is on, and on when it is off. */
  | { readonly undecided: CurrentPath };

const GND = 'NET_GND';
/** Every net leaks a little to GND, as on a real board. So a net with no other way has a voltage, too. */
const LEAK_SIEMENS = 1e-10;
/** A diode or MOSFET keeps its state this close to its threshold: far above what rounding does, far below what the leaks do. */
const TOLERANCE_V = 1e-12;
const MAX_STEPS = 1000;

/** What lies between a net and its neighbor: a conductance, and the voltage that is lost on the way there. */
interface Link {
  readonly siemens: number;
  readonly dropV: number;
}
type Links = Map<string, Link>;

/** Two links side by side: the conductances add up, the one that conducts better has more to say about the voltage. */
function sideBySide(a: Link | undefined, b: Link): Link {
  if (!a) return b;
  const siemens = a.siemens + b.siemens;
  return { siemens, dropV: (a.siemens * a.dropV + b.siemens * b.dropV) / siemens };
}

/**
 * The voltages when all of these paths conduct. One net after the other is taken out of the circuit, the one with the fewest
 * neighbors first: links between its neighbors take its place and do the same (star-mesh transform, with three neighbors it is
 * star-delta). Then, backwards, each net is the mean of its neighbors, weighted by conductance (Millman's theorem). Nothing is
 * subtracted that is nearly the same, so a leak of 10 GΩ beside a contact of 0.1 Ω is not lost in rounding.
 */
function voltagesOf(paths: Iterable<CurrentPath>, fixed: ReadonlyMap<string, number>): Map<string, number> {
  const nets = new Map<string, Links>();
  const linksOf = (netId: string): Links => {
    if (!nets.has(netId)) nets.set(netId, new Map());
    return nets.get(netId)!;
  };
  const join = (a: string, b: string, siemens: number, dropV: number): void => {
    linksOf(a).set(b, sideBySide(linksOf(a).get(b), { siemens, dropV }));
    linksOf(b).set(a, sideBySide(linksOf(b).get(a), { siemens, dropV: -dropV }));
  };
  for (const { from, to, ohm, dropV } of paths) join(from, to, 1 / ohm, dropV);

  const voltages = new Map([[GND, 0], ...fixed]);
  const open = new Set([...nets.keys()].filter((netId) => !voltages.has(netId)));
  for (const netId of open) join(netId, GND, LEAK_SIEMENS, 0);

  const taken: Array<{ readonly netId: string; readonly links: ReadonlyArray<[string, Link]>; readonly siemens: number }> = [];
  while (open.size > 0) {
    const netId = [...open].reduce((best, id) => (linksOf(id).size < linksOf(best).size ? id : best));
    const links = [...linksOf(netId)];
    const siemens = links.reduce((sum, [, link]) => sum + link.siemens, 0);
    links.forEach(([a, toA], i) => {
      linksOf(a).delete(netId);
      for (const [b, toB] of links.slice(i + 1)) join(a, b, (toA.siemens * toB.siemens) / siemens, toB.dropV - toA.dropV);
    });
    open.delete(netId);
    taken.push({ netId, links, siemens });
  }
  for (const { netId, links, siemens } of taken.reverse()) {
    voltages.set(netId, links.reduce((sum, [neighbor, link]) => sum + link.siemens * (voltages.get(neighbor)! + link.dropV), 0) / siemens);
  }
  return voltages;
}

/** By how much the voltage is above the point from which on this path conducts. */
function spareVolts({ from, to, dropV, gate }: CurrentPath, voltages: ReadonlyMap<string, number>): number {
  const at = (netId: string): number => voltages.get(netId) ?? 0;
  return gate ? at(gate.plus) - at(gate.minus) - gate.volts : at(from) - at(to) - dropV;
}

/**
 * All voltages, and which paths conduct. Starts with every diode and MOSFET blocked and turns over one at a time: the first in
 * the list whose state does not fit the voltages. For diodes this always comes to an end, at the only solution there is
 * (Murty's rule), so they stand first and are settled again before the next MOSFET switches. Only a MOSFET that acts on its
 * own gate or source can go on forever.
 */
export function solveNetwork(paths: ReadonlyArray<CurrentPath>, fixed: ReadonlyMap<string, number>): Solution {
  const switching = [...paths.filter((p) => p.oneWay), ...paths.filter((p) => p.gate)];
  const conducting = new Set(paths.filter((p) => !p.oneWay && !p.gate));
  let undecided = switching[0];
  for (let step = 0; step < MAX_STEPS; step++) {
    const voltages = voltagesOf(conducting, fixed);
    const wrong = switching.find((path) => spareVolts(path, voltages) * (conducting.has(path) ? -1 : 1) > TOLERANCE_V);
    if (!wrong) return { voltages, conducting };
    if (!conducting.delete(wrong)) conducting.add(wrong);
    if (wrong.gate) undecided = wrong;
  }
  return { undecided };
}

export type Settled = Exclude<Solution, { readonly undecided: unknown }>;

/** The current that a path brings to one of its two nets, negative when it takes it away from there. */
export function currentMaInto(netId: string, path: CurrentPath, { voltages, conducting }: Settled): number {
  if (!conducting.has(path)) return 0;
  const forward = ((voltages.get(path.from)! - voltages.get(path.to)! - path.dropV) / path.ohm) * 1000;
  return path.to === netId ? forward : -forward;
}

/** The current through a path, in either direction. */
export const currentMaOf = (path: CurrentPath, solution: Settled): number => Math.abs(currentMaInto(path.to, path, solution));
