// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Mating headers between base board and shield: female sockets below, commercial male pin headers above (instanced)
import * as THREE from 'three';
import type { AssemblyBoardLayer, ShieldDocument } from '../../../../types';
import {
  computeMatingHeaderLayout,
  getFootprintDef,
  matingPinElements,
  transformLocalToWorldUm,
  type HeaderElement
} from '../../../../core/shield';
import type { DetailPart } from './base-detail-kit';
import { buildInstancedPartMeshes } from './base-instancing';

const MAT_PLASTIC = 'plastic:#1e293b';
const MAT_GOLD = 'gold:#eab308';
const MAT_SOLDER = 'metal:#dbe4ee';

/** Look of a header element: dark plastic, gold contacts, bright solder cones. Only the plastic throws a shadow. */
export function headerDetailPart(bodyId: string, el: HeaderElement): DetailPart {
  const { min, max } = el;
  if (el.kind === 'joint') return { bodyId, geo: 'cone', mat: MAT_SOLDER, axis: el.narrow ?? 'z', yaw: 0, min, max, shadow: false };
  const isPlastic = el.kind === 'housing';
  return { bodyId, geo: 'box', mat: isPlastic ? MAT_PLASTIC : MAT_GOLD, axis: 'z', yaw: 0, min, max, shadow: isPlastic };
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
      for (const el of matingPinElements(x, y, lay)) {
        (el.on === 'lower' ? lowerParts : upperParts).push(headerDetailPart(id, el));
      }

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
