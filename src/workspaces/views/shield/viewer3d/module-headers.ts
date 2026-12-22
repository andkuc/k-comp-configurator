// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Socket, Pin-Header & Lead Parts Under a Synced Shield Breakout Module (Module-Group Frame, Rendered Instanced)
import {
  FEMALE_SOCKET_MM,
  HEADER_SERIES_2_54,
  RIGHT_ANGLE_PIN_HEADER_MM,
  THT_LEAD_BELOW_MM,
  mmToUm,
  type HeaderSeries,
  type UprightModuleLayout
} from '../../../../core/shield';
import type { DetailPart, Vec3 } from './base-detail-kit';
import {
  MAT_GOLD,
  MAT_PLASTIC,
  MAT_SOLDER,
  MIN_TIP_CLEARANCE_MM,
  SOLDER_FILLET_MM,
  column,
  computeMatingHeaderLayout,
  matingPinParts
} from './mating-headers';

/**
 * Pad centre in the module group frame (mm): x = footprint X, y = footprint Y (viewer Z). z (up) starts at the
 * Shield surface the module sits on; the Shield itself spans z = -shieldThickMm .. 0.
 */
export interface ModulePadMm {
  readonly x: number;
  readonly y: number;
}

const F = SOLDER_FILLET_MM;

function part(bodyId: string, geo: DetailPart['geo'], mat: string, min: Vec3, max: Vec3, shadow: boolean, axis: DetailPart['axis'] = 'z'): DetailPart {
  return { bodyId, geo, mat, axis, yaw: 0, min, max, shadow };
}

/** Solder fillet cone under the Shield around a soldered lead (narrow end pointing down). */
function bottomFillet(bodyId: string, x: number, y: number, shieldThickMm: number): DetailPart {
  return column(bodyId, 'cone', MAT_SOLDER, x, y, F.diameter, [-shieldThickMm - F.height, -shieldThickMm], false, '-z');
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
export function flatModuleHeaderParts(
  bodyId: string,
  pads: ReadonlyArray<ModulePadMm>,
  pcbBottomMm: number,
  pcbThickMm: number,
  shieldThickMm: number,
  isDirectSolder: boolean,
  series: HeaderSeries = HEADER_SERIES_2_54
): DetailPart[] {
  const parts: DetailPart[] = [];
  if (!isDirectSolder) {
    const lay = computeMatingHeaderLayout(
      { zBottomUm: mmToUm(-shieldThickMm), thicknessUm: mmToUm(shieldThickMm) },
      { zBottomUm: mmToUm(pcbBottomMm), thicknessUm: mmToUm(pcbThickMm) },
      series
    );
    for (const p of pads) {
      const pin = matingPinParts(bodyId, p.x, p.y, lay, series);
      parts.push(...pin.lower, ...pin.upper);
    }
    return parts;
  }
  const h = series.male;
  const pcbTopMm = pcbBottomMm + pcbThickMm;
  const pinZ: readonly [number, number] = [leadBottomZ(shieldThickMm), h.smd ? pcbBottomMm : pcbBottomMm + h.solder];
  for (const p of pads) {
    parts.push(
      column(bodyId, 'box', MAT_PLASTIC, p.x, p.y, h.body, [pcbBottomMm - h.insulator, pcbBottomMm], true),
      column(bodyId, 'box', MAT_GOLD, p.x, p.y, h.pin, pinZ, false),
      bottomFillet(bodyId, p.x, p.y, shieldThickMm)
    );
    if (!h.smd) parts.push(column(bodyId, 'cone', MAT_SOLDER, p.x, p.y, F.diameter, [pcbTopMm, pcbTopMm + F.height], false));
  }
  return parts;
}

/**
 * Upright module facing north (-y), pad row on y = 0. Right-angle leads: socket strip (socket mode), insulator bar on
 * the socket, vertical legs with the 6.00 mm mating end in the socket, horizontal legs through the PCB and solder
 * fillets on its front face. Straight leads: the leads run in the PCB mid-plane straight down into the socket.
 * Direct solder: no socket, the leads go through the Shield, trimmed below with a solder fillet.
 */
export function uprightModuleHeaderParts(
  bodyId: string,
  xs: ReadonlyArray<number>,
  layout: UprightModuleLayout,
  shieldThickMm: number,
  isDirectSolder: boolean
): DetailPart[] {
  const ra = RIGHT_ANGLE_PIN_HEADER_MM;
  const half = ra.pin / 2;
  const rowZ = layout.pinRowZMm;
  const tipZ = isDirectSolder ? leadBottomZ(shieldThickMm) : Math.max(MIN_TIP_CLEARANCE_MM, layout.socketMm - ra.mating);
  const parts: DetailPart[] = [];
  for (const x of xs) {
    if (isDirectSolder) {
      parts.push(bottomFillet(bodyId, x, 0, shieldThickMm));
    } else {
      parts.push(
        column(bodyId, 'box', MAT_PLASTIC, x, 0, FEMALE_SOCKET_MM.body, [0, layout.socketMm], true),
        column(bodyId, 'box', MAT_GOLD, x, 0, FEMALE_SOCKET_MM.tail, [leadBottomZ(shieldThickMm), 0], false)
      );
    }
    if (layout.leads === 'straight') {
      // Straight lead up to the hole row; above the PCB bottom edge it runs hidden inside the carrier
      parts.push(column(bodyId, 'box', MAT_GOLD, x, 0, ra.pin, [tipZ, rowZ], false));
      continue;
    }
    const front = layout.frontFaceYMm;
    parts.push(
      column(bodyId, 'box', MAT_GOLD, x, 0, ra.pin, [tipZ, rowZ + half], false),
      part(bodyId, 'box', MAT_GOLD, [x - half, front - 0.6, rowZ - half], [x + half, half, rowZ + half], false),
      part(bodyId, 'cone', MAT_SOLDER, [x - F.diameter / 2, front - F.height, rowZ - F.diameter / 2], [x + F.diameter / 2, front, rowZ + F.diameter / 2], false, '-y')
    );
  }
  if (layout.insulatorZMm && xs.length > 0) {
    // One plastic bar over all pins (2.54 mm per position), resting on the socket strip or the Shield
    const x0 = Math.min(...xs) - 1.27;
    const x1 = Math.max(...xs) + 1.27;
    parts.push(part(bodyId, 'box', MAT_PLASTIC, [x0, -ra.body / 2, layout.insulatorZMm[0]], [x1, ra.body / 2, layout.insulatorZMm[1]], true));
  }
  return parts;
}
