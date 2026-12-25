// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Measures of Breakout Modules: Pins, Holes, Header & Bodies, Shared by the Catalog and the Shield Footprints
import type { Body3dPrimitive } from './mechanical';

export type PadElectricalRole =
  | 'passive'
  | 'anode'
  | 'cathode'
  | 'gate'
  | 'drain'
  | 'source'
  | 'base'
  | 'collector'
  | 'emitter'
  | 'vcc'
  | 'gnd'
  | 'in'
  | 'out'
  | 'io'
  | 'wiper'
  | 'nc'
  | 'mech';

export interface ModulePhysicalPinSpec {
  readonly id: string;
  readonly xMm: number;
  readonly yMm: number;
  readonly drillMm?: number;
  readonly pin1?: boolean;
  readonly role?: PadElectricalRole;
}

export interface ModulePhysicalHoleSpec {
  readonly xMm: number;
  readonly yMm: number;
  readonly drillMm: number;
}

/** Pitch of a breakout module's header family (mm): 2.54 (default) or 2.0 (e.g. the HLK-LD2450). */
export type ModuleHeaderPitchMm = 2.54 | 2;

export interface ModulePhysicalGeometrySpec {
  readonly widthMm: number;
  readonly heightMm: number;
  readonly thicknessMm: number;
  /**
   * Envelope height above the Shield top in socket mode (section view & Z-collisions). Flat: PCB bottom
   * (`standoffHeightMm` + male-header insulator of the `headerPitchMm` family, 2.54 / 2.0 mm) + `thicknessMm` + tallest
   * top body; upright: PCB bottom edge (see `mountStyle`) + `heightMm`.
   */
  readonly maxHeightMm: number;
  /**
   * Height of the female socket strip on the Shield (default from `headerPitchMm`: 8.5 mm at 2.54 mm, 4.3 mm at 2.0 mm).
   * The core derives the module PCB height from it (`modulePcbBottomMm`): flat = socket + male-header insulator
   * (2.54 mm: 8.5 + 2.54 = 11.04 mm; 2.0 mm: 4.3 + 2.0 = 6.3 mm); `solder-on-shield` drops the socket (0 mm).
   */
  readonly standoffHeightMm?: number;
  /**
   * Pitch of the module's header and of the matching Shield socket (default 2.54). 2.0 selects the 2.0 mm parts
   * (`HEADER_SERIES_2_00`: Würth 62000821821 socket, SMD male header from the HLK-LD2450 manual) for socket, insulator
   * and pin size and heights; flat modules only. No two `pins` may sit closer than this pitch (module validator).
   */
  readonly headerPitchMm?: ModuleHeaderPitchMm;
  /** Soldermask color of the breakout PCB (e.g. '#581c87' for GY-BMI160). */
  readonly pcbColorHex?: string;
  /** Optional crop rectangle in module.svg viewBox coordinates mapping the exact PCB edges for 3D texture projection. */
  readonly svgCropRect?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  /**
   * How the breakout sits on the Shield (default 'flat' = parallel on a straight header).
   * 'upright' = PCB stands perpendicular on a 90° bent header (e.g. HC-SR04): all `pins` share one `yMm` row and
   * the module faces north (-Y). The header insulator rests on the socket, so the PCB bottom edge sits at
   * socket + 2.54 + 1.50 − (`heightMm` / 2 − row `yMm`); `maxHeightMm` = that edge + `heightMm`.
   */
  readonly mountStyle?: 'flat' | 'upright';
  /**
   * Upright modules only: what the PCB stands on (default 'right-angle' = 90° pin header, pin row 1.27 mm behind the
   * PCB back face). 'straight' = straight leads in the PCB mid-plane plugged into the socket (bare WH148 pot on its
   * carrier): the PCB bottom edge sits on the socket (on the Shield when soldered directly), no 90° header bar.
   */
  readonly uprightLeads?: 'right-angle' | 'straight';
  /** Exact physical THT header pads in mm relative to module center (0, 0), including NC/mechanical pins. */
  readonly pins?: ReadonlyArray<ModulePhysicalPinSpec>;
  /** Optional physical mounting holes on the breakout PCB in mm relative to module center (0, 0). */
  readonly mountingHoles?: ReadonlyArray<ModulePhysicalHoleSpec>;
  /** Lightweight procedural 3D bodies sitting on top of the module PCB (zUm=0 is module PCB top surface). */
  readonly topBodies3d?: ReadonlyArray<Body3dPrimitive>;
}
