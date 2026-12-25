// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Everything the Section View Draws, Computed Once per Change of the Design: Solids, Side Views, Parts, Tight Spots, Stops & Heights
import {
  buildAirGapMap,
  buildShieldSolids,
  commonLabel,
  computeSideView,
  cutRangeUm,
  findCutStops,
  findPlanLevels,
  findTightSpots,
  gapAtCellUm,
  makeCutLine,
  solidBoundsUm,
  type AirGapMap,
  type ComputedPourIsland,
  type CutAxis,
  type CutLine,
  type CutStop,
  type Interval,
  type PlanLevel,
  type ResolvedPad,
  type ShieldSectionScene,
  type ShieldSolid,
  type Silhouette,
  type TightSpot
} from '../../../../core/shield';
import type { BoardProfile, ComponentDef, MechanicalAssemblyIR, ShieldDocument, ShieldOutlineRectUm } from '../../../../types';

/** Gaps up to this size are in the list, in the ribbon and in the map. */
export const TIGHT_LIMIT_UM = 2_500;
/** Closer than this is a finding of the pre-flight check. */
export const CLOSE_LIMIT_UM = 500;
/** Two surfaces that lie on each other in the model. Copper alone makes 35 µm, and no height is known that well. */
export const TOUCH_UM = 50;
/** Two tight spots closer than this are at the same place. */
export const SAME_SPOT_UM = 1_000;
/** The plan above everything lies this far above the highest part. */
const ABOVE_ALL_UM = 1_000;
/** What is shown below the lower board: its solder joints, but not the whole length of its screws. */
const BELOW_BOARD_UM = 3_000;
const BELOW_SHIELD_UM = 500;
/** A longer common name is cut down to its first word in the picture. */
const MAX_SHORT_NAME = 16;

/** Solids that belong together: one name, one frame. Copper has none, it is part of its board. */
export interface CutPart {
  readonly id: string;
  readonly board: 'base' | 'shield';
  readonly kind: 'board' | 'header' | 'part';
  /** For the picture. */
  readonly name: string;
  /** With value or model. */
  readonly title: string;
  readonly bounds: ShieldOutlineRectUm;
  readonly z0Um: number;
  readonly z1Um: number;
  /** The part itself without its leads and sockets; its name goes there. */
  readonly main?: ShieldOutlineRectUm & { readonly topUm: number };
}

export interface CutModel {
  readonly scene: ShieldSectionScene;
  readonly boardName: string;
  readonly parts: ReadonlyArray<CutPart>;
  partOf(solid: ShieldSolid): CutPart | undefined;
  readonly pads: ReadonlyArray<ResolvedPad>;
  netLabel(netId: string | undefined): string;
  readonly map: AirGapMap;
  readonly spots: ReadonlyArray<TightSpot>;
  readonly stops: Readonly<Record<CutAxis, ReadonlyArray<CutStop>>>;
  readonly ribbon: Readonly<Record<CutAxis, ReadonlyArray<RibbonMark>>>;
  readonly sides: Readonly<Record<CutAxis, ReadonlyArray<Silhouette<ShieldSolid>>>>;
  readonly levels: ReadonlyArray<PlanLevel>;
  /** Heights of the picture; its upper end is above everything. */
  readonly zRangeUm: Interval;
  /** Positions of the line in each direction. */
  readonly range: Readonly<Record<CutAxis, Interval>>;
  /** Extent along the line: of the Shield, and of both boards. */
  readonly along: Readonly<Record<CutAxis, { readonly shield: Interval; readonly all: Interval }>>;
}

/** Smallest gap between two positions of the line: a coloured mark beside grip A. */
export interface RibbonMark {
  readonly fromUm: number;
  readonly toUm: number;
  readonly gapUm: number;
}

export interface CutModelInput {
  readonly board: BoardProfile;
  readonly doc: ShieldDocument;
  readonly assembly: MechanicalAssemblyIR;
  readonly pours: ReadonlyArray<ComputedPourIsland>;
  readonly pads: ReadonlyArray<ResolvedPad>;
  readonly components: ReadonlyArray<ComponentDef>;
}

function unite(a: ShieldOutlineRectUm, b: ShieldOutlineRectUm): ShieldOutlineRectUm {
  return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}

const FLAT_COPPER: ReadonlySet<ShieldSolid['kind']> = new Set(['copper', 'plating', 'fill']);

/** Bodies on the base board are single solids whose label begins with the component: "C11_S (47µ) Cap Metal Top". */
function partKey(o: ShieldSolid): string {
  if (o.kind === 'board') return `board:${o.board}`;
  if (o.board === 'base' && !o.mating) return `base:${(o.label ?? o.ownerId).split(' ')[0]}`;
  return o.ownerId;
}

function nameOf(solids: ReadonlyArray<ShieldSolid>, input: CutModelInput): Pick<CutPart, 'kind' | 'name' | 'title'> {
  const [first] = solids;
  if (first.kind === 'board') return { kind: 'board', name: first.board === 'shield' ? 'Shield' : input.board.shortName, title: first.board === 'shield' ? 'Shield' : input.board.shortName };
  if (first.mating) {
    const names = input.pads.filter((p) => p.partId === first.ownerId).map((p) => p.padName);
    const name = first.refDes ?? first.ownerId;
    return { kind: 'header', name, title: names.length > 1 ? `${name} (${names[0]} … ${names[names.length - 1]})` : name };
  }
  if (first.board === 'shield') {
    const via = input.doc.vias.find((v) => v.id === first.ownerId);
    const name = first.refDes ?? (via ? `Via ${input.doc.nets.find((n) => n.id === via.netId)?.label ?? ''}`.trim() : first.ownerId);
    const value = input.doc.parts.find((p) => p.id === first.ownerId)?.valueLabel;
    return { kind: 'part', name, title: value && value !== name ? `${name} · ${value}` : name };
  }
  const title = commonLabel([...new Set(solids.map((o) => o.label ?? o.ownerId))]);
  const short = title.replace(/ \(.*$/, '');
  return { kind: 'part', name: short.length <= MAX_SHORT_NAME ? short : title.split(' ')[0], title };
}

function collectParts(input: CutModelInput, scene: ShieldSectionScene): Map<string, CutPart> {
  const byKey = new Map<string, ShieldSolid[]>();
  for (const o of scene.solids) {
    if (FLAT_COPPER.has(o.kind)) continue;
    const key = partKey(o);
    const known = byKey.get(key);
    if (known) known.push(o);
    else byKey.set(key, [o]);
  }
  const parts = new Map<string, CutPart>();
  for (const [id, solids] of byKey) {
    const bodies = solids.filter((o) => o.kind === 'body' || o.kind === 'module-board');
    const main = bodies.length > 0 ? { ...bodies.map(solidBoundsUm).reduce(unite), topUm: Math.max(...bodies.map((o) => o.z1Um)) } : undefined;
    parts.set(id, {
      id,
      board: solids[0].board,
      ...nameOf(solids, input),
      bounds: solids.map(solidBoundsUm).reduce(unite),
      z0Um: Math.min(...solids.map((o) => o.z0Um)),
      z1Um: Math.max(...solids.map((o) => o.z1Um)),
      ...(main ? { main } : {})
    });
  }
  return parts;
}

/** The bare board above a part says nothing new where a lead comes even closer to that part. */
function worthListing(spot: TightSpot, i: number, all: ReadonlyArray<TightSpot>): boolean {
  const isBare = spot.upper.kind === 'board' || FLAT_COPPER.has(spot.upper.kind);
  return !isBare || !all.slice(0, i).some((s) => Math.hypot(s.xUm - spot.xUm, s.yUm - spot.yUm) < SAME_SPOT_UM);
}

function ribbonOf(map: AirGapMap, axis: CutAxis): RibbonMark[] {
  const [count, across, start] = axis === 'x' ? [map.rows, map.columns, map.originUm.yUm] : [map.columns, map.rows, map.originUm.xUm];
  return Array.from({ length: count }, (_, i) => {
    let gapUm = Infinity;
    for (let j = 0; j < across; j++) gapUm = Math.min(gapUm, axis === 'x' ? gapAtCellUm(map, j, i) : gapAtCellUm(map, i, j));
    return { fromUm: start + i * map.cellUm, toUm: start + (i + 1) * map.cellUm, gapUm };
  }).filter((r) => r.gapUm < TIGHT_LIMIT_UM);
}

export function buildCutModel(input: CutModelInput): CutModel {
  const { board, doc, assembly, pours, pads, components } = input;
  const scene = buildShieldSolids({ assembly, doc, pours, components });
  const map = buildAirGapMap(scene);
  const spots = findTightSpots(map, TIGHT_LIMIT_UM).filter(worthListing);
  const parts = collectParts(input, scene);
  const range = { x: cutRangeUm(scene, 'x'), y: cutRangeUm(scene, 'y') };
  const { overallBoundsUm: all } = assembly;
  const shield = scene.shieldBoundsUm;
  const topUm = all.maxZ + ABOVE_ALL_UM;
  const ofShield = scene.solids.filter((o) => o.board === 'shield').map((o) => o.z0Um);
  const bottomUm = Math.min(Math.min(...assembly.layers.map((b) => b.zBottomUm)) - BELOW_BOARD_UM, Math.min(...ofShield) - BELOW_SHIELD_UM);
  const both = (from: (axis: CutAxis) => CutStop[]): Record<CutAxis, CutStop[]> => ({ x: from('x'), y: from('y') });
  return {
    scene,
    boardName: board.shortName,
    parts: [...parts.values()],
    partOf: (o) => (FLAT_COPPER.has(o.kind) ? undefined : parts.get(partKey(o))),
    pads,
    netLabel: (netId) => doc.nets.find((n) => n.id === netId)?.label ?? '',
    map,
    spots,
    stops: both((axis) => findCutStops({ spots, pads, vias: doc.vias }, axis).filter((s) => s.atUm > range[axis][0] && s.atUm < range[axis][1])),
    ribbon: { x: ribbonOf(map, 'x'), y: ribbonOf(map, 'y') },
    sides: { x: computeSideView(scene.solids, 'x', range.x), y: computeSideView(scene.solids, 'y', range.y) },
    levels: findPlanLevels(scene, topUm),
    zRangeUm: [bottomUm, topUm],
    range,
    along: {
      x: { shield: [shield.minX, shield.maxX], all: [Math.min(all.minX, shield.minX), Math.max(all.maxX, shield.maxX)] },
      y: { shield: [shield.minY, shield.maxY], all: [Math.min(all.minY, shield.minY), Math.max(all.maxY, shield.maxY)] }
    }
  };
}

/** The whole line at a position, from the lower to the higher end; places on it count from `along[axis].all[0]`. */
export function cutLineAt(model: CutModel, axis: CutAxis, atUm: number): CutLine {
  const [from, to] = model.along[axis].all;
  return axis === 'x' ? makeCutLine({ xUm: from, yUm: atUm }, { xUm: to, yUm: atUm }) : makeCutLine({ xUm: atUm, yUm: from }, { xUm: atUm, yUm: to });
}

/** The first position: the tightest spot, or the middle of the Shield. */
export function firstPositionUm(model: CutModel, axis: CutAxis): number {
  const [spot] = model.spots;
  if (spot) return axis === 'x' ? spot.yUm : spot.xUm;
  const [from, to] = model.range[axis];
  return (from + to) / 2;
}
