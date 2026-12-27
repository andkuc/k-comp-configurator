// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Strict TypeScript Contracts for Workbench Wire Rendering, Highlighting & Drag-to-Rewire
import type {
  ActiveComponentInstance,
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
  SegmentAxis,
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

export interface WireDragState {
  instanceId: string;
  pointerId: number;
  compPinId: string;
  color: string;
  isI2C: boolean;
  origHeader: string | null;
  origPin: string | null | undefined;
  startPt: Point2D;
  exitX: number;
  vertical: boolean;
  validTargets: WireDropTarget[];
  lockedTargets: LockedDropTarget[];
  snappedTarget: WireDropTarget | null;
  hoveredLocked: LockedDropTarget | null;
  cursorPt: Point2D;
  /** Focus before the press (a drag focuses its component; a cancel restores this, #86). */
  prevFocusedId: string | null;
  /** Gives the original wire, faded during the drag, its look back. */
  unfadeWire: () => void;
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
  cardG?: SVGGElement | null;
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

export interface WireSegmentDragState {
  instanceId: string;
  compPinId: string;
  pointerId: number;
  segIdx: number;
  axis: SegmentAxis;
  basePts: Point2D[];
  latestPts: Point2D[];
  moved: boolean;
  wireEl: SVGPathElement | null;
  haloEl: SVGPathElement | null;
}
