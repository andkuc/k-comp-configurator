// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Procedural Three.js 3D Builder for Metric Hex Standoffs, Round Spacers (M2..M5), Threaded Studs, Screws & Hex Nuts
import * as THREE from 'three';
import type { PlacedShieldPart, ShieldStandoffParams, StandoffMaterial } from '../../../../types';
import { getMetricHardwareSpec, normalizeStandoffParams } from '../../../../core/shield';

function createBodyMaterial(material: StandoffMaterial): THREE.MeshStandardMaterial {
  if (material === 'brass') {
    return new THREE.MeshStandardMaterial({ color: 0xd4a63a, roughness: 0.28, metalness: 0.86 });
  }
  if (material === 'steel') {
    return new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.24, metalness: 0.9 });
  }
  if (material === 'nylon-white') {
    return new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.72, metalness: 0.04 });
  }
  return new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78, metalness: 0.05 });
}

function createFastenerMaterial(material: StandoffMaterial): THREE.MeshStandardMaterial {
  if (material === 'nylon-white') {
    return new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.68, metalness: 0.04 });
  }
  if (material === 'nylon-black') {
    return new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, metalness: 0.05 });
  }
  return new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.26, metalness: 0.88 });
}

function addThreadedStud(
  group: THREE.Group,
  yStart: number,
  yEnd: number,
  nominalMm: number,
  mat: THREE.MeshStandardMaterial
): void {
  const len = Math.abs(yEnd - yStart);
  if (len < 0.2) return;
  const r = nominalMm / 2;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14), mat);
  shaft.position.y = (yStart + yEnd) / 2;
  group.add(shaft);

  // Subtle thread-groove rings for visual realism
  const pitch = Math.max(0.55, nominalMm * 0.24);
  const ringMat = new THREE.MeshStandardMaterial({
    color: mat.color.clone().multiplyScalar(0.72),
    roughness: 0.45,
    metalness: mat.metalness
  });
  const count = Math.min(8, Math.floor(len / pitch));
  const sign = yEnd >= yStart ? 1 : -1;
  for (let i = 1; i <= count; i++) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.04, r * 1.04, 0.14, 12), ringMat);
    ring.position.y = yStart + sign * (i * pitch - pitch * 0.4);
    group.add(ring);
  }
}

function addPanHeadScrew(
  group: THREE.Group,
  yContact: number,
  outwardDir: number,
  headDiamMm: number,
  headHeightMm: number,
  mat: THREE.MeshStandardMaterial
): void {
  const headR = headDiamMm / 2;
  const head = new THREE.Mesh(new THREE.CylinderGeometry(headR * 0.86, headR, headHeightMm, 18), mat);
  if (outwardDir < 0) head.rotation.z = Math.PI;
  head.position.y = yContact + outwardDir * (headHeightMm / 2);
  head.castShadow = true;
  group.add(head);

  // Dark Phillips cross recess on top of screw head
  const slotMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8, metalness: 0.1 });
  const slotLen = headDiamMm * 0.56;
  const slotW = Math.max(0.35, headDiamMm * 0.13);
  const slotY = yContact + outwardDir * (headHeightMm + 0.04);
  const s1 = new THREE.Mesh(new THREE.BoxGeometry(slotLen, 0.12, slotW), slotMat);
  s1.position.y = slotY;
  group.add(s1);
  const s2 = new THREE.Mesh(new THREE.BoxGeometry(slotW, 0.12, slotLen), slotMat);
  s2.position.y = slotY;
  group.add(s2);
}

function addHexNut(
  group: THREE.Group,
  yContact: number,
  outwardDir: number,
  acrossCornersMm: number,
  nutHeightMm: number,
  mat: THREE.MeshStandardMaterial
): void {
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(acrossCornersMm / 2, acrossCornersMm / 2, nutHeightMm, 6), mat);
  nut.position.y = yContact + outwardDir * (nutHeightMm / 2);
  nut.castShadow = true;
  group.add(nut);
}

/**
 * Builds a realistic 3D Metric Hex Standoff or Round Spacer (`M2`..`M5`) with threaded studs
 * (`F/F`, `M/F`, `M/M`, `through`) and optional auto-matched Pan-Head Screws & Hex Nuts.
 */
export function buildStandoff3D(
  part: PlacedShieldPart,
  rawStandoff: ShieldStandoffParams,
  shieldZTopMm: number,
  shieldZBotMm: number,
  cxMm: number,
  cyMm: number,
  isColliding: boolean
): THREE.Group {
  const p = normalizeStandoffParams(rawStandoff);
  const spec = getMetricHardwareSpec(p.thread);
  const group = new THREE.Group();

  const px = part.xUm / 1000 - cxMm;
  const pz = part.yUm / 1000 - cyMm;
  const isTop = part.side === 'top';
  const dir = isTop ? 1 : -1;
  const pcbThickMm = Math.max(0.8, shieldZTopMm - shieldZBotMm);

  group.position.set(px, isTop ? shieldZTopMm : shieldZBotMm, pz);
  group.rotation.y = (-part.rotationDeg * Math.PI) / 180;

  const bodyMat = createBodyMaterial(p.material);
  const fastMat = createFastenerMaterial(p.material);
  const boreMat = new THREE.MeshStandardMaterial({ color: 0x090e1a, roughness: 0.9, metalness: 0.05 });

  // 1. Main Hex Prism or Round Spacer Cylinder (local y = 0 .. dir * lengthMm)
  const segments = p.form === 'hex' ? 6 : 20;
  const outerR = (p.form === 'hex' ? spec.hexAcrossCornersMm : spec.roundOdMm) / 2;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(outerR, outerR, p.lengthMm, segments), bodyMat);
  body.position.y = dir * (p.lengthMm / 2);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Subtle dark center bore cap on female/hollow ends when fasteners are hidden
  const addBoreCap = (yPos: number): void => {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(spec.nominalMm * 0.44, spec.nominalMm * 0.44, 0.14, 12), boreMat);
    cap.position.y = yPos;
    group.add(cap);
  };

  // Determine male stud presence on Shield side (near y=0) vs Distal side (near y=dir*lengthMm)
  const hasShieldStud = p.gender === 'mm' || (p.gender === 'mf' && !p.flipStud);
  const hasDistalStud = p.gender === 'mm' || (p.gender === 'mf' && Boolean(p.flipStud));
  const withFasteners = p.includeFasteners !== false;
  const oppShieldY = -dir * pcbThickMm;
  const distalY = dir * p.lengthMm;

  // 2. Threaded Male Studs
  if (hasShieldStud) {
    const studOut = Math.max(spec.studLengthMm, pcbThickMm + spec.nutHeightMm + 1.2);
    addThreadedStud(group, 0, -dir * studOut, spec.nominalMm, bodyMat);
  }
  if (hasDistalStud) {
    const studOut = Math.max(spec.studLengthMm, spec.nutHeightMm + 2.4);
    addThreadedStud(group, distalY, distalY + dir * studOut, spec.nominalMm, bodyMat);
  }

  // 3. Matching Screws & Hex Nuts (or bore caps if fasteners are disabled)
  if (withFasteners) {
    if (p.form === 'round' || p.gender === 'through') {
      // Through-bolt: screw head on opposite Shield face + shaft + hex nut at distal end
      addPanHeadScrew(group, oppShieldY, -dir, spec.screwHeadDiamMm, spec.screwHeadHeightMm, fastMat);
      addThreadedStud(group, oppShieldY, distalY + dir * (spec.nutHeightMm + 1.4), spec.nominalMm, fastMat);
      addHexNut(group, distalY, dir, spec.hexAcrossCornersMm, spec.nutHeightMm, fastMat);
    } else {
      // Shield side fastener
      if (hasShieldStud) {
        addHexNut(group, oppShieldY, -dir, spec.hexAcrossCornersMm, spec.nutHeightMm, fastMat);
      } else {
        addPanHeadScrew(group, oppShieldY, -dir, spec.screwHeadDiamMm, spec.screwHeadHeightMm, fastMat);
      }
      // Distal side fastener
      if (hasDistalStud) {
        addHexNut(group, distalY, dir, spec.hexAcrossCornersMm, spec.nutHeightMm, fastMat);
      } else {
        addPanHeadScrew(group, distalY, dir, spec.screwHeadDiamMm, spec.screwHeadHeightMm, fastMat);
      }
    }
  } else {
    if (!hasShieldStud) addBoreCap(0);
    if (!hasDistalStud) addBoreCap(distalY);
  }

  // 4. Optional collision / height-mismatch highlight cage
  if (isColliding) {
    const box = new THREE.Box3().setFromObject(group);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    group.worldToLocal(center);
    const cage = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(2, size.x + 1.2), Math.max(2, size.y + 1.2), Math.max(2, size.z + 1.2)),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.34 })
    );
    cage.position.copy(center);
    group.add(cage);
  }

  return group;
}
