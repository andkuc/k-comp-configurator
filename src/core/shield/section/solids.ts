// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Everything in a Shield Stack as Solids: Boards, Bodies, Copper, Headers, Leads & Solder Joints (µm, 100% DOM-Free)
import type {
  AssemblyBoardLayer,
  AssemblySolidBody,
  Body3dPrimitive,
  CopperLayerId,
  MechanicalAssemblyIR,
  PlacedShieldPart,
  PointUm,
  ShieldDocument,
  ShieldOutlineRectUm
} from '../../../types';
import { primitiveAabbUm } from '../body-geom';
import type { ComputedPourIsland } from '../copper-pour';
import { getFootprintDef } from '../footprints';
import { flattenGraphicItem } from '../graphics-geom';
import {
  cableHeaderElements,
  computeMatingHeaderLayout,
  flatModuleHeaderElements,
  matingPinElements,
  uprightModuleHeaderElements,
  type HeaderElement
} from '../header-stack';
import { mmToUm, transformLocalToWorldUm } from '../model';
import { computeUprightModuleLayout, isUprightModule, moduleHeaderSeries, modulePcbBottomMm, moduleTopBlockUm } from '../module-footprint';
import { resolveAllPads, type ResolvedPad } from '../routing/geom';
import { layersReachingPad } from '../routing/net-graph';
import { buildShieldMaterialPaths } from '../shield-material';
import { isUnplatedBoard } from '../solder-access';
import { SOLDER_JOINT_UM } from '../underside-clearance';
import { solidBoundsUm, type RoundHoleUm, type SectionSolid, type SolidExtent, type SolidShape } from './section';

/** Thickness of 1 oz copper and of the copper in a plated hole (typical values). */
const COPPER_PER_OZ_UM = 35;
const PLATING_UM = 25;
/** Height above the board at which a lead bends towards a body beside its pad, unless the middle of the body is lower. */
const MAX_LEAD_BEND_UM = 1500;

export type ShieldSolidKind =
  | 'board'
  | 'module-board'
  | 'body'
  | 'copper'
  | 'plating'
  /** Solder between a pin and the plated wall of its hole. */
  | 'fill'
  /** Plastic and metal of pin headers and sockets. */
  | 'housing'
  | 'contact'
  | 'lead'
  | 'joint';

/** What a solid is. The words for it belong to the view; `label` is the name from the board or module data. */
export interface ShieldSolidInfo {
  readonly kind: ShieldSolidKind;
  readonly board: 'base' | 'shield';
  /** Header that joins the two boards: left out when the distance between them is measured. */
  readonly mating?: true;
  /** Part, base-board body, trace, via or pour; `base-board` and `shield-pcb` for the boards. */
  readonly ownerId: string;
  readonly refDes?: string;
  readonly label?: string;
  readonly colorHex?: string;
  readonly padName?: string;
  readonly netId?: string;
  readonly layer?: CopperLayerId;
}

export type ShieldSolid = SectionSolid & ShieldSolidInfo;

export interface ShieldSectionScene {
  /** In drawing order: what sits inside another solid comes after it. */
  readonly solids: ReadonlyArray<ShieldSolid>;
  readonly upperBoard: 'base' | 'shield';
  /** Underside and top of the upper board. */
  readonly upperBottomUm: number;
  readonly upperTopUm: number;
  readonly shieldBoundsUm: ShieldOutlineRectUm;
}

export interface ShieldSectionInput {
  readonly assembly: Pick<MechanicalAssemblyIR, 'layers' | 'bodies'>;
  readonly doc: ShieldDocument;
  readonly pours: ReadonlyArray<ComputedPourIsland>;
}

/** Surface on which something stands, and the direction away from it. Heights count from here. */
interface Face {
  readonly zUm: number;
  readonly up: 1 | -1;
}

interface Build {
  readonly doc: ShieldDocument;
  readonly pours: ReadonlyArray<ComputedPourIsland>;
  readonly thicknessUm: number;
  readonly faces: Readonly<Record<PlacedShieldPart['side'], Face>>;
  readonly unplated: boolean;
  readonly drills: ReadonlyArray<RoundHoleUm>;
  add(info: ShieldSolidInfo, extent: SolidExtent, shape: SolidShape): void;
}

type PadInfo = Pick<ShieldSolidInfo, 'ownerId' | 'refDes' | 'padName' | 'netId'>;

function extentAt(face: Face, fromUm: number, toUm: number): SolidExtent {
  const a = face.zUm + face.up * fromUm;
  const b = face.zUm + face.up * toUm;
  return { z0Um: Math.min(a, b), z1Um: Math.max(a, b) };
}

function primitiveShape(p: Body3dPrimitive): SolidShape {
  if (p.shape === 'box') return { shape: 'box', minX: p.xUm, minY: p.yUm, maxX: p.xUm + p.widthUm, maxY: p.yUm + p.depthUm };
  const at = { xUm: p.xUm, yUm: p.yUm, radiusUm: p.diameterUm / 2 };
  return p.axis === 'x' || p.axis === 'y' ? { shape: 'log', axis: p.axis, ...at, halfLengthUm: p.heightUm / 2 } : { shape: 'post', ...at };
}

/** Rectangle around a point, turned with its part. */
function turnedRect(centre: PointUm, halfX: number, halfY: number, rotationDeg: number): SolidShape {
  const quarter = rotationDeg / 90;
  if (Number.isInteger(quarter)) {
    const [hx, hy] = quarter % 2 === 0 ? [halfX, halfY] : [halfY, halfX];
    return { shape: 'box', minX: centre.xUm - hx, minY: centre.yUm - hy, maxX: centre.xUm + hx, maxY: centre.yUm + hy };
  }
  const rad = (rotationDeg * Math.PI) / 180;
  const corner = (x: number, y: number): PointUm => ({
    xUm: centre.xUm + x * Math.cos(rad) - y * Math.sin(rad),
    yUm: centre.yUm + x * Math.sin(rad) + y * Math.cos(rad)
  });
  return { shape: 'plate', rings: [[corner(-halfX, -halfY), corner(halfX, -halfY), corner(halfX, halfY), corner(-halfX, halfY)]] };
}

function padInfo(pad: ResolvedPad): PadInfo {
  return { ownerId: pad.partId, refDes: pad.refDes, padName: pad.padName, netId: pad.netId };
}

function addBoards(b: Build, base: AssemblyBoardLayer, shield: AssemblyBoardLayer): void {
  const extent = (l: AssemblyBoardLayer): SolidExtent => ({ z0Um: l.zBottomUm, z1Um: l.zBottomUm + l.thicknessUm });
  const baseHoles = base.mountingHoles.map((h) => ({ xUm: h.xUm, yUm: h.yUm, radiusUm: h.drillUm / 2 }));
  b.add({ kind: 'board', board: 'base', ownerId: base.id }, { ...extent(base), holes: baseHoles }, { shape: 'plate', rings: [base.outlinePolygon] });
  const material = buildShieldMaterialPaths(shield.outlinePolygon, shield.cutouts).map((path) => path.map((p) => ({ xUm: p.x, yUm: p.y })));
  b.add({ kind: 'board', board: 'shield', ownerId: shield.id }, { ...extent(shield), holes: b.drills }, { shape: 'plate', rings: material });
}

function addBaseBodies(b: Build, bodies: ReadonlyArray<AssemblySolidBody>): void {
  for (const body of bodies) {
    if (body.owner !== 'base-board') continue;
    const info: ShieldSolidInfo = { kind: 'body', board: 'base', ownerId: body.id, label: body.label, colorHex: body.colorHex };
    for (const p of body.primitives) {
      const { minZ: z0Um, maxZ: z1Um } = primitiveAabbUm(p);
      b.add(info, { z0Um, z1Um }, primitiveShape(p));
    }
  }
}

/** Pours, traces, copper graphics, pads and vias, and the copper in plated holes. */
function addCopper(b: Build, pads: ReadonlyArray<ResolvedPad>): void {
  const { doc, faces, thicknessUm, drills } = b;
  const copperUm = COPPER_PER_OZ_UM * doc.rules.copperWeightOz;
  const addFlat = (info: Omit<ShieldSolidInfo, 'kind' | 'board'>, layer: CopperLayerId, shape: SolidShape, holes = drills): void => {
    const extent = extentAt(faces[layer === 'F.Cu' ? 'top' : 'bottom'], 0, copperUm);
    b.add({ kind: 'copper', board: 'shield', layer, ...info }, { ...extent, holes, sideHidden: true }, shape);
  };
  const addPlating = (info: PadInfo, xUm: number, yUm: number, drillUm: number): void => {
    const extent = extentAt(faces.top, -thicknessUm - copperUm, copperUm);
    const holes = [{ xUm, yUm, radiusUm: drillUm / 2 }];
    b.add({ kind: 'plating', board: 'shield', ...info }, { ...extent, holes, sideHidden: true }, { shape: 'post', xUm, yUm, radiusUm: drillUm / 2 + PLATING_UM });
  };

  for (const island of b.pours) {
    addFlat({ ownerId: island.zoneId, netId: island.netId }, island.layer, { shape: 'plate', rings: [island.outer, ...island.holes] });
  }
  for (const t of doc.traces) {
    const [from, to] = [{ xUm: t.x1Um, yUm: t.y1Um }, { xUm: t.x2Um, yUm: t.y2Um }];
    addFlat({ ownerId: t.id, netId: t.netId }, t.layer, { shape: 'bar', from, to, radiusUm: t.widthUm / 2 });
  }
  for (const g of doc.graphics) {
    if (g.layer !== 'F.Cu' && g.layer !== 'B.Cu') continue;
    const flat = flattenGraphicItem(g);
    const info = { ownerId: g.id, netId: g.netId };
    for (const ring of flat.filledPolygons) addFlat(info, g.layer, { shape: 'plate', rings: [ring] });
    for (const s of flat.segments) {
      const [from, to] = [{ xUm: s.x1Um, yUm: s.y1Um }, { xUm: s.x2Um, yUm: s.y2Um }];
      addFlat(info, g.layer, { shape: 'bar', from, to, radiusUm: s.widthUm / 2 });
    }
  }
  for (const pad of pads) {
    if (pad.kind === 'npth') continue;
    const isRound = pad.shape === 'circle' || pad.shape === 'oval'; // an oval counts as round, as in the design rule check
    const shape: SolidShape = isRound
      ? { shape: 'post', xUm: pad.xUm, yUm: pad.yUm, radiusUm: Math.max(pad.widthUm, pad.heightUm) / 2 }
      : turnedRect(pad, pad.widthUm / 2, pad.heightUm / 2, pad.rotationDeg);
    for (const layer of pad.layers) addFlat(padInfo(pad), layer, shape);
    if (pad.kind === 'tht' && !b.unplated) addPlating(padInfo(pad), pad.xUm, pad.yUm, pad.drillUm);
  }
  for (const v of doc.vias) {
    const info = { ownerId: v.id, netId: v.netId };
    for (const layer of ['F.Cu', 'B.Cu'] as const) addFlat(info, layer, { shape: 'post', xUm: v.xUm, yUm: v.yUm, radiusUm: v.diameterUm / 2 });
    if (!b.unplated) addPlating(info, v.xUm, v.yUm, v.drillUm);
  }
}

/** Solder cone on one side of the Shield. */
function addJoint(b: Build, info: PadInfo, at: PointUm, side: PlacedShieldPart['side'], mating?: true): void {
  const { coneRadius, coneHeight, leadRadius } = SOLDER_JOINT_UM;
  const shape: SolidShape = { shape: 'cone', xUm: at.xUm, yUm: at.yUm, radiusUm: coneRadius, tipRadiusUm: leadRadius, narrow: side === 'top' ? 'up' : 'down' };
  b.add({ kind: 'joint', board: 'shield', ...(mating ? { mating } : {}), ...info }, extentAt(b.faces[side], 0, coneHeight), shape);
}

/** A milled board has no copper in its vias: a wire goes through, soldered on both sides. */
function addWireVias(b: Build): void {
  const { leadRadius, leadDepth } = SOLDER_JOINT_UM;
  for (const v of b.doc.vias) {
    const info = { ownerId: v.id, netId: v.netId };
    const extent = extentAt(b.faces.top, -b.thicknessUm - leadDepth, leadDepth);
    b.add({ kind: 'lead', board: 'shield', ...info }, extent, { shape: 'post', xUm: v.xUm, yUm: v.yUm, radiusUm: Math.min(leadRadius, v.drillUm / 2) });
    addJoint(b, info, v, 'top');
    addJoint(b, info, v, 'bottom');
  }
}

/** Where the elements of a header stand: in the assembly frame, or in the frame of a module on its side of the Shield. */
interface HeaderPlace {
  readonly face: Face;
  readonly rotationDeg: number;
  toWorld(xUm: number, yUm: number): PointUm;
}

function addHeaderElement(b: Build, el: HeaderElement, info: Omit<ShieldSolidInfo, 'kind'>, place: HeaderPlace): void {
  const { face, rotationDeg } = place;
  const centre = place.toWorld(mmToUm((el.min[0] + el.max[0]) / 2), mmToUm((el.min[1] + el.max[1]) / 2));
  const [halfX, halfY] = [0, 1].map((i) => ((el.max[i] - el.min[i]) * 1000) / 2);
  const extent = extentAt(face, mmToUm(el.min[2]), mmToUm(el.max[2]));
  if (extent.z1Um - extent.z0Um < 1) return;
  const solid: ShieldSolidInfo = { kind: el.kind, ...info };
  if (el.kind !== 'joint') {
    const strip = el.kind === 'housing' ? { sideStrip: info.ownerId } : {};
    b.add(solid, { ...extent, ...strip }, turnedRect(centre, halfX, halfY, rotationDeg));
    return;
  }
  const tipRadiusUm = SOLDER_JOINT_UM.leadRadius;
  if (el.narrow !== '-y') {
    const narrow = (el.narrow === 'z') === (face.up === 1) ? 'up' : 'down';
    b.add(solid, extent, { shape: 'cone', ...centre, radiusUm: halfX, tipRadiusUm, narrow });
    return;
  }
  // On the front of an upright module. At odd angles the cone lies along the nearest axis
  const turns = ((Math.round(rotationDeg / 90) % 4) + 4) % 4;
  const lying = { axis: turns % 2 === 0 ? 'y' : 'x', taper: { tipRadiusUm, towards: turns === 1 || turns === 2 ? 1 : -1 } } as const;
  b.add(solid, extent, { shape: 'log', ...centre, halfLengthUm: halfY, radiusUm: halfX, ...lying });
}

function addMatingHeaders(b: Build, base: AssemblyBoardLayer, shield: AssemblyBoardLayer, pads: ReadonlyArray<ResolvedPad>): void {
  const shieldIsUpper = shield.zBottomUm > base.zBottomUm;
  const layout = shieldIsUpper ? computeMatingHeaderLayout(base, shield) : computeMatingHeaderLayout(shield, base);
  const place: HeaderPlace = { face: { zUm: 0, up: 1 }, rotationDeg: 0, toWorld: (xUm, yUm) => ({ xUm, yUm }) };
  for (const pad of pads) {
    if (pad.partRole !== 'base-header') continue;
    for (const el of matingPinElements(pad.xUm / 1000, pad.yUm / 1000, layout)) {
      const board = (el.on === 'upper') === shieldIsUpper ? 'shield' : 'base';
      addHeaderElement(b, el, { board, mating: true, ...padInfo(pad) }, place);
    }
    // The sockets on a carrier are soldered on its bottom; the pins of a plug-in Shield have their cone in the layout
    if (!shieldIsUpper) addJoint(b, padInfo(pad), pad, 'bottom', true);
  }
}

/**
 * True for a module without a pin table: its body in the assembly is only the envelope from the Shield up, with the height of
 * the module data. The section draws its PCB on a standard header instead, and on it a block for the rest of that height.
 */
export function isEnvelopeOnly(part: PlacedShieldPart): boolean {
  if (part.role !== 'module-bridge' || part.moduleBridgeMode === 'cable-breakout') return false;
  return !getFootprintDef(part.footprintId)?.moduleGeometry?.pins?.length;
}

/** Bodies, header and joints of a breakout module, on the same measures as the 3D view. */
function addModule(b: Build, part: PlacedShieldPart, body: AssemblySolidBody | undefined, pads: ReadonlyArray<ResolvedPad>): void {
  const face = b.faces[part.side];
  const mode = part.moduleBridgeMode;
  const footprint = getFootprintDef(part.footprintId);
  const phys = footprint?.moduleGeometry;
  const direct = mode === 'solder-on-shield';
  const thickMm = phys?.thicknessMm || 1.6;
  const shieldMm = b.thicknessUm / 1000;
  const info = { board: 'shield', ownerId: part.id, refDes: part.refDes } as const;
  const place: HeaderPlace = { face, rotationDeg: part.rotationDeg, toWorld: (xUm, yUm) => transformLocalToWorldUm(xUm, yUm, part) };
  const upright = mode !== 'cable-breakout' && isUprightModule(phys);
  const pcbUm = mmToUm(modulePcbBottomMm(phys, direct));

  body?.primitives.forEach((p, i) => {
    const { minZ, maxZ } = primitiveAabbUm(p);
    const isPcb = i === 0 && mode !== 'cable-breakout';
    const extent = isPcb && isEnvelopeOnly(part) ? extentAt(face, pcbUm, pcbUm + mmToUm(thickMm)) : { z0Um: minZ, z1Um: maxZ };
    const holes = isPcb && !upright ? (phys?.mountingHoles ?? []) : [];
    const drilled = holes.map((h) => ({ ...place.toWorld(mmToUm(h.xMm), mmToUm(h.yMm)), radiusUm: mmToUm(h.drillMm) / 2 }));
    b.add(
      { kind: isPcb ? 'module-board' : 'body', ...info, label: p.label ?? part.valueLabel, colorHex: p.colorHex },
      { ...extent, ...(drilled.length > 0 ? { holes: drilled } : {}) },
      primitiveShape(p)
    );
    const blockUm = isPcb ? moduleTopBlockUm(phys) : 0;
    if (blockUm === 0) return;
    const topUm = pcbUm + mmToUm(thickMm);
    b.add({ kind: 'body', ...info, label: p.label ?? part.valueLabel, colorHex: p.colorHex }, extentAt(face, topUm, topUm + blockUm), primitiveShape(p));
  });

  const at = (footprint?.pads ?? []).map((p) => ({ x: p.xUm / 1000, y: p.yUm / 1000 }));
  let elements: HeaderElement[];
  if (mode === 'cable-breakout') elements = cableHeaderElements(at, shieldMm);
  else if (phys && upright) elements = uprightModuleHeaderElements(at.map((p) => p.x), computeUprightModuleLayout(phys, direct), shieldMm, direct);
  else elements = flatModuleHeaderElements(at, modulePcbBottomMm(phys, direct), thickMm, shieldMm, direct, moduleHeaderSeries(phys));
  for (const el of elements) {
    const x = (el.min[0] + el.max[0]) / 2;
    const y = (el.min[1] + el.max[1]) / 2;
    const i = at.findIndex((p) => Math.abs(p.x - x) < 0.01 && (upright || Math.abs(p.y - y) < 0.01));
    const pad = el.kind === 'housing' ? undefined : pads[i];
    addHeaderElement(b, el, { ...info, ...(pad ? padInfo(pad) : {}) }, place);
  }
  // Socket tails are soldered on the other side of the Shield; soldered-in headers have their cone in the elements
  if (mode !== 'cable-breakout' && !direct) for (const pad of pads) addJoint(b, padInfo(pad), pad, part.side === 'top' ? 'bottom' : 'top');
}

/** Lead of a discrete part: straight up below its body, or up and over to a body that sits beside the pad. */
function addLead(b: Build, pad: ResolvedPad, face: Face, primitives: ReadonlyArray<Body3dPrimitive>): void {
  const { leadRadius: r, leadDepth } = SOLDER_JOINT_UM;
  const info: ShieldSolidInfo = { kind: 'lead', board: 'shield', ...padInfo(pad) };
  const nearest = primitives
    .map((p) => {
      const box = primitiveAabbUm(p);
      const xUm = Math.min(Math.max(pad.xUm, box.minX), box.maxX);
      const yUm = Math.min(Math.max(pad.yUm, box.minY), box.maxY);
      const heights = [box.minZ, box.maxZ].map((z) => (z - face.zUm) * face.up);
      return { xUm, yUm, heights, distUm: Math.hypot(xUm - pad.xUm, yUm - pad.yUm) };
    })
    .sort((a, c) => a.distUm - c.distUm || Math.min(...a.heights) - Math.min(...c.heights))[0];

  let topUm = leadDepth;
  if (nearest && nearest.distUm <= r) topUm = Math.max(0, Math.min(...nearest.heights));
  else if (nearest) {
    const bendUm = Math.min(MAX_LEAD_BEND_UM, Math.max(r, (nearest.heights[0] + nearest.heights[1]) / 2));
    topUm = bendUm + r;
    const [dx, dy] = [nearest.xUm - pad.xUm, nearest.yUm - pad.yUm];
    const middle = { xUm: pad.xUm + dx / 2, yUm: pad.yUm + dy / 2 };
    const shape: SolidShape =
      dx !== 0 && dy !== 0
        ? { shape: 'bar', from: pad, to: nearest, radiusUm: r }
        : { shape: 'log', axis: dx !== 0 ? 'x' : 'y', ...middle, halfLengthUm: nearest.distUm / 2, radiusUm: r };
    b.add(info, extentAt(face, bendUm - r, bendUm + r), shape);
  }
  b.add(info, extentAt(face, -b.thicknessUm - leadDepth, topUm), { shape: 'post', xUm: pad.xUm, yUm: pad.yUm, radiusUm: r });
}

function addDiscretePart(b: Build, part: PlacedShieldPart, body: AssemblySolidBody | undefined, pads: ReadonlyArray<ResolvedPad>): void {
  const primitives = body?.primitives ?? [];
  for (const p of primitives) {
    const { minZ: z0Um, maxZ: z1Um } = primitiveAabbUm(p);
    const info: ShieldSolidInfo = { kind: 'body', board: 'shield', ownerId: part.id, refDes: part.refDes, label: part.valueLabel, colorHex: p.colorHex };
    b.add(info, { z0Um, z1Um }, primitiveShape(p));
  }
  if (part.standoff || part.role === 'mounting-hole') return;
  for (const pad of pads) {
    if (pad.kind !== 'tht') continue;
    addLead(b, pad, b.faces[part.side], primitives);
    addJoint(b, padInfo(pad), pad, part.side === 'top' ? 'bottom' : 'top');
    // Bare leads on a milled board are soldered on the side of the part too, where copper arrives there
    const own: CopperLayerId = part.side === 'top' ? 'F.Cu' : 'B.Cu';
    if (!b.unplated || !pad.solderLayers.includes(own)) continue;
    const net = { traces: b.doc.traces.filter((t) => t.netId === pad.netId), islands: b.pours.filter((isl) => isl.netId === pad.netId) };
    if (pad.netId && layersReachingPad(pad, net).includes(own)) addJoint(b, padInfo(pad), pad, part.side);
  }
}

/** Turns a Shield on its base board into solids for the section, the side view and the air gap. */
export function buildShieldSolids(input: ShieldSectionInput): ShieldSectionScene {
  const { assembly, doc, pours } = input;
  const base = assembly.layers.find((l) => l.id === 'base-board')!;
  const shield = assembly.layers.find((l) => l.id === 'shield-pcb')!;
  const pads = resolveAllPads(doc);
  const drills = [
    ...pads.filter((p) => p.drillUm > 0).map((p) => ({ xUm: p.xUm, yUm: p.yUm, radiusUm: p.drillUm / 2 })),
    ...doc.vias.map((v) => ({ xUm: v.xUm, yUm: v.yUm, radiusUm: v.drillUm / 2 }))
  ];
  const solids: ShieldSolid[] = [];
  /** Leads and pins go through boards, plastic and solder, so they come after all of them. */
  const inner: ShieldSolid[] = [];
  const build: Build = {
    doc,
    pours,
    thicknessUm: shield.thicknessUm,
    faces: { top: { zUm: shield.zBottomUm + shield.thicknessUm, up: 1 }, bottom: { zUm: shield.zBottomUm, up: -1 } },
    unplated: isUnplatedBoard(doc.rules),
    drills,
    add(info, extent, shape) {
      const list = info.kind === 'lead' || info.kind === 'contact' ? inner : solids;
      const solid: ShieldSolid = { id: 0, ...extent, ...shape, ...info };
      if (!extent.holes) list.push(solid);
      else {
        // Only the holes that touch the solid, most copper has none
        const o = solidBoundsUm(solid);
        const near = (h: RoundHoleUm): boolean =>
          h.xUm + h.radiusUm > o.minX && h.xUm - h.radiusUm < o.maxX && h.yUm + h.radiusUm > o.minY && h.yUm - h.radiusUm < o.maxY;
        list.push({ ...solid, holes: extent.holes.filter(near) });
      }
    }
  };

  addBoards(build, base, shield);
  addBaseBodies(build, assembly.bodies);
  addCopper(build, pads);
  const padsByPart = new Map<string, ResolvedPad[]>();
  for (const pad of pads) padsByPart.set(pad.partId, [...(padsByPart.get(pad.partId) ?? []), pad]);
  const pinned = pads.filter((p) => p.kind === 'tht' && p.partRole !== 'mounting-hole' && p.partRole !== 'standoff');
  if (!build.unplated) {
    for (const p of pinned) {
      const extent: SolidExtent = { ...extentAt(build.faces.top, -build.thicknessUm, 0), sideHidden: true };
      build.add({ kind: 'fill', board: 'shield', ...padInfo(p) }, extent, { shape: 'post', xUm: p.xUm, yUm: p.yUm, radiusUm: p.drillUm / 2 });
    }
  } else addWireVias(build);
  addMatingHeaders(build, base, shield, pads);
  const bodyById = new Map(assembly.bodies.map((body) => [body.id, body]));
  for (const part of doc.parts) {
    if (part.role === 'base-header') continue;
    const [body, own] = [bodyById.get(part.id), padsByPart.get(part.id) ?? []];
    if (part.role !== 'module-bridge' || !part.sourceModuleCompId) addDiscretePart(build, part, body, own);
    else addModule(build, part, body, own);
  }
  const outline = shield.outlinePolygon;
  const upper = shield.zBottomUm > base.zBottomUm ? shield : base;
  return {
    solids: [...solids, ...inner].map((o, id) => ({ ...o, id })),
    upperBoard: upper === shield ? 'shield' : 'base',
    upperBottomUm: upper.zBottomUm,
    upperTopUm: upper.zBottomUm + upper.thicknessUm,
    shieldBoundsUm: solidBoundsUm({ id: 0, z0Um: 0, z1Um: 0, shape: 'plate', rings: [outline] })
  };
}
