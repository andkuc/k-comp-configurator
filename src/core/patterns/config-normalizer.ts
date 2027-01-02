// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Single-Source-of-Truth Pattern Configuration Normalizer (driven strictly by PatternSpec.configSchema)
import type {
  CodeBlockConfig,
  CodeBlockValue,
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
): CodeBlockValue | undefined {
  if (typeof field.defaultValue === 'function') {
    if (!ctx) return undefined;
    return field.defaultValue(ctx, existingCount);
  }
  return field.defaultValue;
}

/** A choice that is not in the list becomes the usual one, or the first. */
function normalizeChoice(field: PatternConfigField, value: unknown, usual: CodeBlockValue | undefined, ctx?: PatternEvalContext): string {
  const choices = resolveFieldOptions(field, ctx).map((option) => option.value);
  const wanted = String(value ?? '');
  if (!choices.length || choices.includes(wanted)) return wanted;
  const fallback = String(usual ?? choices[0]);
  return choices.includes(fallback) ? fallback : choices[0];
}

function normalizeText(field: PatternConfigField, value: unknown, usual: CodeBlockValue | undefined, ctx?: PatternEvalContext): string {
  const { format, maxItems } = field;
  if (format === 'ident') return cleanIdent(value, field.fallbackIdent || String(usual ?? 'item'));
  if (format === 'upper_list') return parseUpperList(value, parseUpperList(usual, ['IDLE', 'ACTIVE', 'ERROR'], maxItems ?? 6), maxItems ?? 6).join(', ');
  if (format === 'char_list') return parseCharList(value, parseCharList(usual, ['S', 'X', '1', '2'], maxItems ?? 8), maxItems ?? 8).join(', ');
  if (format === 'int_list') {
    const { min, max } = resolveFieldBounds(field, ctx);
    return parseIntList(value, parseIntList(usual, [0, 16, 64, 144, 255], min, max, maxItems ?? 32), min, max, maxItems ?? 32).join(', ');
  }
  return String(value ?? '').trim();
}

function normalizeSingleField(
  field: PatternConfigField,
  rawVal: unknown,
  ctx?: PatternEvalContext,
  existingCount = 0
): CodeBlockValue {
  const usual = resolveFieldDefault(field, ctx, existingCount);
  const value = rawVal ?? usual;
  if (field.type === 'number') {
    const { min, max } = resolveFieldBounds(field, ctx);
    return clampInt(value, min, max, typeof usual === 'number' && Number.isFinite(usual) ? usual : min);
  }
  if (field.type === 'checkbox') return typeof value === 'string' ? !['false', '0', ''].includes(value) : Boolean(typeof value === 'boolean' ? value : usual);
  return field.type === 'select' ? normalizeChoice(field, value, usual, ctx) : normalizeText(field, value, usual, ctx);
}

export function resolveDefaultPatternConfig(
  spec: PatternSpec,
  ctx: PatternEvalContext,
  existingCount = 0
): CodeBlockConfig {
  const out: CodeBlockConfig = {};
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
): CodeBlockConfig {
  const src = rawConfig && typeof rawConfig === 'object' ? rawConfig : {};
  const out: CodeBlockConfig = {};
  for (const field of spec.configSchema) {
    out[field.key] = normalizeSingleField(field, src[field.key], ctx, existingCount);
  }
  return out;
}
