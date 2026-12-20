// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Configurable 2D Canvas Grid Renderer (Dots, Lines, Off & Major Multiple Highlighting)
import type { ShieldSessionStore } from './session-store';

export function drawShieldGrid(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  widthCss: number,
  heightCss: number,
  lightTheme: boolean,
  isPreview: boolean
): void {
  const cfg = store.gridConfig;
  if (isPreview || cfg.style === 'off') return;

  let stepUm = cfg.sizeUm;
  const minPx = cfg.style === 'lines' ? 12 : 9;
  while ((stepUm / 1000) * store.viewport.pxPerMm < minPx) {
    stepUm *= 2;
  }

  const mult = Math.max(1, cfg.multiple);
  const majorStepUm = stepUm * mult;

  // Visible world range (x is reversed on screen in the mirrored solder-side view, #73)
  const c0 = store.screenToWorldUm(0, 0);
  const c1 = store.screenToWorldUm(widthCss, heightCss);
  const tl = { xUm: Math.min(c0.xUm, c1.xUm), yUm: Math.min(c0.yUm, c1.yUm) };
  const br = { xUm: Math.max(c0.xUm, c1.xUm), yUm: Math.max(c0.yUm, c1.yUm) };
  const sxOf = (xUm: number): number => store.worldToScreenPx(xUm, 0).x;
  const startX = Math.floor(tl.xUm / stepUm) * stepUm;
  const startY = Math.floor(tl.yUm / stepUm) * stepUm;

  const minorColor = lightTheme ? 'rgba(15, 23, 42, 0.14)' : 'rgba(148, 163, 184, 0.16)';
  const majorColor = lightTheme ? 'rgba(15, 23, 42, 0.28)' : 'rgba(148, 163, 184, 0.34)';

  if (cfg.style === 'lines') {
    ctx.save();
    ctx.lineWidth = 1;

    ctx.strokeStyle = minorColor;
    ctx.beginPath();
    for (let x = startX; x <= br.xUm; x += stepUm) {
      if (mult > 1 && Math.abs(x % majorStepUm) < 1) continue;
      const sx = Math.round(sxOf(x)) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, heightCss);
    }
    for (let y = startY; y <= br.yUm; y += stepUm) {
      if (mult > 1 && Math.abs(y % majorStepUm) < 1) continue;
      const sy = Math.round(((y - store.viewport.panYUm) / 1000) * store.viewport.pxPerMm) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(widthCss, sy);
    }
    ctx.stroke();

    if (mult > 1) {
      ctx.strokeStyle = majorColor;
      ctx.beginPath();
      const majStartX = Math.floor(tl.xUm / majorStepUm) * majorStepUm;
      const majStartY = Math.floor(tl.yUm / majorStepUm) * majorStepUm;
      for (let x = majStartX; x <= br.xUm; x += majorStepUm) {
        const sx = Math.round(sxOf(x)) + 0.5;
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, heightCss);
      }
      for (let y = majStartY; y <= br.yUm; y += majorStepUm) {
        const sy = Math.round(((y - store.viewport.panYUm) / 1000) * store.viewport.pxPerMm) + 0.5;
        ctx.moveTo(0, sy);
        ctx.lineTo(widthCss, sy);
      }
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Dots mode
  ctx.save();
  for (let x = startX; x <= br.xUm; x += stepUm) {
    const sx = sxOf(x);
    const isMajorX = mult > 1 && Math.abs(x % majorStepUm) < 1;
    for (let y = startY; y <= br.yUm; y += stepUm) {
      const sy = ((y - store.viewport.panYUm) / 1000) * store.viewport.pxPerMm;
      const isMajor = isMajorX && Math.abs(y % majorStepUm) < 1;
      ctx.fillStyle = isMajor ? majorColor : minorColor;
      const sz = isMajor ? 2.2 : 1.4;
      ctx.fillRect(sx - sz / 2, sy - sz / 2, sz, sz);
    }
  }
  ctx.restore();
}
