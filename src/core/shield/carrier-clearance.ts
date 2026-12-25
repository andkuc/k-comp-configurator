// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Room on a Carrier: Parts Against the Underside of the Board That Stands on Its Sockets (100% DOM-Free)
import type { AssemblyCollisionIssue, IntUm, MechanicalAssemblyIR, PlacedShieldPart, ShieldDocument } from '../../types';
import { plansOverlap } from './body-geom';
import { getFootprintDef } from './footprints';
import { moduleSocketHeightMm } from './module-footprint';
import { mmToUm } from './model';
import { TOUCH_UM, type TightSpot } from './section/air-gap';
import { findPartHeadroom, hangingSolids, solidsByPart } from './section/headroom';
import { solidBoundsUm } from './section/section';
import { buildShieldSolids, type ShieldSectionScene, type ShieldSolid } from './section/solids';
import { JOINT_AIR_UM } from './solder-access';

/** Way that a part keeps to the edge of the carrier and to the board, both together. */
const EDGE_UM = 1_000;

/** What may reach up to the board: its own sockets, and what holds the two together. */
function belongsBetween(part: PlacedShieldPart): boolean {
  return part.role === 'base-header' || part.role === 'mounting-hole' || part.role === 'standoff' || Boolean(part.standoff);
}

/** Height that a module loses when it is soldered in without its socket; 0 when it has none. */
function socketUm(part: PlacedShieldPart): IntUm {
  if (part.role !== 'module-bridge' || part.moduleBridgeMode !== 'socket-on-shield') return 0;
  return mmToUm(moduleSocketHeightMm(getFootprintDef(part.footprintId)?.moduleGeometry, false));
}

/** True when the module fits here without its socket: below the board, and not on top of the sockets that carry the board. */
function fitsWithoutSocket(own: ReadonlyArray<ShieldSolid>, scene: ShieldSectionScene, hanging: ReadonlyArray<ShieldSolid>, lowerUm: IntUm): boolean {
  const lowered = own.map((o) => ({ ...o, z0Um: o.z0Um - lowerUm, z1Um: o.z1Um - lowerUm }));
  if (findPartHeadroom(lowered, hanging, scene, JOINT_AIR_UM)) return false;
  const sockets = scene.solids.filter((o) => o.mating && o.kind === 'housing');
  return !lowered.some((o) => {
    const bounds = solidBoundsUm(o);
    return sockets.some((s) => o.z0Um < s.z1Um && s.z0Um < o.z1Um && plansOverlap(bounds, solidBoundsUm(s)));
  });
}

/** True when the carrier is wide enough on one side of the board above it for this part, turned or not. */
function fitsBeside(own: ReadonlyArray<ShieldSolid>, scene: ShieldSectionScene, base: ShieldSolid): boolean {
  const bounds = own.map(solidBoundsUm);
  const across = Math.max(...bounds.map((b) => b.maxX)) - Math.min(...bounds.map((b) => b.minX));
  const along = Math.max(...bounds.map((b) => b.maxY)) - Math.min(...bounds.map((b) => b.minY));
  const [carrier, above] = [scene.shieldBoundsUm, solidBoundsUm(base)];
  const beside = Math.max(above.minX - carrier.minX, carrier.maxX - above.maxX, above.minY - carrier.minY, carrier.maxY - above.maxY);
  return Math.min(across, along) + EDGE_UM <= beside;
}

/** What helps here, in the order of the least work. */
interface WaysOut {
  readonly beside: boolean;
  readonly solder: boolean;
}

function adviceFor(part: PlacedShieldPart, ways: WaysOut): string {
  const canCable = !ways.beside && part.role === 'module-bridge' && part.moduleBridgeMode !== 'cable-breakout';
  const steps = [
    ...(ways.beside ? [['Move', 'beside that board']] : []),
    ...(ways.solder ? [['Solder', 'directly without the socket']] : []),
    ...(canCable ? [['Connect', 'by cable beside that board']] : [])
  ];
  if (steps.length === 0) return `This carrier is too narrow to place ${part.refDes} beside that board.`;
  return `${steps.map(([verb, how], i) => (i === 0 ? `${verb} ${part.refDes} ${how}` : `${verb.toLowerCase()} it ${how}`)).join(' or ')}.`;
}

function describe(part: PlacedShieldPart, gapUm: number, boardName: string, ways: WaysOut): string {
  const mm = (Math.abs(gapUm) / 1000).toFixed(2);
  const who = `${part.refDes} (${part.valueLabel})`;
  let text = `${who} has only ${mm} mm of air below the ${boardName}.`;
  if (Math.abs(gapUm) <= TOUCH_UM) text = `${who} touches the ${boardName} above it.`;
  else if (gapUm < 0) text = `${who} needs ${mm} mm more room below the ${boardName}.`;
  return `${text} ${adviceFor(part, ways)}`;
}

/**
 * Checks every part on a carrier against the board above it: reaching into it is an error, less than 0.5 mm of air a
 * warning. One finding for each part, at its worst place. It measures the solids that the section view draws, so both name
 * the same gap. On a plug-in Shield, which lies above its base board, `findUndersideIssues` does this.
 */
export function findCarrierIssues(input: {
  readonly doc: ShieldDocument;
  readonly assembly: Pick<MechanicalAssemblyIR, 'layers' | 'bodies'>;
  readonly boardName: string;
}): AssemblyCollisionIssue[] {
  const { doc, assembly, boardName } = input;
  const scene = buildShieldSolids({ assembly, doc, pours: [] });
  if (scene.upperBoard !== 'base') return [];
  const hanging = hangingSolids(scene);
  const base = hanging.find((o) => o.kind === 'board')!;
  const solids = solidsByPart(scene);
  const found = doc.parts.flatMap((part): Array<{ part: PlacedShieldPart; own: ShieldSolid[]; spot: TightSpot }> => {
    const own = belongsBetween(part) ? undefined : solids.get(part.id);
    const spot = own && findPartHeadroom(own, hanging, scene, JOINT_AIR_UM);
    return spot ? [{ part, own, spot }] : [];
  });
  return found.map(({ part, own, spot }) => {
    const lowerUm = socketUm(part);
    const ways = { beside: fitsBeside(own, scene, base), solder: lowerUm > 0 && fitsWithoutSocket(own, scene, hanging, lowerUm) };
    return {
      severity: spot.gapUm < 0 ? 'error' : 'warning',
      bodyAId: part.id,
      bodyBId: spot.upper.ownerId,
      overlapVolumeUm3: 0,
      message: describe(part, spot.gapUm, boardName, ways),
      gapUm: Math.round(spot.gapUm),
      xUm: spot.xUm,
      yUm: spot.yUm
    };
  });
}
