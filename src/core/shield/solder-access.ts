// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Solder Access Without Plated Holes: Which Side of a Pad a Joint Can Reach & Where a Wire Via Has No Room (100% DOM-Free)
import type {
  BoardProfile,
  CopperLayerId,
  FootprintDef,
  FootprintPadDef,
  PlacedShieldPart,
  ShieldDesignRules,
  ShieldDocument,
  ShieldOutlineRectUm
} from '../../types';
import { primitiveAabbUm } from './body-geom';
import { getFootprintDef } from './footprints';
import { mmToUm, transformLocalToWorldUm } from './model';
import { isModuleBreakoutFootprintId } from './module-footprint';
import { THT_LEAD_BELOW_MM } from './pin-headers';

/** A body that starts lower than this above the board leaves no room for a solder joint under it. */
const STANDING_BODY_MAX_Z_UM = 1000;
/** Air that a solder joint below the Shield keeps from the parts of the base board. */
export const JOINT_AIR_UM = 500;

/** Half width of the socket or header plastic around a module pin (2.54 mm family, the 2.0 mm one is narrower). */
const MODULE_PLASTIC_HALF_UM = 1270;

/** A milled board has no copper in its holes. `custom` rules count as plated. */
export function isUnplatedBoard(rules: Pick<ShieldDesignRules, 'profileId'>): boolean {
  return rules.profileId === 'lab-cnc-mill';
}

/**
 * Copper layers on which a trace gets a joint with the pin. With plated holes these are all layers of the pad. Without
 * them only the side counts that a soldering iron can reach: a part covers its through-hole pads on the side it sits on,
 * unless its leads stand bare (`openLeads`).
 */
export function resolveSolderLayers(
  pad: Pick<FootprintPadDef, 'kind'>,
  part: Pick<PlacedShieldPart, 'side'>,
  fp: Pick<FootprintDef, 'openLeads'>,
  layers: ReadonlyArray<CopperLayerId>,
  rules: Pick<ShieldDesignRules, 'profileId'>
): ReadonlyArray<CopperLayerId> {
  if (pad.kind !== 'tht' || fp.openLeads || !isUnplatedBoard(rules)) return layers;
  return [part.side === 'bottom' ? 'F.Cu' : 'B.Cu'];
}

function toWorldRectUm(r: ShieldOutlineRectUm, part: PlacedShieldPart): ShieldOutlineRectUm {
  const a = transformLocalToWorldUm(r.minX, r.minY, part);
  const b = transformLocalToWorldUm(r.maxX, r.minY, part);
  const c = transformLocalToWorldUm(r.maxX, r.maxY, part);
  const d = transformLocalToWorldUm(r.minX, r.maxY, part);
  return {
    minX: Math.min(a.xUm, b.xUm, c.xUm, d.xUm),
    minY: Math.min(a.yUm, b.yUm, c.yUm, d.yUm),
    maxX: Math.max(a.xUm, b.xUm, c.xUm, d.xUm),
    maxY: Math.max(a.yUm, b.yUm, c.yUm, d.yUm)
  };
}

/** Everything that sits flat on the Shield, on either side: part bodies and the plastic of headers and sockets. */
export function getStandingBodyRectsUm(doc: ShieldDocument): ShieldOutlineRectUm[] {
  const out: ShieldOutlineRectUm[] = [];
  for (const part of doc.parts) {
    const fp = getFootprintDef(part.footprintId);
    if (!fp) continue;
    for (const body of fp.body3d) {
      if (body.zUm < STANDING_BODY_MAX_Z_UM) out.push(toWorldRectUm(primitiveAabbUm(body), part));
    }
    // The footprint of a breakout module has its PCB high above the Shield, but not the socket or header it stands on
    if (!isModuleBreakoutFootprintId(fp.id)) continue;
    const h = MODULE_PLASTIC_HALF_UM;
    for (const p of fp.pads) {
      out.push(toWorldRectUm({ minX: p.xUm - h, minY: p.yUm - h, maxX: p.xUm + h, maxY: p.yUm + h }, part));
    }
  }
  return out;
}

/** Base-board bodies so high that a solder joint under the Shield would have less than `JOINT_AIR_UM` above them. */
export function getTallBaseRectsUm(board: BoardProfile, doc: ShieldDocument): ShieldOutlineRectUm[] {
  const mech = board.mechanical;
  if (!mech || doc.outline.topology !== 'top-shield') return [];
  const limitUm = mmToUm((mech.headers[0]?.matingStackHeightMm ?? 11) - THT_LEAD_BELOW_MM) - JOINT_AIR_UM;
  return (mech.baseBoardBody3d ?? []).map(primitiveAabbUm).filter((box) => box.maxZ > limitUm);
}
