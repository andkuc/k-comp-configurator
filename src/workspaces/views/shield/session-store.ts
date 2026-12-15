// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy Shield PCB Workspace Session Store (Commands, Viewport, Spatial Index, Pours, Coach & Persistence Sync)
import type {
  ActiveComponentInstance,
  BoardProfile,
  ComponentDef,
  CopperLayerId,
  FabProfileId,
  IntUm,
  MechanicalAssemblyIR,
  ModuleShieldBridgeMode,
  MountingSide,
  PlacedShieldPart,
  ShieldCopperZone,
  ShieldDocument,
  ShieldTraceSegment,
  ShieldVia
} from '../../../types';
import {
  ShieldCommandStack,
  UniformSpatialGrid,
  boardSupportsShield,
  buildMechanicalAssemblyIR,
  buildModuleGraduationCommand,
  cmdAddPatternBundle,
  cmdAddRoute,
  cmdChangeDesignRules,
  cmdChangePreset,
  cmdDeletePart,
  cmdDeleteTrace,
  cmdDeleteVia,
  cmdExplodePattern,
  cmdFlipPartSide,
  cmdMovePart,
  cmdPlacePart,
  cmdRotatePart,
  cmdUpdatePartProps,
  cmdUpsertGraphic,
  computeShieldCopperPours,
  createPlacedPart,
  createShieldFromBoard,
  distPointsUm,
  getDesignRulesPreset,
  getFootprintDef,
  getOutlineBoundsUm,
  getPartCourtyardBoundsUm,
  instantiateCircuitPattern,
  mmToUm,
  pointToSegmentDistUm,
  resolveAllPads,
  runShieldPreflightCheck,
  snapUm,
  solveShieldDcOperatingPoint,
  syncBoardBaseHeaders,
  type ComputedCopperPourReport,
  type DcSimulationReport,
  type KneeMode,
  type PreflightCoachReport,
  type ResolvedPad,
  type ShieldCoachQuickFix,
  type ShieldCommand,
  type ShieldPatternId
} from '../../../core/shield';
import { state } from '../../../core/state';
import { scheduleAutoSave } from '../../../core/persistence';
import { appBus } from '../../../store/bus';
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
export type ShieldViewMode = '2d' | 'schematic' | 'stackup';
export type StackupAxis = 'front' | 'side';
export type ShieldPaletteTab = 'patterns' | 'modules' | 'parts';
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
  dcReport: DcSimulationReport | null = null;
  cachedPads: ReadonlyArray<ResolvedPad> = [];
  dcPinOutputs: Record<string, boolean | number> = {};
  dcExternalVoltages: Record<string, number> = {};
  dcPressedSwitches = new Set<string>();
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
  placingFootprintId: string | null = null;

  toolMode: ShieldToolMode = 'select';
  activeLayer: CopperLayerId = 'F.Cu';
  kneeMode: KneeMode = 'hv-first';
  activeSide: MountingSide = 'top';
  viewMode: ShieldViewMode = '2d';
  stackupAxis: StackupAxis = 'front';
  showXRay = true;
  showKeepOuts = true;
  showCourtyards = true;
  showRatsnest = true;
  showCopperPours = true;
  showIpcOverlay = false;
  showMultimeter = false;
  showDrcMarkers = true;
  paletteTab: ShieldPaletteTab = 'patterns';
  paletteCategory = 'all';

  routeDraft: ActiveRouteDraft | null = null;
  astarPreview: AStarPreviewState | null = null;
  statusMessage: string | null = null;

  private syncTimer: ReturnType<typeof setTimeout> | null = null;

  hydrateForBoard(board: BoardProfile): void {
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
    if (state.shield && state.shield.boardId === board.id) {
      const synced = syncBoardBaseHeaders(state.shield, board);
      if (this.doc !== synced) {
        this.doc = synced;
        if (synced !== state.shield) state.shield = synced;
        this.commands.clear();
        this.cancelDrafts();
        this.rebuildDerived();
      }
      return;
    }
    this.doc = createShieldFromBoard(board);
    this.commands.clear();
    this.selectedPartId = null;
    this.placingFootprintId = null;
    this.cancelDrafts();
    this.rebuildDerived();
    this.commitToGlobalState(false);
  }

  fitToCanvas(canvasWidthCss: number, canvasHeightCss: number): void {
    if (!this.board?.mechanical || !this.doc) return;
    const padPx = 42;
    const ob = getOutlineBoundsUm(this.doc.outline.polygon);
    const minX = Math.min(0, ob.minX);
    const minY = Math.min(0, ob.minY);
    const maxX = Math.max(mmToUm(this.board.mechanical.widthMm), ob.maxX);
    const maxY = Math.max(mmToUm(this.board.mechanical.heightMm), ob.maxY);
    const wMm = Math.max(20, (maxX - minX) / 1000);
    const hMm = Math.max(20, (maxY - minY) / 1000);
    const pxPerMm = Math.max(1.5, Math.min(18, Math.min(Math.max(120, canvasWidthCss - padPx * 2) / wMm, Math.max(120, canvasHeightCss - padPx * 2) / hMm)));
    this.viewport = {
      pxPerMm,
      panXUm: (minX + maxX) / 2 - (canvasWidthCss / 2 / pxPerMm) * 1000,
      panYUm: (minY + maxY) / 2 - (canvasHeightCss / 2 / pxPerMm) * 1000
    };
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
    if (!this.doc) return;
    const existing = this.doc.graphics.find((g) => g.kind === 'qr-project') || null;
    if (existing) {
      this.execute(cmdUpsertGraphic(existing, null, 'Remove Silkscreen QR'));
      return;
    }
    const ob = getOutlineBoundsUm(this.doc.outline.polygon);
    const sizeUm = 9000;
    this.execute(
      cmdUpsertGraphic(
        null,
        {
          id: 'qr_project_1',
          layer: 'F.SilkS',
          kind: 'qr-project',
          xUm: Math.max(ob.minX + 2000, ob.maxX - sizeUm - 2500),
          yUm: ob.minY + 2500,
          sizeUm,
          text: text.slice(0, 120)
        },
        'Add Silkscreen QR'
      )
    );
  }

  setMultimeterVoltage(netId: string, volts: number): void {
    this.dcExternalVoltages[netId] = volts;
    this.refreshDcSimulation();
  }

  toggleMultimeterPin(pinId: string): void {
    const cur = this.dcPinOutputs[pinId] ?? true;
    this.dcPinOutputs[pinId] = !cur;
    this.refreshDcSimulation();
  }

  toggleMultimeterSwitch(partId: string): void {
    if (this.dcPressedSwitches.has(partId)) this.dcPressedSwitches.delete(partId);
    else this.dcPressedSwitches.add(partId);
    this.refreshDcSimulation();
  }

  private refreshDcSimulation(): void {
    if (!this.doc || !this.board) {
      this.dcReport = null;
      return;
    }
    this.dcReport = solveShieldDcOperatingPoint(this.doc, this.board, {
      pinOutputs: this.dcPinOutputs,
      externalVoltages: this.dcExternalVoltages,
      pressedSwitches: this.dcPressedSwitches
    });
  }

  execute(cmd: ShieldCommand): void {
    if (!this.doc) return;
    this.doc = this.commands.execute(this.doc, cmd);
    this.rebuildDerived();
    this.commitToGlobalState(true);
  }

  placeNewPart(footprintId: string, rawXUm: IntUm, rawYUm: IntUm): PlacedShieldPart | null {
    if (!this.doc) return null;
    const part = createPlacedPart(this.doc, footprintId, snapUm(rawXUm, this.gridUm), snapUm(rawYUm, this.gridUm), { side: this.activeSide });
    if (!part) return null;
    this.execute(cmdPlacePart(part));
    this.selectedPartId = part.id;
    return part;
  }

  movePart(partId: string, fromXUm: IntUm, fromYUm: IntUm, toXUm: IntUm, toYUm: IntUm): void {
    if (fromXUm !== toXUm || fromYUm !== toYUm) this.execute(cmdMovePart(partId, fromXUm, fromYUm, toXUm, toYUm));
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
    if (part && !part.locked) {
      this.execute(cmdDeletePart(part));
      this.selectedPartId = null;
    }
  }

  placeCircuitPattern(patternId: ShieldPatternId, label: string, boardPinId?: string): void {
    if (!this.doc || !this.board) return;
    const ob = getOutlineBoundsUm(this.doc.outline.polygon);
    const offset = (this.doc.patterns.length % 4) * 5080;
    const bundle = instantiateCircuitPattern({
      doc: this.doc,
      board: this.board,
      patternId,
      label,
      boardPinId,
      originXUm: Math.round((ob.minX + ob.maxX) / 2) - 5080 + offset,
      originYUm: Math.round((ob.minY + ob.maxY) / 2) - 5080 + offset
    });
    this.execute(cmdAddPatternBundle(bundle.instance, bundle.parts, bundle.newNets));
    if (bundle.parts[0]) this.selectedPartId = bundle.parts[0].id;
  }

  explodePattern(patternInstanceId: string): void {
    const inst = this.doc?.patterns.find((p) => p.id === patternInstanceId);
    if (inst) this.execute(cmdExplodePattern(inst));
  }

  graduateModule(inst: ActiveComponentInstance, def: ComponentDef, mode: ModuleShieldBridgeMode): void {
    if (!this.doc || !this.board) return;
    const ob = getOutlineBoundsUm(this.doc.outline.polygon);
    const count = this.doc.parts.filter((p) => p.role === 'module-bridge').length;
    const cmd = buildModuleGraduationCommand(
      this.doc,
      this.board,
      inst,
      def,
      mode,
      ob.minX + 10160 + (count % 3) * 12700,
      Math.round((ob.minY + ob.maxY) / 2) + Math.floor(count / 3) * 10160
    );
    if (cmd) this.execute(cmd);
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
    this.refreshDcSimulation();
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
