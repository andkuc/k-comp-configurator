// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shield PCB Session View State: Session Fields, Viewport Facade (Fit / Zoom / Pan / Solder-Side Mirror), Hit-Testing & Tool/Phase Switching
import type {
  BoardProfile,
  CopperLayerId,
  IntUm,
  MechanicalAssemblyIR,
  MountingSide,
  PlacedShieldPart,
  PointUm,
  ShieldCopperZone,
  ShieldDocument,
  ShieldGraphicItem,
  ShieldLayerId,
  ShieldTraceSegment,
  ShieldVia
} from '../../../types';
import type { ShieldSyncSummary } from '../../../core/circuit';
import {
  DEFAULT_SHIELD_LAYER_VISIBILITY,
  EMPTY_GROUP_SELECTION,
  ShieldCommandStack,
  UniformSpatialGrid,
  applyLayerVisibilityPreset,
  findZoneAt,
  getEffectiveGridStepUm,
  normalizeGridConfig,
  type ComputedCopperPourReport,
  type KneeMode,
  type PreflightCoachReport,
  type ResolvedPad,
  type ShieldGridConfig,
  type ShieldGroupSelection,
  type ShieldLayerPresetId,
  type ShieldLayerVisibility,
  type ShieldUnit
} from '../../../core/shield';
import { createDefaultDrawConfig, hitTestGraphicInDoc, type ShieldDrawToolConfig } from './session-graphics';
import type { ActiveRouteDraft, AStarPreviewState } from './session-routing';
import type { ShieldRipupMode } from './session-tools';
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
  zoomViewportToRect,
  type ShieldViewport
} from './session-viewport';
import { aimSectionAt, createSectionState, type ShieldSectionState } from './section/state';
import type { ShieldPhase, ShieldToolId } from './tool-registry';
import { copperLayerDrawOrder } from './view-side';

export type { ActiveRouteDraft, AStarPreviewState, ShieldPhase, ShieldRipupMode, ShieldToolId, ShieldViewport };
export type ShieldViewMode = '2d' | '3d' | 'section';
export type ShieldCanvasStyle = 'cad' | 'preview';
/** What the 3D view shows (#141). */
export type Shield3DBoards = 'both' | 'shield' | 'board';
export type ShieldToolMode = ShieldToolId;
export type ShieldPopoverId = 'none' | 'grid' | 'layers' | 'outline';

/**
 * Session fields and every view-only operation of the Shield editor (no document mutation, no undo):
 * viewport transforms, hit-testing, selection lookup and tool / phase switching.
 * `ShieldSessionStore` extends this with the document lifecycle and all editing commands.
 */
export class ShieldSessionViewState {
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
  selectedZoneId: string | null = null;
  drawConfig: ShieldDrawToolConfig = createDefaultDrawConfig();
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
  /** Free space around the board after a fit (px); less on small screens (#96). */
  fitPaddingPx = 44;

  phase: ShieldPhase = 'place';
  toolMode: ShieldToolMode = 'select';
  activeLayer: CopperLayerId = 'F.Cu';
  kneeMode: KneeMode = 'hv-first';
  activeSide: MountingSide = 'top';
  viewMode: ShieldViewMode = '2d';
  explodeFactor = 0;
  boards3d: Shield3DBoards = 'both';
  canvasStyle: ShieldCanvasStyle = 'cad';
  /** Where the section view cuts (#163). */
  section: ShieldSectionState = createSectionState();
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

  /** Asked each time: the level can change while the view is open. */
  constructor(private readonly allowMilUnit: () => boolean = () => true) {}

  /** The unit of all fields and readouts, not `gridConfig.unit`: that stays as chosen while the level only knows mm (#142). */
  get unit(): ShieldUnit { return this.allowMilUnit() ? this.gridConfig.unit : 'mm'; }
  get gridUm(): IntUm { return getEffectiveGridStepUm(this.gridConfig, this.altGridActive); }
  set gridUm(nextUm: IntUm) { this.updateGridConfig({ sizeUm: nextUm }); }
  updateGridConfig(patch: Partial<ShieldGridConfig>): void {
    this.gridConfig = normalizeGridConfig({ ...this.gridConfig, ...patch });
    savePersistedGridConfig(this.gridConfig);
  }
  setLayerVisible(layer: ShieldLayerId, visible: boolean): void { this.layerVisibility = { ...this.layerVisibility, [layer]: visible }; }
  applyLayerPreset(preset: ShieldLayerPresetId): void { this.layerVisibility = applyLayerVisibilityPreset(preset); }
  togglePopover(which: Exclude<ShieldPopoverId, 'none'>): void { this.openPopover = this.openPopover === which ? 'none' : which; }

  /** Opens the section view with the cut exactly through a place. */
  showInSection(place: PointUm): void {
    this.viewMode = 'section';
    aimSectionAt(this.section, place);
  }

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
    const next = computeFitViewport(this.board, this.doc, canvasWidthCss, canvasHeightCss, axis, this.fitPaddingPx);
    if (next) this.viewport = next;
  }

  zoomBy(factor: number, canvasWidthCss: number, canvasHeightCss: number): void { zoomViewportAt(this.viewport, canvasWidthCss / 2, canvasHeightCss / 2, factor); }
  zoomAt(cssX: number, cssY: number, factor: number): void { zoomViewportAt(this.viewport, cssX, cssY, factor); }
  zoomToRectUm(box: { minX: IntUm; minY: IntUm; maxX: IntUm; maxY: IntUm }, canvasWidthCss: number, canvasHeightCss: number): void { zoomViewportToRect(this.viewport, box, canvasWidthCss, canvasHeightCss); }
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
    return this.doc ? hitTestGraphicInDoc(this.doc, xUm, yUm, this.layerVisibility) : null;
  }
  /** A copper area that can be seen (#204). `reachPx` is for its edge. */
  hitTestZone(xUm: IntUm, yUm: IntUm, reachPx = 5): ShieldCopperZone | null {
    if (!this.doc || !this.showCopperPours || this.canvasStyle === 'preview') return null;
    const layers = [...copperLayerDrawOrder(this)].reverse().filter((l) => this.layerVisibility[l]);
    return findZoneAt(this.doc, this.pours, xUm, yUm, layers, (reachPx / this.viewport.pxPerMm) * 1000);
  }
  getSelectedPart(): PlacedShieldPart | null {
    return this.doc && this.selectedPartId ? this.doc.parts.find((p) => p.id === this.selectedPartId) || null : null;
  }
  getSelectedGraphic(): ShieldGraphicItem | null {
    return this.doc && this.selectedGraphicId ? this.doc.graphics.find((g) => g.id === this.selectedGraphicId) || null : null;
  }
  getSelectedZone(): ShieldCopperZone | null {
    return this.doc && this.selectedZoneId ? this.doc.zones.find((z) => z.id === this.selectedZoneId) || null : null;
  }

  clearSelection(): void {
    this.selectedPartId = null;
    this.selectedTraceId = null;
    this.selectedViaId = null;
    this.selectedGraphicId = null;
    this.selectedZoneId = null;
  }
  /** Only one thing is selected at a time: ✕, R and F would act on what was selected before (#204). */
  selectPart(id: string | null): void {
    this.clearSelection();
    this.selectedPartId = id;
  }

  setToolMode(mode: ShieldToolMode): void {
    this.toolMode = mode;
    this.placingFootprintId = null;
    this.routeDraft = null;
    if (mode !== 'group') this.groupSelection = EMPTY_GROUP_SELECTION;
    if (mode !== 'select' && mode !== 'name' && mode !== 'value' && mode !== 'rotate' && mode !== 'group') {
      this.clearSelection();
      this.canvasStyle = 'cad';
    }
  }
}
