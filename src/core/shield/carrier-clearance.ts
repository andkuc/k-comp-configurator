// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Room on a Carrier: Parts Against the Board That Stands on Its Sockets, and Against These Sockets (100% DOM-Free)
import type { AssemblyCollisionIssue, IntUm, MechanicalAssemblyIR, PlacedShieldPart, PointUm, ShieldDocument, ShieldOutlineRectUm } from '../../types';
import { getFootprintDef } from './footprints';
import { moduleSocketHeightMm } from './module-footprint';
import { mmToUm } from './model';
import { TOUCH_UM, type TightSpot } from './section/air-gap';
import { findPartHeadroom, hangingSolids, sharedPlace, solidsByPart } from './section/headroom';
import { solidBoundsUm } from './section/section';
import { buildShieldSolids, type ShieldSectionScene, type ShieldSolid } from './section/solids';
import { JOINT_AIR_UM } from './solder-access';

/** Way that a part keeps to both sides together: to the edge of the carrier and to the board, or to the sockets. */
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

/** Plastic of the two halves of the headers that carry the board. Together they fill the whole height between the boards. */
function socketSolids(scene: ShieldSectionScene): ShieldSolid[] {
  return scene.solids.filter((o) => o.mating && o.kind === 'housing');
}

/** True when the module fits here without its socket: below the board, and not on top of the sockets that carry the board. */
function fitsWithoutSocket(own: ReadonlyArray<ShieldSolid>, scene: ShieldSectionScene, hanging: ReadonlyArray<ShieldSolid>, lowerUm: IntUm): boolean {
  const lowered = own.map((o) => ({ ...o, z0Um: o.z0Um - lowerUm, z1Um: o.z1Um - lowerUm }));
  return !findPartHeadroom(lowered, hanging, scene, JOINT_AIR_UM) && !findSocketHit(lowered, socketSolids(scene));
}

/** The socket strips that a part goes through, with a place in the middle of the first one. */
interface SocketHit {
  readonly ownerId: string;
  readonly refDes: ReadonlyArray<string>;
  readonly at: PointUm;
}

function findSocketHit(own: ReadonlyArray<ShieldSolid>, sockets: ReadonlyArray<ShieldSolid>): SocketHit | null {
  const hits = sockets.flatMap((socket) =>
    own.flatMap((o) => {
      const at = sharedPlace(o, socket);
      return at ? [{ socket, at }] : [];
    })
  );
  if (hits.length === 0) return null;
  const { ownerId } = hits[0].socket;
  const places = hits.filter((h) => h.socket.ownerId === ownerId).map((h) => h.at);
  places.sort((a, b) => a.yUm - b.yUm || a.xUm - b.xUm);
  return { ownerId, refDes: [...new Set(hits.map((h) => h.socket.refDes ?? h.socket.ownerId))], at: places[Math.floor(places.length / 2)] };
}

function unionOf(solids: ReadonlyArray<ShieldSolid>): ShieldOutlineRectUm {
  const bounds = solids.map(solidBoundsUm);
  return {
    minX: Math.min(...bounds.map((b) => b.minX)),
    minY: Math.min(...bounds.map((b) => b.minY)),
    maxX: Math.max(...bounds.map((b) => b.maxX)),
    maxY: Math.max(...bounds.map((b) => b.maxY))
  };
}

/** The smaller side of a part from above: turned, it needs no more width than this. */
function narrowSideUm(own: ReadonlyArray<ShieldSolid>): number {
  const { minX, minY, maxX, maxY } = unionOf(own);
  return Math.min(maxX - minX, maxY - minY);
}

/** True when the part is narrow enough for the room between two socket strips, turned or not, and low enough for it. */
function fitsBetweenSockets(own: ReadonlyArray<ShieldSolid>, sockets: ReadonlyArray<ShieldSolid>, hanging: ReadonlyArray<ShieldSolid>): boolean {
  if (Math.max(...own.map((o) => o.z1Um)) > Math.min(...hanging.map((o) => o.z0Um)) - JOINT_AIR_UM) return false;
  const strips = [...new Set(sockets.map((o) => o.ownerId))].map((id) => unionOf(sockets.filter((o) => o.ownerId === id)));
  const widthBetween = (from: 'minX' | 'minY', to: 'maxX' | 'maxY'): number => {
    const sorted = [...strips].sort((a, b) => a[from] - b[from]);
    return Math.max(0, ...sorted.slice(1).map((b, i) => b[from] - sorted[i][to]));
  };
  return narrowSideUm(own) + EDGE_UM <= Math.max(widthBetween('minX', 'maxX'), widthBetween('minY', 'maxY'));
}

/** True when the carrier is wide enough on one side of the board above it for this part, turned or not. */
function fitsBeside(own: ReadonlyArray<ShieldSolid>, scene: ShieldSectionScene, base: ShieldSolid): boolean {
  const [carrier, above] = [scene.shieldBoundsUm, solidBoundsUm(base)];
  const beside = Math.max(above.minX - carrier.minX, carrier.maxX - above.maxX, above.minY - carrier.minY, carrier.maxY - above.maxY);
  return narrowSideUm(own) + EDGE_UM <= beside;
}

/** What helps here, in the order of the least work. */
interface WaysOut {
  readonly beside: boolean;
  /** Between the socket strips; only for a part that is on one of them. */
  readonly between?: boolean;
  readonly solder?: boolean;
}

function adviceFor(part: PlacedShieldPart, ways: WaysOut): string {
  const canCable = !ways.beside && part.role === 'module-bridge' && part.moduleBridgeMode !== 'cable-breakout';
  const places = [...(ways.beside ? ['beside that board'] : []), ...(ways.between ? ['between its sockets'] : [])];
  const steps = [
    ...(places.length > 0 ? [['Move', places.join(' or ')]] : []),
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
 * Checks every part on a carrier against the board above it and the sockets that carry it. Reaching into the board or into a
 * socket strip is an error, less than 0.5 mm of air below the board a warning. One finding for each part, at its worst
 * place; for one that goes through the board the sockets do not matter any more. It measures the solids that the section
 * view draws, so both name the same gap. On a plug-in Shield, which lies above its base board, `findUndersideIssues` does this.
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
  const sockets = socketSolids(scene);
  const solids = solidsByPart(scene);

  const roomIssue = (part: PlacedShieldPart, own: ReadonlyArray<ShieldSolid>, spot: TightSpot): AssemblyCollisionIssue => {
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
  };
  const socketIssue = (part: PlacedShieldPart, own: ReadonlyArray<ShieldSolid>, hit: SocketHit): AssemblyCollisionIssue => {
    const ways = { beside: fitsBeside(own, scene, base), between: fitsBetweenSockets(own, sockets, hanging) };
    return {
      severity: 'error',
      bodyAId: part.id,
      bodyBId: hit.ownerId,
      overlapVolumeUm3: 0,
      message: `${part.refDes} (${part.valueLabel}) goes through the sockets of the ${boardName} (${hit.refDes.join(', ')}). ${adviceFor(part, ways)}`,
      ...hit.at
    };
  };

  return doc.parts.flatMap((part): AssemblyCollisionIssue[] => {
    const own = part.role === 'base-header' ? undefined : solids.get(part.id);
    if (!own) return [];
    const spot = belongsBetween(part) ? null : findPartHeadroom(own, hanging, scene, JOINT_AIR_UM);
    if (spot && spot.gapUm < 0) return [roomIssue(part, own, spot)];
    const hit = findSocketHit(own, sockets);
    if (hit) return [socketIssue(part, own, hit)];
    return spot ? [roomIssue(part, own, spot)] : [];
  });
}
