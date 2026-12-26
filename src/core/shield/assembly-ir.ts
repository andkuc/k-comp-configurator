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
  type PlacedShieldPart,
  type PointUm,
  type ShieldDocument,
  type WorldEnclosureFeature
} from '../../types';
import { primitiveAabbUm } from './body-geom';
import { findCarrierIssues } from './carrier-clearance';
import { resolveEffectiveOutline } from './edge-cuts';
import { getFootprintDef } from './footprints';
import { findHeaderIssues } from './header-clearance';
import { mmToUm, transformLocalToWorldUm } from './model';
import { roundPolygonCornersUm } from './outline-fillet';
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

function overlapVolumeUm3(a: Aabb3dUm, b: Aabb3dUm): number {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const oy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  if (ox <= 100 || oy <= 100 || oz <= 100) return 0; // 0.1 mm tolerance
  return ox * oy * oz;
}

/** Middle of the largest overlap of two bodies, for the views that show it. */
function overlapPlaceUm(a: AssemblySolidBody, b: AssemblySolidBody): PointUm {
  let best = { a: a.aabbUm, b: b.aabbUm, volume: 0 };
  for (const p of a.primitives.map(primitiveAabbUm)) {
    for (const q of b.primitives.map(primitiveAabbUm)) {
      const volume = overlapVolumeUm3(p, q);
      if (volume > best.volume) best = { a: p, b: q, volume };
    }
  }
  return {
    xUm: Math.round((Math.max(best.a.minX, best.b.minX) + Math.min(best.a.maxX, best.b.maxX)) / 2),
    yUm: Math.round((Math.max(best.a.minY, best.b.minY) + Math.min(best.a.maxY, best.b.maxY)) / 2)
  };
}

function transformPartPrimitiveToWorld(
  prim: Body3dPrimitive,
  part: PlacedShieldPart,
  shieldZBottomUm: IntUm,
  shieldZTopUm: IntUm
): Body3dPrimitive {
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
  // Horizontal cylinders span their diameter in Z; a quarter-turn part rotation swaps their X/Y lying axis
  const zSpanUm = localAxis === 'z' ? prim.heightUm : prim.diameterUm;
  const quarterTurns = ((Math.round(part.rotationDeg / 90) % 4) + 4) % 4;
  const axis = localAxis !== 'z' && quarterTurns % 2 === 1 ? (localAxis === 'x' ? 'y' : 'x') : localAxis;
  const zUm = part.side === 'top' ? shieldZTopUm + prim.zUm : shieldZBottomUm - prim.zUm - zSpanUm;
  return {
    shape: 'cylinder',
    xUm: center.xUm,
    yUm: center.yUm,
    zUm,
    diameterUm: prim.diameterUm,
    heightUm: prim.heightUm,
    axis,
    ...(prim.sides ? { sides: prim.sides } : {}),
    ...(prim.label ? { label: prim.label } : {}),
    ...(prim.colorHex ? { colorHex: prim.colorHex } : {})
  };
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

  for (const sb of shieldBodies.filter((b) => !throughBase.has(b.id))) {
    for (const bb of baseBodies) {
      const vol = overlapVolumeUm3(sb.aabbUm, bb.aabbUm);
      if (vol > 0) {
        collisions.push({
          severity: 'error',
          bodyAId: sb.id,
          bodyBId: bb.id,
          overlapVolumeUm3: vol,
          message: `${sb.label} collides mechanically with base-board ${bb.label}`,
          ...overlapPlaceUm(sb, bb)
        });
      }
    }
  }

  collisions.push(...findShieldSlabCollisions(shieldLayer, baseBodies));

  // 4) What hangs below a plug-in Shield (solder joints, leads, bottom-side parts) vs Base board, with a safety distance,
  //    and its bottom-side parts vs the headers that join the two boards
  const basePcb: Body3dPrimitive = {
    shape: 'box',
    xUm: 0,
    yUm: 0,
    zUm: baseZBottomUm,
    widthUm: mmToUm(mech.widthMm),
    depthUm: mmToUm(mech.heightMm),
    heightUm: baseThickUm
  };
  const underside = findUndersideIssues({
    doc: shield,
    shieldZBottomUm,
    basePcb: { id: 'base-board', owner: 'base-board', label: 'Base PCB', primitives: [basePcb], aabbUm: primitiveAabbUm(basePcb) },
    baseBodies,
    shieldBodies,
    known: collisions
  });
  // A part that goes through the headers of the Shield has this one finding, not a warning about little air as well
  const onHeaders = isTopShield ? findHeaderIssues({ doc: shield, assembly: { layers: [baseLayer, shieldLayer], bodies }, known: [...collisions, ...underside] }) : [];
  const throughHeaders = new Set(onHeaders.map((c) => c.bodyAId));
  collisions.push(...underside.filter((c) => !throughHeaders.has(c.bodyAId)), ...onHeaders);

  for (let i = 0; i < shieldBodies.length; i++) {
    for (let j = i + 1; j < shieldBodies.length; j++) {
      const a = shieldBodies[i];
      const b = shieldBodies[j];
      const vol = overlapVolumeUm3(a.aabbUm, b.aabbUm);
      if (vol > 0) {
        collisions.push({
          severity: 'error',
          bodyAId: a.id,
          bodyBId: b.id,
          overlapVolumeUm3: vol,
          message: `${a.label} overlaps 3D envelope of ${b.label}`,
          ...overlapPlaceUm(a, b)
        });
      }
    }
  }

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
