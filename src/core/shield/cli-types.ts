// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Type Contracts for the Headless Shield PCB Eagle-Style Command Line (100% DOM-Free)
import type { CopperLayerId, IntUm, PointUm, ShieldDocument, ShieldLayerId } from '../../types';
import type { ShieldCliCommandId } from './cli-parse';
import type { ShieldGridConfig } from './grid';

export type ShieldCliToolTarget =
  | 'select'
  | 'rotate'
  | 'name'
  | 'value'
  | 'route'
  | 'ripup'
  | 'via'
  | 'polygon'
  | 'wire'
  | 'arc'
  | 'circle'
  | 'text';

export interface ShieldCliPreflightSummary {
  readonly errors: number;
  readonly warnings: number;
  readonly airwires: number;
  readonly routed: number;
  readonly totalRoutable: number;
}

export interface ShieldCliHost {
  readonly doc: ShieldDocument | null;
  readonly gridConfig: ShieldGridConfig;
  readonly activeLayer: CopperLayerId;
  readonly drawLayer: ShieldLayerId;
  readonly markOriginUm: PointUm | null;
  readonly selectedPartId: string | null;
  readonly selectedGraphicId: string | null;
  readonly rotateStepDeg: number;
  readonly allowMilUnit: boolean;
  readonly allowAltGrid: boolean;
  readonly allowFreeCopperLayers: boolean;
  readonly availableLayers: ReadonlyArray<ShieldLayerId>;
  getLastCoordUm(): PointUm | null;
  setLastCoordUm(pt: PointUm): void;
  canUseTool(tool: ShieldCliToolTarget): boolean;
  updateGridConfig(patch: Partial<ShieldGridConfig>): void;
  resetGridConfig(): void;
  setActiveCopperLayer(layer: CopperLayerId): void;
  setDrawLayer(layer: ShieldLayerId): void;
  setLayerVisible(layer: ShieldLayerId, visible: boolean): void;
  setToolMode(tool: ShieldCliToolTarget): void;
  setPhase(phase: 'place' | 'route' | 'check' | 'fabricate'): void;
  selectPart(partId: string): void;
  movePartTo(partId: string, xUm: IntUm, yUm: IntUm): boolean;
  rotatePart(partId: string, deltaDeg: number): boolean;
  rotateSelected(deltaDeg: number): boolean;
  updatePartMeta(partId: string, patch: { readonly refDes?: string; readonly valueLabel?: string }): boolean;
  routePolyline(netId: string, points: ReadonlyArray<PointUm>): boolean;
  resolveNetAtPoint(xUm: IntUm, yUm: IntUm): string | null;
  placeVia(netId: string, xUm: IntUm, yUm: IntUm): boolean;
  ripupAll(): boolean;
  ripupNet(netId: string): number;
  ripupAtPoint(xUm: IntUm, yUm: IntUm): boolean;
  ripupPour(): boolean;
  commitPolygon(points: ReadonlyArray<PointUm>): boolean;
  commitWire(points: ReadonlyArray<PointUm>): boolean;
  commitArc3Pt(p1: PointUm, p2: PointUm, p3: PointUm): boolean;
  commitCircle(cxUm: IntUm, cyUm: IntUm, radiusUm: IntUm): boolean;
  setTextValue(text: string): void;
  commitText(xUm: IntUm, yUm: IntUm, text?: string): boolean;
  repourAllZones(): boolean;
  getPreflightSummary(): ShieldCliPreflightSummary | null;
  setMarkOrigin(pt: PointUm | null): void;
  undo(): boolean;
  redo(): boolean;
  fitCanvas(): void;
  zoomBy(factor: number): void;
  panTo(xUm: IntUm, yUm: IntUm): void;
}

export interface ShieldCliResult {
  readonly ok: boolean;
  readonly severity: 'ok' | 'info' | 'warn' | 'error';
  readonly commandId?: ShieldCliCommandId;
  readonly message: string;
  readonly refresh: 'none' | 'chrome' | 'panels' | 'canvas';
}
