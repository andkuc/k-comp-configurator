// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Compile-Time-Exhaustive MicroPython Structure Pattern Emitter Registry (all 24 canonical patterns)
import type { CodeBlockInstance, PatternEvalContext, PatternId } from '../../../../types';
import {
  assemblePatternContributions,
  type AssembledPatterns,
  type PatternEmitterFn
} from '../assembler';
import {
  emitPyEva,
  emitPyFsm,
  emitPyOneshot,
  emitPyStepSeq,
  emitPyTimer,
  emitPyToggle
} from './structure-timing';
import {
  emitPyCharParser,
  emitPyDataStruct,
  emitPyLineParser,
  emitPyLookupTable,
  emitPyPinInterrupt,
  emitPyRingBuffer
} from './input-data';
import {
  emitPyHysteresis,
  emitPyMapClamp,
  emitPyMovingAverage,
  emitPySafetyGuard,
  emitPySlewRamp,
  emitPyStatusCodes,
  emitPyTelemetry
} from './signal-safety';
import { emitPyBatteryMonitor } from './battery-monitor';
import {
  emitPyIrSwitch,
  emitPyJoy4Way,
  emitPyKcompBtnCallbacks,
  emitPyKcompOledGrid
} from './hw-context';

export const PY_PATTERN_EMITTERS = {
  eva: emitPyEva,
  toggle: emitPyToggle,
  fsm: emitPyFsm,
  step_seq: emitPyStepSeq,
  timer: emitPyTimer,
  oneshot: emitPyOneshot,
  pin_interrupt: emitPyPinInterrupt,
  char_parser: emitPyCharParser,
  line_parser: emitPyLineParser,
  data_struct: emitPyDataStruct,
  ring_buffer: emitPyRingBuffer,
  lookup_table: emitPyLookupTable,
  map_clamp: emitPyMapClamp,
  moving_average: emitPyMovingAverage,
  hysteresis: emitPyHysteresis,
  slew_ramp: emitPySlewRamp,
  telemetry: emitPyTelemetry,
  status_codes: emitPyStatusCodes,
  safety_guard: emitPySafetyGuard,
  kcomp_btn_callbacks: emitPyKcompBtnCallbacks,
  kcomp_oled_grid: emitPyKcompOledGrid,
  joy_4way: emitPyJoy4Way,
  ir_switch: emitPyIrSwitch,
  battery_monitor: emitPyBatteryMonitor
} satisfies Record<PatternId, PatternEmitterFn>;

export function emitPythonPatterns(
  blocks: ReadonlyArray<CodeBlockInstance>,
  ctx: PatternEvalContext,
  hints: boolean
): AssembledPatterns {
  return assemblePatternContributions(blocks, ctx, PY_PATTERN_EMITTERS, hints, '#');
}
