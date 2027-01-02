// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
import type { CodeProfileId } from './codegen';
import type { CircuitDocument } from './circuit';
import type { ShieldDocument } from './shield';

/** What can be entered in a field of a code block */
export type CodeBlockValue = string | number | boolean;
export type CodeBlockConfig = Record<string, CodeBlockValue>;

export interface CodeBlockInstance {
  blockId: string;
  type: string;
  config: CodeBlockConfig;
}

/** Where the wire of a module pin ends */
export type PinAttachment =
  | { kind: 'board-pin' }
  | { kind: 'board-breadboard'; forceRail: true }
  | { kind: 'carrier-row'; holeIndex?: number }
  | { kind: 'carrier-rail'; railId: string; holeIndex?: number };

export interface WireWaypoint {
  x: number;
  y: number;
}

export interface ProposalWorkPackage {
  goal: string;
  hours: string;
  who: string;
}

export interface ProjectProposal {
  schoolYear: string;
  className: string;
  teamName: string;
  date: string;
  student1: string;
  student2: string;
  slogan: string;
  userStories: string;
  functionalScope: string;
  boardMods: string;
  workPackages: ProposalWorkPackage[];
  includeGrading: boolean;
}

export interface PlacedModuleRecord {
  compId: string;
  i2cHeader?: string | null;
  i2cAddrOverride?: string | null;
  /** Board pins only. A pin in `supplyNets` has no entry here. */
  pinMap: Record<string, string | null>;
  /** Module pins on a net of the circuit: motor and servo supply. The circuit never names a module, because instance IDs are new after every load. */
  supplyNets?: Record<string, string>;
  attachments?: Record<string, PinAttachment>;
  wireWaypoints?: Record<string, WireWaypoint[]>;
  position?: { x: number; y: number; w?: number; h?: number } | null;
  rotation?: number;
}

export interface ProjectNode {
  id: string;
  boardId: string;
  codeProfile: CodeProfileId;
  carrierId: string | null;
  powerDistribution: 'smart' | 'rail';
  onboard: Record<string, boolean>;
  onboardVariants?: Record<string, string>;
  modules: PlacedModuleRecord[];
  codeBlocks: Array<Omit<CodeBlockInstance, 'blockId'>>;
  circuit?: CircuitDocument | null;
  shield?: ShieldDocument | null;
}

/** Reserved for future Multi-Node AI-Computing + MCU links (UART / I2C / Network) */
export interface InterNodeLink {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  bus: 'uart' | 'i2c' | 'usb' | 'wifi';
  label?: string;
}

export interface ProjectDocument {
  schema: 'kcomp-project/1';
  appVersion: string;
  name: string;
  nodes: ProjectNode[];
  links: InterNodeLink[];
  proposal?: ProjectProposal;
  uiPrefs: {
    wireMode: 'smart' | 'curved';
    snapToGrid: boolean;
    codeHints: boolean;
  };
  meta?: {
    generator: string;
    author: string;
    source: string;
  };
}
