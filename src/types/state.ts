// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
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

/** A part of the design and how much of something it takes. The view adds the unit. */
export interface BudgetLine {
  readonly label: string;
  readonly amount: number;
}

/** Static SRAM in bytes. `used` is the sum of the lines. */
export interface SramBreakdown {
  readonly used: number;
  readonly total: number;
  readonly lines: ReadonlyArray<BudgetLine>;
  /** What another mode of a part would save. */
  readonly tip: string | null;
}

/** What draws current from the board. `target` is the module or the connector behind it; the board and its own parts have none. */
export interface CurrentLine extends BudgetLine {
  readonly target?: Pick<FlashTargetOptions, 'instanceId' | 'circuitPartId'>;
}

/** Current from the 5 V rail in mA. `total` is the sum of the lines. */
export interface UsbCurrentEstimate {
  readonly total: number;
  readonly lines: ReadonlyArray<CurrentLine>;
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

/** Everything on a board pin, for what the user is shown (#197). */
export interface PinOccupancy {
  /** Module, Shield or the divider of a battery. */
  readonly claim: PinClaim | null;
  readonly onboard: OnboardPinUsageEntry | null;
  /** Names of the circuit parts, empty without any. */
  readonly parts: ReadonlyArray<string>;
  /** Circuit part a click on the pin selects; `null` when there is none. */
  readonly partId: string | null;
  /** Not reserved, and nothing is on it: the pins the numbers of free pins count. */
  readonly isFree: boolean;
}

/** A part of the board as the user sees it. */
export interface OnboardState {
  readonly isOn: boolean;
  /** Something else uses its pins, so it stays off. */
  readonly isBlocked: boolean;
  /** Who does, or what the DIP switch says about it; empty when it is not blocked. */
  readonly blockReason: string;
  /** Its first DIP switch. */
  readonly dip: DipSwitchState | null;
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

/** A module pin that needs a wire and has none. Module and pin only by ID, as everywhere in what is worked out. */
export interface PendingPinEntry {
  readonly instanceId: string;
  readonly compId: string;
  readonly pinId: string;
  /** Kinds of board pins it can go to. */
  readonly allowedTypes: ReadonlyArray<string>;
  /** Pins that a part of the board could give up for it. */
  readonly eligibleOnboard: ReadonlyArray<SuitableBoardPin>;
}

export interface ViewBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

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

/**
 * The design of a project, for all that is worked out from it (#54): calculations, warning rules, choice of pins, planner and
 * sketch. The live project is one, and so is any copy, so a result never depends on what the app shows at the moment.
 */
export type Design = Pick<
  ProjectView,
  'boardId' | 'codeProfile' | 'carrierEnabled' | 'powerRailMode' | 'onboard' | 'onboardVariants' | 'active' | 'codeBlocks' | 'circuit' | 'shield'
>;

/** Which board a design is on, and whether it sits on its breadboard: where the pins are on the canvas follows from that. */
export type BoardSetup = Pick<Design, 'boardId' | 'carrierEnabled'>;

/** A design whose modules may change: the project inside of `changeProject()`, or the copy the planner works on. */
export type EditableDesign = Omit<Design, 'active'> & { active: EditableInstance[] };

export interface UartAssignment {
  kind: 'hw' | 'sw';
  channel: number;
  shortTag: string;
  badgeLabel: string;
  serialObj: string;
  highBaud: boolean;
  baud: number;
}
