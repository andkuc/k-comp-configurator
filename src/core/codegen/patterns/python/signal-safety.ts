// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// MicroPython Structure Pattern Emitters — Signals, Control, Output, Diagnostics & Safety
import type { PatternContribution } from '../../../../types';
import { parseUpperList, toSnakeIdent, toUpperMacro } from '../../../patterns';
import {
  createEmptyContribution,
  pushHint,
  pushLine,
  type PatternEmitArgs
} from '../assembler';

export function emitPyMapClamp({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'map_clamp');
  const inMin = Number(config.inMin ?? 0);
  const inMax = Number(config.inMax ?? 4095);
  const outMin = Number(config.outMin ?? 0);
  const outMax = Number(config.outMax ?? 100);

  const mInMin = scope.claimMacro('SCALE_IN_MIN', 'SCALE_IN_MIN');
  const mInMax = scope.claimMacro('SCALE_IN_MAX', 'SCALE_IN_MAX');
  const mOutMin = scope.claimMacro('SCALE_OUT_MIN', 'SCALE_OUT_MIN');
  const mOutMax = scope.claimMacro('SCALE_OUT_MAX', 'SCALE_OUT_MAX');
  const clampFn = scope.claimFn('clamp_val', 'clamp_val', 'snake');
  const scaleFn = scope.claimFn('scale_linear', 'scale_linear', 'snake');

  pushHint(c.defines, hints, `# [Clamp & Scale (${inMin}..${inMax} -> ${outMin}..${outMax})]`, bid);
  pushLine(c.defines, `${mInMin} = ${inMin}`, bid);
  pushLine(c.defines, `${mInMax} = ${inMax}`, bid);
  pushLine(c.defines, `${mOutMin} = ${outMin}`, bid);
  pushLine(c.defines, `${mOutMax} = ${outMax}`, bid);

  pushHint(c.helpers, hints, '# [Clamp & Scale] Linear scaling with div-by-zero & range clamp guard', bid);
  pushLine(c.helpers, `def ${clampFn}(val, lo, hi):`, bid);
  pushLine(c.helpers, '    if val < lo:', bid);
  pushLine(c.helpers, '        return lo', bid);
  pushLine(c.helpers, '    if val > hi:', bid);
  pushLine(c.helpers, '        return hi', bid);
  pushLine(c.helpers, '    return val', bid);
  pushLine(c.helpers, '', bid);
  pushLine(c.helpers, `def ${scaleFn}(val, in_min, in_max, out_min, out_max):`, bid);
  pushLine(c.helpers, '    if in_max == in_min:', bid);
  pushLine(c.helpers, '        return out_min', bid);
  pushLine(c.helpers, '    scaled = (val - in_min) * (out_max - out_min) // (in_max - in_min) + out_min', bid);
  pushLine(c.helpers, '    lo = out_min if out_min < out_max else out_max', bid);
  pushLine(c.helpers, '    hi = out_max if out_min < out_max else out_min', bid);
  pushLine(c.helpers, `    return ${clampFn}(scaled, lo, hi)`, bid);

  pushHint(c.logic, hints, `# TODO: pct = ${scaleFn}(raw_val, ${mInMin}, ${mInMax}, ${mOutMin}, ${mOutMax})`, bid);

  c.exports = [
    { symbol: clampFn, kind: 'fn' },
    { symbol: scaleFn, kind: 'fn' }
  ];
  return c;
}

export function emitPyMovingAverage({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'moving_average');
  const base = toSnakeIdent(config.name, 'sensor_avg');
  const win = Number(config.windowSize || 8);

  const winConst = scope.claimMacro(`${toUpperMacro(base, 'AVG')}_WIN`, 'AVG_WIN');
  const bufVar = scope.claimVar(`${base}_buf`, 'avg_buf', 'snake');
  const sumVar = scope.claimVar(`${base}_sum`, 'avg_sum', 'snake');
  const idxVar = scope.claimVar(`${base}_idx`, 'avg_idx', 'snake');
  const countVar = scope.claimVar(`${base}_count`, 'avg_count', 'snake');
  const updateFn = scope.claimFn(`update_${base}`, 'update_moving_avg', 'snake');

  pushHint(c.defines, hints, `# [Moving Average Filter (O(1) window N=${win})]`, bid);
  pushLine(c.defines, `${winConst} = ${win}`, bid);

  pushHint(c.globals, hints, `# [Moving Average: ${base}]`, bid);
  pushLine(c.globals, `${bufVar} = [0] * ${winConst}`, bid);
  pushLine(c.globals, `${sumVar} = 0`, bid);
  pushLine(c.globals, `${idxVar} = 0`, bid);
  pushLine(c.globals, `${countVar} = 0`, bid);

  pushHint(c.helpers, hints, '# [Moving Average] O(1) running window update', bid);
  pushLine(c.helpers, `def ${updateFn}(raw_sample):`, bid);
  pushLine(c.helpers, `    global ${sumVar}, ${idxVar}, ${countVar}`, bid);
  pushLine(c.helpers, `    ${sumVar} -= ${bufVar}[${idxVar}]`, bid);
  pushLine(c.helpers, `    ${bufVar}[${idxVar}] = raw_sample`, bid);
  pushLine(c.helpers, `    ${sumVar} += raw_sample`, bid);
  pushLine(c.helpers, `    ${idxVar} = (${idxVar} + 1) % ${winConst}`, bid);
  pushLine(c.helpers, `    if ${countVar} < ${winConst}:`, bid);
  pushLine(c.helpers, `        ${countVar} += 1`, bid);
  pushLine(c.helpers, `    return ${sumVar} // ${countVar}`, bid);

  pushHint(c.logic, hints, `# TODO: smooth = ${updateFn}(raw_sample)`, bid);

  c.exports = [{ symbol: updateFn, kind: 'fn' }];
  return c;
}

export function emitPyHysteresis({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'hysteresis');
  const base = toSnakeIdent(config.name, 'alarm');
  const rawHi = Number(config.highTh ?? 2400);
  const rawLo = Number(config.lowTh ?? 2200);
  const hi = Math.max(rawHi, rawLo);
  const lo = Math.min(rawHi, rawLo);

  const hiConst = scope.claimMacro(`${toUpperMacro(base, 'HYST')}_HIGH_TH`, 'HYST_HIGH_TH');
  const loConst = scope.claimMacro(`${toUpperMacro(base, 'HYST')}_LOW_TH`, 'HYST_LOW_TH');
  const activeVar = scope.claimVar(`${base}_active`, 'hyst_active', 'snake');
  const updateFn = scope.claimFn(`update_${base}_hyst`, 'update_hysteresis', 'snake');

  pushHint(c.defines, hints, `# [Hysteresis Comparator (ON >= ${hi}, OFF <= ${lo})]`, bid);
  pushLine(c.defines, `${hiConst} = ${hi}`, bid);
  pushLine(c.defines, `${loConst} = ${lo}`, bid);

  pushHint(c.globals, hints, `# [Hysteresis state: ${base}]`, bid);
  pushLine(c.globals, `${activeVar} = False`, bid);

  pushHint(c.helpers, hints, '# [Hysteresis Comparator] Prevents chatter around noisy thresholds', bid);
  pushLine(c.helpers, `def ${updateFn}(value):`, bid);
  pushLine(c.helpers, `    global ${activeVar}`, bid);
  pushLine(c.helpers, `    if not ${activeVar} and value >= ${hiConst}:`, bid);
  pushLine(c.helpers, `        ${activeVar} = True`, bid);
  pushLine(c.helpers, `    elif ${activeVar} and value <= ${loConst}:`, bid);
  pushLine(c.helpers, `        ${activeVar} = False`, bid);
  pushLine(c.helpers, `    return ${activeVar}`, bid);

  pushHint(c.logic, hints, `# TODO: triggered = ${updateFn}(sensor_value)`, bid);

  c.exports = [
    { symbol: activeVar, kind: 'var' },
    { symbol: updateFn, kind: 'fn' }
  ];
  return c;
}

export function emitPySlewRamp({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'slew_ramp');
  const base = toSnakeIdent(config.name, 'output_ramp');
  const step = Number(config.stepSize || 5);
  const ms = Number(config.intervalMs || 20);

  const stepConst = scope.claimMacro(`${toUpperMacro(base, 'RAMP')}_MAX_STEP`, 'RAMP_MAX_STEP');
  const msConst = scope.claimMacro(`${toUpperMacro(base, 'RAMP')}_INTERVAL_MS`, 'RAMP_INTERVAL_MS');
  const curVar = scope.claimVar(`${base}_current`, 'ramp_current', 'snake');
  const tgtVar = scope.claimVar(`${base}_target`, 'ramp_target', 'snake');
  const lastVar = scope.claimVar(`last_${base}_ms`, 'last_ramp_ms', 'snake');

  pushHint(c.defines, hints, `# [Slew-Rate Ramp (±${step} per ${ms} ms)]`, bid);
  pushLine(c.defines, `${stepConst} = ${step}`, bid);
  pushLine(c.defines, `${msConst} = ${ms}`, bid);

  pushHint(c.globals, hints, `# [Slew-Rate Ramp: ${base}]`, bid);
  pushLine(c.globals, `${curVar} = 0`, bid);
  pushLine(c.globals, `${tgtVar} = 0`, bid);
  pushLine(c.globals, `${lastVar} = 0`, bid);

  pushLine(c.setup, `${lastVar} = time.ticks_ms()`, bid);

  pushHint(c.logic, hints, '# [Slew-Rate Ramp: smooth transition without sudden jumps]', bid);
  pushLine(c.logic, `if time.ticks_diff(now, ${lastVar}) >= ${msConst}:`, bid);
  pushLine(c.logic, `    ${lastVar} = now`, bid);
  pushLine(c.logic, `    if ${curVar} < ${tgtVar}:`, bid);
  pushLine(c.logic, `        ${curVar} = min(${tgtVar}, ${curVar} + ${stepConst})`, bid);
  pushLine(c.logic, `    elif ${curVar} > ${tgtVar}:`, bid);
  pushLine(c.logic, `        ${curVar} = max(${tgtVar}, ${curVar} - ${stepConst})`, bid);

  c.pythonMeta = {
    stdImports: ['time'],
    setupGlobals: [lastVar],
    logicGlobals: [curVar, lastVar],
    needsLogicNow: true
  };
  c.exports = [
    { symbol: curVar, kind: 'var' },
    { symbol: tgtVar, kind: 'var' }
  ];
  return c;
}

export function emitPyTelemetry({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'telemetry');
  const ms = Number(config.intervalMs || 250);
  const format = config.format === 'log' ? 'log' : 'plotter';
  const constName = scope.claimMacro('TELEMETRY_INTERVAL_MS', 'TELEMETRY_INTERVAL_MS');
  const lastVar = scope.claimVar('last_telemetry_ms', 'last_telemetry_ms', 'snake');

  pushHint(c.defines, hints, `# [Telemetry & Plotter Tick (${ms} ms, ${format})]`, bid);
  pushLine(c.defines, `${constName} = ${ms}`, bid);
  pushLine(c.globals, `${lastVar} = 0`, bid);
  pushLine(c.setup, `${lastVar} = time.ticks_ms()`, bid);

  pushHint(c.output, hints, `# [Telemetry & Plotter Tick (${format})]`, bid);
  pushLine(c.output, 'now_tel = time.ticks_ms()', bid);
  pushLine(c.output, `if time.ticks_diff(now_tel, ${lastVar}) >= ${constName}:`, bid);
  pushLine(c.output, `    ${lastVar} = now_tel`, bid);
  if (format === 'plotter') {
    pushHint(c.output, hints, '    # TODO: Replace 0 with live sensor values for Device Workspace Plotter', bid);
    pushLine(c.output, '    print(f"val1:{0},val2:{0}")', bid);
  } else {
    pushHint(c.output, hints, '    # TODO: Print concise status output without flooding REPL', bid);
    pushLine(c.output, '    print("status: ok")', bid);
  }

  c.pythonMeta = {
    stdImports: ['time'],
    setupGlobals: [lastVar],
    outputGlobals: [lastVar]
  };
  return c;
}

export function emitPyStatusCodes({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'status_codes');
  const codes = parseUpperList(config.codes, ['OK', 'TIMEOUT', 'RANGE', 'BUS'], 8);
  const consts = codes.map((code) => scope.claimMacro(`ERR_${code}`, 'ERR_CODE'));
  const errVar = scope.claimVar('last_error', 'last_error', 'snake');

  pushHint(c.defines, hints, '# [Procedural Status & Error Codes]', bid);
  consts.forEach((cn, idx) => {
    pushLine(c.defines, `${cn} = ${idx}`, bid);
  });

  pushHint(c.globals, hints, '# [Status Code Tracker]', bid);
  pushLine(c.globals, `${errVar} = ${consts[0]}`, bid);

  pushHint(c.logic, hints, '# [Status Code Check]', bid);
  pushLine(c.logic, `if ${errVar} != ${consts[0]}:`, bid);
  pushHint(c.logic, hints, `    # TODO: Handle fault code (${errVar}) and reset to ${consts[0]} after recovery`, bid);
  pushLine(c.logic, '    pass', bid);

  c.exports = [
    { symbol: errVar, kind: 'var' },
    ...consts.map((cn) => ({ symbol: cn, kind: 'macro' as const }))
  ];
  return c;
}

export function emitPySafetyGuard({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'safety_guard');
  const armedVar = scope.claimVar(String(config.varName || 'output_armed'), 'output_armed', 'snake');
  const timeoutMs = Number(config.timeoutMs || 0);

  pushHint(c.globals, hints, '# [Safety Interlock Guard (fail-safe default: disarmed)]', bid);
  pushLine(c.globals, `${armedVar} = False`, bid);

  if (timeoutMs > 0) {
    const constName = scope.claimMacro(`${toUpperMacro(armedVar, 'GUARD')}_TIMEOUT_MS`, 'GUARD_TIMEOUT_MS');
    const armTimeVar = scope.claimVar(`${armedVar}_ms`, 'guard_arm_ms', 'snake');
    pushLine(c.defines, `${constName} = ${timeoutMs}`, bid);
    pushLine(c.globals, `${armTimeVar} = 0`, bid);
    pushLine(c.setup, `${armTimeVar} = time.ticks_ms()`, bid);

    pushHint(c.logic, hints, `# [Safety Interlock Guard (auto-disarm after ${timeoutMs} ms)]`, bid);
    pushLine(c.logic, `if ${armedVar} and time.ticks_diff(now, ${armTimeVar}) >= ${constName}:`, bid);
    pushLine(c.logic, `    ${armedVar} = False`, bid);

    c.pythonMeta = {
      stdImports: ['time'],
      setupGlobals: [armTimeVar],
      logicGlobals: [armedVar],
      needsLogicNow: true
    };
  } else {
    pushHint(c.logic, hints, '# [Safety Interlock Guard]', bid);
  }

  pushLine(c.logic, `if ${armedVar}:`, bid);
  pushHint(c.logic, hints, '    # TODO: Drive critical actuators or outputs only while armed', bid);
  pushLine(c.logic, '    pass', bid);

  c.exports = [{ symbol: armedVar, kind: 'var' }];
  return c;
}
