// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Strict Contracts for Declarative Structure Patterns, Evaluation Context & Code Contributions
import type { BoardProfile } from './board';
import type { CodeLanguage, CodeProfileId, SketchLine } from './codegen';
import type { DriverPackCore } from './driver-pack';
import type { BatteryMonitor } from './power';
import type { CodeBlockInstance } from './project';

export const PATTERN_CATEGORIES = [
  'structure',
  'timing',
  'input',
  'data',
  'signal',
  'output_safety',
  'hw_context'
] as const;

export type PatternCategory = (typeof PATTERN_CATEGORIES)[number];

export type PatternTier = 'L1' | 'L2' | 'L3';

export type PatternLayer = 'universal' | 'hw_context';

export type PatternVerbosity = 'guided' | 'compact';

export const PATTERN_IDS = [
  // 1. Structure & Control Flow
  'eva',
  'toggle',
  'fsm',
  'step_seq',
  // 2. Timing (Non-Blocking)
  'timer',
  'oneshot',
  // 3. Input, Interrupts & Protocols
  'pin_interrupt',
  'char_parser',
  'line_parser',
  // 4. Data Structures
  'data_struct',
  'ring_buffer',
  'lookup_table',
  // 5. Signals & Control
  'map_clamp',
  'moving_average',
  'hysteresis',
  'slew_ramp',
  // 6. Output, Diagnostics & Safety
  'telemetry',
  'status_codes',
  'safety_guard',
  // Layer 2: Dynamic Hardware Context (K-Comp V2 AVR)
  'kcomp_btn_callbacks',
  'kcomp_oled_grid',
  'joy_4way',
  'ir_switch',
  // Layer 2 on every board with an analog pin: needs a battery with a divider in the circuit
  'battery_monitor'
] as const;

export type PatternId = (typeof PATTERN_IDS)[number];

export interface PatternEvalContext {
  readonly board: BoardProfile;
  readonly codeProfile: CodeProfileId;
  readonly language: CodeLanguage;
  readonly activeCompIds: ReadonlySet<string>;
  readonly activeOnboardIds: ReadonlySet<string>;
  readonly onboardVariants: Readonly<Record<string, string>>;
  readonly existingInstances: ReadonlyArray<CodeBlockInstance>;
  readonly driverPack?: DriverPackCore | null;
  /** The battery of the circuit whose voltage can be read, see `computeSupplies()`. */
  readonly batteryMonitor?: BatteryMonitor | null;
}

export type PatternConfigFieldType = 'text' | 'number' | 'select' | 'checkbox' | 'list';

export type PatternTextFormat = 'ident' | 'upper_list' | 'char_list' | 'int_list' | 'raw';

export interface PatternSelectOption {
  value: string;
  label?: string;
  labelKey?: string;
}

export type PatternFieldPrimitive = string | number | boolean;

export type PatternFieldDefaultValue =
  | PatternFieldPrimitive
  | ((ctx: PatternEvalContext, existingCount: number) => PatternFieldPrimitive);

export interface PatternConfigField {
  readonly key: string;
  readonly type: PatternConfigFieldType;
  readonly labelKey: string;
  readonly placeholder?: string;
  readonly defaultValue: PatternFieldDefaultValue;
  readonly min?: number | ((ctx: PatternEvalContext) => number);
  readonly max?: number | ((ctx: PatternEvalContext) => number);
  readonly step?: number;
  readonly format?: PatternTextFormat;
  readonly maxItems?: number;
  readonly minItems?: number;
  readonly fallbackIdent?: string;
  readonly options?: ReadonlyArray<PatternSelectOption> | ((ctx: PatternEvalContext) => ReadonlyArray<PatternSelectOption>);
  readonly rowGroup?: string;
}

export interface PatternWarning {
  readonly key: string;
  readonly params?: Record<string, string | number>;
}

export interface PatternSpec {
  readonly id: PatternId;
  readonly category: PatternCategory;
  readonly tier: PatternTier;
  readonly layer: PatternLayer;
  readonly icon: string;
  readonly color: string;
  readonly maxInstances: number;
  readonly supportedProfiles?: ReadonlyArray<CodeProfileId>;
  readonly requiredDrivers?: ReadonlyArray<string>;
  readonly configSchema: ReadonlyArray<PatternConfigField>;
  readonly isAvailable: (ctx: PatternEvalContext) => boolean;
  readonly isRecommended: (ctx: PatternEvalContext) => boolean;
  readonly validate: (cfg: Record<string, unknown>, ctx: PatternEvalContext) => PatternWarning | null;
  readonly estimateSram: (cfg: Record<string, unknown>, ctx?: PatternEvalContext) => number;
  readonly summary: (cfg: Record<string, unknown>, ctx: PatternEvalContext) => string;
}

export interface PatternSymbolRef {
  readonly symbol: string;
  readonly kind: 'var' | 'macro' | 'fn' | 'type';
  readonly description?: string;
}

export interface PatternCompositionHook {
  readonly slot: string;
  readonly description?: string;
}

export interface PatternPythonMeta {
  machineImports?: string[];
  stdImports?: string[];
  needsI2c?: boolean;
  setupGlobals?: string[];
  inputGlobals?: string[];
  logicGlobals?: string[];
  outputGlobals?: string[];
  needsLogicNow?: boolean;
}

export interface PatternContribution {
  blockId: string;
  patternId: PatternId;
  includes: SketchLine[];
  defines: SketchLine[];
  types: SketchLine[];
  globals: SketchLine[];
  isr: SketchLine[];
  helpers: SketchLine[];
  setup: SketchLine[];
  service: SketchLine[];
  input: SketchLine[];
  logic: SketchLine[];
  output: SketchLine[];
  pythonMeta?: PatternPythonMeta;
  exports?: PatternSymbolRef[];
  hooks?: PatternCompositionHook[];
}
