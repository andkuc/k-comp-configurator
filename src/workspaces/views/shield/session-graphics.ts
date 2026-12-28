// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// v2 Generic 5-Layer Drawing & Copper-Zone Tool State and Transactional Actions for ShieldSessionStore
import type {
  BoardProfile,
  CopperLayerId,
  IntUm,
  PointUm,
  ShieldCopperZone,
  ShieldDocument,
  ShieldGraphicItem,
  ShieldLayerId,
  ShieldOutlineMode,
  ShieldTextAlign,
  ShieldVectorSubpath
} from '../../../types';
import {
  cmdAddGraphic,
  cmdDeleteGraphic,
  cmdFlipGraphic,
  cmdMoveGraphic,
  cmdRotateGraphic,
  cmdSwitchOutlineMode,
  cmdUpsertCopperZone,
  cmdUpsertGraphic,
  computePointsCentroidUm,
  getBuiltinSvgPreset,
  hitTestGraphicItem,
  sanitizeAndFlattenSvg,
  type ShieldCommand,
  type ShieldSvgPresetId
} from '../../../core/shield';
import type { ShieldSkillCapabilities } from './skill-capabilities';
import type { ShieldToolId } from './tool-registry';

export type ShieldArcDrawMode = '3-point' | 'center-angle';

export interface ShieldDrawToolConfig {
  layer: ShieldLayerId;
  strokeWidthUm: IntUm;
  filled: boolean;
  // Polygon Copper Zone parameters (used when tool === 'polygon' on F.Cu / B.Cu)
  zoneNetId: string;
  zoneClearanceUm: IntUm;
  zoneThermalRelief: boolean;
  zoneRemoveDeadCopper: boolean;
  zonePriority: number;
  // Arc mode
  arcMode: ShieldArcDrawMode;
  // Text parameters
  textValue: string;
  textHeightUm: IntUm;
  textStrokeWidthUm: IntUm;
  textRotationDeg: number;
  textAlign: ShieldTextAlign;
  // SVG / Logo parameters
  svgPresetId: ShieldSvgPresetId | 'custom';
  svgWidthUm: IntUm;
  svgRotationDeg: number;
  customSvgLabel: string;
  customSvgRaw: string | null;
  customSvgPaths: ReadonlyArray<ShieldVectorSubpath>;
  qrPayload: string;
}

export interface ShieldGraphicActionHost {
  doc: ShieldDocument | null;
  board: BoardProfile | null;
  activeLayer: CopperLayerId;
  selectedGraphicId: string | null;
  selectedZoneId: string | null;
  drawConfig: ShieldDrawToolConfig;
  statusMessage: string | null;
  clearSelection(): void;
  execute(cmd: ShieldCommand): void;
}

let graphicSeq = 1;
function nextGraphicId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${graphicSeq++}`;
}

export function createDefaultDrawConfig(): ShieldDrawToolConfig {
  return {
    layer: 'F.SilkS',
    strokeWidthUm: 200,
    filled: false,
    zoneNetId: 'NET_GND',
    zoneClearanceUm: 254, // 10 mil
    zoneThermalRelief: true,
    zoneRemoveDeadCopper: true,
    zonePriority: 0,
    arcMode: '3-point',
    textValue: 'K-COMP',
    textHeightUm: 1400,
    textStrokeWidthUm: 200,
    textRotationDeg: 0,
    textAlign: 'center',
    svgPresetId: 'oshw',
    svgWidthUm: 8000,
    svgRotationDeg: 0,
    customSvgLabel: '',
    customSvgRaw: null,
    customSvgPaths: [],
    qrPayload: 'https://andkuc.github.io/k-comp-configurator/'
  };
}

/** Returns the permitted target layers for a given v2 drawing tool and skill preset. */
export function getAllowedDrawLayersForTool(
  tool: ShieldToolId,
  caps: ShieldSkillCapabilities
): ReadonlyArray<ShieldLayerId> {
  if (tool === 'polygon') {
    // Polygon on F.Cu / B.Cu creates real Copper Zones (allowed for Intermediate & Pro!)
    return caps.availableLayers;
  }
  if (tool === 'text') {
    const base: ShieldLayerId[] = caps.availableLayers.filter((l) => l === 'F.SilkS' || l === 'B.SilkS');
    return caps.allowFreeCopperLayers ? ['F.SilkS', 'B.SilkS', 'F.Cu', 'B.Cu'] : base;
  }
  if (tool === 'svg') {
    const base: ShieldLayerId[] = caps.availableLayers.filter((l) => l === 'F.SilkS' || l === 'B.SilkS');
    return caps.allowFreeCopperLayers ? ['F.SilkS', 'B.SilkS', 'F.Cu', 'B.Cu'] : base;
  }
  // wire, arc, circle
  if (caps.allowFreeCopperLayers) return caps.availableLayers;
  return caps.availableLayers.filter((l) => l !== 'F.Cu' && l !== 'B.Cu');
}

/** Ensures `drawConfig.layer` is valid for the active tool & skill tier. */
export function normalizeDrawLayerForTool(
  tool: ShieldToolId,
  currentLayer: ShieldLayerId,
  caps: ShieldSkillCapabilities,
  activeCopperLayer: CopperLayerId
): ShieldLayerId {
  const allowed = getAllowedDrawLayersForTool(tool, caps);
  if (tool === 'polygon' && (currentLayer === 'F.Cu' || currentLayer === 'B.Cu')) {
    return allowed.includes(currentLayer) ? currentLayer : activeCopperLayer;
  }
  if (allowed.includes(currentLayer)) return currentLayer;
  if (tool === 'polygon') return activeCopperLayer;
  return allowed[0] || 'F.SilkS';
}

export function isDrawTool(tool: ShieldToolId): boolean {
  return tool === 'polygon' || tool === 'wire' || tool === 'arc' || tool === 'circle' || tool === 'text' || tool === 'svg';
}

/** Commits a Polygon tool shape: Copper Zone on `F.Cu`/`B.Cu`, or Graphic Polygon on SilkS/Edge.Cuts. */
export function commitPolygonToolAction(
  host: ShieldGraphicActionHost,
  points: ReadonlyArray<PointUm>
): ShieldCopperZone | ShieldGraphicItem | null {
  if (!host.doc || points.length < 3) return null;
  const cfg = host.drawConfig;

  if (cfg.layer === 'F.Cu' || cfg.layer === 'B.Cu') {
    const r = host.doc.rules;
    const netId = host.doc.nets.some((n) => n.id === cfg.zoneNetId)
      ? cfg.zoneNetId
      : (host.doc.nets[0]?.id || 'NET_GND');
    const zone: ShieldCopperZone = {
      id: nextGraphicId('zone'),
      netId,
      layer: cfg.layer,
      priority: Math.max(0, Math.min(9, Math.round(cfg.zonePriority))),
      clearanceUm: Math.max(r.minClearanceUm, Math.round(cfg.zoneClearanceUm)),
      thermalRelief: cfg.zoneThermalRelief,
      thermalSpokeWidthUm: Math.max(r.minTraceWidthUm, r.profileId === 'lab-cnc-mill' ? 600 : 350),
      thermalGapUm: Math.max(r.minClearanceUm, r.profileId === 'lab-cnc-mill' ? 450 : 300),
      removeDeadCopper: cfg.zoneRemoveDeadCopper,
      poured: true,
      polygon: points.map((p) => ({ xUm: Math.round(p.xUm), yUm: Math.round(p.yUm) }))
    };
    host.execute(cmdUpsertCopperZone(null, zone, `Add Copper Pour (${zone.layer} ${netId.replace(/^NET_/, '')})`));
    host.statusMessage = `Added ${zone.layer} copper zone (${netId.replace(/^NET_/, '')})`;
    host.clearSelection();
    host.selectedZoneId = zone.id; // its card is where it can still be changed (#204)
    return zone;
  }

  const cleanPts = points.map((p) => ({ xUm: Math.round(p.xUm), yUm: Math.round(p.yUm) }));
  const ctr = computePointsCentroidUm(cleanPts);
  const item: ShieldGraphicItem = {
    id: nextGraphicId('poly'),
    layer: cfg.layer,
    kind: 'polygon',
    xUm: ctr.xUm,
    yUm: ctr.yUm,
    strokeWidthUm: cfg.layer === 'Edge.Cuts' ? 150 : Math.max(80, Math.round(cfg.strokeWidthUm)),
    filled: cfg.layer === 'Edge.Cuts' ? false : cfg.filled,
    closed: true,
    points: cleanPts
  };
  host.execute(cmdAddGraphic(item));
  host.clearSelection();
  host.selectedGraphicId = item.id;
  return item;
}

export function commitWireToolAction(
  host: ShieldGraphicActionHost,
  points: ReadonlyArray<PointUm>,
  closed = false
): ShieldGraphicItem | null {
  if (!host.doc || points.length < 2) return null;
  const cfg = host.drawConfig;
  const cleanPts = points.map((p) => ({ xUm: Math.round(p.xUm), yUm: Math.round(p.yUm) }));
  const ctr = computePointsCentroidUm(cleanPts);
  const item: ShieldGraphicItem = {
    id: nextGraphicId('wire'),
    layer: cfg.layer,
    kind: 'wire',
    xUm: ctr.xUm,
    yUm: ctr.yUm,
    strokeWidthUm: cfg.layer === 'Edge.Cuts' ? 150 : Math.max(80, Math.round(cfg.strokeWidthUm)),
    closed,
    points: cleanPts
  };
  host.execute(cmdAddGraphic(item));
  host.selectedGraphicId = item.id;
  return item;
}

export function commitArcToolAction(
  host: ShieldGraphicActionHost,
  params: { cxUm: IntUm; cyUm: IntUm; radiusUm: IntUm; startAngleDeg: number; endAngleDeg: number; ccw: boolean }
): ShieldGraphicItem | null {
  if (!host.doc || params.radiusUm < 50) return null;
  const cfg = host.drawConfig;
  const item: ShieldGraphicItem = {
    id: nextGraphicId('arc'),
    layer: cfg.layer,
    kind: 'arc',
    xUm: Math.round(params.cxUm),
    yUm: Math.round(params.cyUm),
    radiusUm: Math.round(params.radiusUm),
    startAngleDeg: params.startAngleDeg,
    endAngleDeg: params.endAngleDeg,
    ccw: params.ccw,
    strokeWidthUm: cfg.layer === 'Edge.Cuts' ? 150 : Math.max(80, Math.round(cfg.strokeWidthUm))
  };
  host.execute(cmdAddGraphic(item));
  host.selectedGraphicId = item.id;
  return item;
}

export function commitCircleToolAction(
  host: ShieldGraphicActionHost,
  cxUm: IntUm,
  cyUm: IntUm,
  radiusUm: IntUm
): ShieldGraphicItem | null {
  if (!host.doc || radiusUm < 50) return null;
  const cfg = host.drawConfig;
  const item: ShieldGraphicItem = {
    id: nextGraphicId('circle'),
    layer: cfg.layer,
    kind: 'circle',
    xUm: Math.round(cxUm),
    yUm: Math.round(cyUm),
    radiusUm: Math.round(radiusUm),
    strokeWidthUm: cfg.layer === 'Edge.Cuts' ? 150 : Math.max(80, Math.round(cfg.strokeWidthUm)),
    filled: cfg.layer === 'Edge.Cuts' ? false : cfg.filled
  };
  host.execute(cmdAddGraphic(item));
  host.selectedGraphicId = item.id;
  return item;
}

export function commitTextToolAction(
  host: ShieldGraphicActionHost,
  xUm: IntUm,
  yUm: IntUm
): ShieldGraphicItem | null {
  if (!host.doc) return null;
  const cfg = host.drawConfig;
  const text = cfg.textValue.trim().slice(0, 48);
  if (!text) return null;
  const layer = cfg.layer === 'Edge.Cuts' ? 'F.SilkS' : cfg.layer;
  const item: ShieldGraphicItem = {
    id: nextGraphicId('txt'),
    layer,
    kind: 'text',
    xUm: Math.round(xUm),
    yUm: Math.round(yUm),
    text,
    heightUm: Math.max(400, Math.round(cfg.textHeightUm)),
    strokeWidthUm: Math.max(100, Math.round(cfg.textStrokeWidthUm)),
    rotationDeg: ((cfg.textRotationDeg % 360) + 360) % 360,
    align: cfg.textAlign,
    mirror: layer === 'B.SilkS' || layer === 'B.Cu'
  };
  host.execute(cmdAddGraphic(item, `Place Text "${text}"`));
  host.selectedGraphicId = item.id;
  return item;
}

/** Loads & sanitizes a user-supplied SVG string into `drawConfig` for live ghost placement. */
export function loadCustomSvgIntoDrawConfig(
  cfg: ShieldDrawToolConfig,
  rawSvg: string,
  label = 'Custom SVG'
): { ok: boolean; warnings: ReadonlyArray<string> } {
  const res = sanitizeAndFlattenSvg(rawSvg, cfg.svgWidthUm);
  if (!res.ok) return { ok: false, warnings: res.warnings };
  cfg.svgPresetId = 'custom';
  cfg.customSvgLabel = label.slice(0, 32);
  cfg.customSvgRaw = rawSvg;
  cfg.customSvgPaths = res.paths;
  return { ok: true, warnings: res.warnings };
}

/** Builds a preview/commit `ShieldGraphicItem` for the current `SVG / Logo` tool configuration. */
export function buildSvgGraphicPreview(
  cfg: ShieldDrawToolConfig,
  xUm: IntUm,
  yUm: IntUm,
  id = '__svg_preview__'
): ShieldGraphicItem | null {
  const layer = cfg.layer === 'Edge.Cuts' ? 'F.SilkS' : cfg.layer;
  if (cfg.svgPresetId === 'qr-project') {
    const s = Math.max(4000, Math.round(cfg.svgWidthUm));
    return {
      id,
      layer,
      kind: 'qr-project',
      xUm: Math.round(xUm - s / 2),
      yUm: Math.round(yUm - s / 2),
      sizeUm: s,
      text: cfg.qrPayload || 'https://andkuc.github.io/k-comp-configurator/'
    };
  }
  if (cfg.svgPresetId === 'custom') {
    const paths =
      cfg.customSvgRaw
        ? sanitizeAndFlattenSvg(cfg.customSvgRaw, cfg.svgWidthUm).paths
        : cfg.customSvgPaths;
    if (paths.length === 0) return null;
    return {
      id,
      layer,
      kind: 'svg-vector',
      xUm: Math.round(xUm),
      yUm: Math.round(yUm),
      widthUm: cfg.svgWidthUm,
      rotationDeg: ((cfg.svgRotationDeg % 360) + 360) % 360,
      strokeWidthUm: Math.max(100, Math.round(cfg.strokeWidthUm)),
      mirror: layer === 'B.SilkS' || layer === 'B.Cu',
      label: cfg.customSvgLabel || 'Custom SVG',
      paths
    };
  }
  const preset = getBuiltinSvgPreset(cfg.svgPresetId, cfg.svgWidthUm);
  if (!preset.ok) return null;
  return {
    id,
    layer,
    kind: 'svg-vector',
    xUm: Math.round(xUm),
    yUm: Math.round(yUm),
    widthUm: preset.widthUm,
    heightUm: preset.heightUm,
    rotationDeg: ((cfg.svgRotationDeg % 360) + 360) % 360,
    strokeWidthUm: Math.max(100, Math.round(cfg.strokeWidthUm)),
    mirror: layer === 'B.SilkS' || layer === 'B.Cu',
    presetId: cfg.svgPresetId,
    label: preset.label,
    paths: preset.paths
  };
}

export function commitSvgToolAction(
  host: ShieldGraphicActionHost,
  xUm: IntUm,
  yUm: IntUm
): ShieldGraphicItem | null {
  if (!host.doc) return null;
  const item = buildSvgGraphicPreview(host.drawConfig, xUm, yUm, nextGraphicId('svg'));
  if (!item) return null;
  host.execute(cmdAddGraphic(item, `Place ${item.label || item.kind}`));
  host.selectedGraphicId = item.id;
  return item;
}

export function hitTestGraphicInDoc(
  doc: ShieldDocument,
  xUm: IntUm,
  yUm: IntUm,
  visibleLayers: Readonly<Record<ShieldLayerId, boolean>>
): ShieldGraphicItem | null {
  for (let i = doc.graphics.length - 1; i >= 0; i--) {
    const g = doc.graphics[i];
    if (!visibleLayers[g.layer]) continue;
    if (hitTestGraphicItem(g, xUm, yUm, 650)) return g;
  }
  return null;
}

export function moveGraphicAction(host: ShieldGraphicActionHost, id: string, dxUm: IntUm, dyUm: IntUm): boolean {
  if (!host.doc || (dxUm === 0 && dyUm === 0)) return false;
  if (!host.doc.graphics.some((g) => g.id === id)) return false;
  host.execute(cmdMoveGraphic(id, dxUm, dyUm));
  return true;
}

export function rotateGraphicAction(host: ShieldGraphicActionHost, id: string, deltaDeg: number): boolean {
  if (!host.doc || !host.doc.graphics.some((g) => g.id === id)) return false;
  host.execute(cmdRotateGraphic(id, deltaDeg));
  return true;
}

export function flipGraphicAction(host: ShieldGraphicActionHost, id: string): boolean {
  if (!host.doc || !host.doc.graphics.some((g) => g.id === id)) return false;
  host.execute(cmdFlipGraphic(id));
  return true;
}

export function updateGraphicAction(
  host: ShieldGraphicActionHost,
  id: string,
  patch: Partial<ShieldGraphicItem>
): boolean {
  if (!host.doc) return false;
  const prev = host.doc.graphics.find((g) => g.id === id);
  if (!prev) return false;
  const keys = Object.keys(patch) as Array<keyof ShieldGraphicItem>;
  if (keys.every((k) => patch[k] === prev[k])) return false; // no change is no step (#146)
  const next: ShieldGraphicItem = { ...prev, ...patch };
  host.execute(cmdUpsertGraphic(prev, next, `Update ${prev.kind}`));
  return true;
}

export function deleteGraphicAction(host: ShieldGraphicActionHost, id: string): boolean {
  if (!host.doc) return false;
  const item = host.doc.graphics.find((g) => g.id === id);
  if (!item) return false;
  host.execute(cmdDeleteGraphic(item));
  if (host.selectedGraphicId === id) host.selectedGraphicId = null;
  return true;
}

export function switchOutlineModeAction(host: ShieldGraphicActionHost, nextMode: ShieldOutlineMode): boolean {
  if (!host.doc || !host.board) return false;
  const curMode = host.doc.outline.mode ?? 'parametric';
  if (curMode === nextMode) return false;
  host.execute(cmdSwitchOutlineMode(host.doc, host.board, nextMode));
  return true;
}
