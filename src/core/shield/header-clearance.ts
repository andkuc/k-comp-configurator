// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Parts on the Bottom Side of a Plug-In Shield That Go Through Its Own Pin Headers (100% DOM-Free)
import type { AssemblyCollisionIssue, MechanicalAssemblyIR, PlacedShieldPart, ShieldDocument, ShieldOutlineRectUm } from '../../types';
import { plansOverlap } from './body-geom';
import { getOutlineBoundsUm } from './model';
import { solidsByPart } from './section/headroom';
import { solidBoundsUm, unionBoundsUm } from './section/section';
import { findSocketHit, socketSolids, type SocketHit } from './section/socket-hit';
import { buildShieldSolids, type ShieldSectionScene, type ShieldSolid } from './section/solids';
import { JOINT_AIR_UM } from './solder-access';

/** What is in the way at the height of the part, with 0.5 mm of air around it: base board, its components and the headers. */
function blockedBelow(lowestUm: number, scene: ShieldSectionScene): ShieldOutlineRectUm[] {
  return scene.solids
    .filter((o) => (o.board === 'base' || o.mating) && o.z1Um > lowestUm - JOINT_AIR_UM && o.z0Um < scene.upperBottomUm)
    .map(solidBoundsUm)
    .map((b) => ({ minX: b.minX - JOINT_AIR_UM, minY: b.minY - JOINT_AIR_UM, maxX: b.maxX + JOINT_AIR_UM, maxY: b.maxY + JOINT_AIR_UM }));
}

/**
 * True when there is a place for the part somewhere on the bottom side, as it is or turned by a quarter. The part counts as
 * one box and the Shield as its bounds without the cutouts; the other parts of the Shield are left out. A free place can
 * always be pushed to the left and up until it touches something, so only such places are tried.
 */
function fitsOnBottom(own: ReadonlyArray<ShieldSolid>, scene: ShieldSectionScene, cutouts: ReadonlyArray<ShieldOutlineRectUm>): boolean {
  const room = scene.shieldBoundsUm;
  const blocked = [...blockedBelow(Math.min(...own.map((o) => o.z0Um)), scene), ...cutouts].filter((b) => plansOverlap(b, room));
  const lefts = [...new Set([room.minX, ...blocked.map((b) => b.maxX)])];
  const tops = [...new Set([room.minY, ...blocked.map((b) => b.maxY)])];
  const { minX, minY, maxX, maxY } = unionBoundsUm(own);
  const isFree = (x: number, y: number, width: number, depth: number): boolean => {
    const place = { minX: x, minY: y, maxX: x + width, maxY: y + depth };
    return place.maxX <= room.maxX && place.maxY <= room.maxY && !blocked.some((b) => plansOverlap(place, b));
  };
  const sizes = [[maxX - minX, maxY - minY], [maxY - minY, maxX - minX]];
  return sizes.some(([width, depth]) => lefts.some((x) => tops.some((y) => isFree(x, y, width, depth))));
}

function adviceFor(part: PlacedShieldPart, fitsHere: boolean): string {
  // A standoff holds the two boards apart, so it has no use on top
  if (part.standoff) return `Move ${part.refDes} clear of the headers.`;
  return fitsHere ? `Move ${part.refDes} clear of the headers, on this side or on top.` : `Place ${part.refDes} on top, clear of the headers.`;
}

/**
 * Checks the parts on the bottom side of a plug-in Shield against the headers that join it to its base board: their
 * plastic fills the whole height between the boards, so there is no "little air", only an error. One finding for each part.
 * One that has an error against the base board already keeps that one. The counterpart on a carrier is `findCarrierIssues`.
 */
export function findHeaderIssues(input: {
  readonly doc: ShieldDocument;
  readonly assembly: Pick<MechanicalAssemblyIR, 'layers' | 'bodies'>;
  /** Findings against the base board. */
  readonly known: ReadonlyArray<AssemblyCollisionIssue>;
}): AssemblyCollisionIssue[] {
  const { doc, assembly, known } = input;
  const reported = new Set(known.filter((c) => c.severity === 'error').map((c) => c.bodyAId));
  const parts = doc.parts.filter((p) => p.side === 'bottom' && p.role !== 'base-header' && !reported.has(p.id));
  if (parts.length === 0) return [];
  const scene = buildShieldSolids({ assembly, doc, pours: [] });
  if (scene.upperBoard !== 'shield') return [];
  const sockets = socketSolids(scene);
  const solids = solidsByPart(scene);
  const cutouts = assembly.layers.find((l) => l.id === 'shield-pcb')!.cutouts.map(getOutlineBoundsUm);

  const issueOf = (part: PlacedShieldPart, own: ReadonlyArray<ShieldSolid>, hit: SocketHit): AssemblyCollisionIssue => ({
    severity: 'error',
    bodyAId: part.id,
    bodyBId: hit.ownerId,
    overlapVolumeUm3: 0,
    message:
      `${part.refDes} (${part.valueLabel}) on the bottom side goes through the pin headers of the Shield (${hit.refDes.join(', ')}). ` +
      adviceFor(part, fitsOnBottom(own, scene, cutouts)),
    ...hit.at
  });
  return parts.flatMap((part) => {
    const own = solids.get(part.id);
    const hit = own && findSocketHit(own, sockets);
    return hit ? [issueOf(part, own, hit)] : [];
  });
}
