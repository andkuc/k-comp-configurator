// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Mating headers between base board and shield: female sockets below, commercial male pin headers above (instanced)
import * as THREE from 'three';
import type { AssemblyBoardLayer, ShieldDocument } from '../../../../types';
import { getFootprintDef, transformLocalToWorldUm } from '../../../../core/shield';
import type { DetailPart } from './base-detail-kit';
import { buildInstancedPartMeshes } from './base-instancing';

/**
 * Commercial straight 2.54 mm male pin header, mounted on the upper board with the long end pointing down
 * (BKL 10120921 datasheet: total A 12.64 = mating end B 6.80 + insulator 2.54 + solder end C 3.30, pin 0.64 mm square,
 * insulator 2.50 mm wide). The female socket on the lower board fills the rest of the board-to-board gap.
 */
export const MALE_PIN_HEADER_MM = { insulator: 2.54, mating: 6.8, solder: 3.3, pin: 0.64, body: 2.5 } as const;
/** Smallest distance between the pin tip and the lower PCB when the gap is lower than insulator + mating end. */
const MIN_TIP_CLEARANCE_MM = 0.5;
/** Female socket solder tail below the lower PCB (unchanged since the first 3D viewer). */
const SOCKET_TAIL_BELOW_MM = 0.9;
const SOCKET_BODY_MM = 2.5;

/** Vertical layout (z in mm, assembly frame) of one mating pin position. */
export interface MatingHeaderLayout {
  readonly socket: readonly [number, number];
  readonly socketTail: readonly [number, number];
  readonly insulator: readonly [number, number];
  readonly pin: readonly [number, number];
  readonly fillet: readonly [number, number];
}

/** Derives the mating layout from the board stack: insulator under the upper PCB, socket below it, pin from the datasheet. */
export function computeMatingHeaderLayout(lower: AssemblyBoardLayer, upper: AssemblyBoardLayer): MatingHeaderLayout {
  const lowerBot = lower.zBottomUm / 1000;
  const lowerTop = (lower.zBottomUm + lower.thicknessUm) / 1000;
  const upperBot = upper.zBottomUm / 1000;
  const upperTop = (upper.zBottomUm + upper.thicknessUm) / 1000;
  const gap = Math.max(0, upperBot - lowerTop);
  const h = MALE_PIN_HEADER_MM;
  const insulator = Math.min(h.insulator, Math.max(0, gap - 1));
  const pinBelow = Math.max(insulator, Math.min(insulator + h.mating, gap - MIN_TIP_CLEARANCE_MM));
  const pinTop = Math.max(upperTop + 0.3, upperBot + h.solder);
  return {
    socket: [lowerTop, upperBot - insulator],
    socketTail: [lowerBot - SOCKET_TAIL_BELOW_MM, lowerTop],
    insulator: [upperBot - insulator, upperBot],
    pin: [upperBot - pinBelow, pinTop],
    fillet: [upperTop, upperTop + 0.85]
  };
}

function column(bodyId: string, geo: DetailPart['geo'], mat: string, x: number, y: number, w: number, z: readonly [number, number], shadow: boolean): DetailPart {
  return { bodyId, geo, mat, axis: 'z', yaw: 0, min: [x - w / 2, y - w / 2, z[0]], max: [x + w / 2, y + w / 2, z[1]], shadow };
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
  lowerHeaders.name = 'mating-sockets';
  upperPins.name = 'mating-pins';

  const lowerLayer = baseLayer.zBottomUm <= shieldLayer.zBottomUm ? baseLayer : shieldLayer;
  const upperLayer = baseLayer.zBottomUm <= shieldLayer.zBottomUm ? shieldLayer : baseLayer;
  const lay = computeMatingHeaderLayout(lowerLayer, upperLayer);
  const upperBotY = upperLayer.zBottomUm / 1000;
  const guideMat = new THREE.LineDashedMaterial({ color: 0x38bdf8, dashSize: 1.2, gapSize: 0.9, transparent: true, opacity: 0.55 });

  const lowerParts: DetailPart[] = [];
  const upperParts: DetailPart[] = [];
  for (const part of doc.parts) {
    if (part.role !== 'base-header') continue;
    const fp = getFootprintDef(part.footprintId);
    if (!fp || fp.pads.length === 0) continue;
    const id = `base-header:${part.refDes}`;
    for (let idx = 0; idx < fp.pads.length; idx++) {
      const wp = transformLocalToWorldUm(fp.pads[idx].xUm, fp.pads[idx].yUm, part);
      const x = wp.xUm / 1000;
      const y = wp.yUm / 1000;
      lowerParts.push(column(id, 'box', 'plastic:#1e293b', x, y, SOCKET_BODY_MM, lay.socket, true));
      lowerParts.push(column(id, 'box', 'gold:#eab308', x, y, 0.62, lay.socketTail, false));
      upperParts.push(column(id, 'box', 'plastic:#1e293b', x, y, MALE_PIN_HEADER_MM.body, lay.insulator, true));
      upperParts.push(column(id, 'box', 'gold:#eab308', x, y, MALE_PIN_HEADER_MM.pin, lay.pin, false));
      // Visible solder fillet around the pin's solder end on top of the upper PCB
      upperParts.push(column(id, 'cone', 'metal:#dbe4ee', x, y, 1.72, lay.fillet, false));

      if (idx === 0 || idx === fp.pads.length - 1) {
        const lineGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x - cxMm, lay.socket[1], y - cyMm),
          new THREE.Vector3(x - cxMm, upperBotY + 22, y - cyMm)
        ]);
        const line = new THREE.Line(lineGeo, guideMat);
        line.computeLineDistances();
        alignmentGuides.add(line);
      }
    }
  }
  for (const mesh of buildInstancedPartMeshes(lowerParts.filter((p) => p.max[2] - p.min[2] > 1e-4), cxMm, cyMm)) lowerHeaders.add(mesh);
  for (const mesh of buildInstancedPartMeshes(upperParts.filter((p) => p.max[2] - p.min[2] > 1e-4), cxMm, cyMm)) upperPins.add(mesh);
  return { lowerHeaders, upperPins, alignmentGuides };
}
