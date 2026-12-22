// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Instanced Three.js rendering of baseboard detail parts: shared unit geometries & materials, one draw call per pair
import * as THREE from 'three';
import type { MechanicalAssemblyIR } from '../../../../types';
import type { DetailAxis, DetailPart, Yaw } from './base-detail-kit';
import { buildBaseboardDetailParts } from './base-details';

/** `userData` flag of geometries/materials shared across rebuilds; `disposeObjectTree` leaves them alone. */
export const SHARED_RESOURCE_FLAG = 'kcompShared';

const geometryCache = new Map<string, THREE.BufferGeometry>();
const materialCache = new Map<string, THREE.Material>();

function markShared<T extends { userData: Record<string, unknown> }>(res: T): T {
  res.userData[SHARED_RESOURCE_FLAG] = true;
  return res;
}

export function isSharedResource(res: { userData?: Record<string, unknown> } | null | undefined): boolean {
  return !!res?.userData?.[SHARED_RESOURCE_FLAG];
}

function buildTabGeometry(key: string): THREE.BufferGeometry {
  const [, ru, rv, vc] = key.split(':').map(Number);
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, -0.5);
  shape.lineTo(0.5, -0.5);
  shape.lineTo(0.5, 0.5);
  shape.lineTo(-0.5, 0.5);
  shape.closePath();
  const hole = new THREE.Path();
  hole.absellipse(0, vc, ru, rv, 0, Math.PI * 2, true, 0);
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 12 });
  geo.translate(0, 0, -0.5);
  return geo;
}

function buildDProfileGeometry(): THREE.BufferGeometry {
  // TO-92: circle r = 0.5 cut by a chord at x = 0.3 (flat face towards +X), extruded along local Y
  const a = Math.acos(0.6);
  const shape = new THREE.Shape();
  shape.absarc(0, 0, 0.5, a, Math.PI * 2 - a, false);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 16 });
  geo.translate(0, 0, -0.5);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/** Shared unit geometry (inside [-0.5, 0.5]³) for a detail geometry key. */
export function getDetailGeometry(key: string): THREE.BufferGeometry {
  let geo = geometryCache.get(key);
  if (geo) return geo;
  const cyl = key.match(/^cyl(\d+)$/);
  if (key === 'box') geo = new THREE.BoxGeometry(1, 1, 1);
  else if (cyl) geo = new THREE.CylinderGeometry(0.5, 0.5, 1, Number(cyl[1]));
  else if (key === 'ball') geo = new THREE.SphereGeometry(0.5, 16, 12);
  else if (key === 'cone') geo = new THREE.CylinderGeometry(0.25, 0.5, 1, 10);
  else if (key === 'dome') {
    geo = new THREE.SphereGeometry(0.5, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    geo.scale(1, 2, 1);
    geo.translate(0, -0.5, 0);
  } else if (key === 'dcyl') geo = buildDProfileGeometry();
  else if (key.startsWith('tab:')) geo = buildTabGeometry(key);
  else geo = new THREE.BoxGeometry(1, 1, 1);
  geo.computeBoundingBox();
  geometryCache.set(key, markShared(geo));
  return geo;
}

/** Shared material for a `<finish>:#rrggbb` key. */
export function getDetailMaterial(key: string): THREE.Material {
  let mat = materialCache.get(key);
  if (mat) return mat;
  const [finish, hex] = key.split(':');
  const color = new THREE.Color(hex || '#64748b');
  switch (finish) {
    case 'metal':
    case 'gold':
      mat = new THREE.MeshStandardMaterial({ color, roughness: finish === 'gold' ? 0.25 : 0.28, metalness: 0.84 });
      break;
    case 'matte':
      mat = new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.04 });
      break;
    case 'satin':
      mat = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.06 });
      break;
    case 'gloss':
      mat = new THREE.MeshStandardMaterial({ color, roughness: 0.14, metalness: 0.1 });
      break;
    case 'glass':
      mat = new THREE.MeshStandardMaterial({ color, roughness: 0.1, metalness: 0.05, transparent: true, opacity: 0.62 });
      break;
    case 'led':
      // No transmission: it would add a full extra opaque render pass per frame
      mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.28,
        roughness: 0.12,
        metalness: 0,
        transparent: true,
        opacity: 0.82
      });
      break;
    case 'hit':
      mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.1, transparent: true, opacity: 0.75 });
      break;
    default:
      mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.1 });
  }
  materialCache.set(key, markShared(mat));
  return mat;
}

/** Releases the shared caches (viewer teardown). */
export function disposeSharedDetailResources(): void {
  for (const g of geometryCache.values()) g.dispose();
  for (const m of materialCache.values()) m.dispose();
  geometryCache.clear();
  materialCache.clear();
}

/** Disposes a rebuilt subtree: per-build geometries/materials/textures and instance buffers, never shared ones. */
export function disposeObjectTree(root: THREE.Object3D, keepTextures: ReadonlySet<THREE.Texture>): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if ((obj as THREE.InstancedMesh).isInstancedMesh) (obj as THREE.InstancedMesh).dispose();
    if (mesh.geometry && !isSharedResource(mesh.geometry)) mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const mat of mats) {
      if (isSharedResource(mat)) continue;
      const std = mat as THREE.MeshStandardMaterial;
      if (std.map && !keepTextures.has(std.map)) std.map.dispose();
      mat.dispose();
    }
  });
}

const AXIS_QUAT: Readonly<Record<DetailAxis, THREE.Quaternion>> = {
  z: new THREE.Quaternion(),
  x: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2),
  y: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2),
  '-y': new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2),
  '-z': new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI)
};
const UNIT_AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

/**
 * Instance matrix of a part in viewer space (X = board x, Y = up, Z = board y, centred on cx/cy). Rotations are
 * quarter turns, so the local scale is the viewer-space size of whichever axis each local axis lands on.
 */
export function detailPartMatrix(part: DetailPart, cxMm: number, cyMm: number, out = new THREE.Matrix4()): THREE.Matrix4 {
  const size = [part.max[0] - part.min[0], part.max[2] - part.min[2], part.max[1] - part.min[1]];
  const pos = new THREE.Vector3(
    (part.min[0] + part.max[0]) / 2 - cxMm,
    (part.min[2] + part.max[2]) / 2,
    (part.min[1] + part.max[1]) / 2 - cyMm
  );
  const q = AXIS_QUAT[part.axis].clone().multiply(new THREE.Quaternion().setFromAxisAngle(UNIT_AXES[1], (part.yaw as Yaw) * (Math.PI / 2)));
  const scale = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i < 3; i++) {
    v.copy(UNIT_AXES[i]).applyQuaternion(q);
    const ax = Math.abs(v.x) > 0.5 ? 0 : Math.abs(v.y) > 0.5 ? 1 : 2;
    scale.setComponent(i, size[ax]);
  }
  return out.compose(pos, q, scale);
}

export interface BaseboardInstanceData {
  /** Body id per instance (index-aligned with the instance matrices). */
  readonly bodyIds: ReadonlyArray<string>;
}

/**
 * Bucket of a part: geometry × finish. The colour travels per instance (`instanceColor`), so all colours of one
 * finish share a draw call; LEDs keep one material per colour because their glow (emissive) is per material.
 */
function bucketMaterialKey(mat: string): { key: string; tint: string | null } {
  const sep = mat.indexOf(':');
  const finish = sep < 0 ? mat : mat.slice(0, sep);
  if (finish === 'led' || sep < 0) return { key: mat, tint: null };
  return { key: `${finish}:#ffffff`, tint: mat.slice(sep + 1) };
}

/**
 * Turns detail parts (board mm) into instanced meshes: one `InstancedMesh` (= one draw call) per geometry × finish.
 * Shadow casting is enabled per bucket when any of its parts casts; `userData.baseboard.bodyIds` maps instances
 * back to their owner.
 */
export function buildInstancedPartMeshes(parts: ReadonlyArray<DetailPart>, cxMm: number, cyMm: number): THREE.InstancedMesh[] {
  const buckets = new Map<string, { geo: string; mat: string; parts: DetailPart[]; tints: Array<string | null> }>();
  for (const part of parts) {
    const { key: mat, tint } = bucketMaterialKey(part.mat);
    const key = `${part.geo}|${mat}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { geo: part.geo, mat, parts: [], tints: [] };
      buckets.set(key, bucket);
    }
    bucket.parts.push(part);
    bucket.tints.push(tint);
  }
  const out: THREE.InstancedMesh[] = [];
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  for (const [key, bucket] of buckets) {
    const { parts: list, tints } = bucket;
    const mesh = new THREE.InstancedMesh(getDetailGeometry(bucket.geo), getDetailMaterial(bucket.mat), list.length);
    list.forEach((part, i) => {
      mesh.setMatrixAt(i, detailPartMatrix(part, cxMm, cyMm, m));
      const tint = tints[i];
      if (tint) mesh.setColorAt(i, c.set(tint));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = list.some((p) => p.shadow);
    mesh.computeBoundingSphere();
    mesh.computeBoundingBox();
    const data: BaseboardInstanceData = { bodyIds: list.map((p) => p.bodyId) };
    mesh.userData.baseboard = data;
    mesh.name = key;
    out.push(mesh);
  }
  return out;
}

/** Builds the baseboard bodies as detailed, instanced meshes (render-only; the assembly IR is only read). */
export function buildBaseboardBodiesGroup(
  assembly: MechanicalAssemblyIR,
  cxMm: number,
  cyMm: number,
  collidingBodyIds: ReadonlySet<string>
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'baseboard-bodies';
  for (const mesh of buildInstancedPartMeshes(buildBaseboardDetailParts(assembly, collidingBodyIds), cxMm, cyMm)) group.add(mesh);
  return group;
}
