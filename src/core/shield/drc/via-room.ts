// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Room for the Wire Vias of a Milled Board: Parts That Lie on the Wire or on Its Solder Joints (#189, 100% DOM-Free)
import type { MechanicalAssemblyIR, PlacedShieldPart, ShieldDocument, ShieldVia } from '../../../types';
import { groupOf, largestOverlap, overlapBodyOf, type OverlapGroup } from '../body-overlap';
import { buildShieldSolids, type ShieldSolid } from '../section/solids';
import { isUnplatedBoard } from '../solder-access';
import type { ShieldDiagnosticIssue } from './types';

type Side = PlacedShieldPart['side'];

/** What stands on the Shield on one side: a part, or the plastic of a pin header. */
interface Standing {
  readonly partId: string;
  readonly refDes: string;
  readonly side: Side;
  readonly bodies: OverlapGroup;
}

interface Cover extends Pick<Standing, 'partId' | 'refDes' | 'side'> {
  /** The wire itself goes into the part, not only the edge of its solder joint. */
  readonly isOnWire: boolean;
}

/** Bodies and plastic on the Shield, for each part and side. */
function collectStanding(solids: ReadonlyArray<ShieldSolid>, middleUm: number): Standing[] {
  const found = new Map<string, { partId: string; refDes: string; side: Side; solids: ShieldSolid[] }>();
  for (const o of solids) {
    if (o.board !== 'shield' || !(o.kind === 'body' || o.kind === 'module-board' || o.kind === 'housing')) continue;
    const side: Side = o.z0Um + o.z1Um > 2 * middleUm ? 'top' : 'bottom';
    const key = `${side} ${o.ownerId}`;
    const known = found.get(key);
    if (known) known.solids.push(o);
    else found.set(key, { partId: o.ownerId, refDes: o.refDes ?? o.ownerId, side, solids: [o] });
  }
  return [...found.values()].map(({ solids: own, ...rest }) => ({ ...rest, bodies: groupOf(own.map(overlapBodyOf)) }));
}

function findCovers(standing: ReadonlyArray<Standing>, own: ReadonlyArray<ShieldSolid>): Cover[] {
  const wire = groupOf(own.filter((o) => o.kind === 'lead').map(overlapBodyOf));
  const joints = groupOf(own.filter((o) => o.kind === 'joint').map(overlapBodyOf));
  return standing.flatMap(({ bodies, ...part }) => {
    const isOnWire = largestOverlap(wire, bodies) !== null;
    return isOnWire || largestOverlap(joints, bodies) ? [{ ...part, isOnWire }] : [];
  });
}

/** "On the top side U1 and R3 lie on it." */
function describeSide(side: Side, covers: ReadonlyArray<Cover>, isOnWire: boolean): string {
  const names = [...new Set(covers.filter((c) => c.side === side).map((c) => c.refDes))];
  if (names.length === 0) return '';
  const all = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  const one = names.length === 1;
  return isOnWire ? ` On the ${side} side ${all} ${one ? 'lies' : 'lie'} on it.` : ` On the ${side} side ${all} ${one ? 'stands' : 'stand'} on the edge of the joint.`;
}

/**
 * A milled board has no copper in its holes, so a wire goes through every via and is soldered on both sides. Where a part lies
 * on the wire there is no room for that (error), and where it reaches only the edge of a joint there is little (warning).
 * `assembly` belongs to the same document. Nothing for plated boards.
 */
export function checkWireViaRoom(doc: ShieldDocument, assembly: MechanicalAssemblyIR): ShieldDiagnosticIssue[] {
  if (doc.vias.length === 0 || !isUnplatedBoard(doc.rules)) return [];
  const { solids } = buildShieldSolids({ assembly, doc, pours: [] });
  const shield = assembly.layers.find((l) => l.id === 'shield-pcb')!;
  const standing = collectStanding(solids, shield.zBottomUm + shield.thicknessUm / 2);

  const describe = (via: ShieldVia): ShieldDiagnosticIssue[] => {
    const own = solids.filter((o) => o.ownerId === via.id && (o.kind === 'lead' || o.kind === 'joint'));
    const covers = findCovers(standing, own);
    if (covers.length === 0) return [];
    const isOnWire = covers.some((c) => c.isOnWire);
    const worst = covers.filter((c) => c.isOnWire === isOnWire);
    const names = [...new Set(worst.map((c) => c.refDes))].join(', ');
    const label = doc.nets.find((n) => n.id === via.netId)?.label ?? via.netId;
    const where = (['top', 'bottom'] as const).map((side) => describeSide(side, worst, isOnWire)).join('');
    return [{
      id: `drc_via_room_${via.id}`,
      code: 'DRC_VIA_NO_ROOM',
      category: 'drc',
      severity: isOnWire ? 'error' : 'warning',
      title: isOnWire ? `Via (${label}) lies under ${names}` : `Via (${label}) is close to ${names}`,
      explanation:
        `A milled board has no copper in its holes, so a wire goes through this via and is soldered on both sides.${where} ` +
        `Lead the net around, or move ${names}.`,
      xUm: via.xUm,
      yUm: via.yUm,
      netId: via.netId,
      viaId: via.id,
      partId: worst[0].partId,
      fix: { kind: 'reroute-via', viaId: via.id, label: `Lead ${label} around` }
    }];
  };
  return doc.vias.flatMap(describe);
}
