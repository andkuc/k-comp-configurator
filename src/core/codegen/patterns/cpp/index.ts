// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Compile-Time-Exhaustive C/C++ Structure Pattern Emitter Registry (all 24 canonical patterns)
import type { CodeBlockInstance, PatternEvalContext, PatternId } from '../../../../types';
import {
  assemblePatternContributions,
  type AssembledPatterns,
  type PatternEmitterFn
} from '../assembler';
import {
  emitCppEva,
  emitCppFsm,
  emitCppOneshot,
  emitCppStepSeq,
  emitCppTimer,
  emitCppToggle
} from './structure-timing';
import {
  emitCppCharParser,
  emitCppDataStruct,
  emitCppLineParser,
  emitCppLookupTable,
  emitCppPinInterrupt,
  emitCppRingBuffer
} from './input-data';
import {
  emitCppHysteresis,
  emitCppMapClamp,
  emitCppMovingAverage,
  emitCppSafetyGuard,
  emitCppSlewRamp,
  emitCppStatusCodes,
  emitCppTelemetry
} from './signal-safety';
import { emitCppBatteryMonitor } from './battery-monitor';
import {
  emitCppIrSwitch,
  emitCppJoy4Way,
  emitCppKcompBtnCallbacks,
  emitCppKcompOledGrid
} from './hw-context';

export const CPP_PATTERN_EMITTERS = {
  eva: emitCppEva,
  toggle: emitCppToggle,
  fsm: emitCppFsm,
  step_seq: emitCppStepSeq,
  timer: emitCppTimer,
  oneshot: emitCppOneshot,
  pin_interrupt: emitCppPinInterrupt,
  char_parser: emitCppCharParser,
  line_parser: emitCppLineParser,
  data_struct: emitCppDataStruct,
  ring_buffer: emitCppRingBuffer,
  lookup_table: emitCppLookupTable,
  map_clamp: emitCppMapClamp,
  moving_average: emitCppMovingAverage,
  hysteresis: emitCppHysteresis,
  slew_ramp: emitCppSlewRamp,
  telemetry: emitCppTelemetry,
  status_codes: emitCppStatusCodes,
  safety_guard: emitCppSafetyGuard,
  kcomp_btn_callbacks: emitCppKcompBtnCallbacks,
  kcomp_oled_grid: emitCppKcompOledGrid,
  joy_4way: emitCppJoy4Way,
  ir_switch: emitCppIrSwitch,
  battery_monitor: emitCppBatteryMonitor
} satisfies Record<PatternId, PatternEmitterFn>;

export function emitCppPatterns(
  blocks: ReadonlyArray<CodeBlockInstance>,
  ctx: PatternEvalContext,
  hints: boolean
): AssembledPatterns {
  return assemblePatternContributions(blocks, ctx, CPP_PATTERN_EMITTERS, hints, '//');
}
