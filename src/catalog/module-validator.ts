// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Headless Validator for catalog/modules/<id>/module.json (kcomp-module/1) & guide.<lang>.md
import { MODULE_SCHEMA_ID, type ModuleGuideDoc } from '../types';

const MODULE_ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const HEX_ADDR_RE = /^0x[0-9A-Fa-f]{2}$/;
const SOURCE_HASH_RE = /^[0-9a-f]{8}$/;
const VALID_RAILS = new Set(['3V3', '5V']);
const VALID_PIN_TIERS = new Set(['required', 'optional', 'config', 'unused', 'supply']);
const VALID_FLOW_DIRS = new Set(['in', 'out', 'bi']);
const VALID_MOUNT_MODES = new Set<unknown>(['socket-on-shield', 'solder-on-shield', 'cable-breakout']);
const FORBIDDEN_TERM_RE = /\bArduino\b/i;
const RAW_HTML_TAG_RE = /<\s*(?:script|iframe|object|embed|svg|style|filter|div|span|table|p|ul|ol|li|h[1-6])\b|javascript\s*:|\bon[a-z]+\s*=/i;

export interface ModuleValidationResult {
  readonly valid: boolean;
  readonly errors: ReadonlyArray<string>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

/**
 * `physicalMm.headerPitchMm` (2.54 default | 2.0, flat modules only): no two physical pins may sit closer than the
 * pitch, otherwise the socket and insulator bodies of neighbouring pads overlap in the Shield 3D view.
 */
function validateHeaderPitch(pm: Record<string, unknown>): string[] {
  const pitch = pm.headerPitchMm ?? 2.54;
  if (pitch !== 2.54 && pitch !== 2) return ['shieldBridge.physicalMm.headerPitchMm: must be 2.54 | 2.0'];
  if (pitch === 2 && pm.mountStyle === 'upright') return ['shieldBridge.physicalMm.headerPitchMm: 2.0 mm only for flat modules'];
  const pins = (Array.isArray(pm.pins) ? pm.pins : []).filter(
    (p): p is { id?: unknown; xMm: number; yMm: number } => isRecord(p) && typeof p.xMm === 'number' && typeof p.yMm === 'number'
  );
  for (let i = 0; i < pins.length; i++) {
    for (let j = i + 1; j < pins.length; j++) {
      const d = Math.hypot(pins[i].xMm - pins[j].xMm, pins[i].yMm - pins[j].yMm);
      if (d < pitch - 0.01) {
        return [`shieldBridge.physicalMm.pins: ${String(pins[i].id)} and ${String(pins[j].id)} are ${d.toFixed(2)} mm apart, closer than the ${pitch} mm header pitch (set headerPitchMm)`];
      }
    }
  }
  return [];
}

/**
 * `defaultMode` has to be one of the modes the module can have: those in `mountModes`, or without that field all three with
 * a pin table and only the cable without one (`moduleMountModes` in `src/core/shield/mount-modes.ts`).
 */
function validateMountModes(bridge: Record<string, unknown>): string[] {
  const { defaultMode, mountModes, physicalMm } = bridge;
  if (!VALID_MOUNT_MODES.has(defaultMode)) return ['shieldBridge.defaultMode: must be socket-on-shield | solder-on-shield | cable-breakout'];
  if (mountModes === undefined) {
    const hasPinTable = isRecord(physicalMm) && Array.isArray(physicalMm.pins) && physicalMm.pins.length > 0;
    return hasPinTable || defaultMode === 'cable-breakout' ? [] : [`shieldBridge.defaultMode: ${String(defaultMode)} needs physicalMm.pins or mountModes`];
  }
  if (!Array.isArray(mountModes) || mountModes.length === 0 || new Set(mountModes).size !== mountModes.length || !mountModes.every((m) => VALID_MOUNT_MODES.has(m))) {
    return ['shieldBridge.mountModes: must be a non-empty list of different mount modes'];
  }
  return mountModes.includes(defaultMode) ? [] : [`shieldBridge.defaultMode: ${String(defaultMode)} is not in mountModes`];
}

function isPositive(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

/** Limits of a pin with a supply of its own: in order from the lowest to the highest voltage, and with their data sheet. */
function validatePinSupplies(pins: ReadonlyArray<unknown>, moduleMa: unknown): string[] {
  const errors: string[] = [];
  const list = pins.filter((p): p is Record<string, unknown> => isRecord(p));
  const ids = new Set(list.map((p) => p.id));
  for (const p of list) {
    if (p.joinedWith !== undefined && (!ids.has(p.joinedWith) || p.joinedWith === p.id)) {
      errors.push(`pins[${String(p.id)}].joinedWith: must name another pin of the module`);
    }
    if (p.supply === undefined) continue;
    const at = `pins[${String(p.id)}].supply`;
    if (!isRecord(p.supply)) {
      errors.push(`${at}: must be an object`);
      continue;
    }
    const { groundPin, minV, fullV = minV, reducedMa, maxV, peakV, currentMa, stallMa, motorOutputs, source } = p.supply;
    if (!ids.has(groundPin) || groundPin === p.id) errors.push(`${at}.groundPin: must name another pin of the module`);
    if (![minV, fullV, maxV, peakV].every(isPositive) || !(Number(minV) <= Number(fullV) && Number(fullV) < Number(maxV) && Number(maxV) <= Number(peakV))) {
      errors.push(`${at}: needs minV <= fullV < maxV <= peakV`);
    }
    if (p.supply.fullV !== undefined && !isPositive(reducedMa)) errors.push(`${at}.reducedMa: required with fullV`);
    if (motorOutputs === undefined ? !isPositive(currentMa) || !isPositive(stallMa) : !Number.isInteger(motorOutputs) || !isPositive(motorOutputs)) {
      errors.push(`${at}: needs currentMa and stallMa, or motorOutputs for a driver`);
    }
    if (isPositive(currentMa) && currentMa > Number(moduleMa ?? 0)) errors.push(`${at}.currentMa: must not exceed currentMa of the module`);
    if (!isNonEmptyString(source)) errors.push(`${at}.source: data sheet required`);
  }
  return errors;
}

function validateMotor(motor: unknown): string[] {
  if (motor === undefined) return [];
  if (!isRecord(motor)) return ['motor: must be an object'];
  const { minV, maxV, idleMa, stallMa, source } = motor;
  const isInOrder = [minV, maxV, idleMa, stallMa].every(isPositive) && Number(minV) < Number(maxV) && Number(idleMa) < Number(stallMa);
  return [
    ...(isInOrder ? [] : ['motor: needs minV < maxV and idleMa < stallMa']),
    ...(isNonEmptyString(source) ? [] : ['motor.source: data sheet required'])
  ];
}

export function validateModuleJson(input: unknown, expectedId?: string): ModuleValidationResult {
  const errors: string[] = [];
  if (!isRecord(input)) {
    return { valid: false, errors: ['module.json root must be an object'] };
  }

  if (input.schema !== MODULE_SCHEMA_ID) {
    errors.push(`schema: expected "${MODULE_SCHEMA_ID}"`);
  }
  if (!isNonEmptyString(input.id) || !MODULE_ID_RE.test(input.id)) {
    errors.push('id: invalid lowercase hyphenated module ID');
  } else if (expectedId && input.id !== expectedId) {
    errors.push(`id: "${input.id}" does not match folder "${expectedId}"`);
  }

  for (const reqField of ['name', 'category', 'topic', 'interface', 'voltage'] as const) {
    if (!isNonEmptyString(input[reqField])) {
      errors.push(`${reqField}: required non-empty string`);
    } else if (FORBIDDEN_TERM_RE.test(input[reqField] as string)) {
      errors.push(`${reqField}: contains policy-forbidden term`);
    }
  }

  if (input.supportedRails !== undefined) {
    if (
      !Array.isArray(input.supportedRails) ||
      input.supportedRails.length === 0 ||
      !input.supportedRails.every((r) => typeof r === 'string' && VALID_RAILS.has(r))
    ) {
      errors.push('supportedRails: must be non-empty array of "3V3" | "5V"');
    }
  }

  if (input.i2cAddr !== undefined && input.i2cAddr !== null) {
    if (typeof input.i2cAddr !== 'string' || !HEX_ADDR_RE.test(input.i2cAddr)) {
      errors.push('i2cAddr: expected hex string like "0x76" or null');
    }
  }
  if (input.secondI2cAddr !== undefined && input.secondI2cAddr !== null) {
    if (typeof input.secondI2cAddr !== 'string' || !HEX_ADDR_RE.test(input.secondI2cAddr)) {
      errors.push('secondI2cAddr: expected hex string like "0x77" or null');
    }
  }

  if (
    !Array.isArray(input.viewBox) ||
    input.viewBox.length !== 2 ||
    !input.viewBox.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)
  ) {
    errors.push('viewBox: must be [width, height] with positive numbers');
  }

  if (!isRecord(input.pinAnchors)) {
    errors.push('pinAnchors: must be an object');
  } else {
    for (const [pinId, pt] of Object.entries(input.pinAnchors)) {
      if (
        !Array.isArray(pt) ||
        pt.length !== 2 ||
        !pt.every((n) => typeof n === 'number' && Number.isFinite(n))
      ) {
        errors.push(`pinAnchors.${pinId}: must be [x, y]`);
      }
    }
  }

  if (!Array.isArray(input.pins)) {
    errors.push('pins: must be an array');
  } else {
    const anchors = isRecord(input.pinAnchors) ? input.pinAnchors : {};
    for (let i = 0; i < input.pins.length; i++) {
      const p = input.pins[i];
      if (!isRecord(p) || !isNonEmptyString(p.id)) {
        errors.push(`pins[${i}]: missing id`);
        continue;
      }
      if (p.tier !== undefined && (typeof p.tier !== 'string' || !VALID_PIN_TIERS.has(p.tier))) {
        errors.push(`pins[${p.id}].tier: invalid tier "${String(p.tier)}"`);
      }
      if (!input.onboardWirelessSlot && anchors[p.id] === undefined) {
        errors.push(`pinAnchors: missing anchor for pin "${p.id}"`);
      }
    }
    errors.push(...validatePinSupplies(input.pins, input.currentMa));
  }

  // Reject retired legacy fields in canonical kcomp-module/1
  for (const retired of ['svgFile', 'studentInfo', 'warnings', 'docUrl', 'friendlyName', 'subtitle', 'maxReason', 'shortWarn', 'protoNote']) {
    if (retired in input) {
      errors.push(`${retired}: retired field must not appear in module.json (belongs in module.svg or guide.<lang>.md)`);
    }
  }

  if (input.shieldBridge !== undefined) {
    if (!isRecord(input.shieldBridge)) {
      errors.push('shieldBridge: must be an object');
    } else {
      errors.push(...validateMountModes(input.shieldBridge));
      if (input.shieldBridge.physicalMm !== undefined) {
        const pm = input.shieldBridge.physicalMm;
        if (
          !isRecord(pm) ||
          !['widthMm', 'heightMm', 'thicknessMm', 'maxHeightMm'].every(
            (k) => typeof pm[k] === 'number' && Number.isFinite(pm[k] as number) && (pm[k] as number) > 0
          )
        ) {
          errors.push('shieldBridge.physicalMm: positive widthMm, heightMm, thicknessMm, maxHeightMm required');
        }
        if (isRecord(pm) && pm.mountStyle !== undefined) {
          if (pm.mountStyle !== 'flat' && pm.mountStyle !== 'upright') {
            errors.push('shieldBridge.physicalMm.mountStyle: must be flat | upright');
          } else if (pm.mountStyle === 'upright') {
            const rows = new Set((Array.isArray(pm.pins) ? pm.pins : []).map((p) => (isRecord(p) ? p.yMm : undefined)));
            if (rows.size !== 1) errors.push('shieldBridge.physicalMm.mountStyle: upright modules need one 90° header row (all pins share yMm)');
          }
        }
        if (isRecord(pm) && pm.uprightLeads !== undefined) {
          if (pm.uprightLeads !== 'right-angle' && pm.uprightLeads !== 'straight') {
            errors.push('shieldBridge.physicalMm.uprightLeads: must be right-angle | straight');
          } else if (pm.mountStyle !== 'upright') {
            errors.push('shieldBridge.physicalMm.uprightLeads: only valid with mountStyle upright');
          }
        }
        if (isRecord(pm)) errors.push(...validateHeaderPitch(pm));
      }
    }
  }

  errors.push(...validateMotor(input.motor));

  if (input.portableApi !== undefined) {
    if (!isRecord(input.portableApi) || !isNonEmptyString(input.portableApi.header) || !Array.isArray(input.portableApi.functions)) {
      errors.push('portableApi: must define header and functions[]');
    }
  }

  return { valid: errors.length === 0, errors };
}

export function validateModuleGuideDoc(doc: ModuleGuideDoc, isCanonicalEn: boolean): ModuleValidationResult {
  const errors: string[] = [];
  const checkClean = (field: string, val?: string): void => {
    if (!val) return;
    if (FORBIDDEN_TERM_RE.test(val)) errors.push(`${field}: contains policy-forbidden term`);
    if (RAW_HTML_TAG_RE.test(val)) errors.push(`${field}: must not contain raw HTML tags or unsafe URIs`);
  };

  if (isCanonicalEn) {
    if (!doc.friendlyName?.trim()) errors.push('friendlyName: required in guide.en.md');
    if (!doc.subtitle?.trim()) errors.push('subtitle: required in guide.en.md');
    if (!doc.summary.trim()) errors.push('summary: required in guide.en.md');
    if (doc.ideas.length < 2) errors.push('ideas: must contain at least 2 project ideas in guide.en.md');
    if (doc.flow.length < 3) errors.push('flow: must contain at least 3 signal-flow steps in guide.en.md');
    if (!doc.principleMarkdown.trim()) errors.push('body: operating principle Markdown body required in guide.en.md');
  } else if (doc.sourceHash && !SOURCE_HASH_RE.test(doc.sourceHash)) {
    errors.push(`sourceHash: expected 8-char lowercase hex hash, got "${doc.sourceHash}"`);
  }

  if (!VALID_FLOW_DIRS.has(doc.flowDir)) {
    errors.push(`flowDir: invalid "${String(doc.flowDir)}"`);
  }

  checkClean('friendlyName', doc.friendlyName);
  checkClean('subtitle', doc.subtitle);
  checkClean('maxReason', doc.maxReason);
  checkClean('shortWarn', doc.shortWarn);
  checkClean('protoNote', doc.protoNote);
  checkClean('howToConnect', doc.howToConnect);
  checkClean('summary', doc.summary);
  checkClean('flowNote', doc.flowNote);
  checkClean('body', doc.principleMarkdown);
  for (const idea of doc.ideas) checkClean('ideas', idea);
  for (const step of doc.flow) checkClean('flow', step);
  for (const pf of doc.hardwarePitfalls) checkClean(`hardwarePitfalls[${pf.id}]`, pf.text);

  return { valid: errors.length === 0, errors };
}
