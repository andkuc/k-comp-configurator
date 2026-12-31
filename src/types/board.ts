// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
import type { CodeProfileId } from './codegen';
import type { BoardMechanicalSpec } from './mechanical';
import type { BoardPowerInput } from './power';

export type {
  BoardConnectorKind,
  BoardMechanicalSpec,
  Body3dPrimitive,
  EnclosureAccessFace,
  EnclosureFeatureHint,
  EnclosureFeatureKind,
  IntUm,
  MechanicalHeaderSpec,
  MechanicalHoleSpec,
  MechanicalKeepOutKind,
  MechanicalKeepOutZone,
  ShieldMountingTopology,
  ShieldOutlineCutoutPreset,
  ShieldOutlinePreset
} from './mechanical';

export const BOARD_SCHEMA_ID = 'kcomp-board/1' as const;
export const BOARD_L10N_SCHEMA_ID = 'kcomp-board-l10n/1' as const;

/** Open MCU identifier (e.g. 'atmega328p', 'esp32s3', 'attiny85'). */
export type McuArchitecture = string;

export interface BoardMcuSpec {
  id: McuArchitecture;
  family: string;
  adcBits: number;
  adcRefV: number;
  /**
   * Highest voltage the converter measures, for chips with a reference of their own. Without it the rail is the reference:
   * the range ends at `adcRefV`, and a sinking rail makes readings too high.
   */
  adcMaxV?: number;
  /**
   * Most current (mA) one signal pin can carry, from the data sheet: the absolute maximum rating, or the drive strength a pin has
   * from the start when no such rating is named. Without it nobody warns of a motor straight at a pin.
   */
  pinMaxMa?: number;
}

export type I2CHeaderPinRole = 'VCC' | 'GND' | 'SCL' | 'SDA';
export type BoardFlashProtocol = 'stk500v1' | 'esptool' | 'external-programmer' | 'none';
export type BoardOnboardSelftestRole = 'i2c' | 'led' | 'buzzer' | 'analog' | 'digital-pullup' | 'none';

export interface BoardPin {
  label: string;
  group: string;
  pinNum?: string;
  /** Optional explicit C/C++ MCU pin expression for codegen & self-test (e.g. "A0", "8", "PB3"). */
  mcuExpr?: string;
  caps: string[];
  shared?: boolean;
  freeDefault?: boolean;
  blocked?: boolean;
  blockedShort?: string;
  blockedReason?: string;
  reason?: string;
  onboard?: string;
  onboardSlot?: string;
  dip?: number;
  note?: string;
  approach?: 'top' | 'bottom' | 'left' | 'right';
  adcChannel?: 'ADC1' | 'ADC2';
  strapping?: boolean;
  strappingNote?: string;
  capHint?: string;
  signalPin?: boolean;
  headerId?: string;
  headerRole?: I2CHeaderPinRole;
  x: number;
  y: number;
}

export interface DipSwitchSpec {
  id: number;
  pin: string;
  name: string;
  shortName?: string;
  defaultOn: boolean;
  lockedOn?: boolean;
  onboardId?: string;
  note?: string;
}

export interface I2CHeaderSpec {
  label: string;
  locationKey?: string;
  supportsBreadboardHub?: boolean;
  VCC: string;
  GND: string;
  SCL: string;
  SDA: string;
}

export interface BoardCanvasPlacement {
  tx: number;
  ty: number;
  scale: number;
}

export interface BoardCarrierPowerRailSpec {
  id: string;
  side: 'left' | 'right';
  netId: string;
  label: string;
  color: string;
  stripeColor: string;
  x: number;
  ys: number[];
  feederPinId: string;
}

export interface BoardCarrierSpec {
  id: 'breadboard-center';
  defaultEnabled: boolean;
  localBounds: { minX: number; minY: number; maxX: number; maxY: number };
  canvasPlacement: BoardCanvasPlacement;
  leftHoleXs: number[];
  rightHoleXs: number[];
  rowYs: number[];
  powerRails: BoardCarrierPowerRailSpec[];
}

export interface BoardBreadboardSpec {
  cols: number;
  colX: number[];
  topY: number[];
  botY: number[];
}

export const BOARD_USB_SERIAL_ANCHOR_ID = 'board_usb_serial';

export interface BoardAnchorRect {
  x: number;
  y: number;
  w: number;
  h: number;
  rx?: number;
  /** Optional secondary visual indicator (e.g. Native USB-C alongside primary UART USB-C). */
  secondary?: boolean;
}

export interface BoardHighlightAnchor {
  id: string;
  accent: string;
  label?: string;
  desc?: string;
  labelKey?: string;
  descKey?: string;
  rects: BoardAnchorRect[];
}

export interface BoardOnboardZone {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rx: number;
  accent: string;
  flashRect?: { x: number; y: number; w: number; h: number };
}

export interface BoardOnboardPinBinding {
  pinId: string;
  roleLabel?: string;
  roleSuffix?: string;
  dip?: number | null;
  hardwired?: boolean;
}

export interface BoardOnboardSignalFlow {
  dir: 'in' | 'out' | 'bi';
  steps: string[];
  note?: string;
}

export interface BoardOnboardInfoSpec {
  summary?: string;
  ideas?: string[];
  electrical?: string;
  tips?: string[];
  signalFlow?: BoardOnboardSignalFlow;
}

export interface BoardOnboardModeVariant {
  id: string;
  label: string;
  shortLabel: string;
  labelKey?: string;
  shortLabelKey?: string;
  titleKey?: string;
  sramBytes: number;
  driverId?: string;
  isLowMemory?: boolean;
  code?: Record<string, any>;
}

export interface BoardOnboardPeripheral {
  id: string;
  name: string;
  shortName?: string;
  pinInfo?: string;
  defaultEnabled?: boolean;
  hardwired?: boolean;
  sram: number;
  dip?: number | null;
  dipIds?: number[];
  accent?: string;
  currentMa?: number;
  i2cAddr?: string;
  driverId?: string;
  selftestRole?: BoardOnboardSelftestRole;
  conflictPins?: string[];
  conflictWarningKey?: string;
  pins?: BoardOnboardPinBinding[];
  isWifiRadio?: boolean;
  isWirelessSlot?: boolean;
  modeVariants?: BoardOnboardModeVariant[];
  info?: BoardOnboardInfoSpec;
  code?: Record<string, any>;
}

export interface BoardDeadmanPinSpec {
  boardPinId: string;
  mcuPinExpr?: string;
  label: string;
  activeLow?: boolean;
  dipId?: number;
}

export interface BoardSelfTestConfig {
  deadmanPin?: BoardDeadmanPinSpec;
}



export interface BoardElectricalSpec {
  logicVoltage: 5 | 3.3 | 1.8;
  sramBytes: number;
  sramBaseOverheadBytes: number;
  flashBytes: number;
  psramBytes?: number;
  usbMaxMa: number;
  baseCurrentMa: number;
}

export interface BoardCapabilitiesSpec {
  hasPinMux: boolean;
  hardwareUartCount: number;
  strappingPins?: string[];
  adc1Pins?: string[];
  adc2WifiConflictPins?: string[];
  hasDipSwitches: boolean;
  hasBreadboard: boolean;
  hasWirelessSlot: boolean;
  hasOnboardPeripherals: boolean;
  hasWifi?: boolean;
  /** Defaults to true when omitted; set false on standalone onboard-only boards (e.g. TinyArcBuddy). */
  supportsExternalModules?: boolean;
}

export interface BoardPowerPinPriority {
  GND: string[];
  POWER_5V: string[];
  POWER_3V3: string[];
  RESET: string[];
}

export type BoardResetStrategyId = 'mcp2221-webhid' | 'cdc-dtr' | 'cdc-dtr-rts' | 'manual';

export interface BoardUsbFilter {
  vendorId: number;
  productId?: number;
}

export interface BoardFlashOffsetPreset {
  label: string;
  offset: number;
}

export type BoardWebUsbProgrammerId = 'usbasp';

/** Declarative AVR fuse & lock-bit configuration for ICSP flashing (USBasp via WebUSB). */
export interface BoardFuseSpec {
  low: number;
  high: number;
  extended: number;
  /** Bitmask applied when verifying extended fuse readback (e.g. 0x07 on ATmega328P where upper bits are unused). */
  extendedMask?: number;
  unlock?: number;
  lock?: number;
  /** Bitmask applied when verifying lock bits readback (e.g. 0x3F on ATmega328P). */
  lockMask?: number;
  /** Optional human-readable summary (e.g. "8 MHz internal RC" or "16 MHz crystal + Optiboot 512 B"). */
  note?: string;
}

/** Declarative upstream MicroPython firmware reference (no third-party binaries stored in repo). */
export interface BoardMicroPythonFirmwareSpec {
  readonly version: string;
  readonly variant: string;
  readonly filename: string;
  readonly downloadPageUrl: string;
  readonly directUrl: string;
  readonly flashOffset: number;
  readonly eraseAll: boolean;
  readonly sha256: string;
  readonly license: string;
}

/** Declarative browser-flashing / external-programmer profile per board. */
export interface BoardFlashProfile {
  protocol: BoardFlashProtocol;
  uploadBaud: number;
  fallbackUploadBauds?: ReadonlyArray<number>;
  flashSizeBytes: number;
  pageSizeBytes?: number;
  defaultAppOffset?: number;
  chipFamily?: string;
  signature?: readonly [number, number, number];
  resetChain: ReadonlyArray<BoardResetStrategyId>;
  autoResetDipSwitchId?: number;
  usbFilters?: ReadonlyArray<BoardUsbFilter>;
  flashOffsetPresets?: ReadonlyArray<BoardFlashOffsetPreset>;
  acceptedFileExtensions: ReadonlyArray<string>;
  supportsVerify: boolean;
  /** Human-readable programmer label when protocol === 'external-programmer' (e.g. 'USBasp (ICSP)'). */
  programmerName?: string;
  /** CLI command template when protocol === 'external-programmer' (supports `{file}` placeholder). */
  cliHint?: string;
  /** Optional hardware pre-flight instructions shown before ICSP programming. */
  guideHint?: string;
  /** Optional direct browser WebUSB ICSP programmer support (e.g. 'usbasp'). */
  webUsbProgrammer?: BoardWebUsbProgrammerId;
  /** Declarative MCU fuses & lock bits for Burn Bootloader / First-Time Chip Setup via ICSP. */
  fuses?: BoardFuseSpec;
  /** Optional relative Intel HEX filename inside the board package (e.g. 'bootloader.hex') for Burn Bootloader. */
  bootloaderHexFile?: string;
  /** Optional upstream MicroPython firmware metadata (guided browser install + optional local server cache). */
  micropythonFirmware?: BoardMicroPythonFirmwareSpec;
  /** Date (YYYY-MM-DD) of a successful upload from a real Android device; without it Android shows an "experimental" note. */
  androidVerified?: string;
}

export interface BoardTargetMeta {
  flashProtocol: BoardFlashProtocol;
  defaultBaud: number;
}

/** Declarative MCU-level hardware resource topology (e.g. AVR Timer-to-PWM-pin mapping). */
export interface BoardMcuResourcesSpec {
  readonly timerPwmPins?: Readonly<Record<string, ReadonlyArray<string>>>;
}

export interface BoardCompileEspSegment {
  label: string;
  offset: number;
  suffix?: string;
  filename?: string;
  optional?: boolean;
}

export interface BoardCompileSpec {
  core: string;
  coreVersion: string;
  packageIndexUrl?: string;
  extraCore?: string;
  extraCoreVersion?: string;
  toolchainGroup: string;
  fqbn: string;
  artifactFormat: 'ihex' | 'esp-segments';
  outputFilename: string;
  flashMax: number;
  ramMax: number;
  timeoutMs: number;
  espSegments?: BoardCompileEspSegment[];
  prewarmSketch: string;
}

export interface BoardL10nBundle {
  schema?: typeof BOARD_L10N_SCHEMA_ID;
  boardId: string;
  locale: string;
  name?: string;
  shortName?: string;
  dipSwitches?: Record<string, { name?: string; shortName?: string }>;
  blockedPins?: Record<string, { short?: string; reason?: string }>;
  onboard?: Record<
    string,
    {
      name?: string;
      shortName?: string;
      pinInfo?: string;
      info?: Partial<BoardOnboardInfoSpec>;
      modeVariants?: Record<string, { label?: string; shortLabel?: string }>;
    }
  >;
  presets?: Record<string, { name?: string; desc?: string }>;
}

export interface BoardProfile {
  schema?: typeof BOARD_SCHEMA_ID;
  id: string;
  name: string;
  shortName: string;
  badge: string;
  author: string;
  license: string;
  aliases?: string[];
  mcu: BoardMcuSpec;
  svgFile?: string;
  svgAsset: string;
  /** Optional true-1:1 physical PCB artwork SVG (`src/boards/<id>/board-3d.svg`) used exclusively by the 3D PCB viewer. */
  svg3dAsset?: string;
  viewBox: { width: number; height: number };
  canvasPlacement: BoardCanvasPlacement;
  electrical: BoardElectricalSpec;
  /** Where an external supply can be connected, and what lies between that input and the rail it feeds. */
  powerInputs?: BoardPowerInput[];
  capabilities: BoardCapabilitiesSpec;
  mcuResources?: BoardMcuResourcesSpec;
  powerPinPriority: BoardPowerPinPriority;
  i2cHeaderOrder: string[];
  defaultI2cPins?: { sda: string; scl: string };
  i2cHeaders: Record<string, I2CHeaderSpec>;
  dipSwitches: DipSwitchSpec[];
  breadboard?: BoardBreadboardSpec;
  carrier?: BoardCarrierSpec;
  onboardZones?: BoardOnboardZone[];
  boardAnchors?: BoardHighlightAnchor[];
  onboardPeripherals: BoardOnboardPeripheral[];
  selftest?: BoardSelfTestConfig;
  defaultCodeProfile: CodeProfileId;
  supportedCodeProfiles: CodeProfileId[];
  defaultDriverPackId?: string;
  targetMeta?: BoardTargetMeta;
  flashProfile?: BoardFlashProfile;
  compile?: BoardCompileSpec;
  mechanical?: BoardMechanicalSpec;
  pins: Record<string, BoardPin>;
}
