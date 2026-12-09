// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// C/C++ Structure Pattern Emitters — Input, Interrupts, Protocols & Data Structures
import type { PatternContribution } from '../../../../types';
import {
  capFirst,
  cleanIdent,
  parseCharList,
  parseIntList,
  resolveBoardPinNumber,
  resolveParserSource,
  toUpperMacro
} from '../../../patterns';
import {
  createEmptyContribution,
  pushHint,
  pushLine,
  type PatternEmitArgs
} from '../assembler';

export function emitCppPinInterrupt({ instance, config, ctx, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'pin_interrupt');
  const base = cleanIdent(config.name, 'irqEvent');
  const pinNum = resolveBoardPinNumber(config.pin, ctx);
  const edge = String(config.edge || 'FALLING');
  const isCounter = config.mode === 'counter';
  const isEsp32 = ctx.board.mcu.family === 'esp32';

  const pinMacro = scope.claimMacro(`${toUpperMacro(base, 'IRQ')}_PIN`, 'IRQ_PIN');
  const isrFn = scope.claimFn(`on${capFirst(base)}Isr`, 'onIrqIsr', 'camel');
  const stateVar = scope.claimVar(isCounter ? `${base}Count` : `${base}Flag`, isCounter ? 'irqCount' : 'irqFlag', 'camel');

  pushHint(c.defines, hints, `// [Pin Interrupt (ISR): ${base} on ${String(config.pin || pinNum)} (${edge})]`, bid);
  pushLine(c.defines, `#define ${pinMacro} ${pinNum}`, bid);

  pushHint(c.globals, hints, `// [Pin Interrupt (ISR): ${isCounter ? 'volatile 16-bit counter' : 'volatile flag'}]`, bid);
  pushLine(c.globals, isCounter ? `volatile uint16_t ${stateVar} = 0;` : `volatile bool ${stateVar} = false;`, bid);

  pushHint(c.isr, hints, `// [ISR] Keep minimal: no Serial.print(), no delay(), no I2C inside ISR!`, bid);
  pushLine(c.isr, isEsp32 ? `void IRAM_ATTR ${isrFn}() {` : `void ${isrFn}() {`, bid);
  pushLine(c.isr, isCounter ? `  ${stateVar}++;` : `  ${stateVar} = true;`, bid);
  pushLine(c.isr, '}', bid);

  pushLine(c.setup, `pinMode(${pinMacro}, INPUT_PULLUP);`, bid);
  pushLine(c.setup, `attachInterrupt(digitalPinToInterrupt(${pinMacro}), ${isrFn}, ${edge});`, bid);

  pushHint(c.input, hints, `// [Pin Interrupt: safe processing outside ISR]`, bid);
  if (isCounter) {
    const snapVar = scope.claimVar(`${base}Snap`, 'irqSnap', 'camel');
    pushLine(c.input, 'noInterrupts();', bid);
    pushLine(c.input, `uint16_t ${snapVar} = ${stateVar};`, bid);
    pushLine(c.input, `${stateVar} = 0;`, bid);
    pushLine(c.input, 'interrupts();', bid);
    pushLine(c.input, `if (${snapVar} > 0) {`, bid);
    pushHint(c.input, hints, `  // TODO: Process ${snapVar} captured pulse(s) safely`, bid);
    pushLine(c.input, '}', bid);
  } else {
    pushLine(c.input, `if (${stateVar}) {`, bid);
    pushLine(c.input, `  ${stateVar} = false;`, bid);
    pushHint(c.input, hints, `  // TODO: Handle ${base} interrupt event safely`, bid);
    pushLine(c.input, '}', bid);
  }

  c.exports = [{ symbol: stateVar, kind: 'var' }];
  return c;
}

export function emitCppCharParser({ instance, config, ctx, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'char_parser');
  const src = resolveParserSource(config.source, ctx);
  const chars = parseCharList(config.chars);

  pushHint(c.input, hints, `// [Single-Char Parser: ${src} (0 B buffer)]`, bid);

  if (src === 'cardkb') {
    pushLine(c.includes, '#include <Wire.h>', bid);
    pushLine(c.input, 'Wire.requestFrom(CARDKB_ADDR, 1);', bid);
    pushLine(c.input, 'if (Wire.available()) {', bid);
    pushLine(c.input, '  char cmd = Wire.read();', bid);
    pushLine(c.input, '  if (cmd != 0) {', bid);
    pushLine(c.input, '    switch (cmd) {', bid);
    for (const ch of chars) {
      pushLine(c.input, `      case '${ch}':`, bid);
      pushHint(c.input, hints, `        // TODO: Handle key '${ch}'`, bid);
      pushLine(c.input, '        break;', bid);
    }
    pushLine(c.input, '    }', bid);
    pushLine(c.input, '  }', bid);
    pushLine(c.input, '}', bid);
  } else {
    const streamName = src === 'hc12' ? 'hc12' : src === 'bt' ? 'btSerial' : 'Serial';
    pushLine(c.input, `if (${streamName}.available()) {`, bid);
    pushLine(c.input, `  char cmd = ${streamName}.read();`, bid);
    pushLine(c.input, '  switch (cmd) {', bid);
    for (const ch of chars) {
      pushLine(c.input, `    case '${ch}':`, bid);
      pushHint(c.input, hints, `      // TODO: Handle command '${ch}'`, bid);
      pushLine(c.input, '      break;', bid);
    }
    pushLine(c.input, '  }', bid);
    pushLine(c.input, '}', bid);
  }

  return c;
}

export function emitCppLineParser({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'line_parser');
  const src = String(config.source || 'serial');
  const bufSize = Number(config.bufSize || 32);
  const streamName = src === 'hc12' ? 'hc12' : src === 'bt' ? 'btSerial' : 'Serial';

  const sizeMacro = scope.claimMacro('RX_LINE_BUF_SIZE', 'RX_LINE_BUF_SIZE');
  const bufVar = scope.claimVar('rxLineBuf', 'rxLineBuf', 'camel');
  const idxVar = scope.claimVar('rxLineIdx', 'rxLineIdx', 'camel');

  pushHint(c.defines, hints, `// [Fixed-Buffer Line Parser (${bufSize} B, zero heap String)]`, bid);
  pushLine(c.defines, `#define ${sizeMacro} ${bufSize}`, bid);

  pushHint(c.globals, hints, '// [Fixed-Buffer Line Parser]', bid);
  pushLine(c.globals, `char ${bufVar}[${sizeMacro}] = {0};`, bid);
  pushLine(c.globals, `uint8_t ${idxVar} = 0;`, bid);

  pushHint(c.input, hints, `// [Fixed-Buffer Line Parser: ${streamName} until '\\n']`, bid);
  pushLine(c.input, `while (${streamName}.available()) {`, bid);
  pushLine(c.input, `  char c = ${streamName}.read();`, bid);
  pushLine(c.input, "  if (c == '\\r') continue;", bid);
  pushLine(c.input, "  if (c == '\\n') {", bid);
  pushLine(c.input, `    ${bufVar}[${idxVar}] = '\\0';`, bid);
  pushLine(c.input, `    if (${idxVar} > 0) {`, bid);
  pushHint(c.input, hints, `      // TODO: Parse complete line in ${bufVar} (e.g. strcmp(${bufVar}, "START") == 0)`, bid);
  pushLine(c.input, '    }', bid);
  pushLine(c.input, `    ${idxVar} = 0;`, bid);
  pushLine(c.input, `  } else if (${idxVar} < ${sizeMacro} - 1) {`, bid);
  pushLine(c.input, `    ${bufVar}[${idxVar}++] = c;`, bid);
  pushLine(c.input, '  }', bid);
  pushLine(c.input, '}', bid);

  c.exports = [{ symbol: bufVar, kind: 'var' }];
  return c;
}

export function emitCppDataStruct({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'data_struct');
  const structType = scope.claimType(String(config.structName || 'SensorData'), 'SensorData');
  const varName = scope.claimVar(String(config.varName || 'measurement'), 'measurement', 'camel');
  const procFn = scope.claimFn(`process${structType}`, 'processRecord', 'camel');

  pushHint(c.types, hints, `// [Data Record (struct): 7 B packed layout on AVR]`, bid);
  pushLine(c.types, `struct ${structType} {`, bid);
  pushLine(c.types, '  unsigned long timestampMs;', bid);
  pushLine(c.types, '  int16_t rawValue;', bid);
  pushLine(c.types, '  bool valid;', bid);
  pushLine(c.types, '};', bid);

  pushHint(c.globals, hints, `// [Data Record instance]`, bid);
  pushLine(c.globals, `${structType} ${varName} = {0, 0, false};`, bid);

  pushHint(c.helpers, hints, `// [Data Record helper] Passed by const pointer (zero copy)`, bid);
  pushLine(c.helpers, `void ${procFn}(const ${structType}* data) {`, bid);
  pushLine(c.helpers, '  if (!data || !data->valid) return;', bid);
  pushHint(c.helpers, hints, '  // TODO: Use data->timestampMs and data->rawValue', bid);
  pushLine(c.helpers, '}', bid);

  pushHint(c.logic, hints, `// [Data Record (${structType})]`, bid);
  pushLine(c.logic, `if (${varName}.valid) {`, bid);
  pushLine(c.logic, `  ${procFn}(&${varName});`, bid);
  pushLine(c.logic, `  ${varName}.valid = false;`, bid);
  pushLine(c.logic, '}', bid);

  c.exports = [
    { symbol: structType, kind: 'type' },
    { symbol: varName, kind: 'var' }
  ];
  return c;
}

export function emitCppRingBuffer({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'ring_buffer');
  const base = cleanIdent(config.name, 'rxRing');
  const cap = Number(config.capacity || 8);

  const capMacro = scope.claimMacro(`${toUpperMacro(base, 'RING')}_CAP`, 'RING_CAP');
  const bufVar = scope.claimVar(`${base}Buf`, 'ringBuf', 'camel');
  const headVar = scope.claimVar(`${base}Head`, 'ringHead', 'camel');
  const tailVar = scope.claimVar(`${base}Tail`, 'ringTail', 'camel');
  const countVar = scope.claimVar(`${base}Count`, 'ringCount', 'camel');
  const pushFn = scope.claimFn(`${base}Push`, 'ringPush', 'camel');
  const popFn = scope.claimFn(`${base}Pop`, 'ringPop', 'camel');
  const sampleVar = scope.claimVar(`${base}Sample`, 'ringSample', 'camel');

  pushHint(c.defines, hints, `// [Ring Buffer (FIFO): ${cap} x int16_t, 0 heap]`, bid);
  pushLine(c.defines, `#define ${capMacro} ${cap}`, bid);

  pushHint(c.globals, hints, `// [Ring Buffer: ${base}]`, bid);
  pushLine(c.globals, `int16_t ${bufVar}[${capMacro}] = {0};`, bid);
  pushLine(c.globals, `uint8_t ${headVar} = 0, ${tailVar} = 0, ${countVar} = 0;`, bid);

  pushHint(c.helpers, hints, `// [Ring Buffer FIFO push/pop]`, bid);
  pushLine(c.helpers, `bool ${pushFn}(int16_t value) {`, bid);
  pushLine(c.helpers, `  if (${countVar} >= ${capMacro}) return false;`, bid);
  pushLine(c.helpers, `  ${bufVar}[${headVar}] = value;`, bid);
  pushLine(c.helpers, `  ${headVar} = (${headVar} + 1) % ${capMacro};`, bid);
  pushLine(c.helpers, `  ${countVar}++;`, bid);
  pushLine(c.helpers, '  return true;', bid);
  pushLine(c.helpers, '}', bid);
  pushLine(c.helpers, '', bid);
  pushLine(c.helpers, `bool ${popFn}(int16_t* outValue) {`, bid);
  pushLine(c.helpers, `  if (${countVar} == 0 || !outValue) return false;`, bid);
  pushLine(c.helpers, `  *outValue = ${bufVar}[${tailVar}];`, bid);
  pushLine(c.helpers, `  ${tailVar} = (${tailVar} + 1) % ${capMacro};`, bid);
  pushLine(c.helpers, `  ${countVar}--;`, bid);
  pushLine(c.helpers, '  return true;', bid);
  pushLine(c.helpers, '}', bid);

  pushHint(c.logic, hints, `// [Ring Buffer FIFO consumer]`, bid);
  pushLine(c.logic, `int16_t ${sampleVar} = 0;`, bid);
  pushLine(c.logic, `if (${popFn}(&${sampleVar})) {`, bid);
  pushHint(c.logic, hints, `  // TODO: Process next FIFO item (${sampleVar}); enqueue via ${pushFn}(val)`, bid);
  pushLine(c.logic, '}', bid);

  c.exports = [
    { symbol: pushFn, kind: 'fn' },
    { symbol: popFn, kind: 'fn' }
  ];
  return c;
}

export function emitCppLookupTable({ instance, config, ctx, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'lookup_table');
  const base = cleanIdent(config.name, 'curveLut');
  const vals = parseIntList(config.values, [0, 16, 64, 144, 255], 0, 255, 32);

  const lutConst = scope.claimMacro(`${toUpperMacro(base, 'CURVE_LUT')}`, 'CURVE_LUT');
  const lenConst = scope.claimMacro(`${lutConst}_LEN`, 'CURVE_LUT_LEN');
  const getFn = scope.claimFn(`get${capFirst(base)}`, 'getLutValue', 'camel');

  pushHint(
    c.globals,
    hints,
    ctx.board.mcu.family === 'avr'
      ? `// [Lookup Table (${vals.length} B)] Tip: For large AVR tables (>64 B), store in Flash with PROGMEM & pgm_read_byte()`
      : `// [Lookup Table (${vals.length} entries)]`,
    bid
  );
  pushLine(c.globals, `const uint8_t ${lutConst}[] = { ${vals.join(', ')} };`, bid);
  pushLine(c.globals, `const uint8_t ${lenConst} = sizeof(${lutConst}) / sizeof(${lutConst}[0]);`, bid);

  pushHint(c.helpers, hints, `// [Lookup Table] Safe bounds-clamped read`, bid);
  pushLine(c.helpers, `uint8_t ${getFn}(uint8_t index) {`, bid);
  pushLine(c.helpers, `  if (index >= ${lenConst}) index = ${lenConst} - 1;`, bid);
  pushLine(c.helpers, `  return ${lutConst}[index];`, bid);
  pushLine(c.helpers, '}', bid);

  pushHint(c.logic, hints, `// TODO: Read mapped value via uint8_t out = ${getFn}(index);`, bid);

  c.exports = [{ symbol: getFn, kind: 'fn' }];
  return c;
}
