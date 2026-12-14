// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Headless Runtime Validator for kcomp-board/1 Board Packages
import { BOARD_SCHEMA_ID, type BoardProfile } from '../types';

export interface BoardValidationResult {
  readonly valid: boolean;
  readonly errors: ReadonlyArray<string>;
}

const BOARD_ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const MCU_ID_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const VALID_FLASH_PROTOCOLS = new Set(['stk500v1', 'esptool', 'external-programmer', 'none']);
const VALID_SELFTEST_ROLES = new Set(['i2c', 'led', 'buzzer', 'analog', 'digital-pullup', 'none']);
const FORBIDDEN_UI_TERM_RE = /\b(?:Arduino|SPI)\b/i;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function isPosNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

function isNonNegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

function checkNoForbiddenTerm(value: unknown, path: string, errors: string[]): void {
  if (typeof value === 'string' && FORBIDDEN_UI_TERM_RE.test(value)) {
    errors.push(`${path}: contains policy-forbidden term`);
  }
}

export function validateBoardJson(raw: unknown): BoardValidationResult {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { valid: false, errors: ['root: must be a JSON object'] };
  }

  if (raw.schema !== BOARD_SCHEMA_ID) {
    errors.push(`schema: expected "${BOARD_SCHEMA_ID}"`);
  }
  if (!isNonEmptyString(raw.id) || !BOARD_ID_RE.test(raw.id)) {
    errors.push('id: must match ^[a-z0-9][a-z0-9-]{1,63}$');
  }
  if (!isNonEmptyString(raw.name)) errors.push('name: required non-empty string');
  else checkNoForbiddenTerm(raw.name, 'name', errors);
  if (!isNonEmptyString(raw.shortName)) errors.push('shortName: required non-empty string');
  else checkNoForbiddenTerm(raw.shortName, 'shortName', errors);
  if (!isNonEmptyString(raw.badge)) errors.push('badge: required non-empty string');
  if (!isNonEmptyString(raw.author)) errors.push('author: required non-empty string');
  if (!isNonEmptyString(raw.license)) errors.push('license: required non-empty SPDX identifier');

  if (!isRecord(raw.mcu)) {
    errors.push('mcu: required object');
  } else {
    if (!isNonEmptyString(raw.mcu.id) || !MCU_ID_RE.test(raw.mcu.id)) errors.push('mcu.id: invalid identifier');
    if (!isNonEmptyString(raw.mcu.family) || !MCU_ID_RE.test(raw.mcu.family)) errors.push('mcu.family: invalid identifier');
    if (!isNonNegInt(raw.mcu.adcBits) || raw.mcu.adcBits < 6) errors.push('mcu.adcBits: must be integer >= 6');
    if (!isPosNum(raw.mcu.adcRefV)) errors.push('mcu.adcRefV: must be positive number');
  }

  if (!isRecord(raw.viewBox) || !isPosNum(raw.viewBox.width) || !isPosNum(raw.viewBox.height)) {
    errors.push('viewBox: width and height must be positive numbers');
  }
  if (!isRecord(raw.canvasPlacement) || !isPosNum(raw.canvasPlacement.scale)) {
    errors.push('canvasPlacement: scale must be positive number');
  }
  if (!isRecord(raw.electrical)) {
    errors.push('electrical: required object');
  } else {
    if (!isPosNum(raw.electrical.sramBytes)) errors.push('electrical.sramBytes: positive number required');
    if (!isPosNum(raw.electrical.flashBytes)) errors.push('electrical.flashBytes: positive number required');
    if (!isPosNum(raw.electrical.usbMaxMa)) errors.push('electrical.usbMaxMa: positive number required');
  }

  if (!isRecord(raw.capabilities)) {
    errors.push('capabilities: required object');
  }

  if (!isNonEmptyString(raw.defaultCodeProfile)) {
    errors.push('defaultCodeProfile: required');
  }
  if (!Array.isArray(raw.supportedCodeProfiles) || raw.supportedCodeProfiles.length === 0) {
    errors.push('supportedCodeProfiles: non-empty array required');
  } else if (isNonEmptyString(raw.defaultCodeProfile) && !raw.supportedCodeProfiles.includes(raw.defaultCodeProfile)) {
    errors.push('defaultCodeProfile: must be listed in supportedCodeProfiles');
  }

  if (raw.flashProfile !== undefined) {
    if (!isRecord(raw.flashProfile)) {
      errors.push('flashProfile: must be an object');
    } else {
      if (!isNonEmptyString(raw.flashProfile.protocol) || !VALID_FLASH_PROTOCOLS.has(raw.flashProfile.protocol)) {
        errors.push(`flashProfile.protocol: unsupported protocol "${String(raw.flashProfile.protocol)}"`);
      }
      if (raw.flashProfile.protocol === 'external-programmer') {
        if (!isNonEmptyString(raw.flashProfile.programmerName)) {
          errors.push('flashProfile.programmerName: required for external-programmer');
        }
        if (!isNonEmptyString(raw.flashProfile.cliHint)) {
          errors.push('flashProfile.cliHint: required for external-programmer');
        }
      }
      if (raw.flashProfile.webUsbProgrammer !== undefined && raw.flashProfile.webUsbProgrammer !== 'usbasp') {
        errors.push(`flashProfile.webUsbProgrammer: unsupported "${String(raw.flashProfile.webUsbProgrammer)}"`);
      }
      if (raw.flashProfile.fuses !== undefined) {
        if (!isRecord(raw.flashProfile.fuses)) {
          errors.push('flashProfile.fuses: must be an object');
        } else {
          for (const k of ['low', 'high', 'extended'] as const) {
            const v = raw.flashProfile.fuses[k];
            if (!isNonNegInt(v) || v > 255) errors.push(`flashProfile.fuses.${k}: byte integer 0..255 required`);
          }
          for (const k of ['extendedMask', 'unlock', 'lock', 'lockMask'] as const) {
            const v = raw.flashProfile.fuses[k];
            if (v !== undefined && (!isNonNegInt(v) || v > 255)) {
              errors.push(`flashProfile.fuses.${k}: byte integer 0..255 required`);
            }
          }
          checkNoForbiddenTerm(raw.flashProfile.fuses.note, 'flashProfile.fuses.note', errors);
        }
      }
      if (raw.flashProfile.bootloaderHexFile !== undefined && !isNonEmptyString(raw.flashProfile.bootloaderHexFile)) {
        errors.push('flashProfile.bootloaderHexFile: non-empty filename required');
      }
      if (raw.flashProfile.micropythonFirmware !== undefined) {
        const mp = raw.flashProfile.micropythonFirmware;
        if (!isRecord(mp)) {
          errors.push('flashProfile.micropythonFirmware: must be an object');
        } else {
          for (const k of ['version', 'variant', 'filename', 'downloadPageUrl', 'directUrl', 'license'] as const) {
            if (!isNonEmptyString(mp[k])) errors.push(`flashProfile.micropythonFirmware.${k}: required`);
          }
          if (!isNonNegInt(mp.flashOffset)) errors.push('flashProfile.micropythonFirmware.flashOffset: non-negative integer required');
          if (typeof mp.eraseAll !== 'boolean') errors.push('flashProfile.micropythonFirmware.eraseAll: boolean required');
          if (typeof mp.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(mp.sha256)) {
            errors.push('flashProfile.micropythonFirmware.sha256: 64-char hex SHA-256 required');
          }
        }
      }
    }
  }

  if (!isRecord(raw.pins) || Object.keys(raw.pins).length === 0) {
    errors.push('pins: non-empty object required');
  }

  if (!Array.isArray(raw.onboardPeripherals)) {
    errors.push('onboardPeripherals: array required');
  } else {
    const seenOb = new Set<string>();
    for (let i = 0; i < raw.onboardPeripherals.length; i++) {
      const ob = raw.onboardPeripherals[i];
      const p = `onboardPeripherals[${i}]`;
      if (!isRecord(ob)) {
        errors.push(`${p}: must be an object`);
        continue;
      }
      if (!isNonEmptyString(ob.id)) errors.push(`${p}.id: required`);
      else if (seenOb.has(ob.id)) errors.push(`${p}.id: duplicate "${ob.id}"`);
      else seenOb.add(ob.id);
      if (!isNonEmptyString(ob.name)) errors.push(`${p}.name: required`);
      else checkNoForbiddenTerm(ob.name, `${p}.name`, errors);
      if (!isNonNegInt(ob.sram)) errors.push(`${p}.sram: non-negative integer required`);
      if (ob.selftestRole !== undefined && (!isNonEmptyString(ob.selftestRole) || !VALID_SELFTEST_ROLES.has(ob.selftestRole))) {
        errors.push(`${p}.selftestRole: invalid role "${String(ob.selftestRole)}"`);
      }
      if (isRecord(ob.info)) {
        checkNoForbiddenTerm(ob.info.summary, `${p}.info.summary`, errors);
        checkNoForbiddenTerm(ob.info.electrical, `${p}.info.electrical`, errors);
        if (Array.isArray(ob.info.ideas)) {
          ob.info.ideas.forEach((idea, idx) => checkNoForbiddenTerm(idea, `${p}.info.ideas[${idx}]`, errors));
        }
        if (Array.isArray(ob.info.tips)) {
          ob.info.tips.forEach((tip, idx) => checkNoForbiddenTerm(tip, `${p}.info.tips[${idx}]`, errors));
        }
      }
      if (Array.isArray(ob.modeVariants)) {
        if (ob.modeVariants.length < 2) errors.push(`${p}.modeVariants: at least 2 variants required`);
        const seenVar = new Set<string>();
        for (const v of ob.modeVariants) {
          if (!isRecord(v) || !isNonEmptyString(v.id)) {
            errors.push(`${p}.modeVariants: each variant requires id`);
            continue;
          }
          if (seenVar.has(v.id)) errors.push(`${p}.modeVariants: duplicate variant "${v.id}"`);
          seenVar.add(v.id);
        }
      }
    }
  }

  if (raw.compile !== undefined) {
    if (!isRecord(raw.compile)) {
      errors.push('compile: must be an object');
    } else {
      if (!isNonEmptyString(raw.compile.core)) errors.push('compile.core: required');
      if (!isNonEmptyString(raw.compile.coreVersion)) errors.push('compile.coreVersion: required');
      if (!isNonEmptyString(raw.compile.toolchainGroup)) errors.push('compile.toolchainGroup: required');
      if (!isNonEmptyString(raw.compile.fqbn)) errors.push('compile.fqbn: required');
      if (raw.compile.artifactFormat !== 'ihex' && raw.compile.artifactFormat !== 'esp-segments') {
        errors.push('compile.artifactFormat: must be "ihex" or "esp-segments"');
      }
      if (!isNonEmptyString(raw.compile.prewarmSketch)) errors.push('compile.prewarmSketch: required');
    }
  }

  return { valid: errors.length === 0, errors };
}

export function isValidBoardProfile(raw: unknown): raw is BoardProfile {
  return validateBoardJson(raw).valid;
}
