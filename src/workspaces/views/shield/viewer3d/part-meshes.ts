// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Procedural Three.js 3D Meshes for Extruded PCBs (with Cutouts/Holes), Mating Headers & Baseboard Bodies
import * as THREE from 'three';
import type {
  AssemblyBoardLayer,
  Body3dPrimitive,
  MechanicalAssemblyIR,
  ShieldDocument
} from '../../../../types';
import { getFootprintDef, transformLocalToWorldUm } from '../../../../core/shield';
import { buildPrimitiveMesh, buildShieldPart3D } from './component-meshes';
import { getLayerBoundsMm } from './pcb-texture';

export { buildShieldPart3D };

/**
 * Builds an extruded 3D PCB board mesh with exact polygon cutouts, mounting holes,
 * normalized planar top/bottom UVs, and separate materials for Top, Bottom, and FR-4 edge.
 */
export function buildExtrudedPcbMesh(
  layer: AssemblyBoardLayer,
  cxMm: number,
  cyMm: number,
  topTex: THREE.Texture | null,
  botTex: THREE.Texture | null,
  opts: { topColor: number; botColor: number; edgeColor: number }
): THREE.Mesh {
  const bounds = getLayerBoundsMm(layer);
  const shape = new THREE.Shape();
  layer.outlinePolygon.forEach((pt, idx) => {
    const sx = pt.xUm / 1000 - cxMm;
    const sy = -(pt.yUm / 1000 - cyMm);
    if (idx === 0) shape.moveTo(sx, sy);
    else shape.lineTo(sx, sy);
  });
  shape.closePath();

  for (const cut of layer.cutouts) {
    if (cut.length < 3) continue;
    const hole = new THREE.Path();
    cut.forEach((pt, idx) => {
      const sx = pt.xUm / 1000 - cxMm;
      const sy = -(pt.yUm / 1000 - cyMm);
      if (idx === 0) hole.moveTo(sx, sy);
      else hole.lineTo(sx, sy);
    });
    hole.closePath();
    shape.holes.push(hole);
  }

  for (const mh of layer.mountingHoles) {
    const r = Math.max(0.4, mh.drillUm / 2000);
    const sx = mh.xUm / 1000 - cxMm;
    const sy = -(mh.yUm / 1000 - cyMm);
    const hole = new THREE.Path();
    hole.absarc(sx, sy, r, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }

  const thicknessMm = Math.max(0.6, layer.thicknessUm / 1000);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thicknessMm,
    bevelEnabled: false,
    curveSegments: 16
  });

  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;
  const vertCount = pos.count;
  for (let i = 0; i < vertCount; i++) {
    const sx = pos.getX(i);
    const sy = pos.getY(i);
    const xMm = sx + cxMm;
    const yMm = -sy + cyMm;
    const u = (xMm - bounds.minX) / bounds.width;
    const v = 1 - (yMm - bounds.minY) / bounds.height;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;

  geom.clearGroups();
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const norm = new THREE.Vector3();

  let runStart = 0;
  let runMat = -1;
  for (let i = 0; i < vertCount; i += 3) {
    vA.fromBufferAttribute(pos, i);
    vB.fromBufferAttribute(pos, i + 1);
    vC.fromBufferAttribute(pos, i + 2);
    e1.subVectors(vB, vA);
    e2.subVectors(vC, vA);
    norm.crossVectors(e1, e2).normalize();
    const matIdx = norm.z > 0.5 ? 0 : norm.z < -0.5 ? 1 : 2;
    if (matIdx !== runMat) {
      if (runMat !== -1) geom.addGroup(runStart, i - runStart, runMat);
      runStart = i;
      runMat = matIdx;
    }
  }
  if (runMat !== -1) geom.addGroup(runStart, vertCount - runStart, runMat);

  const topMat = new THREE.MeshStandardMaterial({
    color: topTex ? 0xffffff : opts.topColor,
    ...(topTex ? { map: topTex } : {}),
    roughness: 0.42,
    metalness: 0.08
  });
  const botMat = new THREE.MeshStandardMaterial({
    color: botTex ? 0xffffff : opts.botColor,
    ...(botTex ? { map: botTex } : {}),
    roughness: 0.48,
    metalness: 0.08
  });
  const edgeMat = new THREE.MeshStandardMaterial({
    color: opts.edgeColor,
    roughness: 0.78,
    metalness: 0.02
  });

  const mesh = new THREE.Mesh(geom, [topMat, botMat, edgeMat]);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = layer.zBottomUm / 1000;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildMatingHeaders(
  doc: ShieldDocument,
  baseLayer: AssemblyBoardLayer,
  shieldLayer: AssemblyBoardLayer,
  cxMm: number,
  cyMm: number
): { lowerHeaders: THREE.Group; upperPins: THREE.Group; alignmentGuides: THREE.Group } {
  const lowerHeaders = new THREE.Group();
  const upperPins = new THREE.Group();
  const alignmentGuides = new THREE.Group();

  const lowerLayer = baseLayer.zBottomUm <= shieldLayer.zBottomUm ? baseLayer : shieldLayer;
  const upperLayer = baseLayer.zBottomUm <= shieldLayer.zBottomUm ? shieldLayer : baseLayer;
  const lowerBotY = lowerLayer.zBottomUm / 1000;
  const lowerTopY = (lowerLayer.zBottomUm + lowerLayer.thicknessUm) / 1000;
  const upperBotY = upperLayer.zBottomUm / 1000;
  const upperTopY = (upperLayer.zBottomUm + upperLayer.thicknessUm) / 1000;
  const gapMm = Math.max(2, upperBotY - lowerTopY);
  const housingH = Math.min(8.5, gapMm * 0.78);

  // Upper male pin extends from inside the lower socket ALL THE WAY through the upper PCB + 1.5 mm solder tip on top!
  const pinBelowMm = Math.min(gapMm + 0.5, housingH + 2.2);
  const pinProtrudeTopMm = 1.5;
  const pinTotalLen = pinBelowMm + (upperTopY - upperBotY) + pinProtrudeTopMm;
  const pinCenterY = upperBotY - pinBelowMm + pinTotalLen / 2;

  // Lower socket solder tail protrudes slightly below the lower PCB for underside inspection
  const tailLen = lowerTopY - lowerBotY + 0.9;
  const tailCenterY = lowerTopY - tailLen / 2;

  const blackPlastic = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.05 });
  const goldMetal = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.25, metalness: 0.85 });
  const solderMetal = new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.22, metalness: 0.92 });
  const guideMat = new THREE.LineDashedMaterial({ color: 0x38bdf8, dashSize: 1.2, gapSize: 0.9, transparent: true, opacity: 0.55 });

  const pinGeom = new THREE.BoxGeometry(0.64, pinTotalLen, 0.64);
  const tailGeom = new THREE.BoxGeometry(0.62, tailLen, 0.62);
  const solderFilletGeom = new THREE.CylinderGeometry(0.42, 0.86, 0.85, 10);
  const housingUnitGeom = new THREE.BoxGeometry(2.5, housingH, 2.5);

  for (const part of doc.parts) {
    if (part.role !== 'base-header') continue;
    const fp = getFootprintDef(part.footprintId);
    if (!fp || fp.pads.length === 0) continue;

    for (let idx = 0; idx < fp.pads.length; idx++) {
      const pad = fp.pads[idx];
      const wp = transformLocalToWorldUm(pad.xUm, pad.yUm, part);
      const px = wp.xUm / 1000 - cxMm;
      const pz = wp.yUm / 1000 - cyMm;

      const house = new THREE.Mesh(housingUnitGeom, blackPlastic);
      house.position.set(px, lowerTopY + housingH / 2, pz);
      house.castShadow = true;
      lowerHeaders.add(house);

      const tail = new THREE.Mesh(tailGeom, goldMetal);
      tail.position.set(px, tailCenterY, pz);
      lowerHeaders.add(tail);

      const pin = new THREE.Mesh(pinGeom, goldMetal);
      pin.position.set(px, pinCenterY, pz);
      upperPins.add(pin);

      // Visible solder fillet around the through-hole pin protruding on top of the upper PCB
      const fillet = new THREE.Mesh(solderFilletGeom, solderMetal);
      fillet.position.set(px, upperTopY + 0.42, pz);
      upperPins.add(fillet);

      if (idx === 0 || idx === fp.pads.length - 1) {
        const lineGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(px, lowerTopY + housingH, pz),
          new THREE.Vector3(px, upperBotY + 22, pz)
        ]);
        const line = new THREE.Line(lineGeo, guideMat);
        line.computeLineDistances();
        alignmentGuides.add(line);
      }
    }
  }

  return { lowerHeaders, upperPins, alignmentGuides };
}

export function buildBaseboardBodiesGroup(
  assembly: MechanicalAssemblyIR,
  cxMm: number,
  cyMm: number,
  collidingBodyIds: ReadonlySet<string>
): THREE.Group {
  const group = new THREE.Group();
  const matCache = new Map<string, THREE.MeshStandardMaterial>();
  for (const body of assembly.bodies) {
    if (body.owner !== 'base-board') continue;
    const isHit = collidingBodyIds.has(body.id);
    for (const prim of body.primitives) {
      const baseColor = isHit ? 0xef4444 : prim.colorHex ? new THREE.Color(prim.colorHex).getHex() : 0x64748b;
      const lbl = body.label || '';
      const isNylon = /nylon/i.test(lbl);
      const isMetal =
        !isHit &&
        !isNylon &&
        /usb|esp32|rf|shield|spacer|nut|tab|heatsink|crystal|transducer|shaft|metal|lever|pin|shell|stud/i.test(lbl);
      const matKey = `${baseColor}|${isMetal ? 1 : 0}|${isNylon ? 1 : 0}|${isHit ? 1 : 0}`;
      let mat = matCache.get(matKey);
      if (!mat) {
        mat = new THREE.MeshStandardMaterial({
          color: baseColor,
          roughness: isMetal ? 0.28 : isNylon ? 0.68 : 0.55,
          metalness: isMetal ? 0.84 : isNylon ? 0.04 : 0.1,
          transparent: isHit,
          opacity: isHit ? 0.75 : 1
        });
        matCache.set(matKey, mat);
      }
      const shifted: Body3dPrimitive =
        prim.shape === 'box'
          ? { ...prim, xUm: prim.xUm - cxMm * 1000, yUm: prim.yUm - cyMm * 1000 }
          : { ...prim, xUm: prim.xUm - cxMm * 1000, yUm: prim.yUm - cyMm * 1000 };
      group.add(buildPrimitiveMesh(shifted, mat));
    }
  }
  return group;
}
