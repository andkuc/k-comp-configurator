// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Keeps a New Part Off the Copper That Is on the Shield Already: Its Pads Off Traces & Vias, Its Body Off Wire Vias (#195, 100% DOM-Free)
import type { PlacedShieldPart, ShieldDocument } from '../../types';
import {
  distPointsUm,
  distPointToPadCopperUm,
  distSegmentToPadCopperUm,
  getStandingBodyRectsUm,
  isUnplatedBoard,
  padBoundsUm,
  resolveAllPads,
  type ResolvedPad
} from '../shield';

/** Tells whether a part may stay where it is. */
export type PartTest = (part: PlacedShieldPart) => boolean;

/**
 * The same distances as in the design rule check, so that a part that passes adds no finding there. A trace of its own net
 * may touch a pad on a side where the pad can be soldered. A pour needs no test: it is computed anew around the pads. True for
 * every place on a Shield without traces and vias.
 */
export function createCopperTest(doc: ShieldDocument): PartTest {
  const { traces, vias, rules } = doc;
  if (traces.length === 0 && vias.length === 0) return () => true;
  const reachUm = Math.max(rules.minClearanceUm, rules.minEdgeClearanceUm);

  const isPadClear = (pad: ResolvedPad): boolean => {
    const isBareHole = pad.kind === 'npth';
    const neededUm = isBareHole ? rules.minEdgeClearanceUm : rules.minClearanceUm;
    const isOwn = (netId: string): boolean => !isBareHole && netId !== '' && netId === pad.netId;
    const near = padBoundsUm(pad, reachUm);
    const hitsTrace = traces.some((t) => {
      const half = t.widthUm / 2;
      // A look at the box first: that is all it takes for nearly every trace
      if (Math.max(t.x1Um, t.x2Um) + half < near.minX || Math.min(t.x1Um, t.x2Um) - half > near.maxX) return false;
      if (Math.max(t.y1Um, t.y2Um) + half < near.minY || Math.min(t.y1Um, t.y2Um) - half > near.maxY) return false;
      if (!pad.layers.includes(t.layer) || (isOwn(t.netId) && pad.solderLayers.includes(t.layer))) return false;
      return distSegmentToPadCopperUm(t.x1Um, t.y1Um, t.x2Um, t.y2Um, pad) - half < neededUm;
    });
    const hitsVia = (): boolean => vias.some((v) => {
      if (!isOwn(v.netId) && distPointToPadCopperUm(v.xUm, v.yUm, pad) - v.diameterUm / 2 < neededUm) return true;
      return pad.drillUm > 0 && distPointsUm(v.xUm, v.yUm, pad.xUm, pad.yUm) - (v.drillUm + pad.drillUm) / 2 < rules.minDrillToDrillUm;
    });
    return !hitsTrace && !hitsVia();
  };

  /** On a milled board a wire is soldered into every via on both sides, also into those of the own net. */
  const leavesWiresFree = (alone: ShieldDocument): boolean => {
    const bodies = getStandingBodyRectsUm(alone);
    return vias.every((v) => {
      const r = v.diameterUm / 2;
      return bodies.every((b) => v.xUm + r <= b.minX || v.xUm - r >= b.maxX || v.yUm + r <= b.minY || v.yUm - r >= b.maxY);
    });
  };
  const hasWires = vias.length > 0 && isUnplatedBoard(rules);

  return (part) => {
    const alone = { ...doc, parts: [part] };
    return resolveAllPads(alone).every(isPadClear) && (!hasWires || leavesWiresFree(alone));
  };
}
