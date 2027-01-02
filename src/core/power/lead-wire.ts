// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The plus or the minus wire of a battery or an adapter: it leads through fuse, switch, diode and regulator, and ends at every other part (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance, SupplyStage } from '../../types';
import { FUSE_PART_ID, getFuseModel } from './fuse';

const GND = 'NET_GND';
const FIXED_REGULATORS: Readonly<Record<string, number>> = { LM7805: 5, LM7809: 9, LM7812: 12 };

/** What leads the current from one net to another: a part of the circuit, parts of the board, or, without `stages`, a module that joins two grounds. */
export interface Link {
  readonly from: string;
  readonly to: string;
  readonly stages: ReadonlyArray<SupplyStage>;
  readonly part?: CircuitPartInstance;
}

interface LeadPart {
  /** The pins the current passes between, in its direction. */
  readonly passes: ReadonlyArray<readonly [from: string, to: string]>;
  /** Whether it passes the other way round as well. Only then it may lie in the minus wire, too. */
  readonly isTwoWay: boolean;
  readonly stageOf: (part: CircuitPartInstance) => SupplyStage;
}

/** Every part a lead may lead through. */
const LEAD_PARTS: ReadonlyMap<string, LeadPart> = new Map<string, LeadPart>([
  [FUSE_PART_ID, {
    passes: [['1', '2']], isTwoWay: true,
    stageOf: ({ refDes, params }) => {
      const { ohm, holdMa } = getFuseModel(params.fuseModel);
      return { kind: 'fuse', ref: refDes, ohm, holdMa };
    }
  }],
  ['switch', { passes: [['2', '1'], ['2', '3']], isTwoWay: true, stageOf: ({ refDes }) => ({ kind: 'switch', ref: refDes }) }],
  ['diode', {
    passes: [['A', 'K']], isTwoWay: false,
    stageOf: ({ refDes, params }) => ({ kind: 'diode', ref: refDes, dropV: Number(params.forwardVoltageV) || 0.7 })
  }],
  ['lm78xx', {
    passes: [['IN', 'OUT']], isTwoWay: false,
    stageOf: ({ refDes, params }) =>
      ({ kind: 'linear-regulator', ref: refDes, outV: FIXED_REGULATORS[String(params.regModel)] ?? 5, dropoutV: 2, quiescentMa: 5, rthKPerW: 65 })
  }]
]);

/** Without its ground a regulator does not regulate. */
const works = ({ partDefId, pinNets }: CircuitPartInstance): boolean => partDefId !== 'lm78xx' || pinNets.GND === GND;

function linksOf(part: CircuitPartInstance, pole: '+' | '-'): Link[] {
  const kind = LEAD_PARTS.get(part.partDefId);
  if (!kind || !works(part) || (pole === '-' && !kind.isTwoWay)) return [];
  const stages = [kind.stageOf(part)];
  return kind.passes.flatMap(([a, b]): Link[] => {
    const { [a]: from, [b]: to } = part.pinNets;
    if (!from || !to) return [];
    return [{ from, to, stages, part }, ...(kind.isTwoWay ? [{ from: to, to: from, stages, part }] : [])];
  });
}

/** A net with the way to it. */
export interface WirePoint {
  readonly net: string;
  readonly way: ReadonlyArray<Link>;
}

/** The shortest way to every net. None leads through a part twice, so a slide switch never joins its two outer contacts. */
function reach(links: ReadonlyArray<Link>, start: string): Map<string, ReadonlyArray<Link>> {
  const ways = new Map<string, ReadonlyArray<Link>>();
  const queue: WirePoint[] = [{ net: start, way: [] }];
  for (let here = queue.shift(); here; here = queue.shift()) {
    const { net, way } = here;
    if (ways.has(net)) continue;
    ways.set(net, way);
    for (const link of links) {
      if (link.from !== net || way.some(({ part }) => part && part === link.part)) continue;
      const next = { net: link.to, way: [...way, link] };
      // What a module joins is one point, so it comes before every part
      if (link.stages.length > 0) queue.push(next);
      else queue.unshift(next);
    }
  }
  return ways;
}

export interface Wire {
  /** Every net it gets to, with the shortest way. */
  readonly reached: ReadonlyMap<string, ReadonlyArray<Link>>;
  /**
   * The nets with a single way: only there the app knows what the current passes. Beside a second way, like a fuse next to a diode,
   * nobody knows which one it takes, so these nets and all behind them are missing here.
   */
  readonly points: ReadonlyArray<WirePoint>;
}

/** Follows the wire at the plus (`+`) or the minus (`-`) of a source. `joints` are what leads on besides the parts of the circuit. */
export function followWire(circuit: CircuitDocument, pole: '+' | '-', start: string | undefined, joints: ReadonlyArray<Link> = []): Wire {
  if (!start) return { reached: new Map(), points: [] };
  const links = [...joints, ...circuit.parts.flatMap((part) => linksOf(part, pole))];
  const reached = reach(links, start);
  const hasSecondWay = ([net, way]: readonly [string, ReadonlyArray<Link>]): boolean => {
    const last = way.at(-1);
    // Two contacts of a switch on one net are the same way, but from its two outer contacts two ways lead to the middle one
    const isLast = ({ part, from }: Link): boolean => part === last?.part && from === last?.from;
    return last !== undefined && last.stages.length > 0 && reach(links.filter((link) => !isLast(link)), start).has(net);
  };
  const unclear = new Set([...reached].filter(hasSecondWay).map(([net]) => net));
  return { reached, points: [...reached].filter(([, way]) => !way.some(({ to }) => unclear.has(to))).map(([net, way]) => ({ net, way })) };
}

/** What hangs on one of these `nets` without being passed on the way to any of the `points`: there the app stops to calculate. A capacitor carries no steady current. */
export function listPartsAt(circuit: CircuitDocument, points: ReadonlyArray<WirePoint>, nets: ReadonlySet<string>): CircuitPartInstance[] {
  const passed = new Set(points.flatMap(({ way }) => way.map(({ part }) => part)));
  return circuit.parts.filter((part) => {
    const own = new Set(Object.values(part.pinNets).filter(Boolean));
    return own.size > 1 && !passed.has(part) && !part.partDefId.startsWith('capacitor') && [...own].some((net) => nets.has(net));
  });
}

/** True when somebody can take the load off the source. */
export const hasSwitch = (stages: ReadonlyArray<SupplyStage>): boolean => stages.some(({ kind }) => kind === 'switch');
