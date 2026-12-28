// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Areas drawn over a pin of their net whose copper does not get to it, and why (#203, 100% DOM-Free)
import { FillRule, area, difference, intersect, union, type Path64 } from 'clipper2-ts';
import { t } from '../../../i18n/index';
import type { BoardProfile, IntUm, PointUm, ShieldCopperZone, ShieldDocument } from '../../../types';
import { computeShieldCopperPours, type ComputedCopperPourReport, type ComputedPourIsland } from '../copper-pour';
import { getOutlineBoundsUm } from '../model';
import { orderZonesForFill } from '../pour-order';
import { fromPath64, growPaths64, makePadShapePath64, toPath64 } from '../pour-paths';
import { collectNetCopper } from '../routing/connectivity';
import type { ResolvedPad } from '../routing/geom';
import { buildNetGraph, islandReachesPad, type NetCopper } from '../routing/net-graph';
import { layerText, netText, padLabel } from './names';
import type { ShieldCoachQuickFix, ShieldDiagnosticIssue } from './types';

/** Clearances are proposed in these steps: 5 mil, which is a plain number in mm too. */
const PROPOSAL_STEP_UM = 127;
/** Copper around a pin that is enough for its thermal spokes. */
const ROOM_AROUND_PIN_UM = 1500;

const mm = (um: IntUm): string => (um / 1000).toFixed(2);
const pathsOf = (isl: ComputedPourIsland): Path64[] => [isl.outer, ...isl.holes].map(toPath64);
const meet = (a: Path64[], b: Path64): boolean => intersect(a, [b], FillRule.NonZero).length > 0;

const largestOf = (islands: ReadonlyArray<ComputedPourIsland>): ComputedPourIsland | undefined =>
  islands.reduce<ComputedPourIsland | undefined>((a, b) => (a && a.areaMm2 >= b.areaMm2 ? a : b), undefined);

/** The pads that are connected with this piece of copper, over traces and other areas too. */
function joinedPads(net: NetCopper, main: ComputedPourIsland | undefined, pads: ReadonlyArray<ResolvedPad>): ReadonlyArray<ResolvedPad> {
  if (!main) return [];
  const graph = buildNetGraph(net);
  const cluster = graph.islands[net.islands.findIndex((isl) => isl.id === main.id)];
  return pads.filter((p) => graph.leads[net.pads.indexOf(p)] === cluster);
}

/** The shape of a zone with room around some pins. */
function widenAround(polygon: ReadonlyArray<PointUm>, pads: ReadonlyArray<ResolvedPad>): PointUm[] {
  const boxes = pads.map((p): Path64 => {
    const half = Math.max(p.widthUm, p.heightUm) / 2 + ROOM_AROUND_PIN_UM;
    return toPath64([[-half, -half], [half, -half], [half, half], [-half, half]].map(([dx, dy]) => ({ xUm: p.xUm + dx, yUm: p.yUm + dy })));
  });
  // People draw in both directions, and two directions would cancel each other out where they overlap
  const drawn = toPath64(polygon);
  const [largest] = union([area(drawn) < 0 ? [...drawn].reverse() : drawn, ...boxes], FillRule.NonZero).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
  return fromPath64(largest);
}

/** The largest clearance of the proposed steps that still works, or the smallest one that the rules allow. */
function findFittingClearance(fromUm: IntUm, minUm: IntUm, works: (clearanceUm: IntUm) => boolean): IntUm {
  let good = Math.ceil(minUm / PROPOSAL_STEP_UM) - 1;
  let bad = Math.ceil(fromUm / PROPOSAL_STEP_UM);
  while (bad - good > 1) {
    const middle = Math.floor((good + bad) / 2);
    if (works(middle * PROPOSAL_STEP_UM)) good = middle;
    else bad = middle;
  }
  return Math.max(minUm, good * PROPOSAL_STEP_UM);
}

/** One zone with everything that decides on its copper. */
interface DrawnZone {
  readonly doc: ShieldDocument;
  readonly board: BoardProfile;
  readonly zone: ShieldCopperZone;
  readonly shape: Path64;
  readonly net: NetCopper;
  /** Zones on this layer that get their copper first. */
  readonly before: ReadonlyArray<ShieldCopperZone>;
}

const isOf = (zone: ShieldCopperZone, isl: Pick<ComputedPourIsland, 'netId' | 'layer'>): boolean => isl.netId === zone.netId && isl.layer === zone.layer;
const islandsBelow = (zone: ShieldCopperZone, shape: Path64, islands: ReadonlyArray<ComputedPourIsland>): ComputedPourIsland[] =>
  islands.filter((i) => isOf(zone, i) && meet(pathsOf(i), shape));

/** The copper that the zone would have with other settings and without the filter for dead copper. */
function fillWith({ doc, board, zone, shape, before }: DrawnZone, patch: Partial<ShieldCopperZone>): ComputedPourIsland[] {
  const { islands } = computeShieldCopperPours({ ...doc, zones: [...before, { ...zone, ...patch, removeDeadCopper: false }] }, board);
  return islandsBelow(zone, shape, islands);
}

/** Which of these pads the main piece of the zone would get to with other settings. */
function padsReachedWith(drawn: DrawnZone, patch: Partial<ShieldCopperZone>, pads: ReadonlyArray<ResolvedPad>): ReadonlyArray<ResolvedPad> {
  const islands = fillWith(drawn, patch);
  const elsewhere = drawn.net.islands.filter((i) => !isOf(drawn.zone, i));
  return joinedPads({ ...drawn.net, islands: [...elsewhere, ...islands] }, largestOf(islands), pads);
}

/** The main piece of the zone as it is on the board. The filter for dead copper can take just that one and leave a rest below a pin. */
function findMainPiece(drawn: DrawnZone, ofZone: ReadonlyArray<ComputedPourIsland>, isFiltered: boolean): ComputedPourIsland | undefined {
  if (!isFiltered) return largestOf(ofZone);
  const full = largestOf(fillWith(drawn, {}));
  return full && ofZone.find((isl) => intersect(pathsOf(isl), pathsOf(full), FillRule.NonZero).length > 0);
}

/** One finding for each reason why pins below the zone stay without its copper. */
function explainOpenPads(drawn: DrawnZone, open: ReadonlyArray<ResolvedPad>, ofZone: ReadonlyArray<ComputedPourIsland>, isGone: boolean): ShieldDiagnosticIssue[] {
  const { doc, zone } = drawn;
  const minUm = doc.rules.minClearanceUm;
  const texts = { net: netText(doc, zone.netId), layer: layerText(zone.layer), clr: mm(Math.max(minUm, zone.clearanceUm)) };
  const issue = (pads: ReadonlyArray<ResolvedPad>, reason: 'clearance' | 'edge' | 'blocked', why: () => string, fix?: () => ShieldCoachQuickFix): ShieldDiagnosticIssue[] =>
    pads.length === 0
      ? []
      : [{
          id: `drc_pour_reach_${zone.id}_${reason}`,
          code: 'DRC_POUR_REACH',
          category: 'drc',
          severity: 'warning',
          title: t('shield.pourOpen', { net: texts.net, pins: [...pads.slice(0, 3).map(padLabel), ...(pads.length > 3 ? ['…'] : [])].join(', ') }),
          explanation: isGone ? `${why()} ${goneText()}` : why(),
          xUm: pads[0].xUm,
          yUm: pads[0].yUm,
          layer: zone.layer,
          netId: zone.netId,
          ...(fix ? { fix: fix() } : {})
        }];

  const tooFar = zone.clearanceUm > minUm ? padsReachedWith(drawn, { clearanceUm: minUm }, open) : [];
  // A pin that has copper of the area, but on another piece, is cut off by a trace: the airwire shows that
  const bare = open.filter((p) => !tooFar.includes(p) && !ofZone.some((isl) => !isRestAt(zone, isl, p) && islandReachesPad(isl, p)));
  const cutOff = bare.length > 0 ? padsReachedWith(drawn, { clearanceUm: minUm, polygon: widenAround(zone.polygon!, bare) }, bare) : [];
  const fitUm = tooFar.length > 0 ? findFittingClearance(zone.clearanceUm, minUm, (clearanceUm) => padsReachedWith(drawn, { clearanceUm }, tooFar).length === tooFar.length) : minUm;
  const fit = mm(fitUm);
  return [
    ...issue(tooFar, 'clearance', () => t('shield.pourOpenClearance', { ...texts, fit }), () => ({ kind: 'set-zone-clearance', zoneId: zone.id, clearanceUm: fitUm, label: t('shield.pourSetClearance', { fit }) })),
    ...issue(cutOff, 'edge', () => t('shield.pourOpenEdge', texts)),
    ...issue(bare.filter((p) => !cutOff.includes(p)), 'blocked', () => t('shield.pourOpenBlocked', texts))
  ];
}

/** Only the spokes of a pin and what little is around them. */
function isRestAt(zone: ShieldCopperZone, isl: ComputedPourIsland, pad: ResolvedPad): boolean {
  const room = growPaths64([makePadShapePath64(pad)], 500 + (zone.thermalRelief ? zone.thermalGapUm + 450 : 0));
  return difference(pathsOf(isl), room, FillRule.NonZero).length === 0;
}

/** An area without a connection is taken away with this option, and nothing is left to see where it was drawn. */
const goneText = (): string => t('shield.pourGone', { option: t('shield.drawDeadShort') });

/** Areas drawn by hand that do not get to a pin of their net inside them, or that are connected with nothing at all. */
export function checkZoneReach(doc: ShieldDocument, board: BoardProfile, pours: ComputedCopperPourReport): ShieldDiagnosticIssue[] {
  const displaced = new Set(pours.displaced.map((d) => d.zoneId));
  const order = orderZonesForFill(doc.zones).filter((z) => z.poured !== false);
  const told = new Set<string>();
  return order.flatMap((zone, n) => {
    if (!zone.polygon || zone.polygon.length < 3 || displaced.has(zone.id)) return [];
    const shape = toPath64(zone.polygon);
    const net = collectNetCopper(doc, pours.islands, zone.netId);
    const drawn: DrawnZone = { doc, board, zone, shape, net, before: order.slice(0, n).filter((z) => z.layer === zone.layer) };
    const inside = net.pads.filter((p) => p.layers.includes(zone.layer) && meet([makePadShapePath64(p)], shape));
    const ofZone = islandsBelow(zone, shape, pours.islands);
    const main = findMainPiece(drawn, ofZone, zone.removeDeadCopper && pours.removedDeadIslands > 0);
    const joined = joinedPads(net, main, inside);
    // Where two areas of a net overlap, the first one decides, so it is the one to change
    const open = inside.filter((p) => !joined.includes(p) && !told.has(p.key));
    if (open.length > 0) {
      const issues = explainOpenPads(drawn, open, ofZone, !main);
      if (issues.length > 0) for (const p of open) told.add(p.key);
      return issues;
    }
    if (inside.length > 0 || ofZone.length > 0 || !zone.removeDeadCopper) return [];
    const box = getOutlineBoundsUm(zone.polygon);
    return [{
      id: `drc_pour_reach_${zone.id}_alone`,
      code: 'DRC_POUR_REACH',
      category: 'drc',
      severity: 'warning',
      title: t('shield.pourAlone', { net: netText(doc, zone.netId) }),
      explanation: `${t('shield.pourAloneWhy', { layer: layerText(zone.layer) })} ${goneText()}`,
      xUm: Math.round((box.minX + box.maxX) / 2),
      yUm: Math.round((box.minY + box.maxY) / 2),
      layer: zone.layer,
      netId: zone.netId
    } satisfies ShieldDiagnosticIssue];
  });
}
