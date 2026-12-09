// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Strict TypeScript Contract for Pluggable Driver Packs (kcomp-driver-pack/3 & kcomp-driver-pack-l10n/3)
import type { McuArchitecture } from './board';
import type { CodeProfileId, DriverCompat } from './codegen';

export const DRIVER_PACK_CORE_SCHEMA = 'kcomp-driver-pack/3' as const;
export const DRIVER_PACK_L10N_SCHEMA = 'kcomp-driver-pack-l10n/3' as const;
export const KCOMP_META_SCHEMA = 'kcomp-meta/3' as const;

export type DriverPackLanguage = 'c' | 'cpp' | 'python' | 'asm';
export type DriverMultiInstanceMode = 'singleton' | 'multi-pin' | 'multi-address' | 'multi-bus' | 'unlimited';
export type DriverApiPhase = 'init' | 'update' | 'read' | 'act' | 'config' | 'callback';
export type DriverApiTypeKind = 'struct' | 'enum' | 'typedef' | 'class';
export type DriverPitfallSeverity = 'critical' | 'warning' | 'tip';
export type DriverPitfallCategory = 'timing' | 'wiring' | 'power' | 'memory' | 'api' | 'physics';
export type SignalFlowDirection = 'in' | 'out' | 'bi';

export interface DriverVariantSpec {
  readonly entrypoint: string;
  readonly sramBytes?: number;
  readonly flashBytes?: number;
}

export interface DriverCardinalitySpec {
  /** Maximum simultaneous instances supported by this driver; null means unlimited by driver. */
  readonly maxInstances: number | null;
  readonly multiInstanceMode: DriverMultiInstanceMode;
  readonly reasonCode?: string;
}

export interface DriverFootprintSpec {
  readonly default: number;
  readonly variants?: Readonly<Record<string, number>>;
}

export interface DriverMcuResourceClaim {
  readonly timers?: ReadonlyArray<string>;
  readonly disablesPwmOnTimers?: ReadonlyArray<string>;
  readonly uarts?: number;
  readonly dips?: ReadonlyArray<number>;
  readonly interrupts?: ReadonlyArray<string>;
  readonly fixedPinsByMcu?: Readonly<Record<string, ReadonlyArray<string>>>;
  /** Named mutual-exclusion buckets (e.g. 'avr-timer1-isr'); colliding drivers emit a constraint warning. */
  readonly exclusiveGroups?: ReadonlyArray<string>;
  readonly usesAnalogWritePwm?: boolean;
}

export interface DriverPinConstraint {
  readonly pinId: string;
  readonly requiredCapabilities?: ReadonlyArray<string>;
  readonly forbiddenPinsByMcu?: Readonly<Record<string, ReadonlyArray<string>>>;
  readonly fixedPinByMcu?: Readonly<Record<string, string>>;
  readonly noteCode?: string;
}

export interface DriverLoopContract {
  readonly required: boolean;
  readonly updateFn?: string;
  readonly maxPeriodMs?: number;
  readonly minCallHz?: number;
  readonly blocking: boolean;
  readonly maxBlockingMs?: number;
  readonly delaySensitive: boolean;
}

export interface DriverApiParam {
  readonly name: string;
  readonly type: string;
  readonly defaultValue?: string;
  readonly optional?: boolean;
}

export interface DriverApiType {
  readonly kind: DriverApiTypeKind;
  readonly name: string;
  readonly fields?: ReadonlyArray<string>;
  readonly values?: ReadonlyArray<string>;
  readonly definition?: string;
}

export interface DriverApiFunction {
  readonly name: string;
  readonly sig: string;
  readonly call: string;
  readonly phase: DriverApiPhase;
  readonly returns: string;
  readonly params: ReadonlyArray<DriverApiParam>;
  readonly blocking?: boolean;
  readonly maxBlockingMs?: number;
  readonly variant?: string;
}

export interface DriverApiSpec {
  readonly macros?: ReadonlyArray<string>;
  readonly types?: ReadonlyArray<DriverApiType>;
  readonly functions: ReadonlyArray<DriverApiFunction>;
}

export interface DriverCodeTemplate {
  readonly includes?: ReadonlyArray<string>;
  readonly imports?: ReadonlyArray<string>;
  readonly defines?: ReadonlyArray<string>;
  readonly globals?: ReadonlyArray<string>;
  readonly setup?: ReadonlyArray<string>;
  readonly loop?: ReadonlyArray<string>;
  readonly helpers?: ReadonlyArray<string>;
}

export interface DriverExampleSpec {
  readonly code: string;
  readonly sourceFile?: string;
  readonly ciCompiled?: boolean;
}

export interface DriverDocRef {
  readonly slug: string;
  readonly pdfPath?: string;
}

export interface DriverSpec {
  readonly driverId: string;
  readonly library: string;
  readonly entrypoint: string;
  readonly variants?: Readonly<Record<string, DriverVariantSpec>>;
  readonly domainCode?: string;
  readonly componentIds: ReadonlyArray<string>;
  readonly targets: ReadonlyArray<McuArchitecture>;
  readonly compatByMcu: Readonly<Partial<Record<McuArchitecture, DriverCompat>>>;
  readonly cardinality: DriverCardinalitySpec;
  readonly sramBytes: DriverFootprintSpec;
  readonly flashBytes?: DriverFootprintSpec;
  readonly mcuResources: DriverMcuResourceClaim;
  readonly conflictsWith: ReadonlyArray<string>;
  readonly pinConstraints: ReadonlyArray<DriverPinConstraint>;
  readonly loopContract: DriverLoopContract;
  readonly depends: ReadonlyArray<string>;
  readonly api: DriverApiSpec;
  readonly codeTemplates?: Readonly<Record<string, DriverCodeTemplate>>;
  readonly example?: DriverExampleSpec;
  readonly docRef?: DriverDocRef;
}

export interface DriverPackCore {
  readonly schema: typeof DRIVER_PACK_CORE_SCHEMA;
  readonly packId: string;
  readonly packVersion: string;
  readonly codeProfileId: CodeProfileId | string;
  readonly language: DriverPackLanguage;
  readonly ecosystem: string;
  readonly license: string;
  readonly sourceRepo: string;
  readonly sourceRef: string;
  readonly locales: ReadonlyArray<string>;
  readonly supportedMcus: ReadonlyArray<McuArchitecture>;
  readonly drivers: ReadonlyArray<DriverSpec>;
}

export interface LocalizedPitfall {
  readonly id: string;
  readonly severity: DriverPitfallSeverity;
  readonly category?: DriverPitfallCategory;
  readonly text: string;
}

export interface LocalizedDocSection {
  readonly id?: string;
  readonly title: string;
  readonly bodyHtml: string;
}

export interface LocalizedFactItem {
  readonly label: string;
  readonly value: string;
}

export interface LocalizedPhysicsGuide {
  readonly summary?: string;
  readonly ideas?: ReadonlyArray<string>;
  readonly electrical: string;
  readonly electricalSections?: ReadonlyArray<LocalizedDocSection>;
  readonly facts?: ReadonlyArray<LocalizedFactItem>;
  readonly flowDir: SignalFlowDirection;
  readonly flow: ReadonlyArray<string>;
  readonly flowNote?: string;
  readonly hardwarePitfalls?: ReadonlyArray<LocalizedPitfall>;
  readonly guideHtml?: string;
}

export interface LocalizedApiFnDoc {
  readonly desc: string;
  readonly params?: Readonly<Record<string, string>>;
  readonly returns?: string;
}

export interface LocalizedDriverEntry {
  readonly title: string;
  readonly summary: string;
  readonly intro?: string;
  readonly cardinalityNote?: string;
  readonly loopHint?: string;
  readonly apiDocs: Readonly<Record<string, LocalizedApiFnDoc>>;
  readonly pitfalls: ReadonlyArray<LocalizedPitfall>;
  readonly sections?: ReadonlyArray<LocalizedDocSection>;
  readonly exampleTitle?: string;
  readonly exampleNote?: string;
  readonly guideHtml?: string;
  readonly labTasksHtml?: string;
}

export interface DriverPackL10n {
  readonly schema: typeof DRIVER_PACK_L10N_SCHEMA;
  readonly packId: string;
  readonly locale: string;
  readonly physics?: Readonly<Record<string, LocalizedPhysicsGuide>>;
  readonly drivers: Readonly<Record<string, LocalizedDriverEntry>>;
}

export interface DriverPackValidationResult {
  readonly valid: boolean;
  readonly errors: ReadonlyArray<string>;
}
