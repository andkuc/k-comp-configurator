// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy Shield PCB Workspace Session Store: Document Lifecycle, Auto Live-Sync, Undo/Redo & Editing Commands (view state lives in session-view-state.ts)
import type {
  BoardProfile,
  CopperLayerId,
  FabProfileId,
  IntUm,
  MetricThreadSize,
  MountingSide,
  PlacedShieldPart,
  PointUm,
  ShieldCopperZone,
  ShieldDocument,
  ShieldGraphicItem,
  ShieldModuleMountMode,
  ShieldOutlineMode,
  ShieldOutlineRectUm,
  ShieldSilkscreenOptions,
  ShieldStandoffParams
} from '../../../types';
import { syncHardwareAndCircuitToShield } from '../../../core/circuit';
import {
  EMPTY_GROUP_SELECTION,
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
  cmdSetSilkscreenOptions,
  computeShieldCopperPours,
  getDesignRulesPreset,
  getFootprintDef,
  getPartCourtyardBoundsUm,
  isGroupSelectionEmpty,
  rebuildShieldOutlineFromRect,
  resolveAllPads,
  runShieldPreflightCheck,
  type KneeMode,
  type ShieldCoachQuickFix,
  type ShieldCommand,
  type ShieldGroupSelection
} from '../../../core/shield';
import { CATALOG } from '../../../catalog';
import { sanitizeShieldDocument } from '../../../core/shield-summary';
import { state } from '../../../core/state';
import { scheduleAutoSave } from '../../../core/persistence';
import { appBus } from '../../../store/bus';
import { createSectionState } from './section/state';
import * as act from './session-actions';
import * as gfx from './session-graphics';
import * as mnt from './session-mounting';
import * as outl from './session-outline';
import * as rt from './session-routing';
import * as tls from './session-tools';
import { ShieldSessionViewState, type ShieldRipupMode } from './session-view-state';
import * as zon from './session-zones';

export type {
  AStarPreviewState,
  ActiveRouteDraft,
  Shield3DBoards,
  ShieldCanvasStyle,
  ShieldPhase,
  ShieldPopoverId,
  ShieldRipupMode,
  ShieldToolId,
  ShieldToolMode,
  ShieldViewMode,
  ShieldViewport
} from './session-view-state';
export { ShieldSessionViewState };

export class ShieldSessionStore extends ShieldSessionViewState {
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * Another design came in, so the next hydration starts over: its Shield may look the same, but the steps are not its own
   * (#132). An undo before that takes this back, and the steps stay if the content is the same (#130).
   */
  designReplaced = false;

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

    // The project decides. Without a Shield there (new design, preset, file, undo to a step before Shield was first opened)
    // the session starts an empty one and never goes on with the document it still holds (#132).
    const existing = state.shield && state.shield.boardId === board.id ? state.shield : null;
    // Project undo or another project put a different document here: the steps belong to the one that is gone, and "redo"
    // would add its parts a second time (#130). The same content (undo of something else) keeps them.
    const content = (doc: ShieldDocument): string => JSON.stringify(sanitizeShieldDocument(doc));
    if (this.doc && existing && existing !== this.doc && content(existing) !== content(this.doc)) this.commands.clear();

    const synced = syncHardwareAndCircuitToShield({
      board,
      catalog: state.catalog || CATALOG,
      activeModules: state.active,
      circuit: state.circuit,
      existingShield: existing
    });

    this.lastSync = synced.summary;
    const isFresh = boardChanged || !this.doc || !existing || this.designReplaced;
    this.designReplaced = false;
    this.doc = synced.doc;
    state.shield = synced.doc;
    if (isFresh) {
      this.commands.clear();
      this.clearSelection();
      this.clearGroupSelection();
      this.placingFootprintId = null;
      this.section = createSectionState();
      this.cancelDrafts();
    } else {
      if (!this.getSelectedPart()) this.selectedPartId = null;
      if (!this.getSelectedZone()) this.selectedZoneId = null;
    }
    this.rebuildDerived();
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
  removeLastRoutePoint(): boolean { return rt.removeLastRoutePoint(this); }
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
  changePartPackage(partId: string, nextFootprintId: string): void { act.changePartPackageAction(this, partId, nextFootprintId); }
  updateBatteryHolder(partId: string, patch: Readonly<Record<string, number | string>>): void { act.updateBatteryHolderAction(this, partId, patch); }
  changeModuleBridgeMode(partId: string, nextMode: ShieldModuleMountMode): void { act.changeModuleBridgeModeAction(this, partId, nextMode); }
  changeMountingHoleThread(partId: string, thread: MetricThreadSize): void { mnt.changeMountingHoleThreadAction(this, partId, thread); }
  changeMountingHoleDiameter(partId: string, drillMm: number): void { mnt.changeMountingHoleDiameterAction(this, partId, drillMm); }
  updateJumper(partId: string, opts: { pitchMm?: number; netId?: string | null }): void { mnt.updateJumperAction(this, partId, opts); }
  equipHoleWithStandoff(partId: string): void { mnt.equipHoleWithStandoffAction(this, partId); }
  removeStandoffFromHole(partId: string): void { mnt.removeStandoffFromHoleAction(this, partId); }
  updateStandoff(partId: string, patch: Partial<ShieldStandoffParams>, side?: MountingSide): void { mnt.updateStandoffAction(this, partId, patch, side); }
  equipAllBoardHoles(): void { mnt.equipAllBoardHolesAction(this); }
  applyOutlineRect(nextRect: ShieldOutlineRectUm, prevDoc?: ShieldDocument, cornerRadiusUm?: IntUm): void {
    outl.applyCustomOutlineAction(this, nextRect, { ...(prevDoc ? { prevDocOverride: prevDoc } : {}), ...(cornerRadiusUm !== undefined ? { cornerRadiusUm } : {}) });
  }
  previewOutlineRect(origDoc: ShieldDocument, nextRect: ShieldOutlineRectUm): void {
    if (this.board) this.doc = rebuildShieldOutlineFromRect(origDoc, this.board, nextRect);
  }
  toggleCutoutZone(zoneId: string): void { outl.toggleCutoutZoneAction(this, zoneId); }
  toggleAutoCutout(enabled: boolean): void { outl.toggleAutoCutoutAction(this, enabled); }
  fitOutlineToBaseboard(): void { outl.fitOutlineToBaseboardAction(this); }
  compactOutlineToParts(): void { outl.compactOutlineToPartsAction(this); }
  setOutlineCornerRadius(radiusUm: IntUm): void { outl.setOutlineCornerRadiusAction(this, radiusUm); }

  ripupAtPoint(xUm: IntUm, yUm: IntUm, overrideMode?: ShieldRipupMode): boolean { return tls.ripupAtPointAction(this, xUm, yUm, overrideMode); }
  ripupHit(hit: tls.ShieldCopperHit, mode: ShieldRipupMode): boolean { return tls.ripupHitAction(this, hit, mode); }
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
  updateZone(id: string, patch: zon.ShieldZonePatch): boolean { return zon.updateZoneAction(this, id, patch); }
  deleteZone(id: string): boolean { return zon.deleteZoneAction(this, id); }
  switchOutlineMode(nextMode: ShieldOutlineMode): boolean { return gfx.switchOutlineModeAction(this, nextMode); }

  /** Toggles one kind of automatic silkscreen label (#75) as an undoable, persisted document change. */
  setSilkscreenOption(key: keyof ShieldSilkscreenOptions, on: boolean): void {
    const prev = this.doc?.silkscreenOptions;
    if (this.doc && (prev?.[key] !== false) !== on) this.execute(cmdSetSilkscreenOptions(prev, { ...prev, [key]: on }));
  }

  execute(cmd: ShieldCommand): void {
    if (!this.doc) return;
    this.doc = this.commands.execute(this.doc, cmd);
    this.rebuildDerived();
    this.commitToGlobalState(true);
  }

  placeNewPart(footprintId: string, rawXUm: IntUm, rawYUm: IntUm, rotationDeg = 0): PlacedShieldPart | null {
    const part = act.placePartWithSnapAction(this, footprintId, rawXUm, rawYUm, this.gridUm, this.activeSide, rotationDeg);
    if (part) this.selectPart(part.id);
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
    if (this.selectedZoneId) {
      this.deleteZone(this.selectedZoneId);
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
    if (!this.getSelectedZone()) this.selectedZoneId = null;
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
    this.assembly = buildMechanicalAssemblyIR(this.board, this.doc, state.onboard);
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
