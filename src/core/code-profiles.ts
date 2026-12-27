// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Extensible Code Profile Registry & Declarative Driver Compatibility Engine
import { CATALOG, getDriverCompatFromPack, getPortableApi } from '../catalog';
import { isOptionalPin } from './pin-tiers';
import type {
  ActiveComponentInstance,
  BoardProfile,
  CodeProfileId,
  CodeProfileMeta,
  ComponentDef,
  ComponentPinSpec,
  DriverCompat,
  UartAssignment
} from '../types';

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

function toMacroPrefix(id: string): string {
  return id.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export interface ResolvedComponentCode {
  includes: string[];
  defines: string[];
  globals: string[];
  setup: string[];
  loop: string[];
  usedFallback?: boolean;
  compat: DriverCompat;
}

export function buildGenericScaffoldForComponent(
  def: ComponentDef,
  inst: ActiveComponentInstance,
  board: BoardProfile,
  suffixStr: string,
  uartAssign?: UartAssignment | null
): ResolvedComponentCode {
  const macroBase = `${toMacroPrefix(def.id)}${suffixStr}`;
  const includes: string[] = [];
  const defines: string[] = [];
  const globals: string[] = [];
  const setup: string[] = [];
  const loop: string[] = [];
  const compat = getDriverCompat(def.id, board);

  const getPinVal = (p: ComponentPinSpec): string => {
    const bpId = inst.pinMap?.[p.id];
    const meta = bpId ? board.pins[bpId] : null;
    return meta?.pinNum || bpId || '/* unassigned */';
  };

  if (def.id === 'dc-motor') {
    globals.push('// Drive DC motor via external H-bridge / TB6612FNG driver (never directly from GPIO)');
    return { includes, defines, globals, setup, loop, usedFallback: true, compat };
  }

  const appendActiveOptionalPins = (): void => {
    for (const p of def.pins) {
      if (p.tier !== 'optional') continue;
      if (!inst.pinMap?.[p.id]) continue;
      const pMacro = `${macroBase}_${toMacroPrefix(p.id)}_PIN`;
      defines.push(`#define ${pMacro} ${getPinVal(p)}`);
      if (p.role === 'INT') {
        setup.push(`pinMode(${pMacro}, INPUT_PULLUP); // Optional ${p.id} interrupt (${def.name})`);
      } else if (p.id === 'LED' || p.id === 'SET' || p.id === 'SDN' || p.role === 'PWM') {
        setup.push(`pinMode(${pMacro}, OUTPUT); // Optional ${p.id} control (${def.name})`);
      } else {
        setup.push(`pinMode(${pMacro}, INPUT); // Optional ${p.id} signal (${def.name})`);
      }
    }
  };

  if (def.interface === 'I2C') {
    includes.push('#include <Wire.h>');
    const addr = inst.i2cAddrOverride || def.i2cAddr || '0x00';
    const addrMacro = `${macroBase}_ADDR`;
    defines.push(`#define ${addrMacro} ${addr}`);
    setup.push(`Wire.beginTransmission(${addrMacro});`);
    setup.push(`if (Wire.endTransmission() != 0) {`);
    setup.push(`  Serial.println("${def.name} (${addr}) not found on I2C bus!");`);
    setup.push(`  while (1) { delay(10); }`);
    setup.push(`}`);
    appendActiveOptionalPins();
    loop.push(`// TODO: Read/control ${def.name} over I2C (${addrMacro})`);
    return { includes, defines, globals, setup, loop, usedFallback: true, compat };
  }

  if (def.interface === 'UART') {
    const rxPinSpec = def.pins.find((p) => p.role === 'UART_RX');
    const txPinSpec = def.pins.find((p) => p.role === 'UART_TX');
    const rxMacro = `${macroBase}_RX_PIN`;
    const txMacro = `${macroBase}_TX_PIN`;
    if (rxPinSpec) defines.push(`#define ${rxMacro} ${getPinVal(rxPinSpec)}`);
    if (txPinSpec) defines.push(`#define ${txMacro} ${getPinVal(txPinSpec)}`);

    const baud = uartAssign?.baud || (def.id === 'as608' ? 57600 : (def.id === 'ld2410c' || def.id === 'ld2450' ? 256000 : 9600));
    if (uartAssign && uartAssign.kind === 'sw') {
      const swObj = uartAssign.serialObj;
      includes.push('#include <SoftwareSerial.h> // EspSoftwareSerial (fallback beyond HW-UART1/2)');
      globals.push(`EspSoftwareSerial::UART ${swObj}; // SW-UART (${def.name})`);
      setup.push(`${swObj}.begin(${baud}, SWSERIAL_8N1, ${rxPinSpec ? rxMacro : '-1'}, ${txPinSpec ? txMacro : '-1'}); // ${def.name} (SW-UART)`);
      loop.push(`// if (${swObj}.available()) { uint8_t b = ${swObj}.read(); } // ${def.name} (SW-UART)`);
    } else {
      const serialObj = uartAssign?.serialObj || 'Serial1';
      setup.push(`${serialObj}.begin(${baud}, SERIAL_8N1, ${rxPinSpec ? rxMacro : '-1'}, ${txPinSpec ? txMacro : '-1'}); // ${def.name} (${uartAssign?.badgeLabel || 'HW-UART1'})`);
      loop.push(`// if (${serialObj}.available()) { uint8_t b = ${serialObj}.read(); } // ${def.name} (${uartAssign?.badgeLabel || 'HW-UART1'})`);
    }
    appendActiveOptionalPins();
    return { includes, defines, globals, setup, loop, usedFallback: true, compat };
  }

  const signalPins = def.pins.filter((p) =>
    !isOptionalPin(p) &&
    !['GND', 'POWER_5V', 'POWER_3V3', 'RESET', 'I2C_VCC', 'I2C_GND', 'I2C_SCL', 'I2C_SDA', 'SLOT'].includes(p.role || '')
  );

  for (const p of signalPins) {
    const pMacro = `${macroBase}_${toMacroPrefix(p.id)}_PIN`;
    defines.push(`#define ${pMacro} ${getPinVal(p)}`);
    if (p.role === 'ANALOG') {
      setup.push(`pinMode(${pMacro}, INPUT); // 12-bit ADC (0..4095, max 3.3V!)`);
      loop.push(`// int raw_${toMacroPrefix(def.id).toLowerCase()} = analogRead(${pMacro});`);
    } else if (p.role === 'PWM') {
      setup.push(`pinMode(${pMacro}, OUTPUT); // PWM / LEDC output (${def.name})`);
      loop.push(`// analogWrite(${pMacro}, 128); // or LEDC / servo driver (${def.name})`);
    } else if (p.role === 'INT') {
      setup.push(`pinMode(${pMacro}, INPUT_PULLUP); // Interrupt input (use IRAM_ATTR ISR)`);
      loop.push(`// Handle interrupt event for ${def.name}`);
    } else {
      const mode = p.id === 'TRIG' || p.id === 'SCK' || (p.id === 'DATA' && def.id === 'rf433-tx') ? 'OUTPUT' : 'INPUT';
      setup.push(`pinMode(${pMacro}, ${mode}); // ${def.name} (${p.id})`);
    }
  }
  appendActiveOptionalPins();
  if (!loop.length) loop.push(`// TODO: Poll or drive ${def.name}`);
  return { includes, defines, globals, setup, loop, usedFallback: true, compat };
}
