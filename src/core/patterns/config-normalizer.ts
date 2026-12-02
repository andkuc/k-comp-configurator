// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Single-Source-of-Truth Pattern Configuration Normalizer (driven strictly by PatternSpec.configSchema)
import type {
  PatternConfigField,
  PatternEvalContext,
  PatternSelectOption,
  PatternSpec
} from '../../types';
import {
  clampInt,
  cleanIdent,
  parseCharList,
  parseIntList,
  parseUpperList
} from './validators';

export function resolveFieldBounds(
  field: PatternConfigField,
  ctx?: PatternEvalContext
): { min: number; max: number } {
  const rawMin = typeof field.min === 'function' ? (ctx ? field.min(ctx) : 0) : (field.min ?? Number.MIN_SAFE_INTEGER);
  const rawMax = typeof field.max === 'function' ? (ctx ? field.max(ctx) : 65535) : (field.max ?? Number.MAX_SAFE_INTEGER);
  return { min: rawMin, max: rawMax };
}

export function resolveFieldOptions(
  field: PatternConfigField,
  ctx?: PatternEvalContext
): ReadonlyArray<PatternSelectOption> {
  if (!field.options) return [];
  if (typeof field.options === 'function') {
    return ctx ? field.options(ctx) : [];
  }
  return field.options;
}

export function resolveFieldDefault(
  field: PatternConfigField,
  ctx?: PatternEvalContext,
  existingCount = 0
): unknown {
  if (typeof field.defaultValue === 'function') {
    if (!ctx) return undefined;
    return field.defaultValue(ctx, existingCount);
  }
  return field.defaultValue;
}

function normalizeSingleField(
  field: PatternConfigField,
  rawVal: unknown,
  ctx?: PatternEvalContext,
  existingCount = 0
): unknown {
  const defVal = resolveFieldDefault(field, ctx, existingCount);
  const val = rawVal === undefined || rawVal === null ? defVal : rawVal;

  if (field.type === 'number') {
    const { min, max } = resolveFieldBounds(field, ctx);
    const fallback = typeof defVal === 'number' && Number.isFinite(defVal) ? defVal : min;
    return clampInt(val, min, max, fallback);
  }

  if (field.type === 'checkbox') {
    if (typeof val === 'boolean') return val;
    if (typeof val === 'string') return val !== 'false' && val !== '0' && val !== '';
    return Boolean(defVal);
  }

  if (field.type === 'select') {
    const opts = resolveFieldOptions(field, ctx);
    const strVal = String(val ?? defVal ?? '');
    if (opts.length > 0 && !opts.some((o) => o.value === strVal)) {
      const defStr = String(defVal ?? opts[0].value);
      return opts.some((o) => o.value === defStr) ? defStr : opts[0].value;
    }
    return strVal;
  }

  if (field.type === 'list' || field.format === 'upper_list' || field.format === 'char_list' || field.format === 'int_list') {
    if (field.format === 'upper_list') {
      const fallbackItems = parseUpperList(defVal, ['IDLE', 'ACTIVE', 'ERROR'], field.maxItems ?? 6);
      const items = parseUpperList(val, fallbackItems, field.maxItems ?? 6);
      return items.join(', ');
    }
    if (field.format === 'char_list') {
      const fallbackItems = parseCharList(defVal, ['S', 'X', '1', '2'], field.maxItems ?? 8);
      const items = parseCharList(val, fallbackItems, field.maxItems ?? 8);
      return items.join(', ');
    }
    if (field.format === 'int_list') {
      const { min, max } = resolveFieldBounds(field, ctx);
      const fallbackItems = parseIntList(defVal, [0, 16, 64, 144, 255], min, max, field.maxItems ?? 32);
      const items = parseIntList(val, fallbackItems, min, max, field.maxItems ?? 32);
      return items.join(', ');
    }
    return String(val ?? defVal ?? '').trim();
  }

  // Default: 'text'
  if (field.format === 'ident') {
    const fallback = field.fallbackIdent || String(defVal ?? 'item');
    return cleanIdent(val, fallback);
  }
  return String(val ?? defVal ?? '').trim();
}

export function resolveDefaultPatternConfig(
  spec: PatternSpec,
  ctx: PatternEvalContext,
  existingCount = 0
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of spec.configSchema) {
    out[field.key] = normalizeSingleField(field, undefined, ctx, existingCount);
  }
  return out;
}

export function normalizePatternConfig(
  spec: PatternSpec,
  rawConfig: Record<string, unknown> | null | undefined,
  ctx?: PatternEvalContext,
  existingCount = 0
): Record<string, unknown> {
  const src = rawConfig && typeof rawConfig === 'object' ? rawConfig : {};
  const out: Record<string, unknown> = {};
  for (const field of spec.configSchema) {
    out[field.key] = normalizeSingleField(field, src[field.key], ctx, existingCount);
  }
  return out;
}
