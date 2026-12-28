// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
import type { CatalogData, ComponentDef, ComponentPinSpec } from './catalog';
import type { DipSwitchSpec } from './board';
import type { CodeBlockInstance, PinAttachment, ProjectProposal, WireWaypoint } from './project';
import type { CodeProfileId } from './codegen';
import type { CircuitDocument } from './circuit';
import type { ShieldDocument } from './shield';

/** Read-only all the way down; `any` stays `any`. */
export type DeepReadonly<T> = 0 extends 1 & T
  ? T
  : T extends ReadonlyArray<infer Item>
    ? ReadonlyArray<DeepReadonly<Item>>
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;

/** A placed module inside of `changeProject()`; all other code gets it as `ActiveComponentInstance`. */
export interface EditableInstance {
  instanceId: string;
  compId: string;
  i2cHeader: string | null;
  i2cAddrOverride?: string | null;
  /** Board pins only. A pin in `supplyNets` has no entry here. */
  pinMap: Record<string, string | null>;
  /** Module pins on a net of the circuit: motor and servo supply. The circuit never names a module, because instance IDs are new after every load. */
  supplyNets?: Record<string, string>;
  attachments?: Record<string, PinAttachment>;
  wireWaypoints?: Record<string, WireWaypoint[]>;
  customPos: { x: number; y: number; w?: number; h?: number } | null;
  rotation: number;
}

/** A placed module for everybody who only reads it. */
export type ActiveComponentInstance = DeepReadonly<EditableInstance>;

export interface DipSwitchState extends DipSwitchSpec {
  on: boolean;
  forcedOff?: boolean;
  reason: string;
}

export interface FlashTargetOptions {
  instanceId?: string | null;
  pinId?: string | null;
  onboardId?: string | null;
  boardAnchorId?: string | null;
  /** Part of the circuit to select, so that the inspector shows it. */
  circuitPartId?: string | null;
  dipNum?: number | null;
  panIfOffscreen?: boolean;
}

export interface WarningQuickAction {
  onboardId?: string;
  pinReassign?: {
    instanceId: string;
    compPinId: string;
    newPinId: string;
  };
  /** Gives this module a supply of its own. */
  ownSupply?: { instanceId: string };
  label: string;
}

export interface WarningItem {
  critical: boolean;
  advisory?: boolean;
  actionNeeded?: boolean;
  text: string;
  quickActions?: WarningQuickAction[];
  target?: FlashTargetOptions | null;
}

export interface SramBreakdown {
  used: number;
  total: number;
  breakdown: string[];
}

export interface UsbCurrentEstimate {
  total: number;
  base: number;
  onboardMa: number;
  extMa: number;
  breakdown: string[];
}

export interface PinClaim {
  instanceId: string;
  compName: string;
  compPinId: string;
}

export interface OnboardPinUsageEntry {
  onboardId: string;
  name: string;
  dip: number | null;
  color: string;
  lockedBySlot?: boolean;
  hardwired?: boolean;
}

export interface SuitableBoardPin {
  id: string;
  label: string;
  takenBy: PinClaim | null;
  onboardBy: OnboardPinUsageEntry | null;
  /** Names of the circuit parts on this pin; `null` also for a bus pin that a module of the bus asks for. */
  circuitBy: ReadonlyArray<string> | null;
  dip: number | null;
  shared: boolean;
  usageCount: number;
  strapping?: boolean;
  adcChannel?: 'ADC1' | 'ADC2' | null;
  isDefaultI2c?: boolean;
}

export interface PendingPinEntry {
  inst: ActiveComponentInstance;
  def: ComponentDef;
  pinSpec: ComponentPinSpec;
  eligibleOnboard: SuitableBoardPin[];
}

export interface ViewBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type CatalogGroupMode = 'topic' | 'bus';

/**
 * The three things in a project that undo keeps apart (#54): the design itself with circuit and Shield, the project name with
 * the charter, and the settings of the view.
 */
export type ProjectPart = 'design' | 'texts' | 'view';

/** What a project consists of, the active node taken apart. Only `src/store/project/` writes it (`changeProject()`). */
export interface ProjectState {
  boardId: string;
  codeProfile: CodeProfileId;
  carrierEnabled: boolean;
  powerRailMode: 'smart' | 'rail';
  onboard: Record<string, boolean>;
  onboardVariants: Record<string, string>;
  active: EditableInstance[];
  codeBlocks: CodeBlockInstance[];
  circuit: CircuitDocument | null;
  shield: ShieldDocument | null;
  projectName: string;
  proposal: ProjectProposal;
  wireMode: 'smart' | 'curved';
  snapToGrid: boolean;
  codeHints: boolean;
  /** Numbers of the next module and the next technique block. */
  nextInst: number;
  nextBlockInst: number;
}

/** The project for everybody who only reads it. Circuit and Shield are read-only documents already. */
export type ProjectView = {
  readonly [K in keyof ProjectState]: K extends 'circuit' | 'shield' ? ProjectState[K] : DeepReadonly<ProjectState[K]>;
};

/** What the UI remembers beside the project: selection, view, open panels, drags. */
export interface WorkbenchUiState {
  catalog: CatalogData | null;
  boardSvgEl: SVGGElement | null;
  printModalTab: 'labsheet' | 'charter';
  theme: 'dark' | 'light';
  hoveredNet: string | null;
  svgCache: Map<string, SVGElement>;
  placedEntries: any[];
  breadboardRails: any[];
  carrierFeeders: any[];
  carrierWireMap: Record<string, any>;
  focusedId: string | null;
  search: string;
  groupMode: CatalogGroupMode;
  category: string;
  vb: ViewBoxRect;
  panning: any;
  touchPointers: Map<number, { clientX: number; clientY: number }>;
  pinch: any;
  resizingSidebar: boolean;
  resizingInspector: boolean;
  resizingApi: boolean;
  sidebarCollapsed: boolean;
  inspectorCollapsed: boolean;
  pinFilter: string;
  wiringSubTab: string;
  pinLegendCollapsed: boolean;
  hoveredHwId: string | null;
  collapsedPinGroups: Set<string>;
  autoSaveEnabled: boolean;
  latestSketch: string;
  editingBlockId: string | null;
  openBlockInfo: string | null;
  apiDrawerOpen: boolean;
  apiShowAll: boolean;
  apiSearch: string;
  apiExpandedKey: string | null;
  openInfoCompId: string | null;
  suppressClick: boolean;
  dragComp: any;
  rotateComp: any;
  dragWire: any;
  dragWireSeg: any;
  toastTimer: ReturnType<typeof setTimeout> | null;
}

export interface WorkbenchState extends ProjectView, WorkbenchUiState {}

export interface UartAssignment {
  kind: 'hw' | 'sw';
  channel: number;
  shortTag: string;
  badgeLabel: string;
  serialObj: string;
  highBaud: boolean;
  baud: number;
}
