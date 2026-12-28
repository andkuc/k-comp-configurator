// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Strict TypeScript Contracts for Workbench Wire Rendering, Highlighting & Drag-to-Rewire
import type {
  ActiveComponentInstance,
  BoardSetup,
  ComponentDef,
  ComponentPinSpec,
  PinAttachment,
  UartAssignment
} from '../../../types';
import type {
  BoundingBox,
  Point2D,
  RoutedWireGeometry,
  RoutingEdge,
  SmartWireJob
} from '../../../core/routing';
import type { BreadboardHoleAssignment } from '../../../core/breadboard';
import type { CarrierHoleAssignment, CarrierSide } from '../../../core/carrier-breadboard';
import type { ModuleLinkTarget } from './module-links';

export const WIRE_DASH_PATTERNS = {
  swUart: '6,3.5',
  i2c: '7,3,1.5,3'
} as const;

export function isI2cSignalRole(role: string | null | undefined): boolean {
  return role === 'I2C_SDA' || role === 'I2C_SCL';
}

export function isI2cSignalNet(netId: string | null | undefined): boolean {
  return netId === 'NET_I2C_SDA' || netId === 'NET_I2C_SCL';
}

export function getWireDashPattern(
  role: string | null | undefined,
  uartKind: UartAssignment['kind'] | null | undefined,
  netId?: string | null
): string | null {
  if (uartKind === 'sw') return WIRE_DASH_PATTERNS.swUart;
  if (isI2cSignalRole(role) || isI2cSignalNet(netId)) return WIRE_DASH_PATTERNS.i2c;
  return null;
}

export interface WireDragMeta {
  instanceId: string;
  compPinId: string;
  startPt: Point2D;
  exitX: number;
  vertical: boolean;
}

export interface WireDropTarget {
  /** Empty for a pin of a circuit part (`part`). */
  boardPinId: string;
  part?: ModuleLinkTarget;
  label: string;
  shortLabel: string;
  snapLabel?: string;
  masterPt: Point2D;
  i2cHeader?: string;
  forceBreadboard?: boolean;
  isBreadboardTarget?: boolean;
  isCarrierHole?: boolean;
  isCarrierRailHole?: boolean;
  carrierRowHoleIdx?: number;
  carrierRailId?: string;
  carrierRailHoleIdx?: number;
}

export interface LockedDropTarget {
  boardPinId: string;
  onboardId: string;
  onboardName: string;
  canToggle: boolean;
  label: string;
  shortLabel: string;
  masterPt: Point2D;
}

/** What the overlay of a rewire drag shows (drag-overlay.ts). */
export interface WireDragPicture extends Readonly<Pick<WireDragMeta, 'startPt' | 'exitX' | 'vertical'>> {
  readonly design: BoardSetup;
  readonly color: string;
  readonly validTargets: readonly WireDropTarget[];
  readonly lockedTargets: readonly LockedDropTarget[];
  readonly snappedTarget: WireDropTarget | null;
  readonly hoveredLocked: LockedDropTarget | null;
  readonly cursorPt: Point2D;
}

export interface PlacedComponentBox {
  inst: ActiveComponentInstance;
  side?: 'left' | 'right';
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedComponentEntry {
  isBoardMounted?: boolean;
  box: PlacedComponentBox;
  def: ComponentDef;
  scale: number;
  drawX: number;
  drawY: number;
  cardG: SVGElement;
}

export interface NetMeta {
  id: string;
  label: string;
}

export interface WorkbenchWireJob extends SmartWireJob {
  entry: PlacedComponentEntry;
  box: PlacedComponentBox;
  rb: BoundingBox;
  def: ComponentDef;
  p: ComponentPinSpec & { color: string };
  bpId: string;
  net: NetMeta;
  rot: number;
  start: Point2D;
  end: Point2D;
  isFocused: boolean;
  uartInfo: UartAssignment | null;
  wireColor: string;
  wireDash: string | null;
  forceBreadboard: boolean;
  attachment: PinAttachment | null;
  origBoardEnd?: Point2D;
  bbHole?: BreadboardHoleAssignment;
  carrierHole?: CarrierHoleAssignment;
  carrierApproach?: CarrierSide & RoutingEdge;
  routed?: RoutedWireGeometry;
  [key: string]: unknown;
}

export interface WireRenderTheme {
  light: boolean;
  haloCol: string;
  dotOutline: string;
}
