// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// C/C++ Structure Pattern Emitters — Signals, Control, Output, Diagnostics & Safety
import type { PatternContribution } from '../../../../types';
import { capFirst, cleanIdent, parseUpperList, toUpperMacro } from '../../../patterns';
import {
  createEmptyContribution,
  pushHint,
  pushLine,
  type PatternEmitArgs
} from '../assembler';

export function emitCppMapClamp({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'map_clamp');
  const inMin = Number(config.inMin ?? 0);
  const inMax = Number(config.inMax ?? 1023);
  const outMin = Number(config.outMin ?? 0);
  const outMax = Number(config.outMax ?? 100);

  const mInMin = scope.claimMacro('SCALE_IN_MIN', 'SCALE_IN_MIN');
  const mInMax = scope.claimMacro('SCALE_IN_MAX', 'SCALE_IN_MAX');
  const mOutMin = scope.claimMacro('SCALE_OUT_MIN', 'SCALE_OUT_MIN');
  const mOutMax = scope.claimMacro('SCALE_OUT_MAX', 'SCALE_OUT_MAX');
  const clampFn = scope.claimFn('clampInt', 'clampInt', 'camel');
  const scaleFn = scope.claimFn('scaleLinear', 'scaleLinear', 'camel');

  pushHint(c.defines, hints, `// [Clamp & Scale (${inMin}..${inMax} -> ${outMin}..${outMax})]`, bid);
  pushLine(c.defines, `#define ${mInMin} ${inMin}`, bid);
  pushLine(c.defines, `#define ${mInMax} ${inMax}`, bid);
  pushLine(c.defines, `#define ${mOutMin} ${outMin}`, bid);
  pushLine(c.defines, `#define ${mOutMax} ${outMax}`, bid);

  pushHint(c.helpers, hints, '// [Clamp & Scale] Overflow-safe int32_t linear scaling with div-by-zero guard', bid);
  pushLine(c.helpers, `int32_t ${clampFn}(int32_t val, int32_t lo, int32_t hi) {`, bid);
  pushLine(c.helpers, '  if (val < lo) return lo;', bid);
  pushLine(c.helpers, '  if (val > hi) return hi;', bid);
  pushLine(c.helpers, '  return val;', bid);
  pushLine(c.helpers, '}', bid);
  pushLine(c.helpers, '', bid);
  pushLine(
    c.helpers,
    `int32_t ${scaleFn}(int32_t val, int32_t inMin, int32_t inMax, int32_t outMin, int32_t outMax) {`,
    bid
  );
  pushLine(c.helpers, '  if (inMax == inMin) return outMin;', bid);
  pushLine(c.helpers, '  int32_t scaled = (val - inMin) * (outMax - outMin) / (inMax - inMin) + outMin;', bid);
  pushLine(c.helpers, '  int32_t lo = (outMin < outMax) ? outMin : outMax;', bid);
  pushLine(c.helpers, '  int32_t hi = (outMin < outMax) ? outMax : outMin;', bid);
  pushLine(c.helpers, `  return ${clampFn}(scaled, lo, hi);`, bid);
  pushLine(c.helpers, '}', bid);

  pushHint(
    c.logic,
    hints,
    `// TODO: int32_t pct = ${scaleFn}(rawVal, ${mInMin}, ${mInMax}, ${mOutMin}, ${mOutMax});`,
    bid
  );

  c.exports = [
    { symbol: clampFn, kind: 'fn' },
    { symbol: scaleFn, kind: 'fn' }
  ];
  return c;
}

export function emitCppMovingAverage({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'moving_average');
  const base = cleanIdent(config.name, 'sensorAvg');
  const win = Number(config.windowSize || 8);

  const winMacro = scope.claimMacro(`${toUpperMacro(base, 'AVG')}_WIN`, 'AVG_WIN');
  const bufVar = scope.claimVar(`${base}Buf`, 'avgBuf', 'camel');
  const sumVar = scope.claimVar(`${base}Sum`, 'avgSum', 'camel');
  const idxVar = scope.claimVar(`${base}Idx`, 'avgIdx', 'camel');
  const countVar = scope.claimVar(`${base}Count`, 'avgCount', 'camel');
  const updateFn = scope.claimFn(`update${capFirst(base)}`, 'updateMovingAvg', 'camel');

  pushHint(c.defines, hints, `// [Moving Average Filter (O(1) window N=${win})]`, bid);
  pushLine(c.defines, `#define ${winMacro} ${win}`, bid);

  pushHint(c.globals, hints, `// [Moving Average: ${base}]`, bid);
  pushLine(c.globals, `int16_t ${bufVar}[${winMacro}] = {0};`, bid);
  pushLine(c.globals, `int32_t ${sumVar} = 0;`, bid);
  pushLine(c.globals, `uint8_t ${idxVar} = 0, ${countVar} = 0;`, bid);

  pushHint(c.helpers, hints, `// [Moving Average] O(1) running window update`, bid);
  pushLine(c.helpers, `int16_t ${updateFn}(int16_t rawSample) {`, bid);
  pushLine(c.helpers, `  ${sumVar} -= ${bufVar}[${idxVar}];`, bid);
  pushLine(c.helpers, `  ${bufVar}[${idxVar}] = rawSample;`, bid);
  pushLine(c.helpers, `  ${sumVar} += rawSample;`, bid);
  pushLine(c.helpers, `  ${idxVar} = (${idxVar} + 1) % ${winMacro};`, bid);
  pushLine(c.helpers, `  if (${countVar} < ${winMacro}) ${countVar}++;`, bid);
  pushLine(c.helpers, `  return (int16_t)(${sumVar} / ${countVar});`, bid);
  pushLine(c.helpers, '}', bid);

  pushHint(c.logic, hints, `// TODO: int16_t smooth = ${updateFn}(rawSample);`, bid);

  c.exports = [{ symbol: updateFn, kind: 'fn' }];
  return c;
}

export function emitCppHysteresis({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'hysteresis');
  const base = cleanIdent(config.name, 'alarm');
  const rawHi = Number(config.highTh ?? 600);
  const rawLo = Number(config.lowTh ?? 550);
  const hi = Math.max(rawHi, rawLo);
  const lo = Math.min(rawHi, rawLo);

  const hiMacro = scope.claimMacro(`${toUpperMacro(base, 'HYST')}_HIGH_TH`, 'HYST_HIGH_TH');
  const loMacro = scope.claimMacro(`${toUpperMacro(base, 'HYST')}_LOW_TH`, 'HYST_LOW_TH');
  const activeVar = scope.claimVar(`${base}Active`, 'hystActive', 'camel');
  const updateFn = scope.claimFn(`update${capFirst(base)}Hyst`, 'updateHysteresis', 'camel');

  pushHint(c.defines, hints, `// [Hysteresis Comparator (ON >= ${hi}, OFF <= ${lo})]`, bid);
  pushLine(c.defines, `#define ${hiMacro} ${hi}`, bid);
  pushLine(c.defines, `#define ${loMacro} ${lo}`, bid);

  pushHint(c.globals, hints, `// [Hysteresis state: ${base}]`, bid);
  pushLine(c.globals, `bool ${activeVar} = false;`, bid);

  pushHint(c.helpers, hints, '// [Hysteresis Comparator] Prevents chatter around noisy thresholds', bid);
  pushLine(c.helpers, `bool ${updateFn}(int16_t value) {`, bid);
  pushLine(c.helpers, `  if (!${activeVar} && value >= ${hiMacro}) {`, bid);
  pushLine(c.helpers, `    ${activeVar} = true;`, bid);
  pushLine(c.helpers, `  } else if (${activeVar} && value <= ${loMacro}) {`, bid);
  pushLine(c.helpers, `    ${activeVar} = false;`, bid);
  pushLine(c.helpers, '  }', bid);
  pushLine(c.helpers, `  return ${activeVar};`, bid);
  pushLine(c.helpers, '}', bid);

  pushHint(c.logic, hints, `// TODO: bool triggered = ${updateFn}(sensorValue);`, bid);

  c.exports = [
    { symbol: activeVar, kind: 'var' },
    { symbol: updateFn, kind: 'fn' }
  ];
  return c;
}

export function emitCppSlewRamp({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'slew_ramp');
  const base = cleanIdent(config.name, 'outputRamp');
  const step = Number(config.stepSize || 5);
  const ms = Number(config.intervalMs || 20);

  const stepMacro = scope.claimMacro(`${toUpperMacro(base, 'RAMP')}_MAX_STEP`, 'RAMP_MAX_STEP');
  const msMacro = scope.claimMacro(`${toUpperMacro(base, 'RAMP')}_INTERVAL_MS`, 'RAMP_INTERVAL_MS');
  const curVar = scope.claimVar(`${base}Current`, 'rampCurrent', 'camel');
  const tgtVar = scope.claimVar(`${base}Target`, 'rampTarget', 'camel');
  const lastVar = scope.claimVar(`last${capFirst(base)}Time`, 'lastRampTime', 'camel');

  pushHint(c.defines, hints, `// [Slew-Rate Ramp (±${step} per ${ms} ms)]`, bid);
  pushLine(c.defines, `#define ${stepMacro} ${step}`, bid);
  pushLine(c.defines, `#define ${msMacro} ${ms}`, bid);

  pushHint(c.globals, hints, `// [Slew-Rate Ramp: ${base}]`, bid);
  pushLine(c.globals, `int16_t ${curVar} = 0;`, bid);
  pushLine(c.globals, `int16_t ${tgtVar} = 0;`, bid);
  pushLine(c.globals, `unsigned long ${lastVar} = 0;`, bid);

  pushHint(c.logic, hints, `// [Slew-Rate Ramp: smooth transition without sudden jumps]`, bid);
  pushLine(c.logic, `if (millis() - ${lastVar} >= ${msMacro}) {`, bid);
  pushLine(c.logic, `  ${lastVar} = millis();`, bid);
  pushLine(c.logic, `  if (${curVar} < ${tgtVar}) {`, bid);
  pushLine(c.logic, `    ${curVar} = (${tgtVar} - ${curVar} > ${stepMacro}) ? (${curVar} + ${stepMacro}) : ${tgtVar};`, bid);
  pushLine(c.logic, `  } else if (${curVar} > ${tgtVar}) {`, bid);
  pushLine(c.logic, `    ${curVar} = (${curVar} - ${tgtVar} > ${stepMacro}) ? (${curVar} - ${stepMacro}) : ${tgtVar};`, bid);
  pushLine(c.logic, '  }', bid);
  pushLine(c.logic, '}', bid);

  c.exports = [
    { symbol: curVar, kind: 'var' },
    { symbol: tgtVar, kind: 'var' }
  ];
  return c;
}

export function emitCppTelemetry({ instance, config, ctx, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'telemetry');
  const ms = Number(config.intervalMs || 250);
  const format = config.format === 'log' ? 'log' : 'plotter';
  const macro = scope.claimMacro('TELEMETRY_INTERVAL_MS', 'TELEMETRY_INTERVAL_MS');
  const lastVar = scope.claimVar('lastTelemetryTime', 'lastTelemetryTime', 'camel');
  const isAvr = ctx.board.mcu === 'atmega328p';
  const strLit = (s: string): string => (isAvr ? `F("${s}")` : `"${s}"`);

  pushHint(c.globals, hints, `// [Telemetry & Plotter Tick (${ms} ms, ${format})]`, bid);
  pushLine(c.globals, `const uint16_t ${macro} = ${ms};`, bid);
  pushLine(c.globals, `unsigned long ${lastVar} = 0;`, bid);

  pushHint(c.output, hints, `// [Telemetry & Plotter Tick (${format})]`, bid);
  pushLine(c.output, `if (millis() - ${lastVar} >= ${macro}) {`, bid);
  pushLine(c.output, `  ${lastVar} = millis();`, bid);
  if (format === 'plotter') {
    pushHint(c.output, hints, '  // TODO: Replace 0 with live sensor values for Device Workspace Plotter', bid);
    pushLine(c.output, `  Serial.print(${strLit('val1:')});`, bid);
    pushLine(c.output, '  Serial.print(0);', bid);
    pushLine(c.output, `  Serial.print(${strLit(',val2:')});`, bid);
    pushLine(c.output, '  Serial.println(0);', bid);
  } else {
    pushHint(c.output, hints, '  // TODO: Print concise status values without flooding Serial', bid);
    pushLine(c.output, `  Serial.println(${strLit('status: ok')});`, bid);
  }
  pushLine(c.output, '}', bid);

  return c;
}

export function emitCppStatusCodes({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'status_codes');
  const codes = parseUpperList(config.codes, ['OK', 'TIMEOUT', 'RANGE', 'BUS'], 8);
  const macros = codes.map((code) => scope.claimMacro(`ERR_${code}`, 'ERR_CODE'));
  const errVar = scope.claimVar('lastError', 'lastError', 'camel');

  pushHint(c.defines, hints, '// [Procedural Status & Error Codes]', bid);
  macros.forEach((m, idx) => {
    pushLine(c.defines, `#define ${m} ${idx}`, bid);
  });

  pushHint(c.globals, hints, '// [Status Code Tracker]', bid);
  pushLine(c.globals, `uint8_t ${errVar} = ${macros[0]};`, bid);

  pushHint(c.logic, hints, '// [Status Code Check]', bid);
  pushLine(c.logic, `if (${errVar} != ${macros[0]}) {`, bid);
  pushHint(c.logic, hints, `  // TODO: Handle fault code (${errVar}) and reset to ${macros[0]} after recovery`, bid);
  pushLine(c.logic, '}', bid);

  c.exports = [
    { symbol: errVar, kind: 'var' },
    ...macros.map((m) => ({ symbol: m, kind: 'macro' as const }))
  ];
  return c;
}

export function emitCppSafetyGuard({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'safety_guard');
  const armedVar = scope.claimVar(String(config.varName || 'outputArmed'), 'outputArmed', 'camel');
  const timeoutMs = Number(config.timeoutMs || 0);

  pushHint(c.globals, hints, '// [Safety Interlock Guard (fail-safe default: disarmed)]', bid);
  pushLine(c.globals, `bool ${armedVar} = false;`, bid);

  if (timeoutMs > 0) {
    const macro = scope.claimMacro(`${toUpperMacro(armedVar, 'GUARD')}_TIMEOUT_MS`, 'GUARD_TIMEOUT_MS');
    const armTimeVar = scope.claimVar(`${armedVar}Time`, 'guardArmTime', 'camel');
    pushLine(c.globals, `const uint16_t ${macro} = ${timeoutMs};`, bid);
    pushLine(c.globals, `unsigned long ${armTimeVar} = 0;`, bid);

    pushHint(c.logic, hints, `// [Safety Interlock Guard (auto-disarm after ${timeoutMs} ms)]`, bid);
    pushLine(c.logic, `if (${armedVar} && millis() - ${armTimeVar} >= ${macro}) {`, bid);
    pushLine(c.logic, `  ${armedVar} = false;`, bid);
    pushLine(c.logic, '}', bid);
  } else {
    pushHint(c.logic, hints, '// [Safety Interlock Guard]', bid);
  }

  pushLine(c.logic, `if (${armedVar}) {`, bid);
  pushHint(c.logic, hints, '  // TODO: Drive critical actuators or outputs only while armed', bid);
  pushLine(c.logic, '}', bid);

  c.exports = [{ symbol: armedVar, kind: 'var', description: 'Fail-safe output enable interlock' }];
  return c;
}
