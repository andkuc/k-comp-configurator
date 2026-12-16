// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// HiDPI Canvas 2D Renderer for 2-Layer Plug-In Shield PCB Editor (Refined CAD Mode & Realistic Soldermask Board Preview)
import type {
  FootprintDef,
  IntUm,
  PlacedShieldPart,
  PointUm
} from '../../../types';
import {
  getFootprintDef,
  getPartCourtyardBoundsUm,
  mmToUm,
  parseStandoffFootprintId,
  transformLocalToWorldUm,
  type OutlineResizeHandle
} from '../../../core/shield';
import { drawOutlineResizeHandles } from './outline-handles';
import {
  drawCopperPours,
  drawDrcMarkers,
  drawLiveRouteAndAStar,
  drawRatsnest,
  drawSilkGraphics,
  drawStandoff2D,
  drawTracesAndVias,
  getOverlayPalette
} from './overlay-renderer';
import type { ShieldSessionStore } from './session-store';

export interface ShieldRenderState {
  lightTheme: boolean;
  ghostWorldUm?: { xUm: IntUm; yUm: IntUm } | null;
  ghostRotationDeg?: number;
  draggingPartId?: string | null;
  dragPreviewPosUm?: { xUm: IntUm; yUm: IntUm } | null;
  activeOutlineHandle?: OutlineResizeHandle | null;
  hoveredOutlineHandle?: OutlineResizeHandle | null;
}

interface ThemePalette {
  bg: string;
  gridDot: string;
  baseOutlineStroke: string;
  baseOutlineFill: string;
  shieldFill: string;
  shieldStroke: string;
  cutoutFill: string;
  cutoutStroke: string;
  keepoutCopper: string;
  keepoutHeight: string;
  keepoutAccess: string;
  copperTop: string;
  copperBottom: string;
  padGold: string;
  padRing: string;
  drillHole: string;
  silkTop: string;
  silkBottom: string;
  courtyard: string;
  selection: string;
  netHighlight: string;
  collision: string;
  label: string;
  pinLabel: string;
}

const HUMAN_KEEPOUT_LABELS: Readonly<Record<string, string>> = {
  OLED_DISPLAY: 'OLED Display',
  JOYSTICK: 'Joystick (KY-023)',
  JOYSTICK_AREA: 'Joystick',
  REGULATORS_TO220: 'Regulators TO-220',
  DC_JACK: '9V DC Jack',
  POWER_SWITCH: 'Power Switch',
  USB_B: 'USB-B Port',
  USB_B_PORT: 'USB-B Port',
  BREADBOARD: 'Mini Breadboard',
  WIRELESS_SLOT: 'Wireless Slot',
  POTENTIOMETER: 'Potentiometer',
  DIP_S1: 'DIP Switch S1',
  BUTTONS_START_SELECT: 'START / SELECT Buttons',
  BUTTONS_AREA: 'Buttons',
  BUZZER_ULTRASONIC: 'Buzzer & Ultrasonic',
  H1_I2C_HEADER: 'I²C Header H1',
  ICSP_HEADER: 'ICSP Header',
  ANTENNA_KEEPOUT: '2.4 GHz Antenna (No Copper)',
  ESP32_MODULE: 'ESP32 Module',
  USB_C_PORTS: 'USB-C Ports',
  RST_BOOT_BUTTONS: 'RST / BOOT Buttons'
};

export function formatKeepOutLabel(id: string): string {
  return HUMAN_KEEPOUT_LABELS[id] || id.replaceAll('_', ' ');
}

function getPalette(light: boolean, preview: boolean): ThemePalette {
  if (preview) {
    return {
      bg: light ? '#e2e8f0' : '#090e1a',
      gridDot: 'transparent',
      baseOutlineStroke: light ? 'rgba(71, 85, 105, 0.35)' : 'rgba(148, 163, 184, 0.25)',
      baseOutlineFill: light ? 'rgba(148, 163, 184, 0.12)' : 'rgba(148, 163, 184, 0.06)',
      shieldFill: '#0f5132',
      shieldStroke: '#22c55e',
      cutoutFill: light ? '#e2e8f0' : '#090e1a',
      cutoutStroke: '#86efac',
      keepoutCopper: 'transparent',
      keepoutHeight: 'transparent',
      keepoutAccess: 'transparent',
      copperTop: '#eab308',
      copperBottom: '#ca8a04',
      padGold: '#eab308',
      padRing: '#fef08a',
      drillHole: light ? '#cbd5e1' : '#090e1a',
      silkTop: '#f8fafc',
      silkBottom: 'rgba(248, 250, 252, 0.32)',
      courtyard: 'transparent',
      selection: '#38bdf8',
      netHighlight: '#38bdf8',
      collision: '#ef4444',
      label: '#f8fafc',
      pinLabel: '#e2e8f0'
    };
  }
  if (light) {
    return {
      bg: '#f1f5f9',
      gridDot: 'rgba(15, 23, 42, 0.16)',
      baseOutlineStroke: 'rgba(100, 116, 139, 0.55)',
      baseOutlineFill: 'rgba(148, 163, 184, 0.14)',
      shieldFill: 'rgba(22, 101, 52, 0.14)',
      shieldStroke: '#15803d',
      cutoutFill: 'rgba(241, 245, 249, 0.94)',
      cutoutStroke: '#b45309',
      keepoutCopper: 'rgba(220, 38, 38, 0.16)',
      keepoutHeight: 'rgba(217, 119, 6, 0.15)',
      keepoutAccess: 'rgba(2, 132, 199, 0.12)',
      copperTop: '#dc2626',
      copperBottom: '#2563eb',
      padGold: '#ca8a04',
      padRing: '#854d0e',
      drillHole: '#f8fafc',
      silkTop: '#0f172a',
      silkBottom: '#4338ca',
      courtyard: 'rgba(15, 23, 42, 0.22)',
      selection: '#0284c7',
      netHighlight: '#0284c7',
      collision: '#dc2626',
      label: '#0f172a',
      pinLabel: '#334155'
    };
  }
  return {
    bg: '#0b1120',
    gridDot: 'rgba(148, 163, 184, 0.20)',
    baseOutlineStroke: 'rgba(148, 163, 184, 0.42)',
    baseOutlineFill: 'rgba(99, 102, 241, 0.08)',
    shieldFill: 'rgba(16, 120, 78, 0.20)',
    shieldStroke: '#34d399',
    cutoutFill: 'rgba(11, 17, 32, 0.92)',
    cutoutStroke: '#f59e0b',
    keepoutCopper: 'rgba(239, 68, 68, 0.18)',
    keepoutHeight: 'rgba(245, 158, 11, 0.16)',
    keepoutAccess: 'rgba(56, 189, 248, 0.12)',
    copperTop: '#f87171',
    copperBottom: '#60a5fa',
    padGold: '#eab308',
    padRing: '#fde047',
    drillHole: '#0b1120',
    silkTop: '#e2e8f0',
    silkBottom: '#a78bfa',
    courtyard: 'rgba(226, 232, 240, 0.20)',
    selection: '#38bdf8',
    netHighlight: '#38bdf8',
    collision: '#ef4444',
    label: '#f1f5f9',
    pinLabel: '#cbd5e1'
  };
}

function tracePolygon(ctx: CanvasRenderingContext2D, store: ShieldSessionStore, pts: ReadonlyArray<PointUm>): void {
  if (pts.length < 2) return;
  const p0 = store.worldToScreenPx(pts[0].xUm, pts[0].yUm);
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  for (let i = 1; i < pts.length; i++) {
    const p = store.worldToScreenPx(pts[i].xUm, pts[i].yUm);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

function drawGrid(ctx: CanvasRenderingContext2D, store: ShieldSessionStore, widthCss: number, heightCss: number, pal: ThemePalette): void {
  if (pal.gridDot === 'transparent') return;
  let stepUm = store.gridUm;
  while ((stepUm / 1000) * store.viewport.pxPerMm < 9) {
    stepUm *= 2;
  }
  const tl = store.screenToWorldUm(0, 0);
  const br = store.screenToWorldUm(widthCss, heightCss);
  const startX = Math.floor(tl.xUm / stepUm) * stepUm;
  const startY = Math.floor(tl.yUm / stepUm) * stepUm;

  ctx.fillStyle = pal.gridDot;
  for (let x = startX; x <= br.xUm; x += stepUm) {
    const sx = ((x - store.viewport.panXUm) / 1000) * store.viewport.pxPerMm;
    for (let y = startY; y <= br.yUm; y += stepUm) {
      const sy = ((y - store.viewport.panYUm) / 1000) * store.viewport.pxPerMm;
      ctx.fillRect(sx - 0.75, sy - 0.75, 1.5, 1.5);
    }
  }
}

function drawPart(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  part: PlacedShieldPart,
  fp: FootprintDef,
  pal: ThemePalette,
  opts: { isSelected: boolean; isHovered: boolean; hasCollision: boolean; isPreview: boolean; lightTheme: boolean; ghost?: boolean }
): void {
  const scale = store.viewport.pxPerMm / 1000;
  const activeNet = store.routeDraft?.netId || store.hoveredNetId || null;
  ctx.save();
  if (opts.ghost) ctx.globalAlpha = 0.58;

  // Courtyard (hidden in realistic Board Preview unless selected/colliding)
  if ((!opts.isPreview && store.showCourtyards) || opts.isSelected || opts.hasCollision) {
    const c = fp.courtyardUm;
    const pts = [
      transformLocalToWorldUm(c.xUm, c.yUm, part),
      transformLocalToWorldUm(c.xUm + c.widthUm, c.yUm, part),
      transformLocalToWorldUm(c.xUm + c.widthUm, c.yUm + c.heightUm, part),
      transformLocalToWorldUm(c.xUm, c.yUm + c.heightUm, part)
    ];
    tracePolygon(ctx, store, pts);
    ctx.strokeStyle = opts.hasCollision ? pal.collision : (opts.isSelected ? pal.selection : pal.courtyard);
    ctx.lineWidth = opts.isSelected || opts.hasCollision ? 2 : 1;
    ctx.setLineDash(opts.isSelected || opts.hasCollision ? [] : [3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Silkscreen primitives
  ctx.strokeStyle = part.side === 'top' ? pal.silkTop : pal.silkBottom;
  ctx.lineWidth = Math.max(1.1, 170 * scale);
  for (const s of fp.silkscreen) {
    if (s.kind === 'line') {
      const a = transformLocalToWorldUm(s.x1Um, s.y1Um, part);
      const b = transformLocalToWorldUm(s.x2Um, s.y2Um, part);
      const pa = store.worldToScreenPx(a.xUm, a.yUm);
      const pb = store.worldToScreenPx(b.xUm, b.yUm);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    } else if (s.kind === 'rect') {
      const pts = [
        transformLocalToWorldUm(s.xUm, s.yUm, part),
        transformLocalToWorldUm(s.xUm + s.widthUm, s.yUm, part),
        transformLocalToWorldUm(s.xUm + s.widthUm, s.yUm + s.heightUm, part),
        transformLocalToWorldUm(s.xUm, s.yUm + s.heightUm, part)
      ];
      tracePolygon(ctx, store, pts);
      ctx.stroke();
    } else if (s.kind === 'circle') {
      const ctr = transformLocalToWorldUm(s.cxUm, s.cyUm, part);
      const sc = store.worldToScreenPx(ctr.xUm, ctr.yUm);
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, Math.max(1.5, s.rUm * scale), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Pads, drills, net highlight & base-header pin labels
  const isBaseHeader = part.role === 'base-header';
  const showPinNames = store.viewport.pxPerMm >= 3.2 && (isBaseHeader || part.role === 'module-bridge' || opts.isSelected);
  for (const pad of fp.pads) {
    const wp = transformLocalToWorldUm(pad.xUm, pad.yUm, part);
    const sp = store.worldToScreenPx(wp.xUm, wp.yUm);
    const pw = Math.max(2.4, pad.widthUm * scale);
    const ph = Math.max(2.4, pad.heightUm * scale);
    const padNet = part.padNets[pad.id] || '';
    const isNetHi = Boolean(activeNet && padNet === activeNet);

    if (pad.kind === 'npth') {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(2, (pad.drillUm || 3200) * 0.5 * scale), 0, Math.PI * 2);
      ctx.fillStyle = pal.drillHole;
      ctx.fill();
      ctx.strokeStyle = pal.silkTop;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      continue;
    }

    if (isNetHi) {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(pw, ph) / 2 + 3.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.32)';
      ctx.fill();
      ctx.strokeStyle = pal.netHighlight;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    ctx.fillStyle =
      opts.isPreview
        ? pal.padGold
        : pad.kind === 'tht'
          ? pal.padGold
          : (part.side === 'top' ? pal.copperTop : pal.copperBottom);
    if (pad.shape === 'rect' || pad.shape === 'roundrect') {
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate((part.rotationDeg * Math.PI) / 180);
      ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, pw / 2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (pad.drillUm) {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(1.1, pad.drillUm * 0.5 * scale), 0, Math.PI * 2);
      ctx.fillStyle = pal.drillHole;
      ctx.fill();
    }

    // Readable pin label on base-board headers & sockets (e.g. D2, 5V, GND, SDA)
    if (showPinNames && pad.name) {
      const shortPin = pad.name.replace(/^GPIO/, 'G').slice(0, 5);
      ctx.font = `700 ${Math.max(7.5, Math.min(9.5, store.viewport.pxPerMm * 1.15))}px ui-monospace, Consolas, monospace`;
      ctx.fillStyle = isNetHi ? pal.netHighlight : pal.pinLabel;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(shortPin, sp.x, sp.y + ph / 2 + 2);
    }
  }

  // High-contrast 2D Standoff / Spacer body drawn crisply on top of mounting-hole pads
  if (part.standoff) {
    drawStandoff2D(ctx, store, part, opts.lightTheme, opts.isPreview);
  }

  // Component RefDes (+ compact value when zoomed in)
  if (store.viewport.pxPerMm >= 3.0) {
    const cb = getPartCourtyardBoundsUm(part, fp);
    const lblPt = store.worldToScreenPx(Math.round((cb.minX + cb.maxX) / 2), cb.minY);
    ctx.font = `700 ${Math.max(9, Math.min(11.5, store.viewport.pxPerMm * 1.4))}px ui-monospace, Consolas, monospace`;
    ctx.fillStyle = opts.hasCollision ? pal.collision : (opts.isSelected ? pal.selection : pal.label);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const stSuffix = part.standoff
      ? ` · ${part.standoff.form === 'hex' ? '⬡' : '◯'} ${part.standoff.thread}×${part.standoff.lengthMm}`
      : '';
    const valSuffix = !part.locked && !part.standoff && part.valueLabel && store.viewport.pxPerMm >= 4.5 ? ` · ${part.valueLabel.slice(0, 12)}` : '';
    const tag = part.locked
      ? (opts.isPreview ? `${part.refDes}${stSuffix}` : `🔒 ${part.refDes}${stSuffix}`)
      : `${part.refDes}${stSuffix || valSuffix}`;
    ctx.fillText(tag, lblPt.x, lblPt.y - 3);
  }

  ctx.restore();
}

export function renderShieldCanvas2D(
  canvas: HTMLCanvasElement,
  store: ShieldSessionStore,
  renderState: ShieldRenderState
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx || !store.doc || !store.board?.mechanical) return;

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
  const isPreview = store.canvasStyle === 'preview';
  const pal = getPalette(renderState.lightTheme, isPreview);

  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, widthCss, heightCss);
  drawGrid(ctx, store, widthCss, heightCss, pal);

  const mech = store.board.mechanical;

  // 1. Base-board X-Ray ghost outline & human-readable Keep-Out zones
  if (store.showXRay && !isPreview) {
    const basePoly: PointUm[] = [
      { xUm: 0, yUm: 0 },
      { xUm: mmToUm(mech.widthMm), yUm: 0 },
      { xUm: mmToUm(mech.widthMm), yUm: mmToUm(mech.heightMm) },
      { xUm: 0, yUm: mmToUm(mech.heightMm) }
    ];
    tracePolygon(ctx, store, basePoly);
    ctx.fillStyle = pal.baseOutlineFill;
    ctx.fill();
    ctx.strokeStyle = pal.baseOutlineStroke;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    const bTop = store.worldToScreenPx(mmToUm(mech.widthMm / 2), 0);
    ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = pal.baseOutlineStroke;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${store.board.shortName} (${mech.widthMm} × ${mech.heightMm} mm)`, bTop.x, bTop.y - 4);
  }

  if (store.showKeepOuts && !isPreview && mech.keepOutZones?.length) {
    for (const z of mech.keepOutZones) {
      const p0 = store.worldToScreenPx(mmToUm(z.xMm), mmToUm(z.yMm));
      const wPx = z.widthMm * store.viewport.pxPerMm;
      const hPx = z.heightMm * store.viewport.pxPerMm;
      ctx.fillStyle =
        z.kind === 'copper' ? pal.keepoutCopper : (z.kind === 'height' ? pal.keepoutHeight : pal.keepoutAccess);
      ctx.fillRect(p0.x, p0.y, wPx, hPx);
      ctx.strokeStyle = pal.baseOutlineStroke;
      ctx.lineWidth = 0.8;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(p0.x, p0.y, wPx, hPx);
      ctx.setLineDash([]);
      if (wPx > 36 && hPx > 14) {
        ctx.font = '600 9px ui-sans-serif, system-ui, sans-serif';
        ctx.fillStyle = pal.baseOutlineStroke;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(formatKeepOutLabel(z.id), p0.x + wPx / 2, p0.y + hPx / 2);
      }
    }
  }

  // 2. Shield PCB Outline & Cutouts (subtle depth rim in Board Preview)
  tracePolygon(ctx, store, store.doc.outline.polygon);
  ctx.fillStyle = pal.shieldFill;
  ctx.fill();
  ctx.strokeStyle = pal.shieldStroke;
  ctx.lineWidth = isPreview ? 2.6 : 2.2;
  ctx.stroke();

  for (const cut of store.doc.outline.cutouts) {
    tracePolygon(ctx, store, cut.polygon);
    ctx.fillStyle = pal.cutoutFill;
    ctx.fill();
    ctx.strokeStyle = pal.cutoutStroke;
    ctx.lineWidth = 1.4;
    ctx.setLineDash(isPreview ? [] : [5, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 2b. Copper Pours & Routed Traces / Vias
  const ovPal = getOverlayPalette(renderState.lightTheme, isPreview);
  drawCopperPours(ctx, store, ovPal);
  drawTracesAndVias(ctx, store, ovPal);

  // 3. Collision lookup set
  const collidingIds = new Set<string>();
  for (const c of store.assembly?.collisions || []) {
    collidingIds.add(c.bodyAId);
    collidingIds.add(c.bodyBId);
  }

  // 4. Placed parts (base headers first, then discrete parts)
  const ordered = [...store.doc.parts].sort((a, b) => Number(Boolean(b.locked)) - Number(Boolean(a.locked)));
  for (const rawPart of ordered) {
    const fp = getFootprintDef(rawPart.footprintId);
    if (!fp) continue;
    const part =
      renderState.draggingPartId === rawPart.id && renderState.dragPreviewPosUm
        ? { ...rawPart, xUm: renderState.dragPreviewPosUm.xUm, yUm: renderState.dragPreviewPosUm.yUm }
        : rawPart;
    drawPart(ctx, store, part, fp, pal, {
      isSelected: store.selectedPartId === part.id,
      isHovered: store.hoveredPartId === part.id,
      hasCollision: collidingIds.has(part.id),
      isPreview,
      lightTheme: renderState.lightTheme
    });
  }

  // 5. Overlays (Ratsnest, Live Route, A* Assist, Silkscreen Graphics & DRC Markers)
  if (!isPreview) {
    drawRatsnest(ctx, store, ovPal);
    drawLiveRouteAndAStar(ctx, store, ovPal);
    drawDrcMarkers(ctx, store, ovPal);
  }
  drawSilkGraphics(ctx, store, renderState.lightTheme, isPreview);

  // 5b. Interactive Board Edge & Corner Resize Handles (in Place phase)
  drawOutlineResizeHandles(
    ctx,
    store,
    renderState.activeOutlineHandle ?? null,
    renderState.hoveredOutlineHandle ?? null,
    renderState.lightTheme
  );

  // 6. Placement ghost preview
  if (store.placingFootprintId && renderState.ghostWorldUm) {
    const fp = getFootprintDef(store.placingFootprintId);
    if (fp) {
      const ghostStandoff = parseStandoffFootprintId(fp.id) || undefined;
      const ghostPart: PlacedShieldPart = {
        id: '__ghost__',
        refDes: `${fp.refPrefix}?`,
        footprintId: fp.id,
        valueLabel: '',
        xUm: renderState.ghostWorldUm.xUm,
        yUm: renderState.ghostWorldUm.yUm,
        rotationDeg: renderState.ghostRotationDeg ?? 0,
        side: ghostStandoff ? (store.doc.outline.topology === 'top-shield' ? 'bottom' : 'top') : store.activeSide,
        padNets: {},
        ...(ghostStandoff ? { standoff: ghostStandoff } : {})
      };
      drawPart(ctx, store, ghostPart, fp, pal, {
        isSelected: true,
        isHovered: false,
        hasCollision: false,
        isPreview,
        lightTheme: renderState.lightTheme,
        ghost: true
      });
    }
  }

  ctx.restore();
}
