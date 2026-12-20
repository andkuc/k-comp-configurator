// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy Shield PCB Workspace Session Store (Auto Live-Sync, 4-Phase State, Package/Mount Switching & Spatial Index)
import type {
  BoardProfile,
  CopperLayerId,
  FabProfileId,
  IntUm,
  MechanicalAssemblyIR,
  MetricThreadSize,
  MountingSide,
  PlacedShieldPart,
  PointUm,
  ShieldCopperZone,
  ShieldDocument,
  ShieldGraphicItem,
  ShieldLayerId,
  ShieldModuleMountMode,
  ShieldOutlineMode,
  ShieldOutlineRectUm,
  ShieldStandoffParams,
  ShieldTraceSegment,
  ShieldVia
} from '../../../types';
import {
  syncHardwareAndCircuitToShield,
  type ShieldSyncSummary
} from '../../../core/circuit';
import {
  DEFAULT_SHIELD_LAYER_VISIBILITY,
  EMPTY_GROUP_SELECTION,
  ShieldCommandStack,
  UniformSpatialGrid,
  applyLayerVisibilityPreset,
  boardSupportsShield,
  buildMechanicalAssemblyIR,
  cmdAddRoute,
  cmdChangeDesignRules,
  cmdChangePreset,
  cmdDeletePart,
  cmdDeleteTrace,
  cmdDeleteVia,
  cmdFlipPartSide,
  cmdMovePart,
  cmdRotatePart,
  computeShieldCopperPours,
  getDesignRulesPreset,
  getEffectiveGridStepUm,
  getFootprintDef,
  getPartCourtyardBoundsUm,
  isGroupSelectionEmpty,
  normalizeGridConfig,
  rebuildShieldOutlineFromRect,
  resolveAllPads,
  runShieldPreflightCheck,
  type ComputedCopperPourReport,
  type KneeMode,
  type PreflightCoachReport,
  type ResolvedPad,
  type ShieldCoachQuickFix,
  type ShieldCommand,
  type ShieldGridConfig,
  type ShieldGroupSelection,
  type ShieldLayerPresetId,
  type ShieldLayerVisibility
} from '../../../core/shield';
import { CATALOG } from '../../../catalog';
import { state } from '../../../core/state';
import { scheduleAutoSave } from '../../../core/persistence';
import { appBus } from '../../../store/bus';
import * as act from './session-actions';
import * as gfx from './session-graphics';
import * as rt from './session-routing';
import * as tls from './session-tools';
import {
  centerViewportOn,
  computeFitViewport,
  hitTestCopperInDoc,
  hitTestPadInList,
  loadPersistedGridConfig,
  savePersistedGridConfig,
  screenToWorldUm,
  setViewportMirror,
  worldRectToScreenPx,
  worldToScreenPx,
  zoomViewportAt,
  type ShieldViewport
} from './session-viewport';
import type { ShieldPhase, ShieldToolId } from './tool-registry';

export type AStarPreviewState = rt.AStarPreviewState;
export type ActiveRouteDraft = rt.ActiveRouteDraft;
export type ShieldRipupMode = tls.ShieldRipupMode;
export type { ShieldPhase, ShieldToolId, ShieldViewport };
export type ShieldViewMode = '2d' | '3d' | 'stackup';
export type ShieldCanvasStyle = 'cad' | 'preview';
export type StackupAxis = 'front' | 'side';
export type ShieldToolMode = ShieldToolId;
export type ShieldPopoverId = 'none' | 'grid' | 'layers' | 'outline';

export class ShieldSessionStore {
  doc: ShieldDocument | null = null;
  assembly: MechanicalAssemblyIR | null = null;
  pours: ComputedCopperPourReport | null = null;
  preflight: PreflightCoachReport | null = null;
  lastSync: ShieldSyncSummary | null = null;
  cachedPads: ReadonlyArray<ResolvedPad> = [];
  board: BoardProfile | null = null;
  readonly commands = new ShieldCommandStack(100);
  readonly gridIndex = new UniformSpatialGrid<PlacedShieldPart>(2540);

  viewport: ShieldViewport = { panXUm: 0, panYUm: 0, pxPerMm: 6 };
  gridConfig: ShieldGridConfig = loadPersistedGridConfig();
  altGridActive = false;
  layerVisibility: ShieldLayerVisibility = { ...DEFAULT_SHIELD_LAYER_VISIBILITY };
  dimInactiveLayers = true;
  bomPanelOpen = true;
  openPopover: ShieldPopoverId = 'none';
  selectedPartId: string | null = null;
  selectedTraceId: string | null = null;
  selectedViaId: string | null = null;
  selectedGraphicId: string | null = null;
  drawConfig: gfx.ShieldDrawToolConfig = gfx.createDefaultDrawConfig();
  groupSelection: ShieldGroupSelection = EMPTY_GROUP_SELECTION;
  ripupMode: ShieldRipupMode = 'segment';
  rotateStepDeg = 90;
  routeWidthUm: IntUm | null = null;
  viaNetId: string | null = null;
  viaDrillUm: IntUm | null = null;
  viaDiameterUm: IntUm | null = null;
  rulerMode: 'measure' | 'mark' = 'measure';
  markOriginUm: PointUm | null = null;
  lastRuler: { readonly x1Um: IntUm; readonly y1Um: IntUm; readonly x2Um: IntUm; readonly y2Um: IntUm } | null = null;
  focusedIssueId: string | null = null;
  hoveredPartId: string | null = null;
  hoveredPad: ResolvedPad | null = null;
  hoveredNetId: string | null = null;
  hoveredKeepOutLabel: string | null = null;
  placingFootprintId: string | null = null;

  phase: ShieldPhase = 'place';
  toolMode: ShieldToolMode = 'select';
  activeLayer: CopperLayerId = 'F.Cu';
  kneeMode: KneeMode = 'hv-first';
  activeSide: MountingSide = 'top';
  viewMode: ShieldViewMode = '2d';
  explodeFactor = 0;
  canvasStyle: ShieldCanvasStyle = 'cad';
  stackupAxis: StackupAxis = 'front';
  showXRay = true;
  showKeepOuts = true;
  showCourtyards = true;
  showRatsnest = true;
  showCopperPours = true;
  showIpcOverlay = false;
  showDrcMarkers = true;

  routeDraft: ActiveRouteDraft | null = null;
  astarPreview: AStarPreviewState | null = null;
  statusMessage: string | null = null;

  private syncTimer: ReturnType<typeof setTimeout> | null = null;

  hydrateForBoard(board: BoardProfile): void {
    const boardChanged = this.board?.id !== board.id;
    this.board = board;
    if (!boardSupportsShield(board)) {
      this.doc = null;
      this.assembly = null;
      this.pours = null;
      this.preflight = null;
      this.cachedPads = [];
      this.selectedPartId = null;
      this.placingFootprintId = null;
      this.cancelDrafts();
      this.gridIndex.clear();
      return;
    }

    const existing = state.shield && state.shield.boardId === board.id ? state.shield : (boardChanged ? null : this.doc);
    const synced = syncHardwareAndCircuitToShield({
      board,
      catalog: state.catalog || CATALOG,
      activeModules: state.active,
      circuit: state.circuit,
      existingShield: existing
    });

    this.lastSync = synced.summary;
    const isFresh = boardChanged || !this.doc;
    this.doc = synced.doc;
    state.shield = synced.doc;
    if (isFresh) {
      this.commands.clear();
      this.selectedPartId = null;
      this.placingFootprintId = null;
      this.cancelDrafts();
    } else if (this.selectedPartId && !this.doc.parts.some((p) => p.id === this.selectedPartId)) {
      this.selectedPartId = null;
    }
    this.rebuildDerived();
  }

  get gridUm(): IntUm { return getEffectiveGridStepUm(this.gridConfig, this.altGridActive); }
  set gridUm(nextUm: IntUm) { this.updateGridConfig({ sizeUm: nextUm }); }
  updateGridConfig(patch: Partial<ShieldGridConfig>): void {
    this.gridConfig = normalizeGridConfig({ ...this.gridConfig, ...patch });
    savePersistedGridConfig(this.gridConfig);
  }
  setLayerVisible(layer: ShieldLayerId, visible: boolean): void { this.layerVisibility = { ...this.layerVisibility, [layer]: visible }; }
  applyLayerPreset(preset: ShieldLayerPresetId): void { this.layerVisibility = applyLayerVisibilityPreset(preset); }
  togglePopover(which: Exclude<ShieldPopoverId, 'none'>): void { this.openPopover = this.openPopover === which ? 'none' : which; }

  setPhase(next: ShieldPhase): void {
    this.phase = next;
    this.placingFootprintId = null;
    this.openPopover = 'none';
    this.bomPanelOpen = next === 'place';
    if (next === 'place') {
      this.toolMode = 'select';
      this.routeDraft = null;
      this.viewMode = '2d';
    } else if (next === 'route') {
      this.viewMode = '2d';
      this.canvasStyle = 'cad';
    } else if (next === 'check') {
      this.toolMode = 'select';
      this.routeDraft = null;
    } else if (next === 'fabricate') {
      this.toolMode = 'select';
      this.routeDraft = null;
      this.viewMode = '2d';
    }
  }

  fitToCanvas(canvasWidthCss: number, canvasHeightCss: number): void {
    if (!this.board || !this.doc) return;
    const axis = this.viewFromBelow && this.board.mechanical ? (this.board.mechanical.widthMm * 1000) / 2 : null;
    const next = computeFitViewport(this.board, this.doc, canvasWidthCss, canvasHeightCss, axis);
    if (next) this.viewport = next;
  }

  zoomBy(factor: number, canvasWidthCss: number, canvasHeightCss: number): void { zoomViewportAt(this.viewport, canvasWidthCss / 2, canvasHeightCss / 2, factor); }
  zoomAt(cssX: number, cssY: number, factor: number): void { zoomViewportAt(this.viewport, cssX, cssY, factor); }
  panToWorldUm(xUm: IntUm, yUm: IntUm, canvasWidthCss: number, canvasHeightCss: number): void { centerViewportOn(this.viewport, xUm, yUm, canvasWidthCss, canvasHeightCss); }

  /** Solder-side view (#73): view-only mirror around the board's vertical centre line; never stored in the document. */
  get viewFromBelow(): boolean { return this.viewport.mirrorAxisXUm != null; }
  setViewFromBelow(on: boolean, canvasWidthCss: number, canvasHeightCss: number): void {
    const axis = on && this.board?.mechanical ? (this.board.mechanical.widthMm * 1000) / 2 : null;
    setViewportMirror(this.viewport, axis, canvasWidthCss, canvasHeightCss);
  }
  /** World rotation step that looks like `deltaDeg` (clockwise) on screen, also in the mirrored view. */
  screenRotationDeg(deltaDeg: number): number { return this.viewFromBelow ? -deltaDeg : deltaDeg; }

  screenToWorldUm(cssX: number, cssY: number): { xUm: IntUm; yUm: IntUm } { return screenToWorldUm(this.viewport, cssX, cssY); }
  worldToScreenPx(xUm: IntUm, yUm: IntUm): { x: number; y: number } { return worldToScreenPx(this.viewport, xUm, yUm); }
  worldRectToScreenPx(minXUm: number, minYUm: number, maxXUm: number, maxYUm: number): { x: number; y: number; w: number; h: number } {
    return worldRectToScreenPx(this.viewport, minXUm, minYUm, maxXUm, maxYUm);
  }
  hitTestPart(xUm: IntUm, yUm: IntUm): PlacedShieldPart | null {
    const hits = this.gridIndex.queryPoint(xUm, yUm, 400);
    return hits.length === 0 ? null : (hits.find((h) => !h.item.locked) || hits[0]).item;
  }
  hitTestPad(xUm: IntUm, yUm: IntUm): ResolvedPad | null { return hitTestPadInList(this.cachedPads, xUm, yUm); }
  hitTestCopper(xUm: IntUm, yUm: IntUm): { kind: 'via'; via: ShieldVia } | { kind: 'trace'; trace: ShieldTraceSegment } | null {
    return this.doc ? hitTestCopperInDoc(this.doc, this.activeLayer, xUm, yUm) : null;
  }
  hitTestGraphic(xUm: IntUm, yUm: IntUm): ShieldGraphicItem | null {
    return this.doc ? gfx.hitTestGraphicInDoc(this.doc, xUm, yUm, this.layerVisibility) : null;
  }
  getSelectedPart(): PlacedShieldPart | null {
    return this.doc && this.selectedPartId ? this.doc.parts.find((p) => p.id === this.selectedPartId) || null : null;
  }
  getSelectedGraphic(): ShieldGraphicItem | null {
    return this.doc && this.selectedGraphicId ? this.doc.graphics.find((g) => g.id === this.selectedGraphicId) || null : null;
  }

  setToolMode(mode: ShieldToolMode): void {
    this.toolMode = mode;
    this.placingFootprintId = null;
    this.routeDraft = null;
    if (mode !== 'group') this.groupSelection = EMPTY_GROUP_SELECTION;
    if (mode !== 'select' && mode !== 'name' && mode !== 'value' && mode !== 'rotate' && mode !== 'group') {
      this.selectedPartId = null;
      this.selectedTraceId = null;
      this.selectedViaId = null;
      this.selectedGraphicId = null;
      this.canvasStyle = 'cad';
    }
  }

  setRouteWidthUm(widthUm: IntUm | null): void {
    this.routeWidthUm = widthUm !== null && Number.isFinite(widthUm) ? Math.max(100, Math.round(widthUm)) : null;
    if (this.routeDraft && this.doc) {
      this.routeDraft = {
        ...this.routeDraft,
        widthUm: this.routeWidthUm ?? this.doc.rules.defaultTraceWidthUm
      };
      rt.updateDraftCursor(this, this.routeDraft.cursorXUm, this.routeDraft.cursorYUm, false);
    }
  }

  toggleKneeMode(): void {
    const order: ReadonlyArray<KneeMode> = ['hv-first', 'diag-first', 'ortho-hv', 'ortho-vh', 'free'];
    const idx = order.indexOf(this.kneeMode);
    this.kneeMode = order[(idx + 1) % order.length];
    if (this.routeDraft) rt.updateDraftCursor(this, this.routeDraft.cursorXUm, this.routeDraft.cursorYUm, false);
  }

  setKneeMode(mode: KneeMode): void {
    this.kneeMode = mode;
    if (this.routeDraft) rt.updateDraftCursor(this, this.routeDraft.cursorXUm, this.routeDraft.cursorYUm, false);
  }

  cancelDrafts(): void { this.routeDraft = null; this.astarPreview = null; this.statusMessage = null; }
  startOrAdvanceRoute(rawXUm: IntUm, rawYUm: IntUm): boolean { return rt.startOrAdvanceDraftRoute(this, rawXUm, rawYUm); }
  updateRouteDraftCursor(rawXUm: IntUm, rawYUm: IntUm, applySnap = true): void { rt.updateDraftCursor(this, rawXUm, rawYUm, applySnap); }
  dropViaAndFlipLayer(rawXUm?: IntUm, rawYUm?: IntUm): boolean { return rt.performViaAndLayerFlip(this, rawXUm, rawYUm); }
  runAStarAssist(airwireId?: string): boolean { return rt.runAStarAssistAction(this, airwireId); }

  acceptAStarPreview(): boolean {
    if (!this.astarPreview) return false;
    const p = this.astarPreview;
    this.astarPreview = null;
    this.statusMessage = null;
    this.execute(cmdAddRoute(p.traces, p.vias, `A* Route ${p.netLabel}`));
    return true;
  }

  toggleGndPour(layer: CopperLayerId): void { rt.toggleGndPourAction(this, layer); }
  updateGndPourOption(layer: CopperLayerId, patch: Partial<Pick<ShieldCopperZone, 'thermalRelief' | 'removeDeadCopper'>>): void { rt.updateGndPourOptionAction(this, layer, patch); }
  applyCoachFix(fix: ShieldCoachQuickFix): void { rt.applyCoachQuickFixAction(this, fix); }
  toggleSilkscreenQr(text: string): void { act.toggleSilkscreenQrAction(this, text); }
  addSilkscreenText(labelText: string): void { act.addSilkscreenTextAction(this, labelText); }
  changePartPackage(partId: string, nextFootprintId: string): void { act.changePartPackageAction(this, partId, nextFootprintId); }
  changeModuleBridgeMode(partId: string, nextMode: ShieldModuleMountMode): void { act.changeModuleBridgeModeAction(this, partId, nextMode); }
  changeMountingHoleThread(partId: string, thread: MetricThreadSize): void { act.changeMountingHoleThreadAction(this, partId, thread); }
  changeMountingHoleDiameter(partId: string, drillMm: number): void { act.changeMountingHoleDiameterAction(this, partId, drillMm); }
  updateJumper(partId: string, opts: { pitchMm?: number; netId?: string | null }): void { act.updateJumperAction(this, partId, opts); }
  equipHoleWithStandoff(partId: string): void { act.equipHoleWithStandoffAction(this, partId); }
  removeStandoffFromHole(partId: string): void { act.removeStandoffFromHoleAction(this, partId); }
  updateStandoff(partId: string, patch: Partial<ShieldStandoffParams>, side?: MountingSide): void { act.updateStandoffAction(this, partId, patch, side); }
  equipAllBoardHoles(): void { act.equipAllBoardHolesAction(this); }
  applyOutlineRect(nextRect: ShieldOutlineRectUm, prevDoc?: ShieldDocument, cornerRadiusUm?: IntUm): void {
    act.applyCustomOutlineAction(this, nextRect, { ...(prevDoc ? { prevDocOverride: prevDoc } : {}), ...(cornerRadiusUm !== undefined ? { cornerRadiusUm } : {}) });
  }
  previewOutlineRect(origDoc: ShieldDocument, nextRect: ShieldOutlineRectUm): void {
    if (this.board) this.doc = rebuildShieldOutlineFromRect(origDoc, this.board, nextRect);
  }
  toggleCutoutZone(zoneId: string): void { act.toggleCutoutZoneAction(this, zoneId); }
  toggleAutoCutout(enabled: boolean): void { act.toggleAutoCutoutAction(this, enabled); }
  fitOutlineToBaseboard(): void { act.fitOutlineToBaseboardAction(this); }
  compactOutlineToParts(): void { act.compactOutlineToPartsAction(this); }

  ripupAtPoint(xUm: IntUm, yUm: IntUm, overrideMode?: ShieldRipupMode): boolean { return tls.ripupAtPointAction(this, xUm, yUm, overrideMode); }
  ripupAll(): boolean { return tls.ripupAllAction(this); }
  repourAllZones(): boolean { return tls.repourAllZonesAction(this); }
  selectGroupRect(x1Um: IntUm, y1Um: IntUm, x2Um: IntUm, y2Um: IntUm, toggle = false): ShieldGroupSelection { return tls.selectGroupRectAction(this, x1Um, y1Um, x2Um, y2Um, toggle); }
  clearGroupSelection(): void { this.groupSelection = EMPTY_GROUP_SELECTION; }
  moveGroup(dxUm: IntUm, dyUm: IntUm): boolean { return tls.moveGroupAction(this, dxUm, dyUm); }
  rotateGroup(deltaDeg = 90): boolean { return tls.rotateGroupAction(this, deltaDeg); }
  flipGroup(): boolean { return tls.flipGroupAction(this); }
  deleteGroup(): boolean { return tls.deleteGroupAction(this); }
  ripupGroupCopper(): boolean { return tls.ripupGroupCopperAction(this); }
  setPartCoords(partId: string, xUm: IntUm, yUm: IntUm): boolean { return tls.setPartCoordsAction(this, partId, xUm, yUm); }
  updatePartMeta(partId: string, patch: { readonly refDes?: string; readonly valueLabel?: string }): boolean { return tls.updatePartMetaBidirectionalAction(this, partId, patch); }
  commitPolygonTool(points: ReadonlyArray<PointUm>): ShieldCopperZone | ShieldGraphicItem | null { return gfx.commitPolygonToolAction(this, points); }
  commitWireTool(points: ReadonlyArray<PointUm>, closed = false): ShieldGraphicItem | null { return gfx.commitWireToolAction(this, points, closed); }
  commitArcTool(p: { cxUm: IntUm; cyUm: IntUm; radiusUm: IntUm; startAngleDeg: number; endAngleDeg: number; ccw: boolean }): ShieldGraphicItem | null { return gfx.commitArcToolAction(this, p); }
  commitCircleTool(cxUm: IntUm, cyUm: IntUm, radiusUm: IntUm): ShieldGraphicItem | null { return gfx.commitCircleToolAction(this, cxUm, cyUm, radiusUm); }
  commitTextTool(xUm: IntUm, yUm: IntUm): ShieldGraphicItem | null { return gfx.commitTextToolAction(this, xUm, yUm); }
  commitSvgTool(xUm: IntUm, yUm: IntUm): ShieldGraphicItem | null { return gfx.commitSvgToolAction(this, xUm, yUm); }
  moveGraphic(id: string, dxUm: IntUm, dyUm: IntUm): boolean { return gfx.moveGraphicAction(this, id, dxUm, dyUm); }
  rotateGraphic(id: string, deltaDeg = 90): boolean { return gfx.rotateGraphicAction(this, id, deltaDeg); }
  flipGraphic(id: string): boolean { return gfx.flipGraphicAction(this, id); }
  updateGraphic(id: string, patch: Partial<ShieldGraphicItem>): boolean { return gfx.updateGraphicAction(this, id, patch); }
  deleteGraphic(id: string): boolean { return gfx.deleteGraphicAction(this, id); }
  switchOutlineMode(nextMode: ShieldOutlineMode): boolean { return gfx.switchOutlineModeAction(this, nextMode); }

  execute(cmd: ShieldCommand): void {
    if (!this.doc) return;
    this.doc = this.commands.execute(this.doc, cmd);
    this.rebuildDerived();
    this.commitToGlobalState(true);
  }

  placeNewPart(footprintId: string, rawXUm: IntUm, rawYUm: IntUm, rotationDeg = 0): PlacedShieldPart | null {
    const part = act.placePartWithSnapAction(this, footprintId, rawXUm, rawYUm, this.gridUm, this.activeSide, rotationDeg);
    if (part) this.selectedPartId = part.id;
    return part;
  }

  movePart(partId: string, fromXUm: IntUm, fromYUm: IntUm, toXUm: IntUm, toYUm: IntUm): void {
    if (fromXUm !== toXUm || fromYUm !== toYUm) this.execute(cmdMovePart(partId, fromXUm, fromYUm, toXUm, toYUm));
  }

  rotatePart(partId: string, deltaDeg = 90): void {
    const part = this.doc?.parts.find((p) => p.id === partId);
    if (part && !part.locked) this.execute(cmdRotatePart(part.id, part.rotationDeg, part.rotationDeg + deltaDeg));
  }

  rotateSelected(deltaDeg = 90): void {
    if (this.selectedGraphicId) {
      this.rotateGraphic(this.selectedGraphicId, deltaDeg);
      return;
    }
    const part = this.getSelectedPart();
    if (part && !part.locked) this.execute(cmdRotatePart(part.id, part.rotationDeg, part.rotationDeg + deltaDeg));
  }

  flipSelectedSide(): void {
    if (this.selectedGraphicId) {
      this.flipGraphic(this.selectedGraphicId);
      return;
    }
    const part = this.getSelectedPart();
    if (part && !part.locked) this.execute(cmdFlipPartSide(part.id, part.side, part.side === 'top' ? 'bottom' : 'top'));
  }

  updateSelectedProps(next: Partial<Pick<PlacedShieldPart, 'refDes' | 'valueLabel'>>): void {
    if (this.selectedGraphicId) {
      if (next.valueLabel !== undefined) {
        const g = this.getSelectedGraphic();
        if (g?.kind === 'text' && next.valueLabel.trim()) {
          this.updateGraphic(g.id, { text: next.valueLabel.trim().slice(0, 48) });
        }
      }
      return;
    }
    const part = this.getSelectedPart();
    if (part) this.updatePartMeta(part.id, next);
  }

  deleteSelected(): void {
    if (!this.doc) return;
    if (!isGroupSelectionEmpty(this.groupSelection)) {
      this.deleteGroup();
      return;
    }
    if (this.selectedTraceId) {
      const tr = this.doc.traces.find((t) => t.id === this.selectedTraceId);
      if (tr) this.execute(cmdDeleteTrace(tr));
      this.selectedTraceId = null;
      return;
    }
    if (this.selectedViaId) {
      const v = this.doc.vias.find((x) => x.id === this.selectedViaId);
      if (v) this.execute(cmdDeleteVia(v));
      this.selectedViaId = null;
      return;
    }
    if (this.selectedGraphicId) {
      this.deleteGraphic(this.selectedGraphicId);
      return;
    }
    const part = this.getSelectedPart();
    // Only mechanical / standalone items can be deleted directly in Shield (electrical parts are owned by Hardware)
    const isElectricalSynced = Boolean(part?.sourceModuleInstanceId || part?.sourceCircuitPartId);
    if (part && !part.locked && !isElectricalSynced) {
      this.execute(cmdDeletePart(part));
      this.selectedPartId = null;
    }
  }

  changePreset(presetId: string): void {
    if (this.board && this.doc && this.doc.outline.presetId !== presetId) {
      this.execute(cmdChangePreset(this.board, this.doc, presetId));
    }
  }

  changeFabProfile(profileId: FabProfileId): void {
    if (this.doc && this.doc.rules.profileId !== profileId) {
      this.execute(cmdChangeDesignRules(this.doc.rules, getDesignRulesPreset(profileId)));
    }
  }

  undo(): boolean {
    if (!this.doc) return false;
    const prev = this.commands.undo(this.doc);
    if (!prev) return false;
    this.doc = prev;
    if (this.selectedPartId && !this.doc.parts.some((p) => p.id === this.selectedPartId)) this.selectedPartId = null;
    if (this.selectedTraceId && !this.doc.traces.some((t) => t.id === this.selectedTraceId)) this.selectedTraceId = null;
    if (this.selectedViaId && !this.doc.vias.some((v) => v.id === this.selectedViaId)) this.selectedViaId = null;
    if (this.selectedGraphicId && !this.doc.graphics.some((g) => g.id === this.selectedGraphicId)) this.selectedGraphicId = null;
    this.rebuildDerived();
    this.commitToGlobalState(true);
    return true;
  }

  redo(): boolean {
    if (!this.doc) return false;
    const next = this.commands.redo(this.doc);
    if (!next) return false;
    this.doc = next;
    this.rebuildDerived();
    this.commitToGlobalState(true);
    return true;
  }

  private rebuildDerived(): void {
    this.gridIndex.clear();
    if (!this.doc || !this.board) {
      this.assembly = null;
      this.pours = null;
      this.preflight = null;
      this.cachedPads = [];
      return;
    }
    for (const part of this.doc.parts) {
      this.gridIndex.insert({ id: part.id, bounds: getPartCourtyardBoundsUm(part, getFootprintDef(part.footprintId)), item: part });
    }
    this.cachedPads = resolveAllPads(this.doc);
    this.assembly = buildMechanicalAssemblyIR(this.board, this.doc);
    this.pours = computeShieldCopperPours(this.doc, this.board);
    this.preflight = runShieldPreflightCheck(this.doc, this.board, { assembly: this.assembly, pours: this.pours });
  }

  private commitToGlobalState(recomputeBus: boolean): void {
    state.shield = this.doc;
    if (!recomputeBus) return;
    if (this.syncTimer !== null) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      scheduleAutoSave();
      appBus.emit('workspace:recompute');
    }, 180);
  }

  dispose(): void {
    if (this.syncTimer !== null) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
  }
}
