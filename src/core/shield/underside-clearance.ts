// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Air Below a Plug-In Shield: Solder Joints, Leads & Bottom-Side Parts Against the Base Board (100% DOM-Free)
import type { AssemblyCollisionIssue, AssemblySolidBody, Body3dPrimitive, IntUm, ShieldDocument, ShieldOutlineRectUm } from '../../types';
import { plansOverlap, primitiveAabbUm } from './body-geom';
import { SOLDER_FILLET_MM, THT_LEAD_BELOW_MM } from './pin-headers';
import { pointToSegmentDistUm, resolveAllPads } from './routing/geom';
import { JOINT_AIR_UM, isUnplatedBoard } from './solder-access';

/** Solder cone at the Shield, and the lead that comes out of it (0.6 mm wire, 0.64 mm square pin). The section draws it too. */
export const SOLDER_JOINT_UM = {
  coneRadius: (SOLDER_FILLET_MM.diameter * 1000) / 2,
  coneHeight: SOLDER_FILLET_MM.height * 1000,
  leadRadius: 300,
  leadDepth: THT_LEAD_BELOW_MM * 1000
} as const;
const { coneRadius: CONE_RADIUS_UM, coneHeight: CONE_HEIGHT_UM, leadRadius: LEAD_RADIUS_UM, leadDepth: LEAD_DEPTH_UM } = SOLDER_JOINT_UM;

/** Something of the Shield that comes too close to a body of the base board. */
interface NearMiss {
  readonly ownerId: string;
  /** What the user can move, such as "R1", and the joint or part in question, such as "R1.1". */
  readonly owner: string;
  readonly who: string;
  readonly what: 'joint' | 'body';
  readonly body: AssemblySolidBody;
  /** Negative when the two overlap. */
  readonly gapUm: number;
  readonly xUm: IntUm;
  readonly yUm: IntUm;
}

/** Footprint of a body: a rectangle, or a point with a radius for an upright cylinder. */
function planOf(p: Body3dPrimitive): { rect: ShieldOutlineRectUm; radiusUm: number } {
  if (p.shape === 'cylinder' && (p.axis ?? 'z') === 'z') {
    return { rect: { minX: p.xUm, minY: p.yUm, maxX: p.xUm, maxY: p.yUm }, radiusUm: p.diameterUm / 2 };
  }
  return { rect: primitiveAabbUm(p), radiusUm: 0 };
}

/** Distance of two footprints seen from above, negative when they overlap. */
function planGapUm(a: ReturnType<typeof planOf>, b: ReturnType<typeof planOf>): number {
  const dx = Math.max(a.rect.minX - b.rect.maxX, b.rect.minX - a.rect.maxX);
  const dy = Math.max(a.rect.minY - b.rect.maxY, b.rect.minY - a.rect.maxY);
  const dist = dx > 0 || dy > 0 ? Math.hypot(Math.max(0, dx), Math.max(0, dy)) : Math.max(dx, dy);
  return dist - a.radiusUm - b.radiusUm;
}

/**
 * Air between a solder joint with its lead and a body that is `sideUm` away from the axis of the joint (negative: the
 * axis goes through it) and ends `depthUm` below the Shield. Negative by the way out when they overlap.
 */
export function solderJointGapUm(sideUm: number, depthUm: number): number {
  const depth = Math.max(0, depthUm);
  const slope = (CONE_RADIUS_UM - LEAD_RADIUS_UM) / CONE_HEIGHT_UM;
  const radiusThere = Math.max(LEAD_RADIUS_UM, CONE_RADIUS_UM - slope * depth);
  const reachThere = sideUm <= LEAD_RADIUS_UM ? LEAD_DEPTH_UM : (CONE_RADIUS_UM - sideUm) / slope;
  if (radiusThere > sideUm && reachThere > depth) return -Math.min(radiusThere - sideUm, reachThere - depth);
  return Math.min(
    Math.hypot(Math.max(0, sideUm - CONE_RADIUS_UM), depth),
    Math.hypot(Math.max(0, sideUm - LEAD_RADIUS_UM), Math.max(0, depth - LEAD_DEPTH_UM)),
    pointToSegmentDistUm(sideUm, depth, CONE_RADIUS_UM, 0, LEAD_RADIUS_UM, CONE_HEIGHT_UM)
  );
}

/** Solder joints on the underside: through-hole pads of the parts on top, and the wires in the vias of a milled board. */
function collectJoints(doc: ShieldDocument): Array<Pick<NearMiss, 'ownerId' | 'owner' | 'who' | 'xUm' | 'yUm'>> {
  const onTop = new Set(doc.parts.filter((p) => p.side === 'top' && p.role !== 'mounting-hole').map((p) => p.id));
  const pads = resolveAllPads(doc).filter((p) => p.kind === 'tht' && onTop.has(p.partId));
  const netLabel = new Map(doc.nets.map((n) => [n.id, n.label]));
  return [
    ...pads.map((p) => ({ ownerId: p.partId, owner: p.refDes, who: `${p.refDes}.${p.padName}`, xUm: p.xUm, yUm: p.yUm })),
    ...(isUnplatedBoard(doc.rules) ? doc.vias : []).map((v) => ({
      ownerId: v.id,
      owner: 'the via',
      who: `Wire via (${netLabel.get(v.netId) ?? v.netId})`,
      xUm: v.xUm,
      yUm: v.yUm
    }))
  ];
}

function findJointMisses(doc: ShieldDocument, shieldZBottomUm: IntUm, baseBodies: ReadonlyArray<AssemblySolidBody>): NearMiss[] {
  const joints = collectJoints(doc);
  const below = baseBodies.filter(
    (b) => b.aabbUm.minZ < shieldZBottomUm && b.aabbUm.maxZ > shieldZBottomUm - LEAD_DEPTH_UM - JOINT_AIR_UM
  );
  return below.flatMap((body) => {
    const plans = body.primitives.map(planOf);
    const depthUm = shieldZBottomUm - body.aabbUm.maxZ;
    return joints.flatMap((j) => {
      const axis = { rect: { minX: j.xUm, minY: j.yUm, maxX: j.xUm, maxY: j.yUm }, radiusUm: 0 };
      const gapUm = solderJointGapUm(Math.min(...plans.map((plan) => planGapUm(axis, plan))), depthUm);
      return gapUm < JOINT_AIR_UM ? [{ ...j, what: 'joint' as const, body, gapUm }] : [];
    });
  });
}

/** Parts on the bottom side that nearly touch a body or the PCB below; a real overlap has its own finding already. */
function findBodyMisses(
  doc: ShieldDocument,
  basePcb: AssemblySolidBody,
  baseBodies: ReadonlyArray<AssemblySolidBody>,
  shieldBodies: ReadonlyArray<AssemblySolidBody>,
  known: ReadonlyArray<AssemblyCollisionIssue>
): NearMiss[] {
  const reported = new Set(known.map((c) => `${c.bodyAId}|${c.bodyBId}`));
  const parts = doc.parts.filter((p) => p.side === 'bottom' && !p.standoff);
  return parts.flatMap((part) => {
    const own = shieldBodies.find((b) => b.id === part.id);
    if (!own) return [];
    return [basePcb, ...baseBodies].flatMap((body) => {
      if (reported.has(`${part.id}|${body.id}`)) return [];
      let gapUm = Infinity;
      for (const a of own.primitives) {
        for (const b of body.primitives) {
          const [boxA, boxB] = [primitiveAabbUm(a), primitiveAabbUm(b)];
          const side = planGapUm(planOf(a), planOf(b));
          const up = Math.max(boxA.minZ - boxB.maxZ, boxB.minZ - boxA.maxZ);
          gapUm = Math.min(gapUm, side > 0 || up > 0 ? Math.hypot(Math.max(0, side), Math.max(0, up)) : Math.max(side, up));
        }
      }
      if (gapUm >= JOINT_AIR_UM) return [];
      const { id: ownerId, refDes, xUm, yUm } = part;
      return [{ ownerId, owner: refDes, who: refDes, what: 'body' as const, body, gapUm, xUm, yUm }];
    });
  });
}

/** The words with which all labels begin: "C11 (47µ)" for "C11 (47µ) Can" and "C11 (47µ) Metal Top". */
export function commonLabel(labels: ReadonlyArray<string>): string {
  const words = labels[0].split(' ');
  const n = words.findIndex((w, i) => labels.some((l) => l.split(' ')[i] !== w));
  return n > 0 ? words.slice(0, n).join(' ') : labels[0];
}

/** One finding for each owner and place below: a component made of several bodies counts once, with its worst gap. */
function mergeBySpot(misses: ReadonlyArray<NearMiss>): Array<{ miss: NearMiss; labels: string[] }> {
  const out: Array<{ miss: NearMiss; labels: string[] }> = [];
  for (const miss of [...misses].sort((a, b) => a.gapUm - b.gapUm)) {
    const same = out.find((o) => o.miss.ownerId === miss.ownerId && plansOverlap(o.miss.body.aabbUm, miss.body.aabbUm));
    if (!same) out.push({ miss, labels: [miss.body.label] });
    else if (!same.labels.includes(miss.body.label)) same.labels.push(miss.body.label);
  }
  return out;
}

function describe({ miss, labels }: { miss: NearMiss; labels: string[] }): string {
  const mm = (Math.abs(miss.gapUm) / 1000).toFixed(2);
  const below = miss.body.id === 'base-board' ? 'the board below' : `${commonLabel(labels)} on the board below`;
  const joint = miss.what === 'joint';
  const subject = joint ? `${miss.who}: lead and solder` : `${miss.who} on the bottom side`;
  const text =
    miss.gapUm < 0
      ? `${subject} ${joint ? 'need' : 'needs'} ${mm} mm more room above ${below}. Move ${miss.owner}${joint ? '' : ' or place it on top'}.`
      : `${subject} ${joint ? 'have' : 'has'} only ${mm} mm of air to ${below}. Move ${miss.owner} or insulate the spot.`;
  return `${text} Heights are model values.`;
}

/**
 * Checks what hangs below the Shield against the bodies of the base board: an overlap is an error, less than 0.5 mm of
 * air a warning. Only what the user can move counts, the bare Shield PCB has its own check. A carrier lies below its
 * base board, so nothing is found there: `findCarrierIssues` checks it.
 */
export function findUndersideIssues(input: {
  readonly doc: ShieldDocument;
  readonly shieldZBottomUm: IntUm;
  readonly basePcb: AssemblySolidBody;
  readonly baseBodies: ReadonlyArray<AssemblySolidBody>;
  readonly shieldBodies: ReadonlyArray<AssemblySolidBody>;
  /** Overlaps of bodies that are reported already. */
  readonly known: ReadonlyArray<AssemblyCollisionIssue>;
}): AssemblyCollisionIssue[] {
  const { doc, shieldZBottomUm, basePcb, baseBodies, shieldBodies, known } = input;
  const misses = [
    ...findJointMisses(doc, shieldZBottomUm, baseBodies),
    ...findBodyMisses(doc, basePcb, baseBodies, shieldBodies, known)
  ];
  return mergeBySpot(misses).map((m) => ({
    severity: m.miss.gapUm < 0 ? 'error' : 'warning',
    bodyAId: m.miss.ownerId,
    bodyBId: m.miss.body.id,
    overlapVolumeUm3: 0,
    message: describe(m),
    gapUm: Math.round(m.miss.gapUm),
    xUm: m.miss.xUm,
    yUm: m.miss.yUm
  }));
}
