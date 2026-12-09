// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Central Compile-Time-Exhaustive Structure Pattern Registry (Zero DOM, Zero Global State)
import {
  PATTERN_IDS,
  type CodeBlockInstance,
  type PatternCategory,
  type PatternEvalContext,
  type PatternId,
  type PatternSpec
} from '../../types';
import { normalizePatternConfig } from './config-normalizer';
import { CORE_PATTERN_SPECS } from './defs-core';
import { INPUT_DATA_PATTERN_SPECS } from './defs-data';
import { SIGNAL_SAFETY_PATTERN_SPECS } from './defs-signal-safety';
import { HW_CONTEXT_PATTERN_SPECS } from './defs-hw-context';

const ALL_SPECS: ReadonlyArray<PatternSpec> = [
  ...CORE_PATTERN_SPECS,
  ...INPUT_DATA_PATTERN_SPECS,
  ...SIGNAL_SAFETY_PATTERN_SPECS,
  ...HW_CONTEXT_PATTERN_SPECS
];

function byId(id: PatternId): PatternSpec {
  const found = ALL_SPECS.find((s) => s.id === id);
  if (!found) throw new Error(`Missing PatternSpec definition for "${id}"`);
  return found;
}

export const PATTERN_REGISTRY = {
  eva: byId('eva'),
  toggle: byId('toggle'),
  fsm: byId('fsm'),
  step_seq: byId('step_seq'),
  timer: byId('timer'),
  oneshot: byId('oneshot'),
  pin_interrupt: byId('pin_interrupt'),
  char_parser: byId('char_parser'),
  line_parser: byId('line_parser'),
  data_struct: byId('data_struct'),
  ring_buffer: byId('ring_buffer'),
  lookup_table: byId('lookup_table'),
  map_clamp: byId('map_clamp'),
  moving_average: byId('moving_average'),
  hysteresis: byId('hysteresis'),
  slew_ramp: byId('slew_ramp'),
  telemetry: byId('telemetry'),
  status_codes: byId('status_codes'),
  safety_guard: byId('safety_guard'),
  kcomp_btn_callbacks: byId('kcomp_btn_callbacks'),
  kcomp_oled_grid: byId('kcomp_oled_grid'),
  joy_4way: byId('joy_4way'),
  ir_switch: byId('ir_switch')
} satisfies Record<PatternId, PatternSpec>;

export const PATTERN_LIST: ReadonlyArray<PatternSpec> = PATTERN_IDS.map((id) => PATTERN_REGISTRY[id]);

const PATTERN_ID_SET: ReadonlySet<string> = new Set<string>(PATTERN_IDS);

export function isPatternId(id: string): id is PatternId {
  return PATTERN_ID_SET.has(id);
}

export function getPatternSpec(id: string): PatternSpec | null {
  return isPatternId(id) ? PATTERN_REGISTRY[id] : null;
}

export function isPatternProfileCompatible(spec: PatternSpec, ctx: PatternEvalContext): boolean {
  if (spec.supportedProfiles && spec.supportedProfiles.length > 0 && !spec.supportedProfiles.includes(ctx.codeProfile)) {
    return false;
  }
  if (spec.requiredDrivers && spec.requiredDrivers.length > 0) {
    const pack = ctx.driverPack;
    if (!pack || !pack.drivers.some((d) => spec.requiredDrivers!.includes(d.driverId))) {
      return false;
    }
  }
  return true;
}

export function listAvailablePatterns(ctx: PatternEvalContext): PatternSpec[] {
  return PATTERN_LIST.filter((spec) => spec.isAvailable(ctx));
}

export function listPatternsByCategory(
  category: PatternCategory,
  ctx?: PatternEvalContext
): PatternSpec[] {
  return PATTERN_LIST.filter((spec) => {
    if (spec.category !== category) return false;
    return ctx ? spec.isAvailable(ctx) : true;
  });
}

export function estimatePatternSram(
  type: string,
  rawConfig: Record<string, unknown> = {},
  ctx?: PatternEvalContext
): number {
  const spec = getPatternSpec(type);
  if (!spec) return 0;
  const normalized = normalizePatternConfig(spec, rawConfig, ctx);
  return Math.max(0, spec.estimateSram(normalized, ctx));
}

export function computePatternsSram(
  blocks: ReadonlyArray<CodeBlockInstance> | null | undefined,
  ctx?: PatternEvalContext
): number {
  let total = 0;
  for (const blk of blocks || []) {
    total += estimatePatternSram(blk.type, blk.config || {}, ctx);
  }
  return total;
}
