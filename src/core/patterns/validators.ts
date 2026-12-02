// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Pattern Sanitizers & Deterministic Symbol Allocator (PatternNameScope — Zero DOM, Zero Global State)
import type { PatternEvalContext, PatternSelectOption } from '../../types';

const RESERVED_IDENTIFIERS = new Set<string>([
  // C / C++ keywords & common MCU / sketch symbols
  'auto', 'bool', 'break', 'case', 'catch', 'char', 'class', 'const', 'continue', 'default', 'delete', 'do',
  'double', 'else', 'enum', 'extern', 'false', 'float', 'for', 'goto', 'if', 'inline', 'int', 'long', 'new',
  'nullptr', 'private', 'protected', 'public', 'register', 'return', 'short', 'signed', 'sizeof', 'static',
  'struct', 'switch', 'template', 'this', 'throw', 'true', 'try', 'typedef', 'union', 'unsigned', 'using',
  'virtual', 'void', 'volatile', 'while', 'uint8_t', 'uint16_t', 'uint32_t', 'int8_t', 'int16_t', 'int32_t',
  'setup', 'loop', 'millis', 'micros', 'delay', 'Serial', 'Wire', 'pinMode', 'digitalRead', 'digitalWrite',
  'analogRead', 'analogWrite', 'readInputs', 'updateLogic', 'renderOutputs',
  // Python keywords & built-in / sketch symbols
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'def', 'del', 'elif', 'except', 'finally',
  'from', 'global', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'with', 'yield',
  'print', 'len', 'range', 'int', 'str', 'list', 'dict', 'set', 'tuple', 'min', 'max', 'sum', 'time', 'i2c',
  'Pin', 'I2C', 'ADC', 'PWM', 'UART', 'read_inputs', 'update_logic', 'render_outputs', 'now'
]);

export function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = parseInt(String(val ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function cleanIdent(raw: unknown, fallback = 'item'): string {
  const s = String(raw ?? '').replace(/[^a-zA-Z0-9_]/g, '');
  if (!s || /^\d/.test(s)) return fallback;
  const trimmed = s.slice(0, 24);
  if (RESERVED_IDENTIFIERS.has(trimmed)) return fallback;
  return trimmed;
}

export function toUpperMacro(raw: unknown, fallback = 'ITEM'): string {
  const s = String(raw ?? '')
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!s || /^\d/.test(s)) return fallback;
  return s.slice(0, 24);
}

export function toSnakeIdent(raw: unknown, fallback = 'item'): string {
  const cleaned = cleanIdent(raw, fallback);
  const snake = cleaned
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .toLowerCase()
    .replace(/^_+|_+$/g, '');
  if (!snake || /^\d/.test(snake) || RESERVED_IDENTIFIERS.has(snake)) return fallback;
  return snake.slice(0, 28);
}

export function capFirst(str: string): string {
  return str ? str[0].toUpperCase() + str.slice(1) : '';
}

export function parseUpperList(raw: unknown, fallback: ReadonlyArray<string>, maxItems = 6): string[] {
  const parts = String(raw ?? '')
    .split(/[,;\n]+/)
    .map((s) => toUpperMacro(s, ''))
    .filter(Boolean);
  const uniq = [...new Set<string>(parts)];
  return uniq.length ? uniq.slice(0, maxItems) : [...fallback];
}

export function parseCharList(raw: unknown, fallback: ReadonlyArray<string> = ['S', 'X', '1', '2'], maxItems = 8): string[] {
  const tokens = String(raw ?? '')
    .split(/[,;\s]+/)
    .map((s) => s.replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
  const chars: string[] = [];
  for (const tok of tokens) {
    const ch = tok[0];
    if (ch && ch !== "'" && ch !== '\\' && !chars.includes(ch)) chars.push(ch);
  }
  return chars.length ? chars.slice(0, maxItems) : [...fallback];
}

export function parseIntList(
  raw: unknown,
  fallback: ReadonlyArray<number>,
  min = 0,
  max = 255,
  maxItems = 32
): number[] {
  const nums = String(raw ?? '')
    .split(/[,;\s]+/)
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n))
    .map((n) => Math.max(min, Math.min(max, n)));
  return nums.length ? nums.slice(0, maxItems) : [...fallback];
}

export function resolveParserSource(srcCfg: unknown, ctx?: Pick<PatternEvalContext, 'activeCompIds'>): string {
  if (typeof srcCfg === 'string' && srcCfg && srcCfg !== 'auto') return srcCfg;
  const comps = ctx?.activeCompIds;
  if (comps?.has('hc12')) return 'hc12';
  if (comps?.has('hc05')) return 'bt';
  if (comps?.has('cardkb')) return 'cardkb';
  return 'serial';
}

export function resolveParserSourceLabel(srcCfg: unknown, ctx?: Pick<PatternEvalContext, 'activeCompIds'>): string {
  const r = resolveParserSource(srcCfg, ctx);
  if (r === 'hc12') return 'hc12';
  if (r === 'bt') return 'btSerial';
  if (r === 'cardkb') return 'CardKB';
  return 'Serial';
}

export function getBoardInterruptPinOptions(ctx?: PatternEvalContext): PatternSelectOption[] {
  if (!ctx) {
    return [
      { value: 'D2', label: 'D2 (INT0)' },
      { value: 'D3', label: '~D3 (PWM/INT1)' }
    ];
  }
  const i2cReserved = new Set<string>(
    ctx.board.defaultI2cPins ? [ctx.board.defaultI2cPins.sda, ctx.board.defaultI2cPins.scl] : []
  );
  const candidates = Object.entries(ctx.board.pins)
    .filter(([pinId, meta]) => {
      if (!meta.caps?.includes('INT')) return false;
      if (meta.blocked || meta.strapping) return false;
      if (ctx.board.capabilities.hasPinMux && i2cReserved.has(pinId)) return false;
      return true;
    })
    .sort(([, a], [, b]) => {
      const aFree = a.freeDefault ? 0 : 1;
      const bFree = b.freeDefault ? 0 : 1;
      if (aFree !== bFree) return aFree - bFree;
      return Number(a.pinNum || 0) - Number(b.pinNum || 0);
    })
    .slice(0, 12);

  if (candidates.length === 0) {
    return [{ value: 'D2', label: 'D2' }];
  }
  return candidates.map(([pinId, meta]) => ({
    value: pinId,
    label: meta.label || pinId
  }));
}

export function resolveBoardPinNumber(pinId: unknown, ctx?: PatternEvalContext): string {
  const id = String(pinId ?? '');
  const meta = ctx?.board.pins[id];
  if (meta?.pinNum) return meta.pinNum;
  const m = id.match(/\d+/);
  return m ? m[0] : '2';
}

/**
 * Deterministic symbol allocator preventing identifier collisions across arbitrary pattern combinations.
 */
export class PatternNameScope {
  private readonly usedVars = new Set<string>();
  private readonly usedMacros = new Set<string>();
  private readonly usedFns = new Set<string>();
  private readonly usedTypes = new Set<string>();

  private claimUnique(pool: Set<string>, base: string, separator: '' | '_'): string {
    if (!pool.has(base) && !RESERVED_IDENTIFIERS.has(base)) {
      pool.add(base);
      return base;
    }
    let idx = 2;
    while (pool.has(`${base}${separator}${idx}`) || RESERVED_IDENTIFIERS.has(`${base}${separator}${idx}`)) {
      idx++;
    }
    const candidate = `${base}${separator}${idx}`;
    pool.add(candidate);
    return candidate;
  }

  claimVar(preferred: string, fallback = 'item', style: 'camel' | 'snake' = 'camel'): string {
    const base = style === 'snake' ? toSnakeIdent(preferred, fallback) : cleanIdent(preferred, fallback);
    return this.claimUnique(this.usedVars, base, style === 'snake' ? '_' : '');
  }

  claimMacro(preferred: string, fallback = 'CONST_ITEM'): string {
    const base = toUpperMacro(preferred, fallback);
    return this.claimUnique(this.usedMacros, base, '_');
  }

  claimFn(preferred: string, fallback = 'helperFn', style: 'camel' | 'snake' = 'camel'): string {
    const base = style === 'snake' ? toSnakeIdent(preferred, fallback) : cleanIdent(preferred, fallback);
    return this.claimUnique(this.usedFns, base, style === 'snake' ? '_' : '');
  }

  claimType(preferred: string, fallback = 'DataRecord'): string {
    const cleaned = cleanIdent(preferred, fallback);
    const pascal = capFirst(cleaned);
    return this.claimUnique(this.usedTypes, pascal, '');
  }
}
