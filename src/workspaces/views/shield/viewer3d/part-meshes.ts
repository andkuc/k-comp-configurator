// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Procedural Three.js 3D Meshes for Extruded PCBs (with Cutouts/Holes); baseboard bodies: base-instancing.ts, headers: mating-headers.ts
import * as THREE from 'three';
import type { AssemblyBoardLayer } from '../../../../types';
import { buildBaseboardBodiesGroup } from './base-instancing';
import { buildShieldPart3D } from './component-meshes';
import { buildMatingHeaders } from './mating-headers';
import { getLayerBoundsMm } from './pcb-texture';

export { buildBaseboardBodiesGroup, buildMatingHeaders, buildShieldPart3D };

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
