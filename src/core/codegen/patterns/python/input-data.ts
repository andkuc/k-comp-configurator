// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// MicroPython Structure Pattern Emitters — Input, Interrupts, Protocols & Data Structures
import type { PatternContribution } from '../../../../types';
import {
  parseCharList,
  parseIntList,
  resolveBoardPinNumber,
  resolveParserSource,
  toSnakeIdent,
  toUpperMacro
} from '../../../patterns';
import {
  createEmptyContribution,
  pushHint,
  pushLine,
  type PatternEmitArgs
} from '../assembler';

export function emitPyPinInterrupt({ instance, config, ctx, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'pin_interrupt');
  const base = toSnakeIdent(config.name, 'irq_event');
  const pinNum = resolveBoardPinNumber(config.pin, ctx);
  const edge = String(config.edge || 'FALLING');
  const isCounter = config.mode === 'counter';
  const triggerExpr =
    edge === 'RISING'
      ? 'Pin.IRQ_RISING'
      : edge === 'CHANGE'
        ? 'Pin.IRQ_FALLING | Pin.IRQ_RISING'
        : 'Pin.IRQ_FALLING';

  const pinConst = scope.claimMacro(`${toUpperMacro(base, 'IRQ')}_PIN`, 'IRQ_PIN');
  const pinVar = scope.claimVar(`${base}_pin`, 'irq_pin', 'snake');
  const isrFn = scope.claimFn(`on_${base}_irq`, 'on_irq_handler', 'snake');
  const stateVar = scope.claimVar(isCounter ? `${base}_count` : `${base}_flag`, isCounter ? 'irq_count' : 'irq_flag', 'snake');

  pushHint(c.defines, hints, `# [Pin Interrupt (IRQ): ${base} on GPIO${pinNum} (${edge})]`, bid);
  pushLine(c.defines, `${pinConst} = ${pinNum}`, bid);

  pushHint(c.globals, hints, `# [Pin Interrupt: keep IRQ handlers allocation-free!]`, bid);
  pushLine(c.globals, `${pinVar} = Pin(${pinConst}, Pin.IN, Pin.PULL_UP)`, bid);
  pushLine(c.globals, isCounter ? `${stateVar} = 0` : `${stateVar} = False`, bid);

  pushHint(c.isr, hints, '# [IRQ Handler] Keep minimal: no print(), no heap allocation, no I2C inside IRQ!', bid);
  pushLine(c.isr, `def ${isrFn}(_pin):`, bid);
  pushLine(c.isr, `    global ${stateVar}`, bid);
  pushLine(c.isr, isCounter ? `    ${stateVar} += 1` : `    ${stateVar} = True`, bid);

  pushLine(c.setup, `${pinVar}.irq(trigger=${triggerExpr}, handler=${isrFn})`, bid);

  pushHint(c.input, hints, '# [Pin Interrupt: process event safely in main loop]', bid);
  if (isCounter) {
    const snapVar = scope.claimVar(`${base}_snap`, 'irq_snap', 'snake');
    pushLine(c.input, `if ${stateVar} > 0:`, bid);
    pushLine(c.input, `    ${snapVar} = ${stateVar}`, bid);
    pushLine(c.input, `    ${stateVar} = 0`, bid);
    pushHint(c.input, hints, `    # TODO: Process ${snapVar} captured pulse(s) safely`, bid);
  } else {
    pushLine(c.input, `if ${stateVar}:`, bid);
    pushLine(c.input, `    ${stateVar} = False`, bid);
    pushHint(c.input, hints, `    # TODO: Handle ${base} interrupt event safely`, bid);
  }

  c.pythonMeta = {
    machineImports: ['Pin'],
    inputGlobals: [stateVar]
  };
  c.exports = [{ symbol: stateVar, kind: 'var' }];
  return c;
}

export function emitPyCharParser({ instance, config, ctx, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'char_parser');
  const src = resolveParserSource(config.source, ctx);
  const chars = parseCharList(config.chars);

  pushHint(c.input, hints, `# [Single-Char Parser: ${src}]`, bid);

  if (src === 'cardkb') {
    c.pythonMeta = { needsI2c: true };
    pushLine(c.input, 'raw_key = i2c.readfrom(0x5F, 1)[0]', bid);
    pushLine(c.input, 'if raw_key != 0:', bid);
    pushLine(c.input, '    cmd = chr(raw_key)', bid);
    chars.forEach((ch, idx) => {
      const kw = idx === 0 ? 'if' : 'elif';
      pushLine(c.input, `    ${kw} cmd == '${ch}':`, bid);
      pushHint(c.input, hints, `        # TODO: Handle key '${ch}'`, bid);
      pushLine(c.input, '        pass', bid);
    });
  } else {
    pushHint(c.input, hints, '# Read a single command byte from UART (e.g. uart.read(1)) or REPL stdin', bid);
    pushLine(c.input, "cmd = ''  # TODO: assign received command character", bid);
    chars.forEach((ch, idx) => {
      const kw = idx === 0 ? 'if' : 'elif';
      pushLine(c.input, `${kw} cmd == '${ch}':`, bid);
      pushHint(c.input, hints, `    # TODO: Handle command '${ch}'`, bid);
      pushLine(c.input, '    pass', bid);
    });
  }

  return c;
}

export function emitPyLineParser({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'line_parser');
  const bufSize = Number(config.bufSize || 32);

  const sizeConst = scope.claimMacro('RX_LINE_BUF_SIZE', 'RX_LINE_BUF_SIZE');
  const bufVar = scope.claimVar('rx_line_buf', 'rx_line_buf', 'snake');
  const idxVar = scope.claimVar('rx_line_idx', 'rx_line_idx', 'snake');

  pushHint(c.defines, hints, `# [Fixed-Buffer Line Parser (max ${bufSize} bytes)]`, bid);
  pushLine(c.defines, `${sizeConst} = ${bufSize}`, bid);

  pushHint(c.globals, hints, '# [Fixed-Buffer Line Parser: pre-allocated bytearray]', bid);
  pushLine(c.globals, `${bufVar} = bytearray(${sizeConst})`, bid);
  pushLine(c.globals, `${idxVar} = 0`, bid);

  pushHint(c.input, hints, '# [Fixed-Buffer Line Parser: accumulate bytes until newline]', bid);
  pushLine(c.input, 'raw_chunk = b""  # TODO: read bytes from UART (e.g. uart.read() or b"")', bid);
  pushLine(c.input, 'for b in raw_chunk:', bid);
  pushLine(c.input, '    if b == 13:', bid);
  pushLine(c.input, '        continue', bid);
  pushLine(c.input, '    if b == 10:', bid);
  pushLine(c.input, `        if ${idxVar} > 0:`, bid);
  pushLine(c.input, `            line = ${bufVar}[:${idxVar}].decode().strip()`, bid);
  pushHint(c.input, hints, '            # TODO: Handle complete command line (e.g. if line == "START": ...)', bid);
  pushLine(c.input, `        ${idxVar} = 0`, bid);
  pushLine(c.input, `    elif ${idxVar} < ${sizeConst}:`, bid);
  pushLine(c.input, `        ${bufVar}[${idxVar}] = b`, bid);
  pushLine(c.input, `        ${idxVar} += 1`, bid);

  c.pythonMeta = { inputGlobals: [idxVar] };
  c.exports = [{ symbol: bufVar, kind: 'var' }];
  return c;
}

export function emitPyDataStruct({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'data_struct');
  const className = scope.claimType(String(config.structName || 'SensorData'), 'SensorData');
  const varName = scope.claimVar(String(config.varName || 'measurement'), 'measurement', 'snake');
  const procFn = scope.claimFn(`process_${toSnakeIdent(className, 'record')}`, 'process_record', 'snake');

  pushHint(c.types, hints, '# [Data Record] __slots__ avoids per-instance dict overhead (closest Python equivalent to C struct)', bid);
  pushLine(c.types, `class ${className}:`, bid);
  pushLine(c.types, '    __slots__ = ("timestamp_ms", "raw_value", "valid")', bid);
  pushLine(c.types, '    def __init__(self, timestamp_ms=0, raw_value=0, valid=False):', bid);
  pushLine(c.types, '        self.timestamp_ms = timestamp_ms', bid);
  pushLine(c.types, '        self.raw_value = raw_value', bid);
  pushLine(c.types, '        self.valid = valid', bid);

  pushHint(c.globals, hints, '# [Data Record instance]', bid);
  pushLine(c.globals, `${varName} = ${className}()`, bid);

  pushHint(c.helpers, hints, `# [Data Record helper]`, bid);
  pushLine(c.helpers, `def ${procFn}(data):`, bid);
  pushLine(c.helpers, '    if not data.valid:', bid);
  pushLine(c.helpers, '        return', bid);
  pushHint(c.helpers, hints, '    # TODO: Use data.timestamp_ms and data.raw_value', bid);
  pushLine(c.helpers, '    pass', bid);

  pushHint(c.logic, hints, `# [Data Record (${className})]`, bid);
  pushLine(c.logic, `if ${varName}.valid:`, bid);
  pushLine(c.logic, `    ${procFn}(${varName})`, bid);
  pushLine(c.logic, `    ${varName}.valid = False`, bid);

  c.exports = [
    { symbol: className, kind: 'type' },
    { symbol: varName, kind: 'var' }
  ];
  return c;
}

export function emitPyRingBuffer({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'ring_buffer');
  const base = toSnakeIdent(config.name, 'rx_ring');
  const cap = Number(config.capacity || 8);

  const capConst = scope.claimMacro(`${toUpperMacro(base, 'RING')}_CAP`, 'RING_CAP');
  const bufVar = scope.claimVar(`${base}_buf`, 'ring_buf', 'snake');
  const headVar = scope.claimVar(`${base}_head`, 'ring_head', 'snake');
  const tailVar = scope.claimVar(`${base}_tail`, 'ring_tail', 'snake');
  const countVar = scope.claimVar(`${base}_count`, 'ring_count', 'snake');
  const pushFn = scope.claimFn(`${base}_push`, 'ring_push', 'snake');
  const popFn = scope.claimFn(`${base}_pop`, 'ring_pop', 'snake');
  const sampleVar = scope.claimVar(`${base}_sample`, 'ring_sample', 'snake');

  pushHint(c.defines, hints, `# [Ring Buffer (FIFO): fixed ${cap}-slot pre-allocated list]`, bid);
  pushLine(c.defines, `${capConst} = ${cap}`, bid);

  pushHint(c.globals, hints, `# [Ring Buffer: ${base}]`, bid);
  pushLine(c.globals, `${bufVar} = [0] * ${capConst}`, bid);
  pushLine(c.globals, `${headVar} = 0`, bid);
  pushLine(c.globals, `${tailVar} = 0`, bid);
  pushLine(c.globals, `${countVar} = 0`, bid);

  pushHint(c.helpers, hints, '# [Ring Buffer FIFO push/pop]', bid);
  pushLine(c.helpers, `def ${pushFn}(value):`, bid);
  pushLine(c.helpers, `    global ${headVar}, ${countVar}`, bid);
  pushLine(c.helpers, `    if ${countVar} >= ${capConst}:`, bid);
  pushLine(c.helpers, '        return False', bid);
  pushLine(c.helpers, `    ${bufVar}[${headVar}] = value`, bid);
  pushLine(c.helpers, `    ${headVar} = (${headVar} + 1) % ${capConst}`, bid);
  pushLine(c.helpers, `    ${countVar} += 1`, bid);
  pushLine(c.helpers, '    return True', bid);
  pushLine(c.helpers, '', bid);
  pushLine(c.helpers, `def ${popFn}():`, bid);
  pushLine(c.helpers, `    global ${tailVar}, ${countVar}`, bid);
  pushLine(c.helpers, `    if ${countVar} == 0:`, bid);
  pushLine(c.helpers, '        return None', bid);
  pushLine(c.helpers, `    val = ${bufVar}[${tailVar}]`, bid);
  pushLine(c.helpers, `    ${tailVar} = (${tailVar} + 1) % ${capConst}`, bid);
  pushLine(c.helpers, `    ${countVar} -= 1`, bid);
  pushLine(c.helpers, '    return val', bid);

  pushHint(c.logic, hints, '# [Ring Buffer FIFO consumer]', bid);
  pushLine(c.logic, `${sampleVar} = ${popFn}()`, bid);
  pushLine(c.logic, `if ${sampleVar} is not None:`, bid);
  pushHint(c.logic, hints, `    # TODO: Process next FIFO item (${sampleVar}); enqueue via ${pushFn}(val)`, bid);
  pushLine(c.logic, '    pass', bid);

  c.exports = [
    { symbol: pushFn, kind: 'fn' },
    { symbol: popFn, kind: 'fn' }
  ];
  return c;
}

export function emitPyLookupTable({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'lookup_table');
  const base = toSnakeIdent(config.name, 'curve_lut');
  const vals = parseIntList(config.values, [0, 16, 64, 144, 255], 0, 255, 32);

  const lutConst = scope.claimMacro(toUpperMacro(base, 'CURVE_LUT'), 'CURVE_LUT');
  const getFn = scope.claimFn(`get_${base}`, 'get_lut_value', 'snake');
  const tupleBody = vals.length === 1 ? `${vals[0]},` : vals.join(', ');

  pushHint(c.defines, hints, `# [Lookup Table (${vals.length} entries, immutable tuple)]`, bid);
  pushLine(c.defines, `${lutConst} = (${tupleBody})`, bid);

  pushHint(c.helpers, hints, '# [Lookup Table] Safe bounds-clamped read', bid);
  pushLine(c.helpers, `def ${getFn}(index):`, bid);
  pushLine(c.helpers, `    idx = max(0, min(len(${lutConst}) - 1, index))`, bid);
  pushLine(c.helpers, `    return ${lutConst}[idx]`, bid);

  pushHint(c.logic, hints, `# TODO: Read mapped value via out = ${getFn}(index)`, bid);

  c.exports = [{ symbol: getFn, kind: 'fn' }];
  return c;
}
