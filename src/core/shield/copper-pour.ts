// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Copper Pour Engine: all zones of a board, their order and their joints (clipper2-ts Integer Paths)
import { EndType, FillRule, JoinType, inflatePaths, intersect, union, type Paths64 } from 'clipper2-ts';
import type { BoardProfile, CopperLayerId, IntUm, PointUm, ShieldCopperZone, ShieldDocument } from '../../types';
import { resolveEffectiveOutline } from './edge-cuts';
import {
  fillZone,
  isAnchored,
  liesUnderOwnPads,
  pathsOf,
  prepareFill,
  ringAreaUm2,
  toRawIslands,
  type FillInput,
  type RawIsland
} from './pour-fill';
import { contactWidthUm } from './pour-contact';
import { orderZonesForFill } from './pour-order';
import { fromPath64, growPaths64, toPath64 } from './pour-paths';

export interface ComputedPourIsland {
  readonly id: string;
  readonly zoneId: string;
  readonly netId: string;
  readonly layer: CopperLayerId;
  readonly outer: ReadonlyArray<PointUm>;
  readonly holes: ReadonlyArray<ReadonlyArray<PointUm>>;
  readonly areaMm2: number;
  /** Narrower copper is no contact with a pad, a via or a trace (#203). */
  readonly contactUm: IntUm;
}

/** A zone that has no copper at all, because zones of other nets that come before it take its room (#199). */
export interface DisplacedZone {
  readonly zoneId: string;
  readonly byZoneIds: ReadonlyArray<string>;
}

export interface ComputedCopperPourReport {
  readonly islands: ReadonlyArray<ComputedPourIsland>;
  readonly displaced: ReadonlyArray<DisplacedZone>;
  /** Every filled zone without any copper, whatever the reason: of these only the outline is left to see (#204). */
  readonly emptyZoneIds: ReadonlyArray<string>;
  readonly removedDeadIslands: number;
  readonly totalAreaMm2: number;
}

/** The pour that covers the whole board on this layer; a zone drawn by hand is none, however large it is. */
export function findGndBoardPour(doc: ShieldDocument, layer?: CopperLayerId): ShieldCopperZone | null {
  return doc.zones.find((z) => !z.polygon && z.netId === 'NET_GND' && (!layer || z.layer === layer)) ?? null;
}

/** Shape of a zone: as drawn by hand, or the board as it is now. */
export function getZonePolygonUm(doc: ShieldDocument, zone: ShieldCopperZone): ReadonlyArray<PointUm> {
  return zone.polygon ?? resolveEffectiveOutline(doc).outline.polygon;
}

/**
 * Creates a standard GND board pour for the active design rules (`fab-standard-2layer` vs `lab-cnc-mill`). It has no
 * shape of its own, so it follows the outline. Computed islands are never serialized into `ShieldDocument`.
 */
export function createDefaultGndZone(
  doc: ShieldDocument,
  layer: CopperLayerId = 'B.Cu'
): ShieldCopperZone {
  const r = doc.rules;
  return {
    id: `zone_gnd_${layer === 'F.Cu' ? 'top' : 'bot'}`,
    netId: 'NET_GND',
    layer,
    priority: 0,
    clearanceUm: Math.max(r.minClearanceUm, r.profileId === 'lab-cnc-mill' ? 450 : 250),
    thermalRelief: true,
    thermalSpokeWidthUm: Math.max(r.minTraceWidthUm, r.profileId === 'lab-cnc-mill' ? 600 : 350),
    thermalGapUm: Math.max(r.minClearanceUm, r.profileId === 'lab-cnc-mill' ? 450 : 300),
    removeDeadCopper: true
  };
}

const toMm2 = (um2: number): number => Number((um2 / 1_000_000).toFixed(2));
/** Smaller pieces are manufacturing slivers. */
const MIN_ISLAND_UM2 = 250_000;
const isSliver = (isl: RawIsland): boolean => ringAreaUm2(isl) < MIN_ISLAND_UM2;
const overlap = (a: RawIsland, b: RawIsland): boolean => intersect(pathsOf([a]), pathsOf([b]), FillRule.NonZero).length > 0;

interface FilledZone {
  readonly zone: ShieldCopperZone;
  readonly islands: ReadonlyArray<RawIsland>;
}

const onOneLayer = (a: ShieldCopperZone, b: ShieldCopperZone): boolean => a.layer === b.layer;
/** Zones that are one piece of copper where they meet. */
const areSisters = (a: ShieldCopperZone, b: ShieldCopperZone): boolean => a !== b && onOneLayer(a, b) && a.netId === b.netId;

/** The room that each earlier zone of another net on this layer takes: its copper and the larger clearance of the two. */
function roomOfForeignPours(doc: ShieldDocument, zone: ShieldCopperZone, filled: ReadonlyArray<FilledZone>): Array<{ zoneId: string; room: Paths64 }> {
  return filled
    .filter((f) => onOneLayer(f.zone, zone) && f.zone.netId !== zone.netId && f.islands.length > 0)
    .map((f) => {
      const gapUm = Math.max(doc.rules.minClearanceUm, zone.clearanceUm, f.zone.clearanceUm);
      return { zoneId: f.zone.id, room: growPaths64(pathsOf(f.islands), gapUm) };
    });
}

/** Zones of one net reach this far into each other, so that rounding never leaves a crack between them. */
const JOINT_UM = 10;

/** Inside the shape of an earlier zone of the same net only that one decides on clearance and thermal reliefs, as in KiCad (#202). */
function shapesOfEarlierSisters(doc: ShieldDocument, zone: ShieldCopperZone, order: ReadonlyArray<ShieldCopperZone>): Paths64 {
  return order
    .slice(0, order.indexOf(zone))
    .filter((z) => areSisters(z, zone))
    .flatMap((z) => inflatePaths(union([toPath64(getZonePolygonUm(doc, z))], FillRule.NonZero), -JOINT_UM, JoinType.Miter, EndType.Polygon));
}

/**
 * The islands that a pad, a via or a trace of the net reaches, also by way of other zones of the net (#202). Of those that
 * come later only their shape is known yet, without the zones in between; `joinSisters` looks at the result again.
 */
function withoutDeadIslands(
  input: FillInput,
  zone: ShieldCopperZone,
  islands: ReadonlyArray<RawIsland>,
  sistersOf: () => ReadonlyArray<RawIsland>
): ReadonlyArray<RawIsland> {
  if (!zone.removeDeadCopper) return islands;
  const live = new Set(islands.filter((isl) => isAnchored(input, zone, isl)));
  const sisters = live.size === islands.length ? [] : sistersOf();
  if (sisters.length === 0) return islands.filter((isl) => live.has(isl));
  const pieces = toRawIslands(pathsOf([...islands, ...sisters])).filter((piece) => isAnchored(input, zone, piece));
  return islands.filter((isl) => live.has(isl) || pieces.some((piece) => overlap(piece, isl)));
}

interface JoinedIsland {
  /** The one that the piece belongs to. */
  readonly zone: ShieldCopperZone;
  readonly isl: RawIsland;
  readonly members: ReadonlyArray<ShieldCopperZone>;
}

/**
 * One piece of copper from zones of one net that meet: counted once, and no hole of one is cut out of the other in the
 * Gerber file. The piece belongs to the zone that comes last, a board pour if there is one. Zones that do not touch stay apart.
 */
function joinSisters(input: FillInput, parts: ReadonlyArray<FilledZone>): { islands: JoinedIsland[]; removedDead: number } {
  if (parts.length === 1) return { islands: parts[0].islands.map((isl) => ({ zone: parts[0].zone, isl, members: [parts[0].zone] })), removedDead: 0 };
  const islands: JoinedIsland[] = [];
  let removedDead = 0;
  for (const isl of toRawIslands(parts.flatMap((p) => pathsOf(p.islands)))) {
    if (isSliver(isl)) continue;
    const members = parts.filter((p) => p.islands.some((part) => overlap(isl, part))).map((p) => p.zone);
    const zone = members[members.length - 1];
    if (members.every((z) => z.removeDeadCopper) && !isAnchored(input, zone, isl)) removedDead++;
    else islands.push({ zone, isl, members });
  }
  return { islands, removedDead };
}

/**
 * Deterministically computes all copper pour polygons (with clearances, cutouts, copper keep-outs, thermal relief spokes
 * and optional dead-copper removal) using Clipper2 integer arithmetic. Zones of different nets never share copper: each one
 * leaves room for those that come before it (`orderZonesForFill`, #199). Zones of one net are one piece where they meet (#202).
 */
export function computeShieldCopperPours(
  doc: ShieldDocument,
  board: BoardProfile
): ComputedCopperPourReport {
  const order = orderZonesForFill(doc.zones).filter((z) => z.poured !== false);
  const input = order.length > 0 ? prepareFill(doc, board) : null;
  if (!input || input.boardInset.length === 0) return { islands: [], displaced: [], emptyZoneIds: order.map((z) => z.id), removedDeadIslands: 0, totalAreaMm2: 0 };

  const filled: FilledZone[] = [];
  const displaced: DisplacedZone[] = [];
  let removedDeadIslands = 0;
  const fill = (zone: ShieldCopperZone, rooms: ReadonlyArray<{ room: Paths64 }>): RawIsland[] =>
    fillZone(input, zone, getZonePolygonUm(doc, zone), [...rooms.flatMap((f) => f.room), ...shapesOfEarlierSisters(doc, zone, order)]);

  for (const zone of order) {
    const foreign = roomOfForeignPours(doc, zone, filled);
    const later = order.slice(order.indexOf(zone) + 1).filter((z) => areSisters(z, zone));
    const sistersOf = (): RawIsland[] => [
      ...filled.filter((f) => areSisters(f.zone, zone)).flatMap((f) => f.islands),
      ...later.flatMap((z) => fill(z, roomOfForeignPours(doc, z, filled)))
    ];
    const hasSisters = order.some((z) => areSisters(z, zone));
    const liveOf = (all: ReadonlyArray<RawIsland>): ReadonlyArray<RawIsland> => withoutDeadIslands(input, zone, all, sistersOf);

    const all = fill(zone, foreign).filter((isl) => hasSisters || !isSliver(isl));
    const live = liveOf(all);
    removedDeadIslands += all.length - live.length;
    const islands = foreign.length > 0 ? live.filter((isl) => !liesUnderOwnPads(input, zone, isl)) : live;
    filled.push({ zone, islands });

    if (foreign.length > 0 && islands.every(isSliver)) {
      const alone = pathsOf(liveOf(fill(zone, []).filter((isl) => !isSliver(isl))));
      const byZoneIds = foreign.filter((f) => intersect(alone, f.room, FillRule.NonZero).length > 0).map((f) => f.zoneId);
      if (byZoneIds.length > 0) displaced.push({ zoneId: zone.id, byZoneIds });
    }
  }

  const groups = order.filter((zone, n) => !order.slice(0, n).some((z) => areSisters(z, zone)));
  const islands = groups.flatMap((first) => {
    const joined = joinSisters(input, filled.filter((f) => f.zone === first || areSisters(f.zone, first)));
    removedDeadIslands += joined.removedDead;
    return joined.islands;
  });
  // A piece can come from several zones of a net, so the narrowest spokes among them count
  const contactOf = (zone: ShieldCopperZone): IntUm => Math.min(...order.filter((z) => z === zone || areSisters(z, zone)).map((z) => contactWidthUm(doc.rules, z)));
  const report = islands.map(({ zone, isl }, n): ComputedPourIsland => ({
    id: `isl_${zone.id}_${n}`,
    zoneId: zone.id,
    netId: zone.netId,
    layer: zone.layer,
    outer: fromPath64(isl.outer),
    holes: isl.holes.map(fromPath64),
    areaMm2: toMm2(ringAreaUm2(isl)),
    contactUm: contactOf(zone)
  }));
  return {
    islands: report,
    displaced,
    emptyZoneIds: order.filter((z) => !islands.some((i) => i.members.includes(z))).map((z) => z.id),
    removedDeadIslands,
    totalAreaMm2: Number(report.reduce((sum, i) => sum + i.areaMm2, 0).toFixed(2))
  };
}
