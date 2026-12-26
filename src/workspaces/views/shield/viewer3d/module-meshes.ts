// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Realistic Procedural Three.js 3D Breakout Module Builder (Female Headers, Textured Extruded Module PCB, M2 Holes & SMD Chips)
import * as THREE from 'three';
import type { ComponentDef, FootprintDef, ModulePhysicalGeometrySpec, PlacedShieldPart } from '../../../../types';
import {
  MALE_PIN_HEADER_MM,
  computeUprightModuleLayout,
  flatModuleHeaderElements,
  isUprightModule,
  moduleHeaderSeries,
  modulePcbBottomMm,
  moduleTopBlockUm,
  uprightBodyToFootprintFrame,
  uprightModuleHeaderElements,
  type HeaderElement,
  type ModulePadMm
} from '../../../../core/shield';
import { buildInstancedPartMeshes } from './base-instancing';
import { buildPrimitiveMesh } from './component-meshes';
import { headerDetailPart } from './mating-headers';

function buildRoundedBoardShape(
  widthMm: number,
  heightMm: number,
  radiusMm: number,
  holes: ReadonlyArray<{ readonly xMm: number; readonly yMm: number; readonly drillMm: number }>
): THREE.Shape {
  const hw = widthMm / 2;
  const hh = heightMm / 2;
  const r = Math.min(radiusMm, hw * 0.4, hh * 0.4);
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  for (const mh of holes) {
    const hole = new THREE.Path();
    hole.absarc(mh.xMm, -mh.yMm, Math.max(0.35, mh.drillMm / 2), 0, Math.PI * 2, true);
    s.holes.push(hole);
  }
  return s;
}

/**
 * Extruded module PCB in its own frame (X = module X, Y = -module Y, Z = 0..thickness with the textured
 * component side at Z = thickness) with real mounting holes and planar UV mapping for the module.svg texture.
 */
function buildModulePcbMesh(phys: ModulePhysicalGeometrySpec, thickMm: number, moduleTex: THREE.Texture | null): THREE.Mesh {
  const widthMm = phys.widthMm;
  const heightMm = phys.heightMm;
  const pcbColor = phys.pcbColorHex ? new THREE.Color(phys.pcbColorHex).getHex() : 0x1d4ed8;
  const shape = buildRoundedBoardShape(widthMm, heightMm, 0.7, phys.mountingHoles || []);
  const geom = new THREE.ExtrudeGeometry(shape, { depth: thickMm, bevelEnabled: false, curveSegments: 12 });
  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;
  const vCount = pos.count;
  for (let i = 0; i < vCount; i++) {
    const sx = pos.getX(i);
    const sy = pos.getY(i);
    const u = (sx + widthMm / 2) / widthMm;
    const v = 1 - (-sy + heightMm / 2) / heightMm;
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
  for (let i = 0; i < vCount; i += 3) {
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
  if (runMat !== -1) geom.addGroup(runStart, vCount - runStart, runMat);

  const topMat = new THREE.MeshStandardMaterial({
    color: moduleTex ? 0xffffff : pcbColor,
    ...(moduleTex ? { map: moduleTex } : {}),
    roughness: 0.42,
    metalness: 0.08
  });
  const botMat = new THREE.MeshStandardMaterial({ color: pcbColor, roughness: 0.5, metalness: 0.06 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0xb8a376, roughness: 0.78, metalness: 0.02 });

  const pcbMesh = new THREE.Mesh(geom, [topMat, botMat, edgeMat]);
  pcbMesh.castShadow = true;
  pcbMesh.receiveShadow = true;
  return pcbMesh;
}

const WIRE_PALETTE = [0x3b82f6, 0xa855f7, 0x06b6d4, 0xf97316, 0xec4899, 0x84cc16];

function resolveCableWireColor(padName: string | undefined, def: ComponentDef | undefined, idx: number): number {
  const name = (padName || '').toUpperCase();
  const defPin = def?.pins.find((p) => p.id.toUpperCase() === name);
  if (defPin?.color) {
    try {
      return new THREE.Color(defPin.color).getHex();
    } catch {
      // fall back to role colors below
    }
  }
  if (name === 'VCC' || name === 'VIN' || name === '5V') return 0xef4444;
  if (name === '3V3' || name === '3.3V') return 0xf97316;
  if (name === 'GND') return 0x334155;
  if (name === 'SCL') return 0xeab308;
  if (name === 'SDA') return 0x10b981;
  return WIRE_PALETTE[idx % WIRE_PALETTE.length];
}

/** Headers, sockets & leads as instanced meshes in the module group frame (one draw call per geometry × finish). */
function addHeaderParts(group: THREE.Group, bodyId: string, elements: ReadonlyArray<HeaderElement>): void {
  const parts = elements.filter((el) => el.max[2] - el.min[2] > 1e-4).map((el) => headerDetailPart(bodyId, el));
  for (const mesh of buildInstancedPartMeshes(parts, 0, 0)) group.add(mesh);
}

function padCentersMm(fp: FootprintDef): ModulePadMm[] {
  return fp.pads.map((pad) => ({ x: pad.xUm / 1000, y: pad.yUm / 1000 }));
}

function addCollisionCage(group: THREE.Group): void {
  const box = new THREE.Box3().setFromObject(group);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  group.worldToLocal(center);
  const cage = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(2, size.x + 1.2), Math.max(2, size.y + 1.2), Math.max(2, size.z + 1.2)),
    new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.32 })
  );
  cage.position.copy(center);
  group.add(cage);
}

/**
 * Builds a realistic 3D cable-breakout connector on the Shield PCB:
 * 1) Through-hole 1xN 2.54 mm vertical male pin header (datasheet part, 12.64 mm) with underside solder tails & fillets,
 * 2) Mated matte-black female Dupont cable connector housing with Pin-1 marker & crimp windows,
 * 3) Color-coded insulated jumper wires curving gracefully outward as a neat parallel ribbon harness.
 */
function buildCableBreakout3D(
  group: THREE.Group,
  fp: FootprintDef,
  def: ComponentDef | undefined,
  darkMat: THREE.MeshStandardMaterial,
  goldMat: THREE.MeshStandardMaterial,
  solderMat: THREE.MeshStandardMaterial,
  shieldThickMm: number,
  isColliding: boolean
): THREE.Group {
  const h = MALE_PIN_HEADER_MM;
  const dupontMat = new THREE.MeshStandardMaterial({ color: 0x171d29, roughness: 0.72, metalness: 0.05 });
  const pin1MarkMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4, metalness: 0.05 });

  const hdrBaseGeom = new THREE.BoxGeometry(h.body, h.insulator, h.body);
  // Solder end C down through the Shield, mating end B up into the Dupont housing
  const pinGeom = new THREE.BoxGeometry(h.pin, h.solder + h.insulator + h.mating, h.pin);
  const filletGeom = new THREE.CylinderGeometry(0.85, 0.42, 0.7, 10);
  const dupontGeom = new THREE.BoxGeometry(2.48, 11.2, 2.52);
  const crimpWinGeom = new THREE.BoxGeometry(0.9, 1.5, 0.12);
  const pin1DotGeom = new THREE.CylinderGeometry(0.45, 0.45, 0.14, 12);

  fp.pads.forEach((pad, idx) => {
    const lx = pad.xUm / 1000;
    const lz = pad.yUm / 1000;

    // 1. Male pin-header insulator sitting flush on Shield PCB
    const hdrBase = new THREE.Mesh(hdrBaseGeom, darkMat);
    hdrBase.position.set(lx, h.insulator / 2, lz);
    hdrBase.castShadow = true;
    group.add(hdrBase);

    // 2. Through-hole gold pin from 3.3 mm below the Shield top (1.7 mm under a 1.6 mm Shield) up into the Dupont housing
    const pin = new THREE.Mesh(pinGeom, goldMat);
    pin.position.set(lx, (h.insulator + h.mating - h.solder) / 2, lz);
    group.add(pin);

    // 3. Underside solder fillet hanging from the Shield bottom face (wide end on the pad)
    const fillet = new THREE.Mesh(filletGeom, solderMat);
    fillet.position.set(lx, -shieldThickMm - 0.35, lz);
    group.add(fillet);

    // 4. Female Dupont connector shell seated over the pin header (y = 2.6 .. 13.8 mm)
    const shell = new THREE.Mesh(dupontGeom, dupontMat);
    shell.position.set(lx, 8.2, lz);
    shell.castShadow = true;
    group.add(shell);

    // Metallic crimp-contact window on front face of Dupont shell
    const crimpWin = new THREE.Mesh(crimpWinGeom, goldMat);
    crimpWin.position.set(lx, 7.6, lz + 1.28);
    group.add(crimpWin);

    if (idx === 0 || pad.pin1) {
      const dot = new THREE.Mesh(pin1DotGeom, pin1MarkMat);
      dot.rotation.x = Math.PI / 2;
      dot.position.set(lx, 11.8, lz + 1.29);
      group.add(dot);
    }

    // 5. Color-coded flexible jumper wire curving cleanly up and backward off-board
    const wireCol = resolveCableWireColor(pad.name, def, idx);
    const wireMat = new THREE.MeshStandardMaterial({ color: wireCol, roughness: 0.48, metalness: 0.06 });
    const spreadX = (idx - (fp.pads.length - 1) / 2) * 0.25;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(lx, 13.7, lz),
      new THREE.Vector3(lx, 17.6, lz - 0.6),
      new THREE.Vector3(lx + spreadX, 20.6, lz - 5.2),
      new THREE.Vector3(lx + spreadX * 1.4, 21.4, lz - 13.5)
    ]);
    const tubeGeom = new THREE.TubeGeometry(curve, 14, 0.56, 8, false);
    const wireMesh = new THREE.Mesh(tubeGeom, wireMat);
    wireMesh.castShadow = true;
    group.add(wireMesh);

    // Tiny copper wire tip / end-cap at cable exit
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.56, 8, 8), wireMat);
    cap.position.set(lx + spreadX * 1.4, 21.4, lz - 13.5);
    group.add(cap);
  });

  if (isColliding) addCollisionCage(group);
  return group;
}

/**
 * Upright breakout (e.g. HC-SR04) standing on a 90° bent pin header (or a bare part on straight leads) facing north (-Z):
 * 1) Female socket strip (socket mode) and the header / leads from `uprightModuleHeaderElements`, instanced,
 * 2) Vertical textured module PCB with its component side (and all top bodies) facing north.
 */
function buildUprightModule3D(
  group: THREE.Group,
  fp: FootprintDef,
  phys: ModulePhysicalGeometrySpec,
  moduleTex: THREE.Texture | null,
  thickMm: number,
  isDirectSolder: boolean,
  shieldThickMm: number,
  bodyId: string,
  isColliding: boolean
): THREE.Group {
  const layout = computeUprightModuleLayout(phys, isDirectSolder);
  const xs = fp.pads.map((pad) => pad.xUm / 1000);
  addHeaderParts(group, bodyId, uprightModuleHeaderElements(xs, layout, shieldThickMm, isDirectSolder));

  // Vertical module PCB: rotated 180° about Y so its textured component side faces north (-Z)
  const pcbMesh = buildModulePcbMesh(phys, thickMm, moduleTex);
  pcbMesh.rotation.y = Math.PI;
  pcbMesh.position.set(0, layout.pcbBottomMm + phys.heightMm / 2, layout.backFaceYMm);
  group.add(pcbMesh);

  for (const prim of phys.topBodies3d || []) {
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(prim.colorHex || '#1e293b'), roughness: 0.42, metalness: 0.18 });
    group.add(buildPrimitiveMesh(uprightBodyToFootprintFrame(prim, phys, layout), mat));
  }

  if (isColliding) addCollisionCage(group);
  return group;
}

/**
 * Builds a physically accurate 3D plugged-in breakout module (e.g. GY-BMI160) on the Shield PCB:
 * 1) Female socket strips + male header (insulator under the module PCB, datasheet pin) of the module's header family
 *    (`moduleHeaderSeries`: 2.54 mm, or 2.0 mm for the HLK-LD2450) under every physical pad, or the header soldered
 *    straight into the Shield (`flatModuleHeaderElements`, instanced),
 * 2) Extruded module PCB with real mounting holes and live-rasterized `module.svg` top texture at the derived height
 *    (`modulePcbBottomMm`: 11.04 mm on the 8.5 mm socket, 2.54 mm direct solder; 2.0 mm family 6.3 / 2.0 mm),
 * 3) Lightweight 3D SMD bodies (QFN/LGA IC, LDO regulator, SMD passives) on top of the module PCB,
 * 4) For a module without a pin table a plain block for the rest of its height (`moduleTopBlockUm`).
 */
export function buildSyncedModule3D(
  part: PlacedShieldPart,
  fp: FootprintDef,
  def: ComponentDef | undefined,
  moduleTex: THREE.Texture | null,
  shieldZTopMm: number,
  shieldZBotMm: number,
  cxMm: number,
  cyMm: number,
  isColliding: boolean
): THREE.Group {
  const group = new THREE.Group();
  const px = part.xUm / 1000 - cxMm;
  const pz = part.yUm / 1000 - cyMm;
  group.position.set(px, part.side === 'top' ? shieldZTopMm : shieldZBotMm, pz);
  group.rotation.y = (-part.rotationDeg * Math.PI) / 180;
  if (part.side === 'bottom') group.rotation.z = Math.PI;
  const shieldThickMm = Math.abs(shieldZTopMm - shieldZBotMm);
  const bodyId = `module-header:${part.refDes}`;

  // Mode 1: Cable-breakout -> Through-hole 1xN pin header + plugged female Dupont housing + colored jumper cable harness
  if (part.moduleBridgeMode === 'cable-breakout') {
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.62, metalness: 0.08 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.25, metalness: 0.88 });
    const solderMat = new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.22, metalness: 0.92 });
    return buildCableBreakout3D(group, fp, def, darkMat, goldMat, solderMat, shieldThickMm, isColliding);
  }

  const isDirectSolder = part.moduleBridgeMode === 'solder-on-shield';
  // Fallback for catalog modules without full physicalMm yet: the same header stack + generic module PCB box from fp.body3d
  if (!def?.shieldBridge?.physicalMm) {
    const pcbBottomMm = modulePcbBottomMm(undefined, isDirectSolder);
    addHeaderParts(group, bodyId, flatModuleHeaderElements(padCentersMm(fp), pcbBottomMm, 1.6, shieldThickMm, isDirectSolder));
    const pcbMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.48, metalness: 0.08 });
    for (const prim of fp.body3d) {
      if (prim.shape !== 'box') continue;
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(prim.widthUm / 1000, 1.6, prim.depthUm / 1000),
        pcbMat
      );
      slab.position.set((prim.xUm + prim.widthUm / 2) / 1000, pcbBottomMm + 0.8, (prim.yUm + prim.depthUm / 2) / 1000);
      slab.castShadow = true;
      group.add(slab);
    }
    if (isColliding) addCollisionCage(group);
    return group;
  }

  const phys = def.shieldBridge.physicalMm;
  const thickMm = Math.max(0.8, phys.thicknessMm || 1.6);
  if (isUprightModule(phys)) {
    return buildUprightModule3D(group, fp, phys, moduleTex, thickMm, isDirectSolder, shieldThickMm, bodyId, isColliding);
  }

  // 1. Socket strip + male header with insulator, or the header soldered straight into the Shield
  const pcbBottomMm = modulePcbBottomMm(phys, isDirectSolder);
  const series = moduleHeaderSeries(phys);
  addHeaderParts(group, bodyId, flatModuleHeaderElements(padCentersMm(fp), pcbBottomMm, thickMm, shieldThickMm, isDirectSolder, series));

  // 2. Extruded breakout PCB with real mounting holes & planar UV mapping for module.svg texture
  const pcbMesh = buildModulePcbMesh(phys, thickMm, moduleTex);
  pcbMesh.rotation.x = -Math.PI / 2;
  pcbMesh.position.y = pcbBottomMm;
  group.add(pcbMesh);

  // 3. Lightweight 3D SMD bodies sitting on top of the module PCB
  const pcbTopY = pcbBottomMm + thickMm;
  for (const prim of phys.topBodies3d || []) {
    const col = prim.colorHex ? new THREE.Color(prim.colorHex) : new THREE.Color(0x1e293b);
    const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.42, metalness: 0.18 });
    const mesh = buildPrimitiveMesh(prim, mat);
    mesh.position.y += pcbTopY;
    group.add(mesh);
  }

  // 4. The rest of the height of a module without a pin table, as in the section
  const blockMm = moduleTopBlockUm(phys) / 1000;
  if (blockMm > 0) {
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(fp.body3d[0]?.colorHex || '#1e293b'), roughness: 0.42, metalness: 0.18 });
    const block = new THREE.Mesh(new THREE.BoxGeometry(phys.widthMm, blockMm, phys.heightMm), mat);
    block.position.y = pcbTopY + blockMm / 2;
    block.castShadow = true;
    group.add(block);
  }

  // 5. Optional collision highlight cage
  if (isColliding) addCollisionCage(group);

  return group;
}
