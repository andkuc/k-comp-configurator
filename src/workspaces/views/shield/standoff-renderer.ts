// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Canvas 2D Top-Down Symbol Renderer for Hex Standoffs & Round Spacers
import type { PlacedShieldPart } from '../../../types';
import { getMetricHardwareSpec } from '../../../core/shield';
import type { ShieldSessionStore } from './session-store';

/**
 * Renders a crisp, high-contrast 2D top-down representation of a Hex Standoff or Round Spacer
 * (visible in Dark Mode, Light Mode, CAD Mode & Board Preview, regardless of NPTH/PTH pad kind).
 */
export function drawStandoff2D(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  part: PlacedShieldPart,
  lightTheme: boolean,
  isPreview: boolean
): void {
  const sp = part.standoff;
  if (!sp) return;
  const spec = getMetricHardwareSpec(sp.thread);
  const center = store.worldToScreenPx(part.xUm, part.yUm);
  const pxPerMm = store.viewport.pxPerMm;
  const outerMm = sp.form === 'hex' ? spec.hexAcrossCornersMm : spec.roundOdMm;
  const rOuter = Math.max(4.5, (outerMm * 0.5) * pxPerMm);
  const rInnerFlat = Math.max(3.2, (spec.hexAcrossFlatsMm * 0.5) * pxPerMm);
  const rDrill = Math.max(2.0, (spec.drillMm * 0.5) * pxPerMm);

  // High-contrast material colors tailored for both Dark & Light Mode
  const fillMap = {
    brass: '#eab308',
    steel: '#cbd5e1',
    'nylon-black': lightTheme ? '#334155' : '#64748b',
    'nylon-white': '#f1f5f9'
  } as const;
  const strokeMap = {
    brass: lightTheme && !isPreview ? '#a16207' : '#fef08a',
    steel: lightTheme && !isPreview ? '#475569' : '#f8fafc',
    'nylon-black': lightTheme && !isPreview ? '#0f172a' : '#cbd5e1',
    'nylon-white': lightTheme && !isPreview ? '#475569' : '#ffffff'
  } as const;

  const fillCol = fillMap[sp.material] || '#eab308';
  const strokeCol = strokeMap[sp.material] || '#fef08a';

  ctx.save();
  ctx.beginPath();
  if (sp.form === 'hex') {
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + (part.rotationDeg * Math.PI) / 180;
      const hx = center.x + Math.cos(a) * rOuter;
      const hy = center.y + Math.sin(a) * rOuter;
      if (i === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
  } else {
    ctx.arc(center.x, center.y, rOuter, 0, Math.PI * 2);
  }

  ctx.fillStyle = fillCol;
  ctx.globalAlpha = isPreview ? 0.92 : 0.58;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = Math.max(1.6, Math.min(2.6, pxPerMm * 0.28));
  if (part.side === 'bottom' && !isPreview) ctx.setLineDash([4, 2]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Subtle chamfer circle on Hex Standoff (classic top-down mechanical CAD look)
  if (sp.form === 'hex' && rInnerFlat > rDrill + 1.5) {
    ctx.beginPath();
    ctx.arc(center.x, center.y, rInnerFlat * 0.92, 0, Math.PI * 2);
    ctx.strokeStyle = strokeCol;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Center drill hole bore
  ctx.beginPath();
  ctx.arc(center.x, center.y, rDrill, 0, Math.PI * 2);
  ctx.fillStyle = isPreview ? (lightTheme ? '#cbd5e1' : '#090e1a') : (lightTheme ? '#f8fafc' : '#0b1120');
  ctx.fill();
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Male stud indicator inside bore when M/F (shield-side stud) or M/M
  const hasTopStud = sp.gender === 'mm' || (sp.gender === 'mf' && !sp.flipStud);
  if (hasTopStud) {
    ctx.beginPath();
    ctx.arc(center.x, center.y, Math.max(1.6, rDrill * 0.62), 0, Math.PI * 2);
    ctx.fillStyle = fillCol;
    ctx.fill();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}
