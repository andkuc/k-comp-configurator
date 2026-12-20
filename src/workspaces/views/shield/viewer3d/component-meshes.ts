// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Procedural Three.js 3D Component Models (5-Band Metal-Film Resistors, Parametric Headers/Terminals/DIP, Relays, Switches & Semiconductors)
import * as THREE from 'three';
import type { Body3dPrimitive, FootprintDef, PlacedShieldPart } from '../../../../types';
import { computeResistorColorBands, parseResistanceOhm } from '../../../../core/circuit';

const LED_HEX_MAP: Readonly<Record<string, number>> = {
  red: 0xef4444,
  green: 0x22c55e,
  yellow: 0xeab308,
  amber: 0xf59e0b,
  blue: 0x3b82f6,
  white: 0xf8fafc
};

function resolveLedHex(part: PlacedShieldPart): number {
  const raw = String(part.electricalParams?.ledColor || part.electricalParams?.color || part.valueLabel || '').toLowerCase();
  for (const [key, hex] of Object.entries(LED_HEX_MAP)) {
    if (raw.includes(key)) return hex;
  }
  return 0xef4444;
}

export function buildPrimitiveMesh(prim: Body3dPrimitive, mat: THREE.Material): THREE.Mesh {
  if (prim.shape === 'box') {
    const w = Math.max(0.4, prim.widthUm / 1000);
    const d = Math.max(0.4, prim.depthUm / 1000);
    const h = Math.max(0.3, prim.heightUm / 1000);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set((prim.xUm + prim.widthUm / 2) / 1000, (prim.zUm + prim.heightUm / 2) / 1000, (prim.yUm + prim.depthUm / 2) / 1000);
    mesh.castShadow = true;
    return mesh;
  }
  const r = Math.max(0.3, prim.diameterUm / 2000);
  const h = Math.max(0.4, prim.heightUm / 1000);
  const sides = Math.max(3, Math.round(prim.sides || 20));
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, sides), mat);
  const cyMm =
    prim.axis === 'x' || prim.axis === 'y'
      ? (prim.zUm + prim.diameterUm / 2) / 1000
      : (prim.zUm + prim.heightUm / 2) / 1000;
  mesh.position.set(prim.xUm / 1000, cyMm, prim.yUm / 1000);
  if (prim.axis === 'x') mesh.rotation.z = Math.PI / 2;
  else if (prim.axis === 'y') mesh.rotation.x = Math.PI / 2;
  mesh.castShadow = true;
  return mesh;
}

export function buildShieldPart3D(
  part: PlacedShieldPart,
  fp: FootprintDef,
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

  const metalMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.88 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.25, metalness: 0.88 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.1 });
  const fpId = fp.id;

  const hdrMatch = fpId.match(/^(PinHeader|PinSocket)_1x(\d+)_P2\.54mm_(Vertical|Horizontal)$/);
  const termMatch = fpId.match(/^Terminal_5\.08mm_(\d+)P$/);
  const dipMatch = fpId.match(/^DIP_(\d+)_W7\.62mm$/);
  const jumperMatch = fpId.match(/^Jumper_Wire_RM(\d+(?:\.\d+)?)mm$/);

  if (jumperMatch) {
    const pitchMm = Number(jumperMatch[1]);
    const half = pitchMm / 2;
    const archH = Math.min(3.6, Math.max(2.2, 1.8 + pitchMm * 0.08));
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-half, -0.7, 0),
      new THREE.Vector3(-half, archH * 0.72, 0),
      new THREE.Vector3(-half + 1.1, archH, 0),
      new THREE.Vector3(half - 1.1, archH, 0),
      new THREE.Vector3(half, archH * 0.72, 0),
      new THREE.Vector3(half, -0.7, 0)
    ]);
    const wireMesh = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 24, 0.34, 10, false),
      metalMat
    );
    wireMesh.castShadow = true;
    group.add(wireMesh);

    // Colored insulation sleeve along the top span (classic classroom wire bridge look)
    const sleeveLen = Math.max(1.8, pitchMm - 2.6);
    const sleeveMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45, metalness: 0.06 });
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, sleeveLen, 14), sleeveMat);
    sleeve.rotation.z = Math.PI / 2;
    sleeve.position.set(0, archH, 0);
    sleeve.castShadow = true;
    group.add(sleeve);

    // Shiny silver solder fillets at both ends
    const filletMat = new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.22, metalness: 0.92 });
    const filletGeom = new THREE.CylinderGeometry(0.45, 0.85, 0.65, 10);
    for (const dir of [-1, 1]) {
      const fillet = new THREE.Mesh(filletGeom, filletMat);
      fillet.position.set(dir * half, 0.32, 0);
      group.add(fillet);
    }
  } else if (fpId === 'R_Axial_RM10.16') {
    const ohms = typeof part.electricalParams?.resistanceOhm === 'number'
      ? part.electricalParams.resistanceOhm
      : parseResistanceOhm(part.valueLabel) ?? 330;
    const tol = typeof part.electricalParams?.tolerancePct === 'number' ? part.electricalParams.tolerancePct : 1;
    const code = computeResistorColorBands(ohms, tol);

    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.15, 6.4, 20),
      new THREE.MeshStandardMaterial({ color: code.bodyHex, roughness: 0.42, metalness: 0.06 })
    );
    body.rotation.z = Math.PI / 2;
    body.position.set(0, 1.45, 0);
    body.castShadow = true;
    group.add(body);

    const bandXs = [-2.25, -1.25, -0.25, 0.85, 2.25];
    code.bands.slice(0, 5).forEach((b, i) => {
      const ring = new THREE.Mesh(
        new THREE.CylinderGeometry(1.19, 1.19, 0.44, 20),
        new THREE.MeshStandardMaterial({ color: b.hex, roughness: 0.35 })
      );
      ring.rotation.z = Math.PI / 2;
      ring.position.set(bandXs[i], 1.45, 0);
      group.add(ring);
    });
    for (const dir of [-1, 1]) {
      const hLead = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 2.0, 10), metalMat);
      hLead.rotation.z = Math.PI / 2;
      hLead.position.set(dir * 4.1, 1.45, 0);
      group.add(hLead);
      const vLead = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 1.5, 10), metalMat);
      vLead.position.set(dir * 5.08, 0.72, 0);
      group.add(vLead);
    }
  } else if (fpId === 'R_SMD_0805' || fpId === 'C_SMD_0805') {
    const isCap = fpId.startsWith('C_');
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, 0.55, 1.25),
      new THREE.MeshStandardMaterial({ color: isCap ? 0xb48a5a : 0x1e293b, roughness: 0.4 })
    );
    body.position.set(0, 0.3, 0);
    group.add(body);
    for (const dir of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.58, 1.28), metalMat);
      cap.position.set(dir * 0.84, 0.3, 0);
      group.add(cap);
    }
  } else if (fpId === 'L_Axial_RM10.16') {
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(1.35, 1.35, 6.4, 20),
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.45 })
    );
    body.rotation.z = Math.PI / 2;
    body.position.set(0, 1.6, 0);
    body.castShadow = true;
    group.add(body);
    for (const dir of [-1, 1]) {
      const vLead = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.6, 8), metalMat);
      vLead.position.set(dir * 5.08, 0.8, 0);
      group.add(vLead);
      const hLead = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 2.0, 8), metalMat);
      hLead.rotation.z = Math.PI / 2;
      hLead.position.set(dir * 4.1, 1.6, 0);
      group.add(hLead);
    }
  } else if (fpId === 'LED_D5mm' || fpId === 'LED_D3mm' || fpId === 'LED_RGB_5mm_4P') {
    const r = fpId === 'LED_D3mm' ? 1.5 : 2.5;
    const h = fpId === 'LED_D3mm' ? 3.5 : 5.2;
    const ledCol = fpId === 'LED_RGB_5mm_4P' ? 0xf8fafc : resolveLedHex(part);
    const ledMat = new THREE.MeshPhysicalMaterial({
      color: ledCol,
      emissive: ledCol,
      emissiveIntensity: fpId === 'LED_RGB_5mm_4P' ? 0.1 : 0.22,
      roughness: 0.15,
      transmission: 0.38,
      transparent: true,
      opacity: 0.9
    });
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.12, r * 1.12, 0.8, 24), ledMat);
    rim.position.set(0, 1.8, 0);
    group.add(rim);
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), ledMat);
    cyl.position.set(0, 2.2 + h / 2, 0);
    group.add(cyl);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), ledMat);
    dome.position.set(0, 2.2 + h, 0);
    group.add(dome);
    const legXs = fpId === 'LED_RGB_5mm_4P' ? [-3.81, -1.27, 1.27, 3.81] : [-1.27, 1.27];
    for (const lx of legXs) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 2.0, 8), metalMat);
      leg.position.set(lx, 1.0, 0);
      group.add(leg);
    }
  } else if (fpId === 'LED_SMD_0805') {
    const ledCol = resolveLedHex(part);
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.35, 1.25), new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4 }));
    base.position.set(0, 0.18, 0);
    group.add(base);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.45, 1.1), new THREE.MeshStandardMaterial({ color: ledCol, emissive: ledCol, emissiveIntensity: 0.35, roughness: 0.2 }));
    lens.position.set(0, 0.55, 0);
    group.add(lens);
  } else if (fpId === 'SW_Tactile_6x6mm') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(6.0, 3.0, 6.0), darkMat);
    base.position.set(0, 1.5, 0);
    base.castShadow = true;
    group.add(base);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.4, 5.6), metalMat);
    plate.position.set(0, 3.1, 0);
    group.add(plate);
    const plunger = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 2.2, 20), darkMat);
    plunger.position.set(0, 4.3, 0);
    group.add(plunger);
  } else if (fpId === 'SW_Toggle_SPDT_RM4.7') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(13.0, 8.0, 7.0), new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.45 }));
    box.position.set(0, 4.0, 0);
    box.castShadow = true;
    group.add(box);
    const bushing = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 4.0, 16), metalMat);
    bushing.position.set(0, 10.0, 0);
    group.add(bushing);
    const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 8.5, 12), metalMat);
    lever.position.set(1.8, 15.2, 0);
    lever.rotation.z = -0.35;
    group.add(lever);
  } else if (fpId === 'MOSFET_TO220_Vert' || fpId === 'TO220_Regulator_Vert') {
    const tab = new THREE.Mesh(new THREE.BoxGeometry(10.0, 15.0, 1.3), metalMat);
    tab.position.set(0, 11.5, -1.6);
    tab.castShadow = true;
    group.add(tab);
    const body = new THREE.Mesh(new THREE.BoxGeometry(10.0, 9.2, 3.3), darkMat);
    body.position.set(0, 8.6, 0.5);
    body.castShadow = true;
    group.add(body);
    for (const lx of [-2.54, 0, 2.54]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.7, 4.2, 0.5), metalMat);
      leg.position.set(lx, 2.1, 0);
      group.add(leg);
    }
  } else if (fpId === 'Transistor_TO92') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 4.6, 20), darkMat);
    body.position.set(0, 4.8, 0);
    body.castShadow = true;
    group.add(body);
    for (const lx of [-2.54, 0, 2.54]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 2.8, 8), metalMat);
      leg.position.set(lx, 1.4, 0);
      group.add(leg);
    }
  } else if (fpId === 'C_Elec_D5_RM2.0') {
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(2.5, 2.5, 10.5, 24),
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.32, metalness: 0.15 })
    );
    cyl.position.set(0, 5.4, 0);
    cyl.castShadow = true;
    group.add(cyl);
    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(2.42, 2.42, 0.3, 24), metalMat);
    topCap.position.set(0, 10.65, 0);
    group.add(topCap);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.8, 9.8, 1.2), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35 }));
    stripe.position.set(2.15, 5.4, 0);
    group.add(stripe);
  } else if (fpId === 'C_Disc_RM2.54') {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 1.8, 20), new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.45 }));
    disc.rotation.x = Math.PI / 2;
    disc.position.set(0, 3.4, 0);
    disc.castShadow = true;
    group.add(disc);
    for (const lx of [-1.27, 1.27]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 2.0, 8), metalMat);
      leg.position.set(lx, 1.0, 0);
      group.add(leg);
    }
  } else if (fpId === 'Diode_DO41') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 5.2, 20), darkMat);
    body.rotation.z = Math.PI / 2;
    body.position.set(0, 1.5, 0);
    body.castShadow = true;
    group.add(body);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.34, 1.34, 0.8, 20), metalMat);
    band.rotation.z = Math.PI / 2;
    band.position.set(1.6, 1.5, 0);
    group.add(band);
    for (const dir of [-1, 1]) {
      const vLead = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.6, 8), metalMat);
      vLead.position.set(dir * 5.08, 0.78, 0);
      group.add(vLead);
      const hLead = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 2.6, 8), metalMat);
      hLead.rotation.z = Math.PI / 2;
      hLead.position.set(dir * 3.8, 1.5, 0);
      group.add(hLead);
    }
  } else if (hdrMatch) {
    const isSocket = hdrMatch[1] === 'PinSocket';
    const count = Number(hdrMatch[2]);
    const isHoriz = hdrMatch[3] === 'Horizontal';
    const totalW = count * 2.54;
    const startX = -((count - 1) * 2.54) / 2;
    if (isSocket) {
      const body = new THREE.Mesh(new THREE.BoxGeometry(totalW, isHoriz ? 2.54 : 8.5, isHoriz ? 8.5 : 2.54), darkMat);
      body.position.set(0, isHoriz ? 1.27 : 4.25, isHoriz ? 3.0 : 0);
      body.castShadow = true;
      group.add(body);
    } else {
      const base = new THREE.Mesh(new THREE.BoxGeometry(totalW, 2.54, 2.54), darkMat);
      base.position.set(0, 1.27, 0);
      base.castShadow = true;
      group.add(base);
      for (let i = 0; i < count; i++) {
        const x = startX + i * 2.54;
        if (isHoriz) {
          const pin = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.64, 6.2), goldMat);
          pin.position.set(x, 1.27, 4.1);
          group.add(pin);
        } else {
          const pin = new THREE.Mesh(new THREE.BoxGeometry(0.64, 8.6, 0.64), goldMat);
          pin.position.set(x, 4.3, 0);
          group.add(pin);
        }
      }
    }
  } else if (termMatch) {
    const count = Number(termMatch[1]);
    const totalW = count * 5.08;
    const startX = -((count - 1) * 5.08) / 2;
    const box = new THREE.Mesh(new THREE.BoxGeometry(totalW, 10.0, 7.6), new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.48 }));
    box.position.set(0, 5.0, 0);
    box.castShadow = true;
    group.add(box);
    for (let i = 0; i < count; i++) {
      const screw = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.6, 16), metalMat);
      screw.position.set(startX + i * 5.08, 10.1, 0);
      group.add(screw);
    }
  } else if (dipMatch) {
    const pinCount = Number(dipMatch[1]);
    const half = Math.floor(pinCount / 2);
    const bodyD = half * 2.54 + 0.6;
    const body = new THREE.Mesh(new THREE.BoxGeometry(6.6, 3.6, bodyD), darkMat);
    body.position.set(0, 3.3, 0);
    body.castShadow = true;
    group.add(body);
    const startZ = -((half - 1) * 2.54) / 2;
    for (let i = 0; i < half; i++) {
      const z = startZ + i * 2.54;
      for (const sx of [-3.81, 3.81]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.2, 0.65), metalMat);
        leg.position.set(sx, 1.6, z);
        group.add(leg);
      }
    }
  } else {
    for (const prim of fp.body3d) {
      const col = prim.colorHex ? new THREE.Color(prim.colorHex) : new THREE.Color(0x475569);
      const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.5, metalness: 0.15 });
      group.add(buildPrimitiveMesh(prim, mat));
    }
  }

  if (isColliding) {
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

  return group;
}
