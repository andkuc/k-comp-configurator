// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free MechanicalAssemblyIR Emitter & 3D Stack-Up Collision Engine (kcomp-assembly/1)
import {
  ASSEMBLY_IR_SCHEMA_ID,
  type Aabb3dUm,
  type AssemblyBoardLayer,
  type AssemblyCollisionIssue,
  type AssemblySolidBody,
  type BoardProfile,
  type Body3dPrimitive,
  type IntUm,
  type MechanicalAssemblyIR,
  type PlacedBody3d,
  type PlacedShieldPart,
  type ShieldDocument,
  type WorldEnclosureFeature
} from '../../types';
import { primitiveAabbUm, splitTurn } from './body-geom';
import { groupOf, largestOverlap, overlapBodyOf, type BodyOverlap, type OverlapBody, type OverlapGroup } from './body-overlap';
import { findBottomPartIssues } from './bottom-parts-clearance';
import { findCarrierIssues } from './carrier-clearance';
import { resolveEffectiveOutline } from './edge-cuts';
import { getFootprintDef } from './footprints';
import { mmToUm, transformLocalToWorldUm } from './model';
import { roundPolygonCornersUm } from './outline-fillet';
import { bodySolid, buildPartSolids, type ShieldSolid, type ShieldSolidKind } from './section/solids';
import { findShieldSlabCollisions } from './shield-material';
import { buildStandoffBody3d, formatStandoffLabel } from './standoffs';
import { findUndersideIssues } from './underside-clearance';

function unionAabb(list: ReadonlyArray<Aabb3dUm>): Aabb3dUm {
  if (list.length === 0) return { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  return {
    minX: Math.min(...list.map((a) => a.minX)),
    minY: Math.min(...list.map((a) => a.minY)),
    minZ: Math.min(...list.map((a) => a.minZ)),
    maxX: Math.max(...list.map((a) => a.maxX)),
    maxY: Math.max(...list.map((a) => a.maxY)),
    maxZ: Math.max(...list.map((a) => a.maxZ))
  };
}

function transformPartPrimitiveToWorld(
  prim: Body3dPrimitive,
  part: PlacedShieldPart,
  shieldZBottomUm: IntUm,
  shieldZTopUm: IntUm
): PlacedBody3d {
  // Quarter turns swap the sides of a body, or the axis of a lying one. The rest of the turn stays with it
  const { isSwapped, turnDeg } = splitTurn(part.rotationDeg);
  if (prim.shape === 'box' && turnDeg) {
    const [widthUm, depthUm] = isSwapped ? [prim.depthUm, prim.widthUm] : [prim.widthUm, prim.depthUm];
    const middle = transformLocalToWorldUm(prim.xUm + prim.widthUm / 2, prim.yUm + prim.depthUm / 2, part);
    const zUm = part.side === 'top' ? shieldZTopUm + prim.zUm : shieldZBottomUm - prim.zUm - prim.heightUm;
    return { ...prim, xUm: Math.round(middle.xUm - widthUm / 2), yUm: Math.round(middle.yUm - depthUm / 2), zUm, widthUm, depthUm, turnDeg };
  }
  if (prim.shape === 'box') {
    const corners = [
      transformLocalToWorldUm(prim.xUm, prim.yUm, part),
      transformLocalToWorldUm(prim.xUm + prim.widthUm, prim.yUm, part),
      transformLocalToWorldUm(prim.xUm + prim.widthUm, prim.yUm + prim.depthUm, part),
      transformLocalToWorldUm(prim.xUm, prim.yUm + prim.depthUm, part)
    ];
    const minX = Math.min(...corners.map((c) => c.xUm));
    const maxX = Math.max(...corners.map((c) => c.xUm));
    const minY = Math.min(...corners.map((c) => c.yUm));
    const maxY = Math.max(...corners.map((c) => c.yUm));
    const zUm = part.side === 'top' ? shieldZTopUm + prim.zUm : shieldZBottomUm - prim.zUm - prim.heightUm;
    return {
      shape: 'box',
      xUm: minX,
      yUm: minY,
      zUm,
      widthUm: Math.max(1, maxX - minX),
      depthUm: Math.max(1, maxY - minY),
      heightUm: prim.heightUm,
      ...(prim.label ? { label: prim.label } : {}),
      ...(prim.colorHex ? { colorHex: prim.colorHex } : {})
    };
  }

  const center = transformLocalToWorldUm(prim.xUm, prim.yUm, part);
  const localAxis = prim.axis || 'z';
  // Horizontal cylinders span their diameter in Z
  const zSpanUm = localAxis === 'z' ? prim.heightUm : prim.diameterUm;
  const axis = localAxis !== 'z' && isSwapped ? (localAxis === 'x' ? 'y' : 'x') : localAxis;
  const zUm = part.side === 'top' ? shieldZTopUm + prim.zUm : shieldZBottomUm - prim.zUm - zSpanUm;
  return {
    shape: 'cylinder',
    xUm: center.xUm,
    yUm: center.yUm,
    zUm,
    diameterUm: prim.diameterUm,
    heightUm: prim.heightUm,
    axis,
    ...(turnDeg && axis !== 'z' ? { turnDeg } : {}),
    ...(prim.sides ? { sides: prim.sides } : {}),
    ...(prim.label ? { label: prim.label } : {}),
    ...(prim.colorHex ? { colorHex: prim.colorHex } : {})
  };
}

/** What a part is compared with others by. */
interface PartSolids {
  /** Its bodies one by one, so the room between them is free, unless the footprint says that it belongs to the part. */
  readonly bodies: OverlapGroup;
  /** The bodies and the plastic of the socket or header that a module stands on. Beside that plastic there is free room. */
  readonly withPlastic: OverlapGroup;
  /** Pins of a module, or leads of any other part, also where they come out on the other side of the Shield. */
  readonly pins: OverlapGroup;
  readonly joints: OverlapGroup;
}

/** The room that a part takes for itself: the box around all its bodies, turned with the part. */
export function envelopeOf(prims: ReadonlyArray<Body3dPrimitive>, part: PlacedShieldPart, shieldZBottomUm: IntUm, shieldZTopUm: IntUm): OverlapBody {
  const { minX: xUm, minY: yUm, minZ: zUm, maxX, maxY, maxZ } = unionAabb(prims.map(primitiveAabbUm));
  const box = { shape: 'box', xUm, yUm, zUm, widthUm: maxX - xUm, depthUm: maxY - yUm, heightUm: maxZ - zUm } as const;
  const [extent, shape] = bodySolid(transformPartPrimitiveToWorld(box, part, shieldZBottomUm, shieldZTopUm));
  return overlapBodyOf({ id: 0, ...extent, ...shape });
}

/** `solids`: those of the part, as the section draws them. `envelope`: one body instead of its own ones. */
function partSolids(solids: ReadonlyArray<ShieldSolid>, envelope: OverlapBody | null): PartSolids {
  const of = (...kinds: ShieldSolidKind[]): OverlapBody[] => solids.filter((o) => kinds.includes(o.kind)).map(overlapBodyOf);
  const own = envelope ? [envelope] : of('module-board', 'body');
  const plastic = of('housing');
  const bodies = groupOf(own);
  return { bodies, withPlastic: plastic.length > 0 ? groupOf([...own, ...plastic]) : bodies, pins: groupOf(of('contact', 'lead')), joints: groupOf(of('joint')) };
}

type NamedSolids = readonly [body: AssemblySolidBody, solids: PartSolids];

/**
 * The one finding for two parts of the Shield, the worst first: they are in each other, or a pin or lead of one goes into the
 * other. A solder joint in the way is a warning: it is small, its size is a typical value, and there are ways to make it flat.
 */
function overlapOfParts(one: NamedSolids, other: NamedSolids): (Pick<AssemblyCollisionIssue, 'severity' | 'message'> & BodyOverlap) | null {
  const [[a, ofA], [b, ofB]] = [one, other];
  const overlap = largestOverlap(ofA.withPlastic, ofB.withPlastic);
  if (overlap) return { severity: 'error', message: `${a.label} overlaps 3D envelope of ${b.label}`, ...overlap };
  const ways = [[one, other], [other, one]] as const;
  for (const [[from, { pins }], [into, { bodies }]] of ways) {
    const hit = largestOverlap(pins, bodies);
    const what = from.owner === 'shield-module' ? 'Pins' : 'Leads';
    if (hit) return { severity: 'error', message: `${what} of ${from.label} go into ${into.label}`, ...hit };
  }
  for (const [[from, { joints }], [into, { bodies }]] of ways) {
    const hit = largestOverlap(joints, bodies);
    if (hit) return { severity: 'warning', message: `A solder joint of ${from.label} reaches into ${into.label}`, ...hit };
  }
  return null;
}

/** Holes without copper that a part needs in the Shield: the hole of a standoff, the screw holes of a battery holder. */
function partHoles(part: PlacedShieldPart): AssemblyBoardLayer['mountingHoles'] {
  const pads = getFootprintDef(part.footprintId)?.pads ?? [];
  if (part.role === 'mounting-hole' || part.role === 'standoff') {
    return [{ id: part.refDes, xUm: part.xUm, yUm: part.yUm, drillUm: pads[0]?.drillUm ?? 3200, keepOutDiamUm: pads[0]?.widthUm ?? 6200 }];
  }
  return pads
    .filter((pad) => pad.kind === 'npth' && pad.drillUm)
    .map((pad) => ({ id: `${part.refDes}.${pad.id}`, ...transformLocalToWorldUm(pad.xUm, pad.yUm, part), drillUm: pad.drillUm!, keepOutDiamUm: pad.widthUm }));
}

/** Bodies that the views mark as colliding. Two that only come close to each other (warning with a gap) are not. */
export function collidingBodyIds(asm: Pick<MechanicalAssemblyIR, 'collisions'> | null | undefined): Set<string> {
  const hits = (asm?.collisions ?? []).filter((c) => c.severity === 'error' || c.gapUm === undefined);
  return new Set(hits.flatMap((c) => [c.bodyAId, c.bodyBId]));
}

/**
 * Emits a canonical, DOM-free MechanicalAssemblyIR (`kcomp-assembly/1`) combining the active
 * base board, the plug-in shield PCB, all 3D bodies, enclosure access features, and live Z-collisions.
 */
export function buildMechanicalAssemblyIR(
  board: BoardProfile,
  shield: ShieldDocument,
  activeOnboard?: Readonly<Record<string, boolean>>
): MechanicalAssemblyIR {
  const mech = board.mechanical!;
  const topology = shield.outline.topology;
  const baseThickUm = mmToUm(mech.pcbThicknessMm ?? 1.6);
  const shieldThickUm = shield.outline.thicknessUm || 1600;
  const stackHeightUm = mmToUm(mech.headers[0]?.matingStackHeightMm ?? (topology === 'top-shield' ? 11 : 8.5));

  // Z = 0 is ALWAYS top surface of the lower PCB in the mated assembly
  const isTopShield = topology === 'top-shield';
  const baseZBottomUm = isTopShield ? -baseThickUm : stackHeightUm;
  const baseZTopUm = baseZBottomUm + baseThickUm;
  const shieldZBottomUm = isTopShield ? stackHeightUm : -shieldThickUm;
  const shieldZTopUm = shieldZBottomUm + shieldThickUm;

  const baseCornerRadiusUm = mmToUm(mech.cornerRadiusMm ?? 1.5);
  const baseLayer: AssemblyBoardLayer = {
    id: 'base-board',
    zBottomUm: baseZBottomUm,
    thicknessUm: baseThickUm,
    cornerRadiusUm: baseCornerRadiusUm,
    outlinePolygon: roundPolygonCornersUm(
      [
        { xUm: 0, yUm: 0 },
        { xUm: mmToUm(mech.widthMm), yUm: 0 },
        { xUm: mmToUm(mech.widthMm), yUm: mmToUm(mech.heightMm) },
        { xUm: 0, yUm: mmToUm(mech.heightMm) }
      ],
      baseCornerRadiusUm
    ),
    cutouts: [],
    mountingHoles: mech.mountingHoles.map((h) => ({
      id: h.id,
      xUm: mmToUm(h.xMm),
      yUm: mmToUm(h.yMm),
      drillUm: mmToUm(h.drillMm),
      keepOutDiamUm: mmToUm(h.keepOutDiamMm ?? h.drillMm * 2)
    }))
  };

  const effOutline = resolveEffectiveOutline(shield).outline;
  const shieldLayer: AssemblyBoardLayer = {
    id: 'shield-pcb',
    zBottomUm: shieldZBottomUm,
    thicknessUm: shieldThickUm,
    cornerRadiusUm: effOutline.cornerRadiusUm,
    outlinePolygon: effOutline.polygon,
    cutouts: effOutline.cutouts.map((c) => c.polygon),
    mountingHoles: shield.parts.flatMap(partHoles)
  };

  const bodies: AssemblySolidBody[] = [];
  const enclosureFeatures: WorldEnclosureFeature[] = [];

  // Base-board 3D solid bodies (offset by baseZTopUm; skip pluggable onboard bodies when inactive in Hardware)
  (mech.baseBoardBody3d || []).forEach((prim, idx) => {
    if (prim.onboardId && activeOnboard && !activeOnboard[prim.onboardId]) return;
    const shifted: Body3dPrimitive = { ...prim, zUm: baseZTopUm + prim.zUm };
    bodies.push({
      id: `base_body_${idx}`,
      owner: 'base-board',
      label: prim.label || `Base #${idx + 1}`,
      colorHex: prim.colorHex,
      primitives: [shifted],
      aabbUm: primitiveAabbUm(shifted)
    });
  });

  // Base-board enclosure features
  for (const feat of mech.enclosureFeatures || []) {
    enclosureFeatures.push({
      ...feat,
      ownerId: board.id,
      worldXUm: feat.xUm,
      worldYUm: feat.yUm,
      worldZUm: baseZTopUm + feat.zUm
    });
  }

  // Shield parts 3D solid bodies & enclosure features
  for (const part of shield.parts) {
    if (part.role === 'base-header') continue;
    if (part.role === 'mounting-hole' && !part.standoff) continue;
    const fp = getFootprintDef(part.footprintId);
    if (!fp) continue;
    const localPrims = part.standoff ? buildStandoffBody3d(part.standoff) : fp.body3d;
    const worldPrims = localPrims.map((pr) => transformPartPrimitiveToWorld(pr, part, shieldZBottomUm, shieldZTopUm));
    if (worldPrims.length > 0) {
      const label = part.standoff ? `${part.refDes} (${formatStandoffLabel(part.standoff)})` : `${part.refDes} (${part.valueLabel})`;
      bodies.push({
        id: part.id,
        owner: part.role === 'module-bridge' ? 'shield-module' : 'shield-part',
        refDes: part.refDes,
        label,
        colorHex: worldPrims[0].colorHex,
        primitives: worldPrims,
        aabbUm: unionAabb(worldPrims.map(primitiveAabbUm))
      });
    }
    for (const feat of fp.enclosureFeatures || []) {
      const pt = transformLocalToWorldUm(feat.xUm, feat.yUm, part);
      enclosureFeatures.push({
        ...feat,
        id: `${part.refDes}_${feat.id}`,
        ownerId: part.id,
        worldXUm: pt.xUm,
        worldYUm: pt.yUm,
        worldZUm: part.side === 'top' ? shieldZTopUm + feat.zUm : shieldZBottomUm - feat.zUm
      });
    }
  }

  // Live 3D AABB collision checks:
  // 1) Shield parts vs Base-board solid bodies, on a carrier also vs the underside of the base board and its sockets
  // 2) Shield parts vs Shield parts
  // 3) Shield PCB slab (outline minus cutouts) vs Base-board tall components (when a preset overlaps a tall component!)
  const collisions: AssemblyCollisionIssue[] = [];
  const shieldBodies = bodies.filter((b) => b.owner !== 'base-board');
  const baseBodies = bodies.filter((b) => b.owner === 'base-board');

  // Check standoff length against mating board-to-shield stack height when placed between boards
  const betweenSide = isTopShield ? 'bottom' : 'top';
  const stackMm = stackHeightUm / 1000;
  for (const part of shield.parts) {
    if (!part.standoff || part.side !== betweenSide) continue;
    const diffMm = Math.abs(part.standoff.lengthMm - stackMm);
    if (diffMm > 0.6) {
      collisions.push({
        severity: 'warning',
        bodyAId: part.id,
        bodyBId: 'base-board',
        overlapVolumeUm3: Math.round(diffMm * 1000),
        message: `${part.refDes}: Standoff length ${part.standoff.lengthMm} mm differs from board stack height ${stackMm.toFixed(1)} mm`,
        xUm: part.xUm,
        yUm: part.yUm
      });
    }
  }

  // On a carrier the parts stand below the base board. What reaches through its PCB has this one finding, not another one
  // for every body on top of it
  const onCarrier = isTopShield ? [] : findCarrierIssues({ doc: shield, assembly: { layers: [baseLayer, shieldLayer], bodies }, boardName: board.shortName });
  const throughBase = new Set(onCarrier.filter((c) => c.severity === 'error' && c.gapUm !== undefined).map((c) => c.bodyAId));
  collisions.push(...onCarrier);

  // Below the PCB of a module there is room for low parts, but not in the socket or header that carries it. A header between
  // the boards is measured by `findCarrierIssues` and `findBottomPartIssues`
  const partById = new Map(shield.parts.map((part) => [part.id, part]));
  const drawn = new Map<string, ShieldSolid[]>(shieldBodies.map((b) => [b.id, []]));
  for (const o of buildPartSolids(shield, shieldLayer, shieldBodies)) drawn.get(o.ownerId)?.push(o);
  const solids = new Map(
    shieldBodies.map((b) => {
      const part = partById.get(b.id)!;
      const fp = getFootprintDef(part.footprintId);
      return [b.id, partSolids(drawn.get(b.id)!, fp?.fillsEnvelope ? envelopeOf(fp.body3d, part, shieldZBottomUm, shieldZTopUm) : null)];
    })
  );
  const solidOf = (p: PlacedBody3d): OverlapBody => {
    const [extent, shape] = bodySolid(p);
    return overlapBodyOf({ id: 0, ...extent, ...shape });
  };
  const baseSolids = baseBodies.map((bb) => ({ bb, base: groupOf(bb.primitives.map(solidOf)) }));

  for (const sb of shieldBodies.filter((b) => !throughBase.has(b.id))) {
    const { bodies: own, withPlastic } = solids.get(sb.id)!;
    const solid = partById.get(sb.id)!.side === betweenSide ? own : withPlastic;
    for (const { bb, base } of baseSolids) {
      const overlap = largestOverlap(solid, base);
      if (overlap) {
        const message = `${sb.label} collides mechanically with base-board ${bb.label}`;
        collisions.push({ severity: 'error', bodyAId: sb.id, bodyBId: bb.id, message, ...overlap });
      }
    }
  }

  collisions.push(...findShieldSlabCollisions(shieldLayer, baseBodies));

  // 4) What hangs below a plug-in Shield vs Base board, with a safety distance: solder joints and leads, then the parts on
  //    the bottom side, these also vs the headers that join the two boards
  collisions.push(
    ...findUndersideIssues({ doc: shield, shieldZBottomUm, baseBodies }),
    ...(isTopShield ? findBottomPartIssues({ doc: shield, assembly: { layers: [baseLayer, shieldLayer], bodies }, known: collisions }) : [])
  );

  // Pins and leads do not count against pins, pads or the plastic around them: the design rule check reports those
  shieldBodies.forEach((a, i) => {
    const ofA = solids.get(a.id)!;
    for (const b of shieldBodies.slice(i + 1)) {
      const ofB = solids.get(b.id)!;
      const found = overlapOfParts([a, ofA], [b, ofB]);
      if (found) collisions.push({ bodyAId: a.id, bodyBId: b.id, ...found });
    }
  });

  const allBounds: Aabb3dUm[] = [
    ...bodies.map((b) => b.aabbUm),
    ...[baseLayer, shieldLayer].map((layer) => ({
      minX: Math.min(...layer.outlinePolygon.map((p) => p.xUm)),
      minY: Math.min(...layer.outlinePolygon.map((p) => p.yUm)),
      minZ: layer.zBottomUm,
      maxX: Math.max(...layer.outlinePolygon.map((p) => p.xUm)),
      maxY: Math.max(...layer.outlinePolygon.map((p) => p.yUm)),
      maxZ: layer.zBottomUm + layer.thicknessUm
    }))
  ];

  return {
    schema: ASSEMBLY_IR_SCHEMA_ID,
    boardId: board.id,
    topology,
    stackHeightUm,
    layers: [baseLayer, shieldLayer],
    bodies,
    enclosureFeatures,
    overallBoundsUm: unionAabb(allBounds),
    collisions
  };
}
