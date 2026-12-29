// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Extensible Code Profile Registry & Declarative Driver Compatibility Engine
import { CATALOG, getDriverCompatFromPack, getPortableApi } from '../catalog';
import type { BoardProfile, CodeProfileId, CodeProfileMeta, ComponentDef, DriverCompat } from '../types';

export const CODE_PROFILES: Record<CodeProfileId, CodeProfileMeta> = {
  'board-driver-cpp': {
    id: 'board-driver-cpp',
    labelKey: 'codeProfile.boardDriverCpp',
    descKey: 'codeProfile.boardDriverCppDesc',
    available: true,
    fileExt: '.ino',
    language: 'cpp',
    deployMode: 'compile-flash'
  },
  'generic-scaffold': {
    id: 'generic-scaffold',
    labelKey: 'codeProfile.genericScaffold',
    descKey: 'codeProfile.genericScaffoldDesc',
    available: true,
    fileExt: '.ino',
    language: 'cpp',
    deployMode: 'compile-flash'
  },
  'micropython-esp32': {
    id: 'micropython-esp32',
    labelKey: 'codeProfile.micropythonEsp32',
    descKey: 'codeProfile.micropythonEsp32Desc',
    available: true,
    fileExt: '.py',
    language: 'python',
    deployMode: 'micropython-repl'
  },
  'kcomp-portable': {
    id: 'kcomp-portable',
    labelKey: 'codeProfile.kcompPortable',
    descKey: 'codeProfile.kcompPortableDesc',
    available: true,
    beta: true,
    fileExt: '.ino',
    language: 'cpp',
    deployMode: 'compile-flash'
  },
  'oss-standard': {
    id: 'oss-standard',
    labelKey: 'codeProfile.ossStandard',
    descKey: 'codeProfile.ossStandardDesc',
    available: false,
    fileExt: '.ino',
    language: 'cpp',
    deployMode: 'compile-flash'
  },
  'bare-metal': {
    id: 'bare-metal',
    labelKey: 'codeProfile.bareMetal',
    descKey: 'codeProfile.bareMetalDesc',
    available: false,
    fileExt: '.c',
    language: 'c',
    deployMode: 'compile-flash'
  },
  'python-node': {
    id: 'python-node',
    labelKey: 'codeProfile.pythonNode',
    descKey: 'codeProfile.pythonNodeDesc',
    available: false,
    fileExt: '.py',
    language: 'python',
    deployMode: 'host-runtime'
  }
};

const CATALOG_BY_ID: ReadonlyMap<string, ComponentDef> = new Map(
  CATALOG.components.map((c) => [c.id, c])
);
const AVR_ONLY_INCLUDE_RE = /\bSoftwareSerial\.h\b/i;

/** Modules in progress: `module.json` names no function and no verified driver (TFT `#125`, 433 MHz radio `#198`). */
export function hasNoDriverYet(compKey: string): boolean {
  const api = getPortableApi(compKey);
  return !!api && api.verified === false && api.functions.length === 0;
}

export function getDriverCompat(
  compKey: string,
  board: BoardProfile,
  profileId?: CodeProfileId | null
): DriverCompat {
  const activeProfile = normalizeCodeProfile(profileId, board);
  const fromActivePack = getDriverCompatFromPack(compKey, activeProfile, board.mcu, board.defaultDriverPackId);
  if (fromActivePack) return fromActivePack;
  if (hasNoDriverYet(compKey)) return 'unsupported';
  if (board.mcu.family === 'avr' && activeProfile === 'board-driver-cpp') return 'verified';

  // Native onboard peripherals of the active board (e.g. ESP32-S3 Wi-Fi / RGB LED)
  if (board.onboardPeripherals.some((o) => o.id === compKey)) return 'verified';

  // Consult canonical board driver pack metadata even under generic scaffold profiles
  const fromCanonicalPack = getDriverCompatFromPack(compKey, 'board-driver-cpp', board.mcu, board.defaultDriverPackId);
  if (fromCanonicalPack) return fromCanonicalPack;

  // Declarative fallback derived from catalog component metadata (zero hardcoded ID map)
  const def = CATALOG_BY_ID.get(compKey);
  if (def) {
    if (def.supportedBoards && !def.supportedBoards.includes(board.id)) return 'unsupported';
    const includes = def.code?.includes || [];
    if (includes.some((inc) => AVR_ONLY_INCLUDE_RE.test(inc))) return 'avr-only';
    return 'verified';
  }

  if (compKey.startsWith('onboard_') || compKey === 'oled_grid') return 'avr-only';
  return 'portable-untested';
}

export function getSupportedProfiles(board: BoardProfile): CodeProfileMeta[] {
  return (board.supportedCodeProfiles || ['generic-scaffold'])
    .map((id) => CODE_PROFILES[id])
    .filter((m) => !!m && m.available);
}

export function normalizeCodeProfile(profileId: string | null | undefined, board: BoardProfile): CodeProfileId {
  if (profileId && board.supportedCodeProfiles.includes(profileId as CodeProfileId)) {
    return profileId as CodeProfileId;
  }
  return board.defaultCodeProfile;
}

export function getCodeProfileMeta(
  profileId: string | null | undefined,
  board: BoardProfile
): CodeProfileMeta {
  const normalized = normalizeCodeProfile(profileId, board);
  return CODE_PROFILES[normalized] || CODE_PROFILES['generic-scaffold'];
}

export function getSketchDownloadFilename(
  slug: string,
  profileId: string | null | undefined,
  board: BoardProfile
): string {
  const meta = getCodeProfileMeta(profileId, board);
  const safeBase = slug.replace(/-/g, '_');
  return `${safeBase}${meta.fileExt}`;
}

export function isCompiledCodeProfile(
  profileId: string | null | undefined,
  board: BoardProfile
): boolean {
  const meta = getCodeProfileMeta(profileId, board);
  return meta.deployMode !== 'micropython-repl' && meta.deployMode !== 'host-runtime';
}
