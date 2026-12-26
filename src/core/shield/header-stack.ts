// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Sockets, Pins & Solder Joints Between Two Boards or Under a Breakout Module, for the 3D View & the Section (100% DOM-Free)
import type { FootprintDef, ShieldModuleMountMode } from '../../types';
import { mmToUm } from './model';
import { computeUprightModuleLayout, isUprightModule, moduleHeaderSeries, modulePcbBottomMm, type UprightModuleLayout } from './module-footprint';
import {
  FEMALE_SOCKET_MM,
  HEADER_SERIES_2_54,
  MALE_PIN_HEADER_MM,
  RIGHT_ANGLE_PIN_HEADER_MM,
  SOLDER_FILLET_MM,
  THT_LEAD_BELOW_MM,
  type HeaderSeries
} from './pin-headers';

/** Smallest distance between the pin tip and the lower PCB when the gap is lower than insulator + mating end. */
export const MIN_TIP_CLEARANCE_MM = 0.5;

/** A board, reduced to what the header stack needs (assembly layers, or a breakout PCB in its module frame). */
export interface BoardSlab {
  readonly zBottomUm: number;
  readonly thicknessUm: number;
}

/** Vertical layout (z in mm, assembly frame) of one mating pin position. */
export interface MatingHeaderLayout {
  readonly socket: readonly [number, number];
  readonly socketTail: readonly [number, number];
  readonly insulator: readonly [number, number];
  readonly pin: readonly [number, number];
  /** Solder fillet on top of the upper PCB; null for an SMD male header (its pin ends on the upper PCB bottom). */
  readonly fillet: readonly [number, number] | null;
}

/**
 * Derives the mating layout from the board stack: insulator under the upper PCB, socket below it, pin from the
 * datasheet of the header family (default 2.54 mm; base-board headers always use it).
 */
export function computeMatingHeaderLayout(lower: BoardSlab, upper: BoardSlab, series: HeaderSeries = HEADER_SERIES_2_54): MatingHeaderLayout {
  const lowerBot = lower.zBottomUm / 1000;
  const lowerTop = (lower.zBottomUm + lower.thicknessUm) / 1000;
  const upperBot = upper.zBottomUm / 1000;
  const upperTop = (upper.zBottomUm + upper.thicknessUm) / 1000;
  const gap = Math.max(0, upperBot - lowerTop);
  const h = series.male;
  const insulator = Math.min(h.insulator, Math.max(0, gap - 1));
  const pinBelow = Math.max(insulator, Math.min(insulator + h.mating, gap - MIN_TIP_CLEARANCE_MM));
  const pinTop = h.smd ? upperBot : Math.max(upperTop + 0.3, upperBot + h.solder);
  return {
    socket: [lowerTop, upperBot - insulator],
    socketTail: [lowerBot - THT_LEAD_BELOW_MM, lowerTop],
    insulator: [upperBot - insulator, upperBot],
    pin: [upperBot - pinBelow, pinTop],
    fillet: h.smd ? null : [upperTop, upperTop + SOLDER_FILLET_MM.height]
  };
}

/** Position or corner in mm; z is the height. */
export type HeaderPointMm = readonly [number, number, number];

/** One box of a header stack, or a solder cone inside its box: plastic (`housing`), metal (`contact`) or solder (`joint`). */
export interface HeaderElement {
  readonly kind: 'housing' | 'contact' | 'joint';
  /** The board it belongs to when the two are pulled apart. */
  readonly on: 'lower' | 'upper';
  readonly min: HeaderPointMm;
  readonly max: HeaderPointMm;
  /** Direction from the wide to the narrow end of a joint. */
  readonly narrow?: 'z' | '-z' | '-y';
}

/** Pad centre of a module in its footprint frame (mm). z starts at the Shield surface the module sits on. */
export interface ModulePadMm {
  readonly x: number;
  readonly y: number;
}

/** Square column of width `w` around (x, y) from z[0] to z[1]. */
function column(
  kind: HeaderElement['kind'],
  on: HeaderElement['on'],
  x: number,
  y: number,
  w: number,
  z: readonly [number, number],
  narrow?: HeaderElement['narrow']
): HeaderElement {
  return { kind, on, min: [x - w / 2, y - w / 2, z[0]], max: [x + w / 2, y + w / 2, z[1]], ...(narrow ? { narrow } : {}) };
}

/** Socket (lower board) and male header (upper board) of one mating pin at (x, y), sized by the header family. */
export function matingPinElements(x: number, y: number, lay: MatingHeaderLayout, series: HeaderSeries = HEADER_SERIES_2_54): HeaderElement[] {
  return [
    column('housing', 'lower', x, y, series.socket.body, lay.socket),
    column('contact', 'lower', x, y, series.socket.tail, lay.socketTail),
    column('housing', 'upper', x, y, series.male.body, lay.insulator),
    column('contact', 'upper', x, y, series.male.pin, lay.pin),
    // Visible solder fillet around the pin's solder end on top of the upper PCB (THT headers only)
    ...(lay.fillet ? [column('joint', 'upper', x, y, SOLDER_FILLET_MM.diameter, lay.fillet, 'z')] : [])
  ];
}

/** Solder fillet cone under the Shield around a soldered lead (narrow end pointing down). */
function bottomFillet(x: number, y: number, shieldThickMm: number): HeaderElement {
  return column('joint', 'lower', x, y, SOLDER_FILLET_MM.diameter, [-shieldThickMm - SOLDER_FILLET_MM.height, -shieldThickMm], '-z');
}

/** Lead end below the Shield: trimmed 0.9 mm under its bottom face (direct solder, socket tails). */
function leadBottomZ(shieldThickMm: number): number {
  return -(shieldThickMm + THT_LEAD_BELOW_MM);
}

/**
 * Flat module on a straight male header (long end down), sized by its header family (`moduleHeaderSeries`, default
 * 2.54 mm). Socket mode: the same stack as the base-board mating headers (`computeMatingHeaderLayout`: socket,
 * insulator under the module PCB, datasheet pin with its tip inside the socket). Direct solder: the insulator sits on
 * the Shield, the long end goes through it and is trimmed below. An SMD header (HLK-LD2450) ends on the module PCB
 * bottom: no lead and no solder fillet on the module top.
 */
export function flatModuleHeaderElements(
  pads: ReadonlyArray<ModulePadMm>,
  pcbBottomMm: number,
  pcbThickMm: number,
  shieldThickMm: number,
  isDirectSolder: boolean,
  series: HeaderSeries = HEADER_SERIES_2_54
): HeaderElement[] {
  if (!isDirectSolder) {
    const lay = computeMatingHeaderLayout(
      { zBottomUm: mmToUm(-shieldThickMm), thicknessUm: mmToUm(shieldThickMm) },
      { zBottomUm: mmToUm(pcbBottomMm), thicknessUm: mmToUm(pcbThickMm) },
      series
    );
    return pads.flatMap((p) => matingPinElements(p.x, p.y, lay, series));
  }
  const h = series.male;
  const pcbTopMm = pcbBottomMm + pcbThickMm;
  const pinZ: readonly [number, number] = [leadBottomZ(shieldThickMm), h.smd ? pcbBottomMm : pcbBottomMm + h.solder];
  return pads.flatMap((p) => [
    column('housing', 'upper', p.x, p.y, h.body, [pcbBottomMm - h.insulator, pcbBottomMm]),
    column('contact', 'upper', p.x, p.y, h.pin, pinZ),
    bottomFillet(p.x, p.y, shieldThickMm),
    ...(h.smd ? [] : [column('joint', 'upper', p.x, p.y, SOLDER_FILLET_MM.diameter, [pcbTopMm, pcbTopMm + SOLDER_FILLET_MM.height], 'z')])
  ]);
}

/**
 * Upright module facing north (-y), pad row on y = 0. Right-angle leads: socket strip (socket mode), insulator bar on
 * the socket, vertical legs with the 6.00 mm mating end in the socket, horizontal legs through the PCB and solder
 * fillets on its front face. Straight leads: the leads run in the PCB mid-plane straight down into the socket.
 * Direct solder: no socket, the leads go through the Shield, trimmed below with a solder fillet.
 */
export function uprightModuleHeaderElements(
  xs: ReadonlyArray<number>,
  layout: UprightModuleLayout,
  shieldThickMm: number,
  isDirectSolder: boolean
): HeaderElement[] {
  const ra = RIGHT_ANGLE_PIN_HEADER_MM;
  const half = ra.pin / 2;
  const rowZ = layout.pinRowZMm;
  const tipZ = isDirectSolder ? leadBottomZ(shieldThickMm) : Math.max(MIN_TIP_CLEARANCE_MM, layout.socketMm - ra.mating);
  const parts: HeaderElement[] = [];
  for (const x of xs) {
    if (isDirectSolder) {
      parts.push(bottomFillet(x, 0, shieldThickMm));
    } else {
      parts.push(
        column('housing', 'lower', x, 0, FEMALE_SOCKET_MM.body, [0, layout.socketMm]),
        column('contact', 'lower', x, 0, FEMALE_SOCKET_MM.tail, [leadBottomZ(shieldThickMm), 0])
      );
    }
    if (layout.leads === 'straight') {
      // Straight lead up to the hole row; above the PCB bottom edge it runs hidden inside the carrier
      parts.push(column('contact', 'upper', x, 0, ra.pin, [tipZ, rowZ]));
      continue;
    }
    const front = layout.frontFaceYMm;
    const fillet = SOLDER_FILLET_MM;
    parts.push(
      column('contact', 'upper', x, 0, ra.pin, [tipZ, rowZ + half]),
      { kind: 'contact', on: 'upper', min: [x - half, front - 0.6, rowZ - half], max: [x + half, half, rowZ + half] },
      {
        kind: 'joint',
        on: 'upper',
        min: [x - fillet.diameter / 2, front - fillet.height, rowZ - fillet.diameter / 2],
        max: [x + fillet.diameter / 2, front, rowZ + fillet.diameter / 2],
        narrow: '-y'
      }
    );
  }
  if (layout.insulatorZMm && xs.length > 0) {
    // One plastic bar over all pins (2.54 mm per position), resting on the socket strip or the Shield
    const x0 = Math.min(...xs) - 1.27;
    const x1 = Math.max(...xs) + 1.27;
    parts.push({
      kind: 'housing',
      on: 'upper',
      min: [x0, -ra.body / 2, layout.insulatorZMm[0]],
      max: [x1, ra.body / 2, layout.insulatorZMm[1]]
    });
  }
  return parts;
}

/**
 * Pins of a cable header: long end up into the plug, solder end trimmed below the Shield. Its plastic and the plug are
 * bodies of the footprint already.
 */
export function cableHeaderElements(pads: ReadonlyArray<ModulePadMm>, shieldThickMm: number): HeaderElement[] {
  const h = MALE_PIN_HEADER_MM;
  return pads.flatMap((p) => [
    column('contact', 'lower', p.x, p.y, h.pin, [leadBottomZ(shieldThickMm), h.insulator + h.mating]),
    bottomFillet(p.x, p.y, shieldThickMm)
  ]);
}

/** Sockets, pins and solder joints that carry a placed module in this mount mode (footprint frame, Z = 0 on the Shield). */
export function moduleHeaderElements(fp: FootprintDef, mode: ShieldModuleMountMode | undefined, shieldThickMm: number): HeaderElement[] {
  const pads = fp.pads.map((p) => ({ x: p.xUm / 1000, y: p.yUm / 1000 }));
  if (mode === 'cable-breakout') return cableHeaderElements(pads, shieldThickMm);
  const phys = fp.moduleGeometry;
  const isDirectSolder = mode === 'solder-on-shield';
  if (phys && isUprightModule(phys)) {
    return uprightModuleHeaderElements(pads.map((p) => p.x), computeUprightModuleLayout(phys, isDirectSolder), shieldThickMm, isDirectSolder);
  }
  return flatModuleHeaderElements(pads, modulePcbBottomMm(phys, isDirectSolder), phys?.thicknessMm || 1.6, shieldThickMm, isDirectSolder, moduleHeaderSeries(phys));
}
