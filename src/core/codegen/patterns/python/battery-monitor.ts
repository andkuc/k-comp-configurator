// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// MicroPython emitter of the battery monitor: measure the divider once per second and warn on the console
import type { PatternContribution, SketchLine } from '../../../../types';
import { formatOhm } from '../../../format-ohm';
import { batteryWarnV } from '../../../patterns';
import { boardPinToMcuExpr } from '../../../selftest';
import { claimNames, createEmptyContribution, pushHint, pushLine as pushRaw, type PatternEmitArgs } from '../assembler';

const NAMES = {
  macros: ['BATTERY_PIN', 'BATTERY_RATIO', 'BATTERY_DROP_V', 'BATTERY_WARN_V', 'BATTERY_PRESENT_V'],
  vars: ['battery_adc', 'last_battery_ms', 'battery_volts', 'battery_updated', 'battery_low'],
  fns: ['read_battery_volts']
};

export function emitPyBatteryMonitor({ instance, config, ctx, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'battery_monitor');
  const m = ctx.batteryMonitor;
  const pin = m && boardPinToMcuExpr(m.pinId, ctx.board);
  if (!m || !pin) {
    pushHint(c.input, hints, '# [Battery Monitor] No divider from the battery to an analog pin: nothing to measure', bid);
    return c;
  }
  const named = claimNames(scope, 'snake', NAMES);
  const pushLine = (target: SketchLine[], text: string, blockId: string): void => pushRaw(target, named(text), blockId);
  const note = (text: string): string => (hints ? `  # ${text}` : '');

  pushHint(c.defines, hints, `# [Battery Monitor: ${m.pinId} through ${formatOhm(m.r1Ohm)} and ${formatOhm(m.r2Ohm)}]`, bid);
  pushLine(c.defines, `BATTERY_PIN = ${pin}`, bid);
  pushLine(c.defines, `BATTERY_RATIO = ${m.ratio.toFixed(3)}${note('(R1 + R2) / R2')}`, bid);
  if (m.dropV > 0) pushLine(c.defines, `BATTERY_DROP_V = ${m.dropV.toFixed(2)}${note('lost in the diode before the divider')}`, bid);
  pushLine(c.defines, `BATTERY_WARN_V = ${batteryWarnV(config, m).toFixed(1)}${note('below this the supply gets weak')}`, bid);
  pushLine(c.defines, `BATTERY_PRESENT_V = ${m.presentV.toFixed(1)}${note('below this there is no battery, e.g. on USB')}`, bid);

  pushLine(c.globals, 'battery_adc = ADC(Pin(BATTERY_PIN), atten=ADC.ATTN_11DB)', bid);
  pushLine(c.globals, 'last_battery_ms = 0', bid);
  pushLine(c.globals, 'battery_volts = 0.0', bid);
  pushLine(c.globals, 'battery_updated = False', bid);
  pushLine(c.globals, 'battery_low = False', bid);

  pushHint(c.helpers, hints, '# [Battery Monitor] Mean of 16 readings, calculated back to the battery', bid);
  pushLine(c.helpers, 'def read_battery_volts():', bid);
  pushLine(c.helpers, '    total_uv = sum(battery_adc.read_uv() for _ in range(16))', bid);
  pushLine(c.helpers, `    return total_uv / 16_000_000 * BATTERY_RATIO${m.dropV > 0 ? ' + BATTERY_DROP_V' : ''}`, bid);

  pushHint(c.input, hints, '# [Battery Monitor] One measurement per second', bid);
  pushLine(c.input, 'now_battery = time.ticks_ms()', bid);
  pushLine(c.input, 'battery_updated = time.ticks_diff(now_battery, last_battery_ms) >= 1000', bid);
  pushLine(c.input, 'if battery_updated:', bid);
  pushLine(c.input, '    last_battery_ms = now_battery', bid);
  pushLine(c.input, '    battery_volts = read_battery_volts()', bid);

  pushHint(c.logic, hints, '# [Battery Monitor] The warning ends when the battery is 0.3 V above the limit again', bid);
  pushLine(c.logic, 'if battery_updated:', bid);
  pushLine(c.logic, '    limit = BATTERY_WARN_V + 0.3 if battery_low else BATTERY_WARN_V', bid);
  pushLine(c.logic, '    battery_low = BATTERY_PRESENT_V < battery_volts < limit', bid);

  pushHint(c.output, hints, '# [Battery Monitor]', bid);
  pushLine(c.output, 'if battery_updated and battery_low:', bid);
  pushLine(c.output, '    print(f"Battery low: {battery_volts:.1f} V")', bid);

  c.pythonMeta = {
    machineImports: ['Pin', 'ADC'],
    stdImports: ['time'],
    inputGlobals: ['last_battery_ms', 'battery_volts', 'battery_updated'].map(named),
    logicGlobals: [named('battery_low')]
  };
  c.exports = [
    { symbol: named('battery_volts'), kind: 'var' },
    { symbol: named('battery_low'), kind: 'var' }
  ];
  return c;
}
