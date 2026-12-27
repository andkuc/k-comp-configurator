// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import type { EnclosureFeatureHint } from './mechanical';
import type { ModulePhysicalGeometrySpec } from './module-geometry';
import type { MotorSpec, PinSupplySpec } from './power';
import type { ShieldModuleMountMode } from './shield';

export interface OnboardCodeSnippet {
  includes?: string[];
  defines?: string[];
  globals?: string[];
  setup?: string[];
  loop?: string[];
  helpers?: string[];
}

export interface OnboardDef {
  id: string;
  name: string;
  shortName?: string;
  pinInfo?: string;
  defaultEnabled?: boolean;
  hardwired?: boolean;
  sram: number;
  sramPaged?: number;
  modeToggle?: boolean;
  dip?: number | null;
  accent?: string;
  currentMa?: number;
  code?: OnboardCodeSnippet;
  codeFull?: OnboardCodeSnippet;
  codePaged?: OnboardCodeSnippet;
  [key: string]: any;
}

/** `supply`: a pin for a source of its own (motor supply). It stays open until the user connects one. */
export type PinTier = 'required' | 'optional' | 'config' | 'unused' | 'supply';
export type PowerRailChoice = '3V3' | '5V';

export interface I2CAddrOption {
  addr: string;
  configPin?: string;
  tieTo?: 'GND' | 'VCC' | 'NONE';
  note?: string;
}

export interface ComponentPinSpec {
  id: string;
  label?: string;
  role?: string;
  tier?: PinTier;
  color?: string;
  selectable?: boolean;
  fixedPin?: string;
  defaultPin?: string;
  allowedTypes?: string[];
  preferred?: string[];
  codeKey?: string;
  note?: string;
  /** The pin may hang on a source of the circuit instead of the board. */
  supply?: PinSupplySpec;
  /** Another pin of the module it is connected to on the module. */
  joinedWith?: string;
  [key: string]: any;
}

export interface ComponentCodeSpec {
  includes?: string[];
  defines?: string[];
  globals?: string[];
  setup?: string[];
  loop?: string[];
  helpers?: string[];
  [key: string]: any;
}

export const MODULE_SCHEMA_ID = 'kcomp-module/1' as const;

export type ModuleDocQuality = 'draft' | 'reviewed';

export interface ModuleGuidePitfall {
  readonly id: string;
  readonly severity: 'critical' | 'warning' | 'tip';
  readonly category?: 'timing' | 'wiring' | 'power' | 'memory' | 'api' | 'physics';
  readonly text: string;
}

export interface ModuleGuideSection {
  readonly id?: string;
  readonly title: string;
  readonly markdown: string;
}

export interface ModuleGuideDoc {
  readonly moduleId: string;
  readonly locale: string;
  readonly docQuality?: ModuleDocQuality;
  readonly sourceHash?: string;
  readonly friendlyName?: string;
  readonly subtitle?: string;
  readonly maxReason?: string;
  readonly shortWarn?: string;
  readonly protoNote?: string;
  readonly howToConnect?: string;
  readonly summary: string;
  readonly ideas: ReadonlyArray<string>;
  readonly flowDir: 'in' | 'out' | 'bi';
  readonly flow: ReadonlyArray<string>;
  readonly flowNote?: string;
  readonly hardwarePitfalls: ReadonlyArray<ModuleGuidePitfall>;
  /** Canonical Markdown body (operating principle, may include ### subsections). */
  readonly principleMarkdown: string;
  /** Parsed Markdown subsections split on ### headings (empty if body has no ### headings). */
  readonly principleSections: ReadonlyArray<ModuleGuideSection>;
}

export interface ModuleShieldBridgeSpec {
  /** Mount mode of a new module, one of the modes it can have. */
  readonly defaultMode: ShieldModuleMountMode;
  /** Mount modes the module can have. Without it: all three with a pin table, otherwise cable only (`moduleMountModes`). */
  readonly mountModes?: ReadonlyArray<ShieldModuleMountMode>;
  readonly socketFootprintId?: string;
  readonly physicalMm?: ModulePhysicalGeometrySpec;
  readonly enclosureFeatures?: ReadonlyArray<EnclosureFeatureHint>;
}

export interface ModuleJsonSpec {
  $schema?: string;
  schema: typeof MODULE_SCHEMA_ID;
  id: string;
  name: string;
  category: string;
  topic: string;
  interface: string;
  voltage: string;
  supportedRails?: PowerRailChoice[];
  i2cAddr?: string | null;
  secondI2cAddr?: string | null;
  i2cAddrOptions?: I2CAddrOption[];
  sram?: number;
  currentMa?: number;
  i2cHeaderSelectable?: boolean;
  onboardWirelessSlot?: boolean;
  onboardEquivalent?: string;
  protoArea?: boolean;
  requiresDriver?: string;
  /** Only for motors: what they need from the motor supply of their driver. */
  motor?: MotorSpec;
  supportedBoards?: string[];
  maxPerDesign?: number;
  pins: ComponentPinSpec[];
  viewBox: [number, number];
  pinAnchors: Record<string, [number, number]>;
  code?: ComponentCodeSpec;
  portableApi?: LibraryApiEntry;
  shieldBridge?: ModuleShieldBridgeSpec;
}

export interface ComponentDef {
  id: string;
  name: string;
  friendlyName?: string;
  subtitle?: string;
  category: string;
  topic?: string;
  interface: string;
  voltage?: string;
  supportedRails?: PowerRailChoice[];
  i2cAddr?: string | null;
  secondI2cAddr?: string | null;
  i2cAddrOptions?: I2CAddrOption[];
  sram?: number;
  currentMa?: number;
  i2cHeaderSelectable?: boolean;
  onboardWirelessSlot?: boolean;
  /** Optional onboard peripheral ID (e.g. `onboard_oled`) that this external module duplicates when present on the active board. */
  onboardEquivalent?: string;
  protoArea?: boolean;
  requiresDriver?: string;
  /** Only for motors: what they need from the motor supply of their driver. */
  motor?: MotorSpec;
  supportedBoards?: string[];
  maxPerDesign?: number;
  maxReason?: string;
  shortWarn?: string;
  protoNote?: string;
  pins: ComponentPinSpec[];
  code?: ComponentCodeSpec;
  portableApi?: LibraryApiEntry;
  shieldBridge?: ModuleShieldBridgeSpec;
  /** Resolved SVG asset URL from catalog/modules/<id>/module.svg (?url). */
  svgFile: string;
  viewBox?: [number, number] | number[];
  pinAnchors?: Record<string, [number, number] | { x: number; y: number }>;
  docUrl?: string;
  studentInfo?: Record<string, any>;
  [key: string]: any;
}

export interface PresetExternalItem {
  id: string;
  i2cHeader?: string;
  pinOverrides?: Record<string, string>;
}

export interface PresetDef {
  id: string;
  boardId?: string;
  name: string;
  description: string;
  onboard: Record<string, boolean>;
  onboardVariants?: Record<string, string>;
  external: PresetExternalItem[];
}

export interface CatalogData {
  version: string;
  components: ComponentDef[];
  presets: PresetDef[];
}

export interface LocalizedText {
  en: string;
  de?: string;
  sq?: string;
  [lang: string]: string | undefined;
}

export type ApiPhase = 'setup' | 'config' | 'input' | 'output' | 'service';
export interface LibraryApiFunction {
  sig: string;
  call: string;
  phase?: ApiPhase;
  desc: LocalizedText;
}

export interface LibraryApiEntry {
  header: string;
  headerPaged?: string;
  verified?: boolean;
  macros?: string[];
  fields?: string[];
  functions: LibraryApiFunction[];
}

export interface ComponentGuideEntry {
  [key: string]: any;
}
