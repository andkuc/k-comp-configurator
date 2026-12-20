// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Procedural HiDPI PCB Texture Generator (Top/Bottom Soldermask, Copper, ENIG Pads & Silkscreen) + Baseboard SVG Rasterizer
import * as THREE from 'three';
import type {
  AssemblyBoardLayer,
  BoardProfile,
  ComponentDef,
  CopperLayerId,
  IntUm,
  PointUm,
  ShieldDocument
} from '../../../../types';
import {
  getFootprintDef,
  transformLocalToWorldUm,
  type ComputedCopperPourReport
} from '../../../../core/shield';
import { fetchSvgAssetText } from '../../../../core/state';
import { drawLayerGraphicsToTexture } from '../graphics-renderer';

export interface LayerBoundsMm {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

export function getLayerBoundsMm(layer: AssemblyBoardLayer): LayerBoundsMm {
  const xs = layer.outlinePolygon.map((p) => p.xUm / 1000);
  const ys = layer.outlinePolygon.map((p) => p.yUm / 1000);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY)
  };
}

function renderShieldSideCanvas(
  doc: ShieldDocument,
  pours: ComputedCopperPourReport | null,
  bounds: LayerBoundsMm,
  side: 'top' | 'bottom'
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const pxPerMm = 14;
  const widthPx = Math.min(2048, Math.max(256, Math.round(bounds.width * pxPerMm)));
  const heightPx = Math.min(2048, Math.max(256, Math.round(bounds.height * pxPerMm)));

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const scaleX = widthPx / bounds.width;
  const scaleY = heightPx / bounds.height;
  const toX = (xUm: IntUm): number => (xUm / 1000 - bounds.minX) * scaleX;
  const toY = (yUm: IntUm): number => (yUm / 1000 - bounds.minY) * scaleY;
  const scaleUm = ((scaleX + scaleY) * 0.5) / 1000;

  const copperLayer: CopperLayerId = side === 'top' ? 'F.Cu' : 'B.Cu';
  const silkLayer = side === 'top' ? 'F.SilkS' : 'B.SilkS';

  // 1. Emerald FR-4 soldermask base
  ctx.fillStyle = '#0d4f32';
  ctx.fillRect(0, 0, widthPx, heightPx);

  // Subtle woven FR-4 texture grain
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.lineWidth = 1;
  for (let x = 0; x < widthPx; x += 12) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, heightPx);
    ctx.stroke();
  }
  for (let y = 0; y < heightPx; y += 12) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(widthPx, y);
    ctx.stroke();
  }

  // 2. Copper pours under soldermask (slightly lighter emerald sheen)
  if (pours && pours.islands.length > 0) {
    ctx.save();
    ctx.fillStyle = '#156a43';
    for (const isl of pours.islands) {
      if (isl.layer !== copperLayer || isl.outer.length < 3) continue;
      ctx.beginPath();
      const traceLoop = (pts: ReadonlyArray<PointUm>): void => {
        ctx.moveTo(toX(pts[0].xUm), toY(pts[0].yUm));
        for (let i = 1; i < pts.length; i++) ctx.lineTo(toX(pts[i].xUm), toY(pts[i].yUm));
        ctx.closePath();
      };
      traceLoop(isl.outer);
      for (const hole of isl.holes) if (hole.length >= 3) traceLoop(hole);
      ctx.fill('evenodd');
    }
    ctx.restore();
  }

  // 3. Copper traces on this layer (visible lighter emerald relief under soldermask)
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#1f8a58';
  for (const tr of doc.traces) {
    if (tr.layer !== copperLayer) continue;
    ctx.lineWidth = Math.max(1.5, tr.widthUm * scaleUm);
    ctx.beginPath();
    ctx.moveTo(toX(tr.x1Um), toY(tr.y1Um));
    ctx.lineTo(toX(tr.x2Um), toY(tr.y2Um));
    ctx.stroke();
  }
  ctx.restore();

  // 3b. Free copper graphics on this layer (lighter emerald copper relief under soldermask)
  drawLayerGraphicsToTexture(ctx, doc, copperLayer, toX, toY, scaleUm, '#1f8a58');

  // 4. Vias (ENIG gold annular ring + dark drill)
  for (const via of doc.vias) {
    const vx = toX(via.xUm);
    const vy = toY(via.yUm);
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.arc(vx, vy, Math.max(2, (via.diameterUm / 2) * scaleUm), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#090e1a';
    ctx.beginPath();
    ctx.arc(vx, vy, Math.max(1, (via.drillUm / 2) * scaleUm), 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. Component pads & silkscreen
  for (const part of doc.parts) {
    const fp = getFootprintDef(part.footprintId);
    if (!fp) continue;

    // Silkscreen on matching side
    if (part.side === side) {
      ctx.save();
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = Math.max(1.4, 150 * scaleUm);
      for (const s of fp.silkscreen) {
        if (s.kind === 'line') {
          const a = transformLocalToWorldUm(s.x1Um, s.y1Um, part);
          const b = transformLocalToWorldUm(s.x2Um, s.y2Um, part);
          ctx.beginPath();
          ctx.moveTo(toX(a.xUm), toY(a.yUm));
          ctx.lineTo(toX(b.xUm), toY(b.yUm));
          ctx.stroke();
        } else if (s.kind === 'rect') {
          const corners = [
            transformLocalToWorldUm(s.xUm, s.yUm, part),
            transformLocalToWorldUm(s.xUm + s.widthUm, s.yUm, part),
            transformLocalToWorldUm(s.xUm + s.widthUm, s.yUm + s.heightUm, part),
            transformLocalToWorldUm(s.xUm, s.yUm + s.heightUm, part)
          ];
          ctx.beginPath();
          ctx.moveTo(toX(corners[0].xUm), toY(corners[0].yUm));
          for (let i = 1; i < 4; i++) ctx.lineTo(toX(corners[i].xUm), toY(corners[i].yUm));
          ctx.closePath();
          ctx.stroke();
        } else if (s.kind === 'circle') {
          const c = transformLocalToWorldUm(s.cxUm, s.cyUm, part);
          ctx.beginPath();
          ctx.arc(toX(c.xUm), toY(c.yUm), Math.max(1.5, s.rUm * scaleUm), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      if (part.role !== 'mounting-hole') {
        const cx = toX(part.xUm);
        const cy = toY(part.yUm);
        ctx.fillStyle = '#f8fafc';
        ctx.font = `700 ${Math.max(11, Math.round(1350 * scaleUm))}px ui-monospace, Consolas, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(part.refDes, cx, cy - Math.max(8, 2200 * scaleUm));
      }
      ctx.restore();
    }

    // Pads on this side
    for (const pad of fp.pads) {
      const onThisSide = pad.kind === 'tht' || (part.side === side && pad.kind === 'smd');
      if (!onThisSide) continue;
      const wp = transformLocalToWorldUm(pad.xUm, pad.yUm, part);
      const px = toX(wp.xUm);
      const py = toY(wp.yUm);
      const swap = part.rotationDeg === 90 || part.rotationDeg === 270;
      const pw = Math.max(2.5, (swap ? pad.heightUm : pad.widthUm) * scaleUm);
      const ph = Math.max(2.5, (swap ? pad.widthUm : pad.heightUm) * scaleUm);

      ctx.fillStyle = '#eab308';
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 0.8;
      if (pad.shape === 'circle' || pad.shape === 'oval') {
        ctx.beginPath();
        ctx.ellipse(px, py, pw / 2, ph / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillRect(px - pw / 2, py - ph / 2, pw, ph);
        ctx.strokeRect(px - pw / 2, py - ph / 2, pw, ph);
      }
      if (pad.drillUm && pad.drillUm > 0) {
        ctx.fillStyle = '#090e1a';
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.2, (pad.drillUm / 2) * scaleUm), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 6. Custom 5-layer silkscreen graphics (wire, arc, circle, polygon, vector stroke text, SVG logos & QR)
  drawLayerGraphicsToTexture(ctx, doc, silkLayer, toX, toY, scaleUm, '#f8fafc');

  return canvas;
}

function makeCanvasTexture(canvas: HTMLCanvasElement | null): THREE.CanvasTexture | null {
  if (!canvas) return null;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export interface ShieldPcbTextures {
  readonly top: THREE.CanvasTexture | null;
  readonly bottom: THREE.CanvasTexture | null;
}

export function createShieldPcbTextures(
  doc: ShieldDocument,
  pours: ComputedCopperPourReport | null,
  layer: AssemblyBoardLayer
): ShieldPcbTextures {
  const bounds = getLayerBoundsMm(layer);
  return {
    top: makeCanvasTexture(renderShieldSideCanvas(doc, pours, bounds, 'top')),
    bottom: makeCanvasTexture(renderShieldSideCanvas(doc, pours, bounds, 'bottom'))
  };
}

/**
 * Loads and rasterizes the active baseboard's real SVG illustration (`kcomp-v2.svg`, `esp32-s3-devkit.svg`, etc.)
 * into a crisp CanvasTexture so students immediately recognize their physical board underneath the shield.
 */
export async function loadBaseboardSvgTexture(board: BoardProfile): Promise<THREE.CanvasTexture | null> {
  const targetAsset = board.svg3dAsset || board.svgAsset;
  if (typeof document === 'undefined' || typeof Image === 'undefined' || !targetAsset) return null;
  try {
    const svgText = await fetchSvgAssetText(targetAsset);
    if (!svgText) return null;
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('SVG rasterize error'));
        el.src = url;
      });
      const mech = board.mechanical;
      const useDedicated3d = Boolean(board.svg3dAsset);
      const vbW = useDedicated3d ? (img.naturalWidth || mech?.widthMm || 1) : (board.viewBox?.width || img.naturalWidth || 1);
      const vbH = useDedicated3d ? (img.naturalHeight || mech?.heightMm || 1) : (board.viewBox?.height || img.naturalHeight || 1);
      const crop = !useDedicated3d && mech?.svgCropRect ? mech.svgCropRect : { x: 0, y: 0, w: vbW, h: vbH };
      const sx = (crop.x / vbW) * (img.naturalWidth || vbW);
      const sy = (crop.y / vbH) * (img.naturalHeight || vbH);
      const sw = (crop.w / vbW) * (img.naturalWidth || vbW);
      const sh = (crop.h / vbH) * (img.naturalHeight || vbH);

      const ratio = mech ? mech.widthMm / Math.max(1, mech.heightMm) : crop.w / Math.max(1, crop.h);
      const w = 1536;
      const h = Math.max(256, Math.round(w / Math.max(0.25, ratio)));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = mech?.pcbColorHex || '#0f2942';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      return makeCanvasTexture(canvas);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

/**
 * Loads and crops a breakout module's real `module.svg` illustration into a crisp CanvasTexture
 * matching the physical PCB outline (`svgCropRect`), so 3D plugged-in modules look 1:1 like real hardware.
 */
export async function loadModuleSvgTexture(def: ComponentDef): Promise<THREE.CanvasTexture | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined' || !def.svgFile) return null;
  try {
    const svgText = await fetchSvgAssetText(def.svgFile);
    if (!svgText) return null;
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Module SVG rasterize error'));
        el.src = url;
      });
      const phys = def.shieldBridge?.physicalMm;
      const vbW = def.viewBox?.[0] || img.naturalWidth || 100;
      const vbH = def.viewBox?.[1] || img.naturalHeight || 100;
      const crop = phys?.svgCropRect || { x: 0, y: 0, w: vbW, h: vbH };
      const sx = (crop.x / vbW) * (img.naturalWidth || vbW);
      const sy = (crop.y / vbH) * (img.naturalHeight || vbH);
      const sw = (crop.w / vbW) * (img.naturalWidth || vbW);
      const sh = (crop.h / vbH) * (img.naturalHeight || vbH);

      const ratio = phys ? phys.widthMm / Math.max(1, phys.heightMm) : crop.w / Math.max(1, crop.h);
      const w = 512;
      const h = Math.max(128, Math.round(w / Math.max(0.25, ratio)));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = phys?.pcbColorHex || '#1e3a8a';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      return makeCanvasTexture(canvas);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}
