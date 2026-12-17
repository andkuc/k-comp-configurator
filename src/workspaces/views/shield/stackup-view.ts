// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// 2.5D X-Ray Side/Front Stack-Up Canvas Renderer (Driven Directly by DOM-Free MechanicalAssemblyIR)
import { getPartCourtyardBoundsUm } from '../../../core/shield';
import type { WorkspaceContext } from '../../types';
import type { ShieldSessionStore } from './session-store';

export function renderShieldStackupView(
  canvas: HTMLCanvasElement,
  store: ShieldSessionStore,
  lightTheme: boolean,
  t?: WorkspaceContext['t']
): void {
  const ctx = canvas.getContext('2d');
  const asm = store.assembly;
  if (!ctx || !asm) return;

  const dpr = typeof window !== 'undefined' ? Math.max(1, window.devicePixelRatio || 1) : 1;
  const widthCss = Math.max(1, canvas.clientWidth || 800);
  const heightCss = Math.max(1, canvas.clientHeight || 520);
  const targetW = Math.round(widthCss * dpr);
  const targetH = Math.round(heightCss * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.save();
  ctx.scale(dpr, dpr);

  const bg = lightTheme ? '#f1f5f9' : '#0b1120';
  const axisCol = lightTheme ? '#475569' : '#94a3b8';
  const gridCol = lightTheme ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.12)';
  const basePcbCol = lightTheme ? '#6d28d9' : '#7c3aed';
  const shieldPcbCol = lightTheme ? '#15803d' : '#10b981';
  const pinCol = lightTheme ? '#b45309' : '#f59e0b';
  const errCol = '#ef4444';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, widthCss, heightCss);

  const isFront = store.stackupAxis === 'front';
  const b = asm.overallBoundsUm;
  const spanHorizUm = Math.max(20000, isFront ? b.maxX - b.minX : b.maxY - b.minY);
  const minHorizUm = isFront ? b.minX : b.minY;
  const minZUm = Math.min(-4000, b.minZ - 3000);
  const maxZUm = Math.max(22000, b.maxZ + 5000);
  const spanZUm = maxZUm - minZUm;

  const padX = 56;
  const padY = 44;
  const scale = Math.min((widthCss - padX * 2) / spanHorizUm, (heightCss - padY * 2) / spanZUm);
  const offsetX = padX + ((widthCss - padX * 2) - spanHorizUm * scale) / 2;
  const baseBottomY = heightCss - padY;

  const mapH = (hUm: number): number => offsetX + (hUm - minHorizUm) * scale;
  const mapZ = (zUm: number): number => baseBottomY - (zUm - minZUm) * scale;

  // Z-axis ruler lines every 5 mm
  ctx.strokeStyle = gridCol;
  ctx.fillStyle = axisCol;
  ctx.font = '500 10px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let zMm = 0; zMm <= Math.ceil(maxZUm / 1000); zMm += 5) {
    const py = mapZ(zMm * 1000);
    ctx.beginPath();
    ctx.moveTo(padX - 6, py);
    ctx.lineTo(widthCss - 16, py);
    ctx.stroke();
    ctx.fillText(`${zMm} mm`, padX - 10, py);
  }

  // Mating header columns connecting base & shield PCBs
  const baseLayer = asm.layers.find((l) => l.id === 'base-board');
  const shieldLayer = asm.layers.find((l) => l.id === 'shield-pcb');
  if (baseLayer && shieldLayer && store.doc) {
    const zLow = Math.min(baseLayer.zBottomUm + baseLayer.thicknessUm, shieldLayer.zBottomUm + shieldLayer.thicknessUm);
    const zHigh = Math.max(baseLayer.zBottomUm, shieldLayer.zBottomUm);
    ctx.fillStyle = pinCol;
    for (const part of store.doc.parts) {
      if (part.role !== 'base-header') continue;
      const bHdr = getPartCourtyardBoundsUm(part);
      const h0 = mapH(isFront ? bHdr.minX : bHdr.minY);
      const h1 = mapH(isFront ? bHdr.maxX : bHdr.maxY);
      ctx.fillRect(h0, mapZ(zHigh), Math.max(4, h1 - h0), Math.max(2, mapZ(zLow) - mapZ(zHigh)));
    }
  }

  // Draw PCB layers (base-board and shield-pcb)
  for (const layer of asm.layers) {
    const coords = layer.outlinePolygon.map((p) => (isFront ? p.xUm : p.yUm));
    const h0 = Math.min(...coords);
    const h1 = Math.max(...coords);
    const x0 = mapH(h0);
    const w = Math.max(4, mapH(h1) - x0);
    const yTop = mapZ(layer.zBottomUm + layer.thicknessUm);
    const hPx = Math.max(3, mapZ(layer.zBottomUm) - yTop);
    ctx.fillStyle = layer.id === 'base-board' ? basePcbCol : shieldPcbCol;
    ctx.fillRect(x0, yTop, w, hPx);

    ctx.fillStyle = axisCol;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(
      layer.id === 'base-board'
        ? `${store.board?.shortName || 'Base'} PCB (1.6 mm)`
        : `Shield PCB (${(layer.thicknessUm / 1000).toFixed(1)} mm · Stack +${(asm.stackHeightUm / 1000).toFixed(1)} mm)`,
      x0,
      yTop - 3
    );
  }

  // Colliding body IDs
  const colliding = new Set<string>();
  for (const c of asm.collisions) {
    colliding.add(c.bodyAId);
    colliding.add(c.bodyBId);
  }

  // Draw 3D solid bodies projected onto H-Z plane
  for (const body of asm.bodies) {
    const a = body.aabbUm;
    const x0 = mapH(isFront ? a.minX : a.minY);
    const x1 = mapH(isFront ? a.maxX : a.maxY);
    const yTop = mapZ(a.maxZ);
    const yBot = mapZ(a.minZ);
    const w = Math.max(4, x1 - x0);
    const h = Math.max(3, yBot - yTop);

    const isHit = colliding.has(body.id);
    ctx.fillStyle = body.owner === 'base-board'
      ? (lightTheme ? 'rgba(100, 116, 139, 0.35)' : 'rgba(148, 163, 184, 0.28)')
      : (body.colorHex || '#38bdf8');
    ctx.globalAlpha = body.owner === 'base-board' ? 0.85 : 0.78;
    ctx.fillRect(x0, yTop, w, h);
    ctx.globalAlpha = 1;

    ctx.strokeStyle = isHit ? errCol : (body.owner === 'base-board' ? axisCol : '#f8fafc');
    ctx.lineWidth = isHit ? 2.4 : 1;
    ctx.strokeRect(x0, yTop, w, h);

    if (w > 24 && h > 10) {
      ctx.font = '600 9px ui-monospace, Consolas, monospace';
      ctx.fillStyle = isHit ? errCol : (lightTheme ? '#0f172a' : '#f8fafc');
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(body.refDes || body.label.slice(0, 12), x0 + w / 2, yTop + h / 2);
    }
  }

  // Header caption
  ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
  ctx.fillStyle = axisCol;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const axisCaption = isFront
    ? (t ? t('shield.stackupFrontCaption') : 'Front Elevation (X–Z)')
    : (t ? t('shield.stackupSideCaption') : 'Side Elevation (Y–Z)');
  const colCaption = t
    ? t('shield.stackupCollisions', { count: asm.collisions.length })
    : `${asm.collisions.length} Collision(s)`;
  ctx.fillText(`${axisCaption} · ${colCaption}`, 16, 12);

  ctx.restore();
}
