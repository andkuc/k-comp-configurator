// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Datasheet Geometry of 2.54 / 2.0 mm Pin Headers & Female Sockets Between Boards and Breakout Modules (100% DOM-Free)
import type { ModuleHeaderPitchMm } from '../../types';

/** Female socket strip on the lower board (mm): insulator height, width per position (square), solder tail width. */
export interface FemaleSocketSpec {
  readonly height: number;
  readonly body: number;
  readonly tail: number;
}

/**
 * Straight male pin header on the upper board, long end pointing down (mm). `smd`: the header is soldered onto the
 * upper board's bottom face, so its pin ends there (`solder` = 0) and no lead or solder fillet shows on top.
 */
export interface MalePinHeaderSpec {
  readonly insulator: number;
  readonly mating: number;
  readonly solder: number;
  readonly pin: number;
  readonly body: number;
  readonly smd: boolean;
}

/** Round THT pad on the Shield under one header position (mm): copper diameter and plated drill. */
export interface ShieldPadSpec {
  readonly size: number;
  readonly drill: number;
}

/**
 * Socket + male header of one pitch family: neighbouring bodies of one board never overlap (`body` ≤ pitch), and
 * neighbouring Shield pads keep the `lab-cnc-mill` copper clearance (pitch − `pad.size` ≥ 0.45 mm).
 */
export interface HeaderSeries {
  readonly pitchMm: ModuleHeaderPitchMm;
  readonly socket: FemaleSocketSpec;
  readonly male: MalePinHeaderSpec;
  readonly pad: ShieldPadSpec;
}

/** Female 2.54 mm socket strip on the lower board: 8.5 mm high, 2.50 mm wide per position, 0.62 mm square tail. */
export const FEMALE_SOCKET_MM = { height: 8.5, body: 2.5, tail: 0.62 } as const satisfies FemaleSocketSpec;

/** Female 2.54 mm socket strip height (catalog default of `physicalMm.standoffHeightMm`, mm). */
export const FEMALE_SOCKET_HEIGHT_MM = FEMALE_SOCKET_MM.height;

/**
 * Commercial straight 2.54 mm male pin header, mounted on the upper board with the long end pointing down
 * (BKL 10120921 datasheet: total A 12.64 = mating end B 6.80 + insulator 2.54 + solder end C 3.30, pin 0.64 mm square,
 * insulator 2.50 mm wide). The female socket on the lower board fills the rest of the board-to-board gap.
 */
export const MALE_PIN_HEADER_MM = { insulator: 2.54, mating: 6.8, solder: 3.3, pin: 0.64, body: 2.5, smd: false } as const satisfies MalePinHeaderSpec;

/**
 * Female 2.0 mm dual socket on the Shield: Würth 62000821821 (WR-PHD 2.00 mm THT straight dual socket header, 2×4):
 * insulator 4.3 mm high, 4.0 mm wide over both rows (2.0 mm per position), tail 0.5 mm, PCB hole Ø0.9 mm.
 */
export const FEMALE_SOCKET_2MM = { height: 4.3, body: 2.0, tail: 0.5 } as const satisfies FemaleSocketSpec;

/**
 * 2.0 mm male header the HLK-LD2450 carries on its rear (Hi-Link LD2450 manual V1.00, p. 8): SMD dual row, insulator
 * 2.0 mm high and 2.0 mm per position, mating end 4.0 mm, pin 0.5 mm square (Würth 62000821121, the THT variant, has
 * the same insulator, mating end and pin).
 */
export const MALE_PIN_HEADER_2MM_SMD = { insulator: 2.0, mating: 4.0, solder: 0, pin: 0.5, body: 2.0, smd: true } as const satisfies MalePinHeaderSpec;

/** Shield pad of the 2.54 mm family: 1.75 mm copper, Ø1.0 mm drill (0.79 mm copper gap, 0.375 mm annular ring). */
export const SHIELD_PAD_2_54_MM = { size: 1.75, drill: 1.0 } as const satisfies ShieldPadSpec;

/**
 * Shield pad of the 2.0 mm family: Ø1.50 mm copper around the Ø0.90 mm hole the Würth 62000821821 datasheet gives
 * (it names no copper diameter): 0.50 mm copper gap, 0.30 mm annular ring. Documented exception: the `lab-cnc-mill`
 * annular ring (0.45 mm) is a via rule and stays one. At 2.0 mm pitch it cannot be met together with the 0.45 mm
 * clearance (pad ≤ 1.55 mm leaves a hole ≤ 0.65 mm, the 0.5 mm square pin needs 0.71 mm); the 2.54 mm pads are below it too.
 */
export const SHIELD_PAD_2_00_MM = { size: 1.5, drill: 0.9 } as const satisfies ShieldPadSpec;

/** 2.54 mm family: base-board mating headers and every breakout module without `headerPitchMm`. */
export const HEADER_SERIES_2_54: HeaderSeries = { pitchMm: 2.54, socket: FEMALE_SOCKET_MM, male: MALE_PIN_HEADER_MM, pad: SHIELD_PAD_2_54_MM };

/** 2.0 mm family (`physicalMm.headerPitchMm: 2.0`, e.g. HLK-LD2450): module PCB at 4.3 + 2.0 = 6.3 mm in socket mode. */
export const HEADER_SERIES_2_00: HeaderSeries = { pitchMm: 2, socket: FEMALE_SOCKET_2MM, male: MALE_PIN_HEADER_2MM_SMD, pad: SHIELD_PAD_2_00_MM };

/** Header family of a pitch (`physicalMm.headerPitchMm`, default 2.54 mm). */
export function headerSeriesForPitch(pitchMm: ModuleHeaderPitchMm | undefined): HeaderSeries {
  return pitchMm === 2 ? HEADER_SERIES_2_00 : HEADER_SERIES_2_54;
}

/**
 * Right-angle 2.54 mm male pin header (KiCad `PinHeader_1xNN_P2.54mm_Horizontal`): from the module hole the pin runs
 * 1.50 mm to the insulator, 2.54 mm through it and 6.00 mm beyond it (mating end). The bent pin row runs half the
 * insulator (1.27 mm) off the module PCB face; pin 0.64 mm square, insulator 2.50 mm wide.
 */
export const RIGHT_ANGLE_PIN_HEADER_MM = {
  holeToInsulator: 1.5,
  insulator: 2.54,
  mating: 6.0,
  rowOffset: 1.27,
  pin: 0.64,
  body: 2.5
} as const;

/** THT lead protrusion below the lower board: socket tails and long header ends trimmed after soldering (mm). */
export const THT_LEAD_BELOW_MM = 0.9;

/** Solder fillet cone around a pin's solder end (mm): the 3D view and the check of the Shield's underside share it. */
export const SOLDER_FILLET_MM = { diameter: 1.72, height: 0.85 } as const;

/** Envelope height of a socketed module without physical data: socket + male-header insulator + 1.6 mm PCB (mm). */
export const DEFAULT_SOCKET_MODULE_HEIGHT_MM = FEMALE_SOCKET_HEIGHT_MM + MALE_PIN_HEADER_MM.insulator + 1.6;
