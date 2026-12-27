// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Parts on the Bottom Side of a Plug-In Shield That Go Through Its Own Pin Headers (100% DOM-Free)
import type { AssemblyCollisionIssue, PlacedShieldPart, ShieldOutlineRectUm } from '../../types';
import { plansOverlap } from './body-geom';
import { solidsByPart } from './section/headroom';
import { solidBoundsUm, unionBoundsUm } from './section/section';
import { findSocketHit, socketSolids, type SocketHit } from './section/socket-hit';
import type { ShieldSectionScene, ShieldSolid } from './section/solids';
import { JOINT_AIR_UM } from './solder-access';

/** What is in the way at the height of the part, with 0.5 mm of air around it: base board, its components and the headers. */
function blockedBelow(lowestUm: number, scene: ShieldSectionScene): ShieldOutlineRectUm[] {
  return scene.solids
    .filter((o) => (o.board === 'base' || o.mating) && o.z1Um > lowestUm - JOINT_AIR_UM && o.z0Um < scene.upperBottomUm)
    .map(solidBoundsUm)
    .map((b) => ({ minX: b.minX - JOINT_AIR_UM, minY: b.minY - JOINT_AIR_UM, maxX: b.maxX + JOINT_AIR_UM, maxY: b.maxY + JOINT_AIR_UM }));
}

const contains = (a: ShieldOutlineRectUm, b: ShieldOutlineRectUm): boolean => a.minX <= b.minX && a.minY <= b.minY && a.maxX >= b.maxX && a.maxY >= b.maxY;
const quarterTurn = ({ minX, minY, maxX, maxY }: ShieldOutlineRectUm): ShieldOutlineRectUm => ({ minX: -maxY, minY: minX, maxX: -minY, maxY: maxX });
/** The ways, as a rectangle of dx and dy, that would put the box onto the place. */
const waysOnto = (box: ShieldOutlineRectUm, place: ShieldOutlineRectUm): ShieldOutlineRectUm => ({
  minX: place.minX - box.maxX,
  minY: place.minY - box.maxY,
  maxX: place.maxX - box.minX,
  maxY: place.maxY - box.minY
});

/**
 * True when there is a place for the part somewhere on the bottom side, as it is or turned by a quarter. Every solid of it
 * counts as a box at its own height, and the Shield as its bounds without the cutouts; the other parts of the Shield are left
 * out. A free place can always be pushed to the left and up until something is in the way, so only such places are tried.
 */
export function fitsOnBottom(own: ReadonlyArray<ShieldSolid>, scene: ShieldSectionScene, cutouts: ReadonlyArray<ShieldOutlineRectUm>): boolean {
  const room = scene.shieldBoundsUm;
  const outer = unionBoundsUm(own);
  // What lies above a deeper and larger solid of the same part is never in the way first
  const deepest: Array<{ box: ShieldOutlineRectUm; blocked: ReadonlyArray<ShieldOutlineRectUm> }> = [{ box: outer, blocked: cutouts }];
  for (const o of [...own].sort((a, b) => a.z0Um - b.z0Um)) {
    const box = solidBoundsUm(o);
    if (!deepest.slice(1).some((d) => contains(d.box, box))) deepest.push({ box, blocked: blockedBelow(o.z0Um, scene).filter((b) => plansOverlap(b, room)) });
  }

  const fits = (turn: (b: ShieldOutlineRectUm) => ShieldOutlineRectUm): boolean => {
    const around = turn(outer);
    const [firstX, lastX, firstY, lastY] = [room.minX - around.minX, room.maxX - around.maxX, room.minY - around.minY, room.maxY - around.maxY];
    const taken = deepest.flatMap(({ box, blocked }) => blocked.map((b) => waysOnto(turn(box), b))).sort((a, b) => a.minY - b.minY);
    // Too deep for the board below, and so for every place
    if (taken.some((t) => t.minX < firstX && t.maxX > lastX && t.minY < firstY && t.maxY > lastY)) return false;
    const columns = [...new Set([firstX, ...taken.map((t) => t.maxX)])].filter((dx) => dx >= firstX && dx <= lastX);
    return columns.some((dx) => {
      // From the top down, past everything that is in the way in this column
      let dy = firstY;
      for (const t of taken) if (t.minX < dx && dx < t.maxX && t.minY < dy) dy = Math.max(dy, t.maxY);
      return dy <= lastY;
    });
  };
  return fits((b) => b) || fits(quarterTurn);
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
  /** On the bottom side, without the headers themselves. */
  readonly parts: ReadonlyArray<PlacedShieldPart>;
  readonly scene: ShieldSectionScene;
  readonly cutouts: ReadonlyArray<ShieldOutlineRectUm>;
  /** Findings against the base board. */
  readonly known: ReadonlyArray<AssemblyCollisionIssue>;
}): AssemblyCollisionIssue[] {
  const { parts, scene, cutouts, known } = input;
  const reported = new Set(known.filter((c) => c.severity === 'error').map((c) => c.bodyAId));
  const sockets = socketSolids(scene);
  const solids = solidsByPart(scene);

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
    const own = reported.has(part.id) ? undefined : solids.get(part.id);
    const hit = own && findSocketHit(own, sockets);
    return hit ? [issueOf(part, own, hit)] : [];
  });
}
