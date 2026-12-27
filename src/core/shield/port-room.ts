// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The Room a Plug or a Wire Needs in Front of the Opening at the Side of a Connector (#192, 100% DOM-Free)
import type {
  BoardProfile,
  Body3dPrimitive,
  EnclosureAccessFace,
  EnclosureFeatureHint,
  FootprintDef,
  IntUm,
  MechanicalAssemblyIR,
  PlacedBody3d,
  PlacedShieldPart,
  PointUm,
  ShieldDocument
} from '../../types';
import { buildMechanicalAssemblyIR, envelopeOf } from './assembly-ir';
import { primitiveAabbUm } from './body-geom';
import { groupOf, largestOverlap, overlapBodyOf, type OverlapBody, type OverlapGroup } from './body-overlap';
import { getFootprintDef } from './footprints';
import { transformLocalToWorldUm } from './model';
import { bodySolid } from './section/solids';

/** How far in front of an opening nothing should stand. An assumption, not from a data sheet: a plug and the first bend of its cable. */
export const PORT_ROOM_UM: IntUm = 20_000;
/** SMD parts and the like are lower than a plug or the hole for a wire, even right in front of it. */
const FLAT_UM: IntUm = 1_500;

type SideFace = Exclude<EnclosureAccessFace, 'top' | 'bottom'>;
type SidePort = EnclosureFeatureHint & { readonly accessFace: SideFace };

const OUTWARDS: Readonly<Record<SideFace, PointUm>> = {
  north: { xUm: 0, yUm: -1 },
  south: { xUm: 0, yUm: 1 },
  east: { xUm: 1, yUm: 0 },
  west: { xUm: -1, yUm: 0 }
};

const isSidePort = (f: EnclosureFeatureHint): f is SidePort => f.kind === 'side-port' && f.accessFace in OUTWARDS;

/** The opening at the side that a plug or a wire goes into; `null` for all other footprints. */
function findSidePort(fp: FootprintDef | null | undefined): SidePort | null {
  return fp?.enclosureFeatures?.find(isSidePort) ?? null;
}

/** The direction on the board in which a plug is pulled out of a part, one of its components is ±1 at a quarter turn. */
export function getPortDirection(part: Pick<PlacedShieldPart, 'footprintId' | 'rotationDeg' | 'side'>): PointUm | null {
  const port = findSidePort(getFootprintDef(part.footprintId));
  if (!port) return null;
  const { xUm, yUm } = OUTWARDS[port.accessFace];
  return transformLocalToWorldUm(xUm, yUm, { xUm: 0, yUm: 0, rotationDeg: part.rotationDeg, side: part.side });
}

/** As wide and as high as the opening, from the front of the body outwards, without what is flat enough to be passed over. */
function roomInFront(port: SidePort, body3d: ReadonlyArray<Body3dPrimitive>): Body3dPrimitive {
  const boxes = body3d.map(primitiveAabbUm);
  const { widthUm } = port;
  const zUm = Math.max(port.zUm, FLAT_UM);
  const heightUm = port.zUm + port.heightUm - zUm;
  const alongX = { shape: 'box', xUm: port.xUm, zUm, widthUm, depthUm: PORT_ROOM_UM, heightUm } as const;
  // On the short sides the width of an opening counts along y, as for the ports of a base board
  const alongY = { shape: 'box', yUm: port.yUm, zUm, widthUm: PORT_ROOM_UM, depthUm: widthUm, heightUm } as const;
  switch (port.accessFace) {
    case 'north': return { ...alongX, yUm: Math.min(...boxes.map((b) => b.minY)) - PORT_ROOM_UM };
    case 'south': return { ...alongX, yUm: Math.max(...boxes.map((b) => b.maxY)) };
    case 'west': return { ...alongY, xUm: Math.min(...boxes.map((b) => b.minX)) - PORT_ROOM_UM };
    case 'east': return { ...alongY, xUm: Math.max(...boxes.map((b) => b.maxX)) };
  }
}

/** Something that may stand in front of an opening. */
export interface PortObstacle {
  readonly ownerId: string;
  readonly label: string;
  readonly bodies: OverlapGroup;
}

/** What stands in the room in front of the opening of a part; empty for a part without one. */
export function findInFrontOfPort<T extends PortObstacle>(part: PlacedShieldPart, assembly: MechanicalAssemblyIR, obstacles: ReadonlyArray<T>): T[] {
  const fp = getFootprintDef(part.footprintId);
  const port = findSidePort(fp);
  const shield = assembly.layers.find((l) => l.id === 'shield-pcb');
  if (!fp || !port || !shield) return [];
  const room = groupOf([envelopeOf([roomInFront(port, fp.body3d)], part, shield.zBottomUm, shield.zBottomUm + shield.thicknessUm)]);
  return obstacles.filter((o) => o.ownerId !== part.id && largestOverlap(room, o.bodies) !== null);
}

function solidOf(p: PlacedBody3d): OverlapBody {
  const [extent, shape] = bodySolid(p);
  return overlapBodyOf({ id: 0, ...extent, ...shape });
}

/** Tells for places on a Shield whether something of the base board stands up in front of the opening there. */
export function createPortTest(board: BoardProfile, doc: ShieldDocument): (part: PlacedShieldPart) => boolean {
  const assembly = buildMechanicalAssemblyIR(board, { ...doc, parts: [] });
  const obstacles = assembly.bodies.map((b) => ({ ownerId: b.id, label: b.label, bodies: groupOf(b.primitives.map(solidOf)) }));
  return (part) => findInFrontOfPort(part, assembly, obstacles).length === 0;
}
