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
const VALID_SHIELD_TOPOLOGIES = new Set(['top-shield', 'carrier-baseboard', 'wing-carrier']);
const VALID_CONNECTOR_KINDS = new Set(['female-up', 'male-down', 'male-up', 'solder-pads']);
const VALID_KEEPOUT_KINDS = new Set(['copper', 'height', 'access', 'all']);
const VALID_ENCLOSURE_KINDS = new Set(['side-port', 'top-window', 'top-actuator', 'acoustic', 'sensor-exposure', 'rf-keepout', 'mount-boss']);
const VALID_ENCLOSURE_FACES = new Set(['top', 'bottom', 'north', 'south', 'east', 'west']);
const VALID_ORIENTATIONS = new Set([0, 90, 180, 270]);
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

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** A real calendar day as YYYY-MM-DD. */
function isIsoDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const day = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(v);
}

function validateMechanicalSpec(rawMech: unknown, pinMap: Record<string, unknown> | null, errors: string[]): void {
  if (!isRecord(rawMech)) {
    errors.push('mechanical: must be an object');
    return;
  }
  if (!isPosNum(rawMech.widthMm)) errors.push('mechanical.widthMm: positive number required');
  if (!isPosNum(rawMech.heightMm)) errors.push('mechanical.heightMm: positive number required');
  if (rawMech.pcbThicknessMm !== undefined && !isPosNum(rawMech.pcbThicknessMm)) {
    errors.push('mechanical.pcbThicknessMm: positive number required');
  }
  if (rawMech.supportsShield !== undefined && typeof rawMech.supportsShield !== 'boolean') {
    errors.push('mechanical.supportsShield: boolean required');
  }
  if (rawMech.defaultShieldTopology !== undefined && (!isNonEmptyString(rawMech.defaultShieldTopology) || !VALID_SHIELD_TOPOLOGIES.has(rawMech.defaultShieldTopology))) {
    errors.push(`mechanical.defaultShieldTopology: invalid "${String(rawMech.defaultShieldTopology)}"`);
  }

  const holeIds = new Set<string>();
  if (!Array.isArray(rawMech.mountingHoles)) {
    errors.push('mechanical.mountingHoles: array required');
  } else {
    rawMech.mountingHoles.forEach((h, i) => {
      const p = `mechanical.mountingHoles[${i}]`;
      if (!isRecord(h)) {
        errors.push(`${p}: object required`);
        return;
      }
      if (!isNonEmptyString(h.id)) errors.push(`${p}.id: required`);
      else holeIds.add(h.id);
      if (!isFiniteNum(h.xMm) || !isFiniteNum(h.yMm)) errors.push(`${p}: finite xMm/yMm required`);
      if (!isPosNum(h.drillMm)) errors.push(`${p}.drillMm: positive number required`);
    });
  }

  const headerIds = new Set<string>();
  if (!Array.isArray(rawMech.headers)) {
    errors.push('mechanical.headers: array required');
  } else {
    rawMech.headers.forEach((hdr, i) => {
      const p = `mechanical.headers[${i}]`;
      if (!isRecord(hdr)) {
        errors.push(`${p}: object required`);
        return;
      }
      if (!isNonEmptyString(hdr.id)) errors.push(`${p}.id: required`);
      else headerIds.add(hdr.id);
      if (!isNonEmptyString(hdr.label)) errors.push(`${p}.label: required`);
      else checkNoForbiddenTerm(hdr.label, `${p}.label`, errors);
      if (!isFiniteNum(hdr.xMm) || !isFiniteNum(hdr.yMm)) errors.push(`${p}: finite xMm/yMm required`);
      if (!isPosNum(hdr.pitchMm)) errors.push(`${p}.pitchMm: positive number required`);
      if (!isNonNegInt(hdr.pinCount) || hdr.pinCount < 1) errors.push(`${p}.pinCount: integer >= 1 required`);
      if (!VALID_ORIENTATIONS.has(hdr.orientationDeg as number)) errors.push(`${p}.orientationDeg: must be 0, 90, 180 or 270`);
      if (hdr.boardConnectorKind !== undefined && (!isNonEmptyString(hdr.boardConnectorKind) || !VALID_CONNECTOR_KINDS.has(hdr.boardConnectorKind))) {
        errors.push(`${p}.boardConnectorKind: invalid "${String(hdr.boardConnectorKind)}"`);
      }
      if (!Array.isArray(hdr.pins) || hdr.pins.length !== hdr.pinCount) {
        errors.push(`${p}.pins: length must match pinCount`);
      } else if (pinMap) {
        for (const pinId of hdr.pins) {
          if (typeof pinId !== 'string' || !(pinId in pinMap)) {
            errors.push(`${p}.pins: unknown pin "${String(pinId)}"`);
          }
        }
      }
    });
  }

  if (Array.isArray(rawMech.keepOutZones)) {
    rawMech.keepOutZones.forEach((z, i) => {
      const p = `mechanical.keepOutZones[${i}]`;
      if (!isRecord(z)) {
        errors.push(`${p}: object required`);
        return;
      }
      if (!isNonEmptyString(z.id)) errors.push(`${p}.id: required`);
      if (!isNonEmptyString(z.reason)) errors.push(`${p}.reason: required`);
      else checkNoForbiddenTerm(z.reason, `${p}.reason`, errors);
      if (!isFiniteNum(z.xMm) || !isFiniteNum(z.yMm) || !isPosNum(z.widthMm) || !isPosNum(z.heightMm)) {
        errors.push(`${p}: valid xMm/yMm and positive widthMm/heightMm required`);
      }
      if (z.kind !== undefined && (!isNonEmptyString(z.kind) || !VALID_KEEPOUT_KINDS.has(z.kind))) {
        errors.push(`${p}.kind: invalid "${String(z.kind)}"`);
      }
    });
  }

  if (Array.isArray(rawMech.shieldPresets)) {
    rawMech.shieldPresets.forEach((pr, i) => {
      const p = `mechanical.shieldPresets[${i}]`;
      if (!isRecord(pr)) {
        errors.push(`${p}: object required`);
        return;
      }
      if (!isNonEmptyString(pr.id)) errors.push(`${p}.id: required`);
      if (!isNonEmptyString(pr.label)) errors.push(`${p}.label: required`);
      else checkNoForbiddenTerm(pr.label, `${p}.label`, errors);
      if (!isNonEmptyString(pr.topology) || !VALID_SHIELD_TOPOLOGIES.has(pr.topology)) {
        errors.push(`${p}.topology: invalid "${String(pr.topology)}"`);
      }
      if (!Array.isArray(pr.outlinePolygonMm) || pr.outlinePolygonMm.length < 3) {
        errors.push(`${p}.outlinePolygonMm: polygon with >= 3 vertices required`);
      }
      if (!Array.isArray(pr.includeHeaderIds)) {
        errors.push(`${p}.includeHeaderIds: array required`);
      } else {
        for (const hid of pr.includeHeaderIds) {
          if (typeof hid !== 'string' || !headerIds.has(hid)) {
            errors.push(`${p}.includeHeaderIds: unknown header "${String(hid)}"`);
          }
        }
      }
      if (Array.isArray(pr.includeMountingHoleIds)) {
        for (const mhid of pr.includeMountingHoleIds) {
          if (typeof mhid !== 'string' || !holeIds.has(mhid)) {
            errors.push(`${p}.includeMountingHoleIds: unknown mounting hole "${String(mhid)}"`);
          }
        }
      }
    });
  }

  if (Array.isArray(rawMech.enclosureFeatures)) {
    rawMech.enclosureFeatures.forEach((f, i) => {
      const p = `mechanical.enclosureFeatures[${i}]`;
      if (!isRecord(f)) {
        errors.push(`${p}: object required`);
        return;
      }
      if (!isNonEmptyString(f.id)) errors.push(`${p}.id: required`);
      if (!isNonEmptyString(f.kind) || !VALID_ENCLOSURE_KINDS.has(f.kind)) {
        errors.push(`${p}.kind: invalid "${String(f.kind)}"`);
      }
      if (!isNonEmptyString(f.accessFace) || !VALID_ENCLOSURE_FACES.has(f.accessFace)) {
        errors.push(`${p}.accessFace: invalid "${String(f.accessFace)}"`);
      }
      if (!isPosNum(f.widthUm) || !isPosNum(f.heightUm)) {
        errors.push(`${p}: positive widthUm/heightUm required`);
      }
    });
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
      if (raw.flashProfile.androidVerified !== undefined && !isIsoDate(raw.flashProfile.androidVerified)) {
        errors.push('flashProfile.androidVerified: date YYYY-MM-DD required');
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

  if (raw.mechanical !== undefined) {
    validateMechanicalSpec(raw.mechanical, isRecord(raw.pins) ? raw.pins : null, errors);
  }

  return { valid: errors.length === 0, errors };
}

export function isValidBoardProfile(raw: unknown): raw is BoardProfile {
  return validateBoardJson(raw).valid;
}
