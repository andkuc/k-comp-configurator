// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Validates `powerInputs` of a board package: known pins, known stages, a rail that exists
import type { PowerStage } from '../types';
import { isNonEmptyString, isPosNum, isRecord } from './json-checks';

const isOptional = (v: unknown, check: (value: unknown) => boolean): boolean => v === undefined || check(v);

const VALID_CONNECTORS = new Set<unknown>(['barrel-jack', 'pin-header']);
const STAGE_CHECKS: Readonly<Record<PowerStage['kind'], (stage: Record<string, unknown>) => boolean>> = {
  diode: (s) => isPosNum(s.dropV),
  'linear-regulator': (s) =>
    isPosNum(s.outV) && isPosNum(s.dropoutV) && isOptional(s.quiescentMa, isPosNum) && isOptional(s.rthKPerW, isPosNum),
  selector: (s) => isNonEmptyString(s.position)
};

function isValidStage(raw: unknown): boolean {
  if (!isRecord(raw) || !isNonEmptyString(raw.ref) || typeof raw.kind !== 'string') return false;
  return Object.hasOwn(STAGE_CHECKS, raw.kind) && STAGE_CHECKS[raw.kind as PowerStage['kind']](raw);
}

function isValidPlug(raw: unknown): boolean {
  return isRecord(raw) && isPosNum(raw.outerMm) && isPosNum(raw.innerMm) && (raw.plus === 'center' || raw.plus === 'outer');
}

export function validatePowerInputs(raw: unknown, rawPins: unknown, errors: string[]): void {
  if (raw === undefined) return;
  if (!Array.isArray(raw)) {
    errors.push('powerInputs: array required');
    return;
  }
  const pins = isRecord(rawPins) ? rawPins : {};
  const isRail = (cap: unknown): boolean =>
    Object.values(pins).some((p) => isRecord(p) && Array.isArray(p.caps) && p.caps.includes(cap));
  const seen = new Set<unknown>();

  raw.forEach((input: unknown, i) => {
    const p = `powerInputs[${i}]`;
    if (!isRecord(input)) {
      errors.push(`${p}: object required`);
      return;
    }
    if (!isNonEmptyString(input.id) || seen.has(input.id)) errors.push(`${p}.id: unique non-empty string required`);
    seen.add(input.id);
    for (const key of ['plusPin', 'minusPin'] as const) {
      const pinId = input[key];
      if (!isNonEmptyString(pinId) || !Object.hasOwn(pins, pinId)) errors.push(`${p}.${key}: unknown pin "${String(pinId)}"`);
    }
    if (!VALID_CONNECTORS.has(input.connector)) errors.push(`${p}.connector: invalid "${String(input.connector)}"`);
    if (!isOptional(input.plug, isValidPlug)) errors.push(`${p}.plug: outerMm, innerMm and plus ("center" or "outer") required`);
    for (const key of ['minV', 'maxV', 'moduleMaxV'] as const) {
      if (!isOptional(input[key], isPosNum)) errors.push(`${p}.${key}: positive number required`);
    }
    if (!isOptional(input.limitedBy, isNonEmptyString)) errors.push(`${p}.limitedBy: non-empty string required`);
    if (!isRail(input.feeds)) errors.push(`${p}.feeds: no pin has the capability "${String(input.feeds)}"`);
    if (!Array.isArray(input.stages)) {
      errors.push(`${p}.stages: array required`);
      return;
    }
    input.stages.forEach((stage: unknown, k) => {
      if (!isValidStage(stage)) errors.push(`${p}.stages[${k}]: invalid stage`);
    });
  });
}
