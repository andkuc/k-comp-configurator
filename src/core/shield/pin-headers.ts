// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Datasheet Geometry of 2.54 mm Pin Headers & Female Sockets Between Boards and Breakout Modules (100% DOM-Free)

/** Female 2.54 mm socket strip on the lower board (catalog default of `physicalMm.standoffHeightMm`, mm). */
export const FEMALE_SOCKET_HEIGHT_MM = 8.5;

/**
 * Commercial straight 2.54 mm male pin header, mounted on the upper board with the long end pointing down
 * (BKL 10120921 datasheet: total A 12.64 = mating end B 6.80 + insulator 2.54 + solder end C 3.30, pin 0.64 mm square,
 * insulator 2.50 mm wide). The female socket on the lower board fills the rest of the board-to-board gap.
 */
export const MALE_PIN_HEADER_MM = { insulator: 2.54, mating: 6.8, solder: 3.3, pin: 0.64, body: 2.5 } as const;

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

/** Envelope height of a socketed module without physical data: socket + male-header insulator + 1.6 mm PCB (mm). */
export const DEFAULT_SOCKET_MODULE_HEIGHT_MM = FEMALE_SOCKET_HEIGHT_MM + MALE_PIN_HEADER_MM.insulator + 1.6;
