// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// C/C++ emitter of the battery monitor: measure the divider once per second and warn on the OLED or the serial monitor
import type { BatteryMonitor, BoardProfile, PatternContribution, PatternEvalContext, SketchLine } from '../../../../types';
import { formatOhm } from '../../../format-ohm';
import { batteryWarnV } from '../../../patterns';
import { boardPinToMcuExpr } from '../../../selftest';
import { claimNames, createEmptyContribution, pushHint, pushLine as pushRaw, type PatternEmitArgs } from '../assembler';

/** Once the warning is on, the battery has to recover by this much. Otherwise it would flicker with every load change. */
const RECOVER_V = 0.3;

/** `analogRead()` compares with the rail there, so a sinking rail has to be measured against the chip's own reference. */
function hasRailCheck(board: BoardProfile): boolean {
  return board.mcu.adcMaxV === undefined && board.mcu.id === 'atmega328p';
}

type Display = 'full' | 'paged' | 'none';

/** The grid engine redraws the whole display in every loop, so a second picture would only flicker. */
function findDisplay(ctx: PatternEvalContext): Display {
  const hasDriver = ctx.driverPack?.drivers.some((d) => d.driverId === 'oled');
  if (ctx.codeProfile !== 'board-driver-cpp' || !hasDriver || !ctx.activeOnboardIds.has('onboard_oled')) return 'none';
  if (ctx.existingInstances.some((b) => b.type === 'kcomp_oled_grid')) return 'none';
  return ctx.onboardVariants.onboard_oled === 'paged' ? 'paged' : 'full';
}

function readLines(board: BoardProfile, m: BatteryMonitor): string[] {
  const scale = `BATTERY_RATIO${m.dropV > 0 ? ' + BATTERY_DROP_V' : ''}`;
  if (board.mcu.adcMaxV !== undefined) {
    return [
      'float readBatteryVolts() {',
      '  uint32_t sumMv = 0;',
      '  for (uint8_t i = 0; i < 16; i++) sumMv += analogReadMilliVolts(BATTERY_PIN);',
      `  return sumMv / 16000.0f * ${scale};`,
      '}'
    ];
  }
  const ref = board.mcu.adcRefV.toFixed(1);
  const steps = `${1 << board.mcu.adcBits}.0f`;
  const rail = hasRailCheck(board)
    ? [
        '  float railV = readRailVolts();',
        `  if (railV > ${(board.mcu.adcRefV * 0.84).toFixed(1)}f) railV = ${ref}f;`
      ]
    : [`  const float railV = ${ref}f;`];
  return [
    'float readBatteryVolts() {',
    ...rail,
    '  analogRead(BATTERY_PIN);',
    '  uint16_t sum = 0;',
    '  for (uint8_t i = 0; i < 16; i++) sum += analogRead(BATTERY_PIN);',
    `  return sum / 16.0f / ${steps} * railV * ${scale};`,
    '}'
  ];
}

const RAIL_LINES = [
  'float readRailVolts() {',
  '  ADMUX = bit(REFS0) | bit(MUX3) | bit(MUX2) | bit(MUX1);',
  '  delay(2);',
  '  ADCSRA |= bit(ADSC);',
  '  while (bit_is_set(ADCSRA, ADSC)) {}',
  '  return 1.1f * 1024.0f / ADC;',
  '}'
];

function drawLines(display: 'full' | 'paged'): string[] {
  const text = [
    'if (batteryLow) {',
    '  setCursor(22, 10);',
    '  printText("BATTERY", OLED_COLOR_WHITE, OLED_TEXT_LARGE);',
    '  setCursor(4, 38);',
    '  printText(text, OLED_COLOR_WHITE, OLED_TEXT_LARGE);',
    '}'
  ];
  const frame = display === 'paged' ? ['firstPage();', 'do {', ...text.map((l) => `  ${l}`), '} while (nextPage());'] : ['clearDisplay();', ...text, 'updateDisplay();'];
  return ['void drawBatteryWarning() {', '  char text[12] = "LOW ";', '  dtostrf(batteryVolts, 3, 1, text + 4);', '  strcat(text, " V");', ...frame.map((l) => `  ${l}`), '}'];
}

const NAMES = {
  macros: ['BATTERY_PIN', 'BATTERY_RATIO', 'BATTERY_DROP_V', 'BATTERY_WARN_V', 'BATTERY_PRESENT_V'],
  vars: ['lastBatteryTime', 'batteryVolts', 'batteryUpdated', 'batteryLow', 'batteryShown'],
  fns: ['readRailVolts', 'readBatteryVolts', 'drawBatteryWarning']
};

export function emitCppBatteryMonitor({ instance, config, ctx, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'battery_monitor');
  const m = ctx.batteryMonitor;
  const pin = m && boardPinToMcuExpr(m.pinId, ctx.board);
  if (!m || !pin) {
    pushHint(c.input, hints, '// [Battery Monitor] No divider from the battery to an analog pin: nothing to measure', bid);
    return c;
  }
  const display = findDisplay(ctx);
  const named = claimNames(scope, 'camel', NAMES);
  const pushLine = (target: SketchLine[], text: string, blockId: string): void => pushRaw(target, named(text), blockId);
  const note = (text: string): string => (hints ? `  // ${text}` : '');

  pushHint(c.defines, hints, `// [Battery Monitor: ${m.pinId} through ${formatOhm(m.r1Ohm)} and ${formatOhm(m.r2Ohm)}]`, bid);
  pushLine(c.defines, `#define BATTERY_PIN ${pin}`, bid);
  pushLine(c.defines, `#define BATTERY_RATIO ${m.ratio.toFixed(3)}f${note('(R1 + R2) / R2')}`, bid);
  if (m.dropV > 0) pushLine(c.defines, `#define BATTERY_DROP_V ${m.dropV.toFixed(2)}f${note('lost in the diode before the divider')}`, bid);
  pushLine(c.defines, `#define BATTERY_WARN_V ${batteryWarnV(config, m).toFixed(1)}f${note('below this the supply gets weak')}`, bid);
  pushLine(c.defines, `#define BATTERY_PRESENT_V ${m.presentV.toFixed(1)}f${note('below this there is no battery, e.g. on USB')}`, bid);

  pushHint(c.globals, hints, '// [Battery Monitor]', bid);
  pushLine(c.globals, 'unsigned long lastBatteryTime = 0;', bid);
  pushLine(c.globals, 'float batteryVolts = 0.0f;', bid);
  pushLine(c.globals, 'bool batteryUpdated = false;', bid);
  pushLine(c.globals, 'bool batteryLow = false;', bid);
  if (display !== 'none') pushLine(c.globals, 'bool batteryShown = false;', bid);

  if (hasRailCheck(ctx.board)) {
    pushHint(c.helpers, hints, '// [Battery Monitor] Measures 5 V against the 1.1 V reference of the chip (about 10 % accurate)', bid);
    for (const l of RAIL_LINES) pushLine(c.helpers, l, bid);
    pushLine(c.helpers, '', bid);
    pushHint(c.helpers, hints, '// analogRead() compares with 5 V: when 5 V sinks, the readings get too high', bid);
  } else {
    pushHint(c.helpers, hints, '// [Battery Monitor] Mean of 16 readings, calculated back to the battery', bid);
  }
  for (const l of readLines(ctx.board, m)) pushLine(c.helpers, l, bid);
  if (display !== 'none') {
    pushLine(c.helpers, '', bid);
    for (const l of drawLines(display)) pushLine(c.helpers, l, bid);
  }

  pushHint(c.input, hints, '// [Battery Monitor] One measurement per second', bid);
  pushLine(c.input, 'batteryUpdated = millis() - lastBatteryTime >= 1000;', bid);
  pushLine(c.input, 'if (batteryUpdated) {', bid);
  pushLine(c.input, '  lastBatteryTime = millis();', bid);
  pushLine(c.input, '  batteryVolts = readBatteryVolts();', bid);
  pushLine(c.input, '}', bid);

  pushHint(c.logic, hints, `// [Battery Monitor] The warning ends when the battery is ${RECOVER_V} V above the limit again`, bid);
  pushLine(c.logic, 'if (batteryUpdated) {', bid);
  pushLine(c.logic, `  float limit = batteryLow ? BATTERY_WARN_V + ${RECOVER_V}f : BATTERY_WARN_V;`, bid);
  pushLine(c.logic, '  batteryLow = batteryVolts > BATTERY_PRESENT_V && batteryVolts < limit;', bid);
  pushLine(c.logic, '}', bid);

  pushHint(c.output, hints, '// [Battery Monitor]', bid);
  if (display === 'none') {
    const isAvr = ctx.board.mcu.family === 'avr';
    const lit = (s: string): string => (isAvr ? `F("${s}")` : `"${s}"`);
    pushLine(c.output, 'if (batteryUpdated && batteryLow) {', bid);
    pushLine(c.output, `  Serial.print(${lit('Battery low: ')});`, bid);
    pushLine(c.output, '  Serial.print(batteryVolts, 1);', bid);
    pushLine(c.output, `  Serial.println(${lit(' V')});`, bid);
    pushLine(c.output, '}', bid);
  } else {
    pushHint(c.output, hints, '// The warning takes the whole display: draw your own picture only while batteryLow is false', bid);
    pushLine(c.output, 'if (batteryUpdated && (batteryLow || batteryShown)) {', bid);
    pushLine(c.output, '  drawBatteryWarning();', bid);
    pushLine(c.output, '  batteryShown = batteryLow;', bid);
    pushLine(c.output, '}', bid);
  }

  c.exports = [
    { symbol: named('batteryVolts'), kind: 'var' },
    { symbol: named('batteryLow'), kind: 'var' }
  ];
  return c;
}
