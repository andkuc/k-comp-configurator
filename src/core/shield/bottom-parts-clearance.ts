// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Parts on the Bottom Side of a Plug-In Shield Against the Board Below, Measured on the Solids of the Section (100% DOM-Free)
import type { AssemblyCollisionIssue, MechanicalAssemblyIR, PlacedShieldPart, ShieldDocument, ShieldOutlineRectUm } from '../../types';
import { plansOverlap, primitiveAabbUm } from './body-geom';
import { findHeaderIssues, fitsOnBottom } from './header-clearance';
import { getOutlineBoundsUm } from './model';
import { mountedSocketUm } from './module-footprint';
import { canRemount } from './mount-modes';
import { findPartHeadroom, planWay, solidsByPart } from './section/headroom';
import { solidBoundsUm } from './section/section';
import { findSocketHit, socketSolids } from './section/socket-hit';
import { buildShieldSolids, isEnvelopeOnly, type ShieldSectionScene, type ShieldSolid } from './section/solids';
import { JOINT_AIR_UM } from './solder-access';
import { componentName, reportMisses, type NearMiss } from './underside-clearance';

type Assembly = Pick<MechanicalAssemblyIR, 'layers' | 'bodies'>;
type Gap = Pick<NearMiss, 'gapUm' | 'xUm' | 'yUm'>;

/** What a part is made of. A module without a pin table that is soldered in counts with its envelope, which ends above its drawn PCB. */
function ownSolids(part: PlacedShieldPart, drawn: ReadonlyArray<ShieldSolid>, bodies: Assembly['bodies']): ShieldSolid[] {
  const envelope = part.moduleBridgeMode === 'solder-on-shield' && isEnvelopeOnly(part) ? (bodies.find((b) => b.id === part.id)?.primitives ?? []) : [];
  const boxes = envelope.map((p): ShieldSolid => {
    const { minZ: z0Um, maxZ: z1Um, ...plan } = primitiveAabbUm(p);
    return { id: -1, kind: 'body', board: 'shield', ownerId: part.id, refDes: part.refDes, shape: 'box', ...plan, z0Um, z1Um };
  });
  return [...drawn, ...boxes];
}

/**
 * Smallest gap below 0.5 mm between a part and one solid of the base board. Where the part reaches over or into the solid it
 * counts straight up, as in the section: negative, it is the room that is missing. Everywhere else it is the shortest way.
 */
function gapTo(base: ShieldSolid, own: ReadonlyArray<ShieldSolid>, scene: ShieldSectionScene): Gap | null {
  const { minX, minY, maxX, maxY } = solidBoundsUm(base);
  const around = { minX: minX - JOINT_AIR_UM, minY: minY - JOINT_AIR_UM, maxX: maxX + JOINT_AIR_UM, maxY: maxY + JOINT_AIR_UM };
  const near = own.filter((o) => o.z0Um < base.z1Um + JOINT_AIR_UM && plansOverlap(solidBoundsUm(o), around));
  if (near.length === 0) return null;
  let best: Gap | null = null;
  let isOver = false;
  for (const o of near) {
    const way = planWay(o, base);
    // What lies wholly below something that sticks out, such as a lead below a display, is only close to it
    if (way.isShared && o.z1Um > base.z0Um) {
      isOver = true;
      continue;
    }
    const gapUm = Math.hypot(way.wayUm, Math.max(0, o.z0Um - base.z1Um, base.z0Um - o.z1Um));
    if (gapUm < (best?.gapUm ?? JOINT_AIR_UM)) best = { gapUm, ...way.at };
  }
  return (isOver && findPartHeadroom([base], near, scene, best?.gapUm ?? JOINT_AIR_UM)) || best;
}

const labelOf = (o: ShieldSolid): string => o.label ?? o.ownerId;

/** Everything of the base board that is too close to a part. One that goes through the PCB has only this finding. */
function missesOf(
  part: PlacedShieldPart,
  own: ReadonlyArray<ShieldSolid>,
  scene: ShieldSectionScene,
  known: ReadonlyArray<AssemblyCollisionIssue>
): NearMiss[] {
  const missTo = (base: ShieldSolid): NearMiss[] => {
    const gap = gapTo(base, own, scene);
    if (!gap) return [];
    const body = { id: base.ownerId, label: labelOf(base), aabbUm: { ...solidBoundsUm(base), minZ: base.z0Um, maxZ: base.z1Um } };
    return [{ ownerId: part.id, owner: part.refDes, who: part.refDes, what: 'body', body, gapUm: gap.gapUm, xUm: gap.xUm, yUm: gap.yUm }];
  };
  const below = scene.solids.filter((o) => o.board === 'base' && !o.mating);
  const toPcb = below.filter((o) => o.kind === 'board').flatMap(missTo);
  if (toPcb.some((m) => m.gapUm < 0)) return toPcb;
  // A component of several bodies counts once, also when only one of them overlaps the body of the part
  const overlaps = new Set(known.filter((c) => c.bodyAId === part.id).map((c) => c.bodyBId));
  const reported = new Set(below.filter((o) => overlaps.has(o.ownerId)).map((o) => componentName(labelOf(o))));
  const components = below.filter((o) => o.kind !== 'board' && !reported.has(componentName(labelOf(o))));
  return [...toPcb, ...components.flatMap(missTo)];
}

/** True when a module can be soldered in and has enough air at its place without its socket, which brings it closer to the Shield. */
function fitsWithoutSocket(part: PlacedShieldPart, own: ReadonlyArray<ShieldSolid>, scene: ShieldSectionScene): boolean {
  const socketUm = mountedSocketUm(part);
  if (socketUm === 0 || !canRemount(part, 'solder-on-shield')) return false;
  const raised = own.map((o) => ({ ...o, z0Um: o.z0Um + socketUm, z1Um: o.z1Um + socketUm }));
  return missesOf(part, raised, scene, []).length === 0 && !findSocketHit(raised, socketSolids(scene));
}

/** What helps, in the order of the least work: only what works for this part, and at this place for one without its socket. */
function adviceFor(part: PlacedShieldPart, own: ReadonlyArray<ShieldSolid>, scene: ShieldSectionScene, cutouts: ReadonlyArray<ShieldOutlineRectUm>): string {
  const steps = [
    ...(fitsOnBottom(own, scene, cutouts) ? [['Move', '']] : []),
    ...(fitsWithoutSocket(part, own, scene) ? [['Solder', ' directly without the socket']] : []),
    ['Place', ' on top']
  ].map(([verb, how], i) => (i === 0 ? `${verb} ${part.refDes}${how}` : `${verb.toLowerCase()} it${how}`));
  const last = steps.pop()!;
  return `${steps.length > 0 ? `${steps.join(', ')} or ${last}` : last}.`;
}

/**
 * Checks the parts on the bottom side of a plug-in Shield against the PCB and the components of the board below, and against the
 * headers that join the two. It measures the solids that the section draws, so both name the same gap at the same place. An
 * overlap is an error, less than 0.5 mm of air a warning. A part that goes through a header has that one finding, not a warning
 * about little air as well; one with an error against the base board keeps that one. On a carrier, whose parts lie below its
 * base board, `findCarrierIssues` does this.
 */
export function findBottomPartIssues(input: {
  readonly doc: ShieldDocument;
  readonly assembly: Assembly;
  /** Overlaps of bodies that are reported already. */
  readonly known: ReadonlyArray<AssemblyCollisionIssue>;
}): AssemblyCollisionIssue[] {
  const { doc, assembly, known } = input;
  const parts = doc.parts.filter((p) => p.side === 'bottom' && p.role !== 'base-header');
  if (parts.length === 0) return [];
  const scene = buildShieldSolids({ assembly, doc, pours: [] });
  if (scene.upperBoard !== 'shield') return [];
  const cutouts = assembly.layers.find((l) => l.id === 'shield-pcb')!.cutouts.map(getOutlineBoundsUm);
  const drawn = solidsByPart(scene);

  // A standoff is meant to reach the board below
  const toBase = parts.flatMap((part): AssemblyCollisionIssue[] => {
    if (part.standoff) return [];
    const own = ownSolids(part, drawn.get(part.id) ?? [], assembly.bodies);
    return reportMisses(missesOf(part, own, scene, known), () => adviceFor(part, own, scene, cutouts));
  });
  const onHeaders = findHeaderIssues({ parts, scene, cutouts, known: [...known, ...toBase] });
  const throughHeaders = new Set(onHeaders.map((c) => c.bodyAId));
  return [...toBase.filter((c) => !throughHeaders.has(c.bodyAId)), ...onHeaders];
}
