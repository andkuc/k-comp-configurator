// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Headless Runtime Validator for kcomp-driver-pack/3 & kcomp-driver-pack-l10n/3
import {
  DRIVER_PACK_CORE_SCHEMA,
  DRIVER_PACK_L10N_SCHEMA,
  type DriverPackCore,
  type DriverPackValidationResult
} from '../types';

const PACK_ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const DRIVER_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const SEMVER_RE = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/;
const LOCALE_RE = /^[a-z]{2}(?:-[A-Z]{2})?$/;

const VALID_CODE_PROFILES = new Set([
  'kcomp-avr',
  'generic-scaffold',
  'kcomp-portable',
  'oss-standard',
  'bare-metal',
  'python-node'
]);
const VALID_LANGUAGES = new Set(['c', 'cpp', 'python', 'asm']);
const VALID_MCUS = new Set(['atmega328p', 'esp32s3', 'multi-node']);
const VALID_COMPATS = new Set(['verified', 'portable-untested', 'avr-only', 'unsupported']);
const VALID_MULTI_MODES = new Set(['singleton', 'multi-pin', 'multi-address', 'multi-bus', 'unlimited']);
const VALID_PHASES = new Set(['init', 'update', 'read', 'act', 'config', 'callback']);
const VALID_FLOW_DIRS = new Set(['in', 'out', 'bi']);
const VALID_SEVERITIES = new Set(['critical', 'warning', 'tip']);

const UNSAFE_HTML_RE = /<\s*(?:script|iframe|object|embed|filter)\b|javascript\s*:|\bon[a-z]+\s*=/i;
const FORBIDDEN_TERM_RE = /\b(?:Arduino|SPI)\b/i;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function isNonNegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

function isPosNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

function hasUniqueStrings(arr: unknown): arr is string[] {
  if (!Array.isArray(arr)) return false;
  const seen = new Set<string>();
  for (const item of arr) {
    if (!isNonEmptyString(item) || seen.has(item)) return false;
    seen.add(item);
  }
  return true;
}

function checkSanitizedHtml(html: unknown, path: string, errors: string[]): void {
  if (html === undefined) return;
  if (typeof html !== 'string') {
    errors.push(`${path}: must be a string`);
    return;
  }
  if (UNSAFE_HTML_RE.test(html)) {
    errors.push(`${path}: contains unsafe HTML construct or SVG <filter>`);
  }
  if (FORBIDDEN_TERM_RE.test(html)) {
    errors.push(`${path}: contains policy-forbidden term`);
  }
}

export interface ValidateDriverPackCoreOptions {
  /** When true, every entry in driver.depends must match a driverId present in the same pack. */
  readonly requireInternalDepends?: boolean;
}

export function validateDriverPackCore(
  input: unknown,
  options: ValidateDriverPackCoreOptions = {}
): DriverPackValidationResult {
  const errors: string[] = [];
  if (!isRecord(input)) {
    return { valid: false, errors: ['pack-core root must be an object'] };
  }

  if (input.schema !== DRIVER_PACK_CORE_SCHEMA) {
    errors.push(`schema: expected "${DRIVER_PACK_CORE_SCHEMA}"`);
  }
  if (!isNonEmptyString(input.packId) || !PACK_ID_RE.test(input.packId)) {
    errors.push('packId: invalid identifier');
  }
  if (!isNonEmptyString(input.packVersion) || !SEMVER_RE.test(input.packVersion)) {
    errors.push('packVersion: expected semver string');
  }
  if (typeof input.codeProfileId !== 'string' || !VALID_CODE_PROFILES.has(input.codeProfileId)) {
    errors.push('codeProfileId: unsupported CodeProfileId');
  }
  if (typeof input.language !== 'string' || !VALID_LANGUAGES.has(input.language)) {
    errors.push('language: expected c, cpp, python, or asm');
  }
  if (!isNonEmptyString(input.ecosystem)) errors.push('ecosystem: required non-empty string');
  if (!isNonEmptyString(input.license)) errors.push('license: required non-empty string');
  if (!isNonEmptyString(input.sourceRepo)) errors.push('sourceRepo: required non-empty URI string');
  if (!isNonEmptyString(input.sourceRef)) errors.push('sourceRef: required non-empty string');

  if (!hasUniqueStrings(input.locales) || input.locales.length === 0) {
    errors.push('locales: must be a non-empty array of unique locale strings');
  } else {
    if (!input.locales.includes('en')) errors.push('locales: must include canonical "en" locale');
    for (const loc of input.locales) {
      if (!LOCALE_RE.test(loc)) errors.push(`locales: invalid locale code "${loc}"`);
    }
  }

  if (!hasUniqueStrings(input.supportedMcus) || input.supportedMcus.length === 0) {
    errors.push('supportedMcus: must be a non-empty array of unique MCU architectures');
  } else {
    for (const mcu of input.supportedMcus) {
      if (!VALID_MCUS.has(mcu)) errors.push(`supportedMcus: unknown MCU "${mcu}"`);
    }
  }

  if (!Array.isArray(input.drivers)) {
    errors.push('drivers: must be an array');
    return { valid: errors.length === 0, errors };
  }

  const seenDriverIds = new Set<string>();
  const pendingDeps: Array<{ driverId: string; dep: string }> = [];

  for (let i = 0; i < input.drivers.length; i++) {
    const d = input.drivers[i];
    const p = `drivers[${i}]`;
    if (!isRecord(d)) {
      errors.push(`${p}: must be an object`);
      continue;
    }

    if (!isNonEmptyString(d.driverId) || !DRIVER_ID_RE.test(d.driverId)) {
      errors.push(`${p}.driverId: invalid identifier`);
    } else if (seenDriverIds.has(d.driverId)) {
      errors.push(`${p}.driverId: duplicate driverId "${d.driverId}"`);
    } else {
      seenDriverIds.add(d.driverId);
    }

    const dLabel = isNonEmptyString(d.driverId) ? `drivers[${d.driverId}]` : p;
    if (!isNonEmptyString(d.library)) errors.push(`${dLabel}.library: required non-empty string`);
    if (!isNonEmptyString(d.entrypoint)) errors.push(`${dLabel}.entrypoint: required non-empty string`);
    if (!hasUniqueStrings(d.componentIds) || d.componentIds.length === 0) {
      errors.push(`${dLabel}.componentIds: must be a non-empty array of unique strings`);
    }
    if (!hasUniqueStrings(d.targets) || d.targets.length === 0) {
      errors.push(`${dLabel}.targets: must be a non-empty array of unique MCU targets`);
    } else {
      for (const mcu of d.targets) {
        if (!VALID_MCUS.has(mcu)) errors.push(`${dLabel}.targets: unknown MCU "${mcu}"`);
      }
    }

    if (!isRecord(d.compatByMcu)) {
      errors.push(`${dLabel}.compatByMcu: must be an object`);
    } else {
      for (const [mcu, compat] of Object.entries(d.compatByMcu)) {
        if (!VALID_MCUS.has(mcu)) errors.push(`${dLabel}.compatByMcu.${mcu}: unknown MCU`);
        if (typeof compat !== 'string' || !VALID_COMPATS.has(compat)) {
          errors.push(`${dLabel}.compatByMcu.${mcu}: invalid compatibility status`);
        }
      }
    }

    if (!isRecord(d.cardinality)) {
      errors.push(`${dLabel}.cardinality: must be an object`);
    } else {
      const { maxInstances, multiInstanceMode } = d.cardinality;
      const validMax = maxInstances === null || (typeof maxInstances === 'number' && Number.isInteger(maxInstances) && maxInstances >= 1);
      if (!validMax) errors.push(`${dLabel}.cardinality.maxInstances: must be integer >= 1 or null`);
      if (typeof multiInstanceMode !== 'string' || !VALID_MULTI_MODES.has(multiInstanceMode)) {
        errors.push(`${dLabel}.cardinality.multiInstanceMode: invalid mode`);
      } else if (multiInstanceMode === 'singleton' && maxInstances !== 1) {
        errors.push(`${dLabel}.cardinality: singleton mode requires maxInstances === 1`);
      }
    }

    if (!isRecord(d.sramBytes) || !isNonNegInt(d.sramBytes.default)) {
      errors.push(`${dLabel}.sramBytes.default: must be a non-negative integer`);
    }

    if (!isRecord(d.mcuResources)) {
      errors.push(`${dLabel}.mcuResources: must be an object`);
    }

    if (!hasUniqueStrings(d.conflictsWith)) {
      errors.push(`${dLabel}.conflictsWith: must be an array of unique strings`);
    }
    if (!Array.isArray(d.pinConstraints)) {
      errors.push(`${dLabel}.pinConstraints: must be an array`);
    }
    if (!hasUniqueStrings(d.depends)) {
      errors.push(`${dLabel}.depends: must be an array of unique strings`);
    } else if (isNonEmptyString(d.driverId)) {
      for (const dep of d.depends) pendingDeps.push({ driverId: d.driverId, dep });
    }

    if (!isRecord(d.loopContract)) {
      errors.push(`${dLabel}.loopContract: must be an object`);
    } else {
      const lc = d.loopContract;
      if (typeof lc.required !== 'boolean') errors.push(`${dLabel}.loopContract.required: boolean required`);
      if (typeof lc.blocking !== 'boolean') errors.push(`${dLabel}.loopContract.blocking: boolean required`);
      if (typeof lc.delaySensitive !== 'boolean') errors.push(`${dLabel}.loopContract.delaySensitive: boolean required`);
      if (lc.required === true && !isNonEmptyString(lc.updateFn)) {
        errors.push(`${dLabel}.loopContract.updateFn: required when loopContract.required is true`);
      }
      if (lc.maxPeriodMs !== undefined && !isPosNum(lc.maxPeriodMs)) {
        errors.push(`${dLabel}.loopContract.maxPeriodMs: must be > 0`);
      }
      if (lc.minCallHz !== undefined && !isPosNum(lc.minCallHz)) {
        errors.push(`${dLabel}.loopContract.minCallHz: must be > 0`);
      }
      if (lc.maxBlockingMs !== undefined && !isPosNum(lc.maxBlockingMs)) {
        errors.push(`${dLabel}.loopContract.maxBlockingMs: must be > 0`);
      }
    }

    if (!isRecord(d.api) || !Array.isArray(d.api.functions)) {
      errors.push(`${dLabel}.api.functions: must be an array`);
    } else {
      const seenFns = new Set<string>();
      for (let fi = 0; fi < d.api.functions.length; fi++) {
        const fn = d.api.functions[fi];
        const fp = `${dLabel}.api.functions[${fi}]`;
        if (!isRecord(fn)) {
          errors.push(`${fp}: must be an object`);
          continue;
        }
        if (!isNonEmptyString(fn.name)) errors.push(`${fp}.name: required`);
        if (!isNonEmptyString(fn.sig)) errors.push(`${fp}.sig: required`);
        if (!isNonEmptyString(fn.call)) errors.push(`${fp}.call: required`);
        if (typeof fn.phase !== 'string' || !VALID_PHASES.has(fn.phase)) errors.push(`${fp}.phase: invalid phase`);
        if (!isNonEmptyString(fn.returns)) errors.push(`${fp}.returns: required`);
        if (!Array.isArray(fn.params)) errors.push(`${fp}.params: must be an array`);
        if (isNonEmptyString(fn.name)) {
          const fnKey = `${fn.variant ?? 'default'}:${fn.name}`;
          if (seenFns.has(fnKey)) errors.push(`${fp}.name: duplicate function "${fn.name}"`);
          seenFns.add(fnKey);
        }
      }
    }
  }

  if (options.requireInternalDepends) {
    for (const { driverId, dep } of pendingDeps) {
      if (!seenDriverIds.has(dep)) {
        errors.push(`drivers[${driverId}].depends: unknown internal driverId "${dep}"`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export interface ValidateDriverPackL10nOptions {
  /** When true, non-"en" locales may omit untranslated drivers/functions and fall back to canonical "en" at runtime. */
  readonly allowPartialNonEn?: boolean;
}

export function validateDriverPackL10n(
  input: unknown,
  core?: DriverPackCore,
  options: ValidateDriverPackL10nOptions = {}
): DriverPackValidationResult {
  const errors: string[] = [];
  if (!isRecord(input)) {
    return { valid: false, errors: ['pack-l10n root must be an object'] };
  }

  if (input.schema !== DRIVER_PACK_L10N_SCHEMA) {
    errors.push(`schema: expected "${DRIVER_PACK_L10N_SCHEMA}"`);
  }
  if (!isNonEmptyString(input.packId) || !PACK_ID_RE.test(input.packId)) {
    errors.push('packId: invalid identifier');
  }
  if (!isNonEmptyString(input.locale) || !LOCALE_RE.test(input.locale)) {
    errors.push('locale: invalid locale code');
  }

  if (core) {
    if (input.packId !== core.packId) {
      errors.push(`packId: mismatch with pack-core ("${String(input.packId)}" !== "${core.packId}")`);
    }
    if (typeof input.locale === 'string' && !core.locales.includes(input.locale)) {
      errors.push(`locale: "${input.locale}" is not listed in pack-core.locales`);
    }
  }

  if (input.physics !== undefined) {
    if (!isRecord(input.physics)) {
      errors.push('physics: must be an object');
    } else {
      for (const [compId, guide] of Object.entries(input.physics)) {
        const gp = `physics.${compId}`;
        if (!isRecord(guide)) {
          errors.push(`${gp}: must be an object`);
          continue;
        }
        if (!isNonEmptyString(guide.electrical)) errors.push(`${gp}.electrical: required`);
        else if (FORBIDDEN_TERM_RE.test(guide.electrical)) errors.push(`${gp}.electrical: policy-forbidden term`);
        if (typeof guide.flowDir !== 'string' || !VALID_FLOW_DIRS.has(guide.flowDir)) {
          errors.push(`${gp}.flowDir: expected in, out, or bi`);
        }
        if (!Array.isArray(guide.flow) || guide.flow.length < 2 || !guide.flow.every(isNonEmptyString)) {
          errors.push(`${gp}.flow: must contain at least 2 non-empty steps`);
        }
        if (typeof guide.flowNote === 'string' && FORBIDDEN_TERM_RE.test(guide.flowNote)) {
          errors.push(`${gp}.flowNote: policy-forbidden term`);
        }
        checkSanitizedHtml(guide.guideHtml, `${gp}.guideHtml`, errors);
      }
    }
  }

  if (!isRecord(input.drivers)) {
    errors.push('drivers: must be an object');
    return { valid: errors.length === 0, errors };
  }

  for (const [driverId, entry] of Object.entries(input.drivers)) {
    const dp = `drivers.${driverId}`;
    if (!isRecord(entry)) {
      errors.push(`${dp}: must be an object`);
      continue;
    }
    if (!isNonEmptyString(entry.title)) errors.push(`${dp}.title: required`);
    else if (FORBIDDEN_TERM_RE.test(entry.title)) errors.push(`${dp}.title: policy-forbidden term`);
    if (!isNonEmptyString(entry.summary)) errors.push(`${dp}.summary: required`);
    else if (FORBIDDEN_TERM_RE.test(entry.summary)) errors.push(`${dp}.summary: policy-forbidden term`);

    if (!isRecord(entry.apiDocs)) {
      errors.push(`${dp}.apiDocs: must be an object`);
    } else {
      for (const [fnName, fnDoc] of Object.entries(entry.apiDocs)) {
        if (!isRecord(fnDoc) || !isNonEmptyString(fnDoc.desc)) {
          errors.push(`${dp}.apiDocs.${fnName}.desc: required`);
        } else if (FORBIDDEN_TERM_RE.test(fnDoc.desc)) {
          errors.push(`${dp}.apiDocs.${fnName}.desc: policy-forbidden term`);
        }
      }
    }

    if (!Array.isArray(entry.pitfalls)) {
      errors.push(`${dp}.pitfalls: must be an array`);
    } else {
      for (let pi = 0; pi < entry.pitfalls.length; pi++) {
        const pf = entry.pitfalls[pi];
        const pfp = `${dp}.pitfalls[${pi}]`;
        if (!isRecord(pf)) {
          errors.push(`${pfp}: must be an object`);
          continue;
        }
        if (!isNonEmptyString(pf.id)) errors.push(`${pfp}.id: required`);
        if (typeof pf.severity !== 'string' || !VALID_SEVERITIES.has(pf.severity)) {
          errors.push(`${pfp}.severity: expected critical, warning, or tip`);
        }
        if (!isNonEmptyString(pf.text)) errors.push(`${pfp}.text: required`);
        else if (FORBIDDEN_TERM_RE.test(pf.text)) errors.push(`${pfp}.text: policy-forbidden term`);
      }
    }

    checkSanitizedHtml(entry.guideHtml, `${dp}.guideHtml`, errors);
    checkSanitizedHtml(entry.labTasksHtml, `${dp}.labTasksHtml`, errors);
  }

  if (core) {
    const allowPartial = Boolean(options.allowPartialNonEn && input.locale !== 'en');
    const coreDriverIds = new Set(core.drivers.map((d) => d.driverId));
    for (const d of core.drivers) {
      const l10nEntry = input.drivers[d.driverId];
      if (!isRecord(l10nEntry)) {
        if (!allowPartial) {
          errors.push(`drivers.${d.driverId}: missing localization entry`);
        }
        continue;
      }
      const apiDocs = isRecord(l10nEntry.apiDocs) ? l10nEntry.apiDocs : {};
      for (const fn of d.api.functions) {
        if (!apiDocs[fn.name] && !allowPartial) {
          errors.push(`drivers.${d.driverId}.apiDocs.${fn.name}: missing localized function description`);
        }
      }
    }
    for (const key of Object.keys(input.drivers)) {
      if (!coreDriverIds.has(key)) {
        errors.push(`drivers.${key}: orphaned localization entry not present in pack-core`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
