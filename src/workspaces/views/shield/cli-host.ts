// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Adapter Connecting ShieldSessionStore & Viewport Actions to the Headless Eagle CLI Executor
import type { CopperLayerId, IntUm, PointUm, ShieldLayerId, ShieldTraceSegment } from '../../../types';
import {
  DEFAULT_SHIELD_GRID_CONFIG,
  build45PolylineUm,
  cmdAddRoute,
  cmdRipupCopper,
  cmdSetZonePoured,
  createRuleVia,
  getDefaultTraceWidthForNet,
  polylineToTraceSegments,
  snapRouteTarget,
  solveArcFrom3PointsUm,
  type ShieldCliAutocompleteContext,
  type ShieldCliHost,
  type ShieldCliToolTarget
} from '../../../core/shield';
import type { ShieldSessionStore } from './session-store';
import { meetsShieldSkill, type ShieldSkillCapabilities } from './skill-capabilities';
import { getShieldToolDef } from './tool-registry';

export interface ShieldCliViewportActions {
  readonly fitCanvas: () => void;
  readonly zoomBy: (factor: number) => void;
  readonly panTo: (xUm: IntUm, yUm: IntUm) => void;
}

/** Builds autocomplete context (layers, placed part RefDes & nets) from the live Shield session. */
export function buildShieldCliAutocompleteContext(
  store: ShieldSessionStore,
  caps: ShieldSkillCapabilities
): ShieldCliAutocompleteContext {
  const doc = store.doc;
  return {
    availableLayers: caps.availableLayers,
    partRefDesList: (doc?.parts || []).filter((p) => !p.locked).map((p) => p.refDes),
    netLabels: (doc?.nets || []).map((n) => n.label)
  };
}

/** Creates a `ShieldCliHost` backed directly by `ShieldSessionStore` with full Undo/Redo & skill guards. */
export function createShieldCliHost(
  store: ShieldSessionStore,
  getCaps: () => ShieldSkillCapabilities,
  viewportActions: ShieldCliViewportActions
): ShieldCliHost {
  let lastCoordUm: PointUm | null = null;

  return {
    get doc() { return store.doc; },
    get gridConfig() { return store.gridConfig; },
    get activeLayer() { return store.activeLayer; },
    get drawLayer() { return store.drawConfig.layer; },
    get markOriginUm() { return store.markOriginUm; },
    get selectedPartId() { return store.selectedPartId; },
    get selectedGraphicId() { return store.selectedGraphicId; },
    get rotateStepDeg() { return store.rotateStepDeg; },
    get allowMilUnit() { return getCaps().allowMilUnit; },
    get allowAltGrid() { return getCaps().allowAltGrid; },
    get allowFreeCopperLayers() { return getCaps().allowFreeCopperLayers; },
    get availableLayers() { return getCaps().availableLayers; },

    getLastCoordUm: () => lastCoordUm,
    setLastCoordUm: (pt) => { lastCoordUm = pt; },

    canUseTool: (tool: ShieldCliToolTarget) => {
      const def = getShieldToolDef(tool);
      return def.available && meetsShieldSkill(getCaps().level, def.minSkill);
    },

    updateGridConfig: (patch) => store.updateGridConfig(patch),
    resetGridConfig: () => store.updateGridConfig({ ...DEFAULT_SHIELD_GRID_CONFIG }),

    setActiveCopperLayer: (layer: CopperLayerId) => {
      store.activeLayer = layer;
      store.setLayerVisible(layer, true);
    },
    setDrawLayer: (layer: ShieldLayerId) => {
      store.drawConfig.layer = layer;
      store.setLayerVisible(layer, true);
    },
    setLayerVisible: (layer, visible) => store.setLayerVisible(layer, visible),

    setToolMode: (tool) => {
      store.setToolMode(tool);
      store.viewMode = '2d';
    },
    setPhase: (phase) => store.setPhase(phase),
    selectPart: (partId) => {
      store.selectedPartId = partId;
      store.selectedTraceId = null;
      store.selectedViaId = null;
      store.selectedGraphicId = null;
    },

    movePartTo: (partId, xUm, yUm) => store.setPartCoords(partId, xUm, yUm),
    rotatePart: (partId, deltaDeg) => {
      const part = store.doc?.parts.find((p) => p.id === partId);
      if (!part || part.locked) return false;
      store.rotatePart(partId, deltaDeg);
      return true;
    },
    rotateSelected: (deltaDeg) => {
      if (store.selectedGraphicId) return store.rotateGraphic(store.selectedGraphicId, deltaDeg);
      const part = store.getSelectedPart();
      if (!part || part.locked) return false;
      store.rotatePart(part.id, deltaDeg);
      return true;
    },
    updatePartMeta: (partId, patch) => store.updatePartMeta(partId, patch),

    routePolyline: (netId, points) => {
      if (!store.doc || points.length < 2) return false;
      const widthUm = store.routeWidthUm ?? getDefaultTraceWidthForNet(store.doc, netId);
      const segs: ShieldTraceSegment[] = [];
      for (let i = 0; i < points.length - 1; i++) {
        const leg = build45PolylineUm(points[i].xUm, points[i].yUm, points[i + 1].xUm, points[i + 1].yUm, store.kneeMode);
        segs.push(...polylineToTraceSegments(leg, netId, store.activeLayer, widthUm, `cli_${i}`));
      }
      if (segs.length === 0) return false;
      const netLbl = store.doc.nets.find((n) => n.id === netId)?.label || netId;
      store.execute(cmdAddRoute(segs, [], `CLI Route ${netLbl}`));
      return true;
    },

    resolveNetAtPoint: (xUm, yUm) => {
      if (!store.doc) return null;
      const snap = snapRouteTarget(store.doc, xUm, yUm, store.gridUm, store.activeLayer, null, 1400, store.cachedPads);
      return snap.netId;
    },

    placeVia: (netId, xUm, yUm) => {
      if (!store.doc) return false;
      const base = createRuleVia(store.doc, netId, xUm, yUm);
      const drillUm = store.viaDrillUm !== null ? Math.max(150, Math.round(store.viaDrillUm)) : base.drillUm;
      const diameterUm =
        store.viaDiameterUm !== null
          ? Math.max(drillUm + 150, Math.round(store.viaDiameterUm))
          : Math.max(base.diameterUm, drillUm + 2 * store.doc.rules.minAnnularRingUm);
      store.execute(cmdAddRoute([], [{ ...base, drillUm, diameterUm }], `CLI Via ${netId}`));
      return true;
    },

    ripupAll: () => store.ripupAll(),
    ripupNet: (netId) => {
      if (!store.doc) return 0;
      const traces = store.doc.traces.filter((t) => t.netId === netId);
      const vias = store.doc.vias.filter((v) => v.netId === netId);
      if (traces.length === 0 && vias.length === 0) return 0;
      store.execute(cmdRipupCopper(traces, vias, `CLI Ripup Net ${netId}`));
      return traces.length + vias.length;
    },
    ripupAtPoint: (xUm, yUm) => store.ripupAtPoint(xUm, yUm),
    ripupPour: () => {
      if (!store.doc) return false;
      let changed = false;
      for (const z of store.doc.zones) {
        if (z.poured !== false) {
          store.execute(cmdSetZonePoured(z.id, true, false));
          changed = true;
        }
      }
      return changed;
    },

    commitPolygon: (points) => Boolean(store.commitPolygonTool(points)),
    commitWire: (points) => Boolean(store.commitWireTool(points, false)),
    commitArc3Pt: (p1, p2, p3) => {
      const solved = solveArcFrom3PointsUm(p1, p2, p3);
      return solved ? Boolean(store.commitArcTool(solved)) : false;
    },
    commitCircle: (cxUm, cyUm, radiusUm) => Boolean(store.commitCircleTool(cxUm, cyUm, radiusUm)),
    setTextValue: (text) => { store.drawConfig.textValue = text.slice(0, 48); },
    commitText: (xUm, yUm, text) => {
      if (text !== undefined) store.drawConfig.textValue = text.slice(0, 48);
      return Boolean(store.commitTextTool(xUm, yUm));
    },

    repourAllZones: () => store.repourAllZones(),
    getPreflightSummary: () => {
      const pf = store.preflight;
      if (!pf) return null;
      return {
        errors: pf.errorCount,
        warnings: pf.warningCount,
        airwires: pf.connectivity.totalAirwires,
        routed: pf.connectivity.routedNetCount,
        totalRoutable: pf.connectivity.totalRoutableNets
      };
    },

    setMarkOrigin: (pt) => { store.markOriginUm = pt; },
    undo: () => store.undo(),
    redo: () => store.redo(),
    fitCanvas: viewportActions.fitCanvas,
    zoomBy: viewportActions.zoomBy,
    panTo: viewportActions.panTo
  };
}
