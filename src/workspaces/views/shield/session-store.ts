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
  ShieldCopperZone,
  ShieldDocument,
  ShieldModuleMountMode,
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
  ShieldCommandStack,
  UniformSpatialGrid,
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
  cmdPlacePart,
  cmdRotatePart,
  cmdUpdatePartProps,
  computeShieldCopperPours,
  createPlacedPart,
  distPointsUm,
  getDesignRulesPreset,
  getFootprintDef,
  getOutlineBoundsUm,
  getPartCourtyardBoundsUm,
  mmToUm,
  pointToSegmentDistUm,
  rebuildShieldOutlineFromRect,
  resolveAllPads,
  runShieldPreflightCheck,
  snapUm,
  type ComputedCopperPourReport,
  type KneeMode,
  type PreflightCoachReport,
  type ResolvedPad,
  type ShieldCoachQuickFix,
  type ShieldCommand
} from '../../../core/shield';
import { CATALOG } from '../../../catalog';
import { state } from '../../../core/state';
import { scheduleAutoSave } from '../../../core/persistence';
import { appBus } from '../../../store/bus';
import {
  addSilkscreenTextAction,
  applyCustomOutlineAction,
  changeModuleBridgeModeAction,
  changeMountingHoleDiameterAction,
  changeMountingHoleThreadAction,
  changePartPackageAction,
  compactOutlineToPartsAction,
  equipAllBoardHolesAction,
  equipHoleWithStandoffAction,
  fitOutlineToBaseboardAction,
  placePartWithSnapAction,
  removeStandoffFromHoleAction,
  toggleAutoCutoutAction,
  toggleCutoutZoneAction,
  toggleSilkscreenQrAction,
  updateJumperAction,
  updateStandoffAction
} from './session-actions';
import {
  applyCoachQuickFixAction,
  performViaAndLayerFlip,
  runAStarAssistAction,
  startOrAdvanceDraftRoute,
  toggleGndPourAction,
  updateDraftCursor,
  updateGndPourOptionAction,
  type AStarPreviewState,
  type ActiveRouteDraft
} from './session-routing';

export type { AStarPreviewState, ActiveRouteDraft };
export type ShieldPhase = 'place' | 'route' | 'check' | 'fabricate';
export type ShieldViewMode = '2d' | '3d' | 'stackup';
export type ShieldCanvasStyle = 'cad' | 'preview';
export type StackupAxis = 'front' | 'side';
export type ShieldToolMode = 'select' | 'route' | 'via';

export interface ShieldViewport {
  panXUm: number;
  panYUm: number;
  pxPerMm: number;
}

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
  gridUm: IntUm = 2540;
  selectedPartId: string | null = null;
  selectedTraceId: string | null = null;
  selectedViaId: string | null = null;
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

  setPhase(next: ShieldPhase): void {
    this.phase = next;
    this.placingFootprintId = null;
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
    if (!this.board?.mechanical || !this.doc) return;
    const padPx = 44;
    const ob = getOutlineBoundsUm(this.doc.outline.polygon);
    const minX = Math.min(0, ob.minX);
    const minY = Math.min(0, ob.minY);
    const maxX = Math.max(mmToUm(this.board.mechanical.widthMm), ob.maxX);
    const maxY = Math.max(mmToUm(this.board.mechanical.heightMm), ob.maxY);
    const wMm = Math.max(20, (maxX - minX) / 1000);
    const hMm = Math.max(20, (maxY - minY) / 1000);
    const pxPerMm = Math.max(
      1.5,
      Math.min(18, Math.min(Math.max(120, canvasWidthCss - padPx * 2) / wMm, Math.max(120, canvasHeightCss - padPx * 2) / hMm))
    );
    this.viewport = {
      pxPerMm,
      panXUm: (minX + maxX) / 2 - (canvasWidthCss / 2 / pxPerMm) * 1000,
      panYUm: (minY + maxY) / 2 - (canvasHeightCss / 2 / pxPerMm) * 1000
    };
  }

  zoomBy(factor: number, canvasWidthCss: number, canvasHeightCss: number): void {
    const cx = canvasWidthCss / 2;
    const cy = canvasHeightCss / 2;
    const before = this.screenToWorldUm(cx, cy);
    this.viewport.pxPerMm = Math.max(1.2, Math.min(28, this.viewport.pxPerMm * factor));
    this.viewport.panXUm = before.xUm - (cx / this.viewport.pxPerMm) * 1000;
    this.viewport.panYUm = before.yUm - (cy / this.viewport.pxPerMm) * 1000;
  }

  panToWorldUm(xUm: IntUm, yUm: IntUm, canvasWidthCss: number, canvasHeightCss: number): void {
    this.viewport.panXUm = xUm - (canvasWidthCss / 2 / this.viewport.pxPerMm) * 1000;
    this.viewport.panYUm = yUm - (canvasHeightCss / 2 / this.viewport.pxPerMm) * 1000;
  }

  screenToWorldUm(cssX: number, cssY: number): { xUm: IntUm; yUm: IntUm } {
    return {
      xUm: Math.round(this.viewport.panXUm + (cssX / this.viewport.pxPerMm) * 1000),
      yUm: Math.round(this.viewport.panYUm + (cssY / this.viewport.pxPerMm) * 1000)
    };
  }

  worldToScreenPx(xUm: IntUm, yUm: IntUm): { x: number; y: number } {
    return {
      x: ((xUm - this.viewport.panXUm) / 1000) * this.viewport.pxPerMm,
      y: ((yUm - this.viewport.panYUm) / 1000) * this.viewport.pxPerMm
    };
  }

  hitTestPart(xUm: IntUm, yUm: IntUm): PlacedShieldPart | null {
    const hits = this.gridIndex.queryPoint(xUm, yUm, 400);
    if (hits.length === 0) return null;
    return (hits.find((h) => !h.item.locked) || hits[0]).item;
  }

  hitTestPad(xUm: IntUm, yUm: IntUm): ResolvedPad | null {
    let best: ResolvedPad | null = null;
    let bestD = 1200;
    for (const pad of this.cachedPads) {
      const r = Math.max(pad.widthUm, pad.heightUm) / 2 + 300;
      const d = distPointsUm(xUm, yUm, pad.xUm, pad.yUm);
      if (d <= r && d < bestD) {
        best = pad;
        bestD = d;
      }
    }
    return best;
  }

  hitTestCopper(xUm: IntUm, yUm: IntUm): { kind: 'via'; via: ShieldVia } | { kind: 'trace'; trace: ShieldTraceSegment } | null {
    if (!this.doc) return null;
    for (const v of this.doc.vias) {
      if (distPointsUm(xUm, yUm, v.xUm, v.yUm) <= Math.max(600, v.diameterUm / 2 + 250)) {
        return { kind: 'via', via: v };
      }
    }
    const ordered = [...this.doc.traces].sort((a, b) => Number(b.layer === this.activeLayer) - Number(a.layer === this.activeLayer));
    for (const tr of ordered) {
      if (pointToSegmentDistUm(xUm, yUm, tr.x1Um, tr.y1Um, tr.x2Um, tr.y2Um) <= Math.max(450, tr.widthUm / 2 + 250)) {
        return { kind: 'trace', trace: tr };
      }
    }
    return null;
  }

  getSelectedPart(): PlacedShieldPart | null {
    return this.doc && this.selectedPartId ? this.doc.parts.find((p) => p.id === this.selectedPartId) || null : null;
  }

  setToolMode(mode: ShieldToolMode): void {
    this.toolMode = mode;
    this.placingFootprintId = null;
    this.routeDraft = null;
    if (mode !== 'select') {
      this.selectedPartId = null;
      this.selectedTraceId = null;
      this.selectedViaId = null;
      this.canvasStyle = 'cad';
    }
  }

  toggleKneeMode(): void {
    this.kneeMode = this.kneeMode === 'hv-first' ? 'diag-first' : 'hv-first';
    if (this.routeDraft) updateDraftCursor(this, this.routeDraft.cursorXUm, this.routeDraft.cursorYUm, false);
  }

  cancelDrafts(): void {
    this.routeDraft = null;
    this.astarPreview = null;
    this.statusMessage = null;
  }

  startOrAdvanceRoute(rawXUm: IntUm, rawYUm: IntUm): boolean {
    return startOrAdvanceDraftRoute(this, rawXUm, rawYUm);
  }

  updateRouteDraftCursor(rawXUm: IntUm, rawYUm: IntUm, applySnap = true): void {
    updateDraftCursor(this, rawXUm, rawYUm, applySnap);
  }

  dropViaAndFlipLayer(rawXUm?: IntUm, rawYUm?: IntUm): boolean {
    return performViaAndLayerFlip(this, rawXUm, rawYUm);
  }

  runAStarAssist(airwireId?: string): boolean {
    return runAStarAssistAction(this, airwireId);
  }

  acceptAStarPreview(): boolean {
    if (!this.astarPreview) return false;
    const p = this.astarPreview;
    this.astarPreview = null;
    this.statusMessage = null;
    this.execute(cmdAddRoute(p.traces, p.vias, `A* Route ${p.netLabel}`));
    return true;
  }

  toggleGndPour(layer: CopperLayerId): void {
    toggleGndPourAction(this, layer);
  }

  updateGndPourOption(layer: CopperLayerId, patch: Partial<Pick<ShieldCopperZone, 'thermalRelief' | 'removeDeadCopper'>>): void {
    updateGndPourOptionAction(this, layer, patch);
  }

  applyCoachFix(fix: ShieldCoachQuickFix): void {
    applyCoachQuickFixAction(this, fix);
  }

  toggleSilkscreenQr(text: string): void {
    toggleSilkscreenQrAction(this, text);
  }

  addSilkscreenText(labelText: string): void {
    addSilkscreenTextAction(this, labelText);
  }

  changePartPackage(partId: string, nextFootprintId: string): void {
    changePartPackageAction(this, partId, nextFootprintId);
  }

  changeModuleBridgeMode(partId: string, nextMode: ShieldModuleMountMode): void {
    changeModuleBridgeModeAction(this, partId, nextMode);
  }

  changeMountingHoleThread(partId: string, thread: MetricThreadSize): void {
    changeMountingHoleThreadAction(this, partId, thread);
  }

  changeMountingHoleDiameter(partId: string, drillMm: number): void {
    changeMountingHoleDiameterAction(this, partId, drillMm);
  }

  updateJumper(partId: string, opts: { pitchMm?: number; netId?: string | null }): void {
    updateJumperAction(this, partId, opts);
  }

  equipHoleWithStandoff(partId: string): void {
    equipHoleWithStandoffAction(this, partId);
  }

  removeStandoffFromHole(partId: string): void {
    removeStandoffFromHoleAction(this, partId);
  }

  updateStandoff(partId: string, patch: Partial<ShieldStandoffParams>, side?: MountingSide): void {
    updateStandoffAction(this, partId, patch, side);
  }

  equipAllBoardHoles(): void { equipAllBoardHolesAction(this); }
  applyOutlineRect(nextRect: ShieldOutlineRectUm, prevDoc?: ShieldDocument, cornerRadiusUm?: IntUm): void {
    applyCustomOutlineAction(this, nextRect, { ...(prevDoc ? { prevDocOverride: prevDoc } : {}), ...(cornerRadiusUm !== undefined ? { cornerRadiusUm } : {}) });
  }
  previewOutlineRect(origDoc: ShieldDocument, nextRect: ShieldOutlineRectUm): void {
    if (!this.board) return;
    this.doc = rebuildShieldOutlineFromRect(origDoc, this.board, nextRect);
  }
  toggleCutoutZone(zoneId: string): void { toggleCutoutZoneAction(this, zoneId); }
  toggleAutoCutout(enabled: boolean): void { toggleAutoCutoutAction(this, enabled); }
  fitOutlineToBaseboard(): void { fitOutlineToBaseboardAction(this); }
  compactOutlineToParts(): void { compactOutlineToPartsAction(this); }

  execute(cmd: ShieldCommand): void {
    if (!this.doc) return;
    this.doc = this.commands.execute(this.doc, cmd);
    this.rebuildDerived();
    this.commitToGlobalState(true);
  }

  placeNewPart(footprintId: string, rawXUm: IntUm, rawYUm: IntUm, rotationDeg = 0): PlacedShieldPart | null {
    const part = placePartWithSnapAction(this, footprintId, rawXUm, rawYUm, this.gridUm, this.activeSide, rotationDeg);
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
    const part = this.getSelectedPart();
    if (part && !part.locked) this.execute(cmdRotatePart(part.id, part.rotationDeg, part.rotationDeg + deltaDeg));
  }

  flipSelectedSide(): void {
    const part = this.getSelectedPart();
    if (part && !part.locked) this.execute(cmdFlipPartSide(part.id, part.side, part.side === 'top' ? 'bottom' : 'top'));
  }

  updateSelectedProps(next: Partial<Pick<PlacedShieldPart, 'refDes' | 'valueLabel'>>): void {
    const part = this.getSelectedPart();
    if (part) this.execute(cmdUpdatePartProps(part.id, { refDes: part.refDes, valueLabel: part.valueLabel }, next));
  }

  deleteSelected(): void {
    if (!this.doc) return;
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
