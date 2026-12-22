// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import type { Body3dPrimitive, EnclosureFeatureHint } from './mechanical';
import type { PadElectricalRole } from './shield';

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

export type PinTier = 'required' | 'optional' | 'config' | 'unused';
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

export type ModuleShieldBridgeMode = 'socket-on-shield' | 'solder-on-shield' | 'cable-breakout' | 'replace-with-discrete';

export interface ModulePhysicalPinSpec {
  readonly id: string;
  readonly xMm: number;
  readonly yMm: number;
  readonly drillMm?: number;
  readonly pin1?: boolean;
  readonly role?: PadElectricalRole;
}

export interface ModulePhysicalHoleSpec {
  readonly xMm: number;
  readonly yMm: number;
  readonly drillMm: number;
}

/** Pitch of a breakout module's header family (mm): 2.54 (default) or 2.0 (e.g. the HLK-LD2450). */
export type ModuleHeaderPitchMm = 2.54 | 2;

export interface ModulePhysicalGeometrySpec {
  readonly widthMm: number;
  readonly heightMm: number;
  readonly thicknessMm: number;
  /**
   * Envelope height above the Shield top in socket mode (2.5D stack-up & Z-collisions). Flat: PCB bottom
   * (`standoffHeightMm` + male-header insulator of the `headerPitchMm` family, 2.54 / 2.0 mm) + `thicknessMm` + tallest
   * top body; upright: PCB bottom edge (see `mountStyle`) + `heightMm`.
   */
  readonly maxHeightMm: number;
  /**
   * Height of the female socket strip on the Shield (default from `headerPitchMm`: 8.5 mm at 2.54 mm, 4.3 mm at 2.0 mm).
   * The core derives the module PCB height from it (`modulePcbBottomMm`): flat = socket + male-header insulator
   * (2.54 mm: 8.5 + 2.54 = 11.04 mm; 2.0 mm: 4.3 + 2.0 = 6.3 mm); `solder-on-shield` drops the socket (0 mm).
   */
  readonly standoffHeightMm?: number;
  /**
   * Pitch of the module's header and of the matching Shield socket (default 2.54). 2.0 selects the 2.0 mm parts
   * (`HEADER_SERIES_2_00`: Würth 62000821821 socket, SMD male header from the HLK-LD2450 manual) for socket, insulator
   * and pin size and heights; flat modules only. No two `pins` may sit closer than this pitch (module validator).
   */
  readonly headerPitchMm?: ModuleHeaderPitchMm;
  /** Soldermask color of the breakout PCB (e.g. '#581c87' for GY-BMI160). */
  readonly pcbColorHex?: string;
  /** Optional crop rectangle in module.svg viewBox coordinates mapping the exact PCB edges for 3D texture projection. */
  readonly svgCropRect?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  /**
   * How the breakout sits on the Shield (default 'flat' = parallel on a straight header).
   * 'upright' = PCB stands perpendicular on a 90° bent header (e.g. HC-SR04): all `pins` share one `yMm` row and
   * the module faces north (-Y). The header insulator rests on the socket, so the PCB bottom edge sits at
   * socket + 2.54 + 1.50 − (`heightMm` / 2 − row `yMm`); `maxHeightMm` = that edge + `heightMm`.
   */
  readonly mountStyle?: 'flat' | 'upright';
  /**
   * Upright modules only: what the PCB stands on (default 'right-angle' = 90° pin header, pin row 1.27 mm behind the
   * PCB back face). 'straight' = straight leads in the PCB mid-plane plugged into the socket (bare WH148 pot on its
   * carrier): the PCB bottom edge sits on the socket (on the Shield when soldered directly), no 90° header bar.
   */
  readonly uprightLeads?: 'right-angle' | 'straight';
  /** Exact physical THT header pads in mm relative to module center (0, 0), including NC/mechanical pins. */
  readonly pins?: ReadonlyArray<ModulePhysicalPinSpec>;
  /** Optional physical mounting holes on the breakout PCB in mm relative to module center (0, 0). */
  readonly mountingHoles?: ReadonlyArray<ModulePhysicalHoleSpec>;
  /** Lightweight procedural 3D bodies sitting on top of the module PCB (zUm=0 is module PCB top surface). */
  readonly topBodies3d?: ReadonlyArray<Body3dPrimitive>;
}

export interface ModuleShieldBridgeSpec {
  readonly defaultMode: ModuleShieldBridgeMode;
  readonly socketFootprintId?: string;
  readonly padPinMap?: Readonly<Record<string, string>>;
  readonly discretePatternId?: string;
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

export interface LibraryApiFunction {
  sig: string;
  call: string;
  phase?: string;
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
