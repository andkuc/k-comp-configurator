// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pads inside one part against the rules of the board: one finding per part, however many pairs are too close (#120, 100% DOM-Free)
import { t } from '../../../i18n/index';
import type { FootprintDef, FootprintPadDef, IntUm, PlacedShieldPart, ShieldDesignRules, ShieldDocument } from '../../../types';
import { formatNumber } from '../../hardware';
import { BATTERY_PART_ID } from '../../power';
import { FAB_STANDARD_RULES } from '../design-rules';
import { getFootprintDef } from '../footprints';
import { transformLocalToWorldUm } from '../model';
import { isModuleBreakoutFootprintId } from '../module-footprint';
import { canRemount } from '../mount-modes';
import { isUnplatedBoard } from '../solder-access';
import type { ShieldDiagnosticIssue } from './types';

/** Copper to copper, hole to hole, and a hole without copper to the copper of a pad. */
export type PadSpacingRule = 'copper' | 'holes' | 'hole-to-copper';

export interface TightPads {
  readonly rule: PadSpacingRule;
  readonly a: FootprintPadDef;
  readonly b: FootprintPadDef;
  /** Never negative: pads that overlap have no gap. */
  readonly gapUm: number;
  readonly minUm: IntUm;
}

type SpacingRules = Pick<ShieldDesignRules, 'minClearanceUm' | 'minDrillToDrillUm' | 'minEdgeClearanceUm'>;

/** The same rounding tolerance as in the rest of the design rule check. */
const TOLERANCE_UM = 2;

/** Pads of one part are never turned against each other, so their own frame gives the exact distance. Negative: overlap. */
function gapBetween(a: FootprintPadDef, b: FootprintPadDef): number {
  const round = (p: FootprintPadDef): number => (p.shape === 'circle' || p.shape === 'oval' ? Math.min(p.widthUm, p.heightUm) / 2 : 0);
  const [ra, rb] = [round(a), round(b)];
  const dx = Math.abs(a.xUm - b.xUm) - (a.widthUm + b.widthUm) / 2 + ra + rb;
  const dy = Math.abs(a.yUm - b.yUm) - (a.heightUm + b.heightUm) / 2 + ra + rb;
  return Math.hypot(Math.max(0, dx), Math.max(0, dy)) - ra - rb;
}

/** The hole of a pad as a round pad of its own. */
function holeOf(pad: FootprintPadDef): FootprintPadDef {
  const drillUm = pad.drillUm ?? 0;
  return { ...pad, shape: 'circle', widthUm: drillUm, heightUm: drillUm };
}

/** What has to stay apart between two pads, with the distance and the rule for it. */
function spacingsOf(a: FootprintPadDef, b: FootprintPadDef, oneNet: boolean, r: SpacingRules): Array<Omit<TightPads, 'a' | 'b'>> {
  const out: Array<Omit<TightPads, 'a' | 'b'>> = [];
  const [bareA, bareB] = [a.kind === 'npth', b.kind === 'npth'];
  const shareLayer = a.layers.some((l) => b.layers.includes(l));
  if (bareA !== bareB) {
    out.push({ rule: 'hole-to-copper', gapUm: gapBetween(bareA ? holeOf(a) : a, bareB ? holeOf(b) : b), minUm: r.minEdgeClearanceUm });
  } else if (!bareA && shareLayer && !oneNet) {
    out.push({ rule: 'copper', gapUm: gapBetween(a, b), minUm: r.minClearanceUm });
  }
  if (a.drillUm && b.drillUm) out.push({ rule: 'holes', gapUm: gapBetween(holeOf(a), holeOf(b)), minUm: r.minDrillToDrillUm });
  return out;
}

/**
 * The tightest pair of pads for each rule that a footprint breaks, empty when it can be made. Pads on one net need no
 * gap, and pads that overlap without two different nets are one piece of copper on purpose. `netOf` gives '' for a pad
 * without a net; such a pad still needs its gap (#118).
 */
export function findTightPads(pads: ReadonlyArray<FootprintPadDef>, rules: SpacingRules, netOf: (pad: FootprintPadDef) => string): TightPads[] {
  const tightest = new Map<PadSpacingRule, TightPads>();
  pads.forEach((a, i) => {
    for (const b of pads.slice(i + 1)) {
      const [netA, netB] = [netOf(a), netOf(b)];
      const twoNets = netA !== '' && netB !== '' && netA !== netB;
      for (const s of spacingsOf(a, b, netA !== '' && netA === netB, rules)) {
        const onPurpose = s.gapUm <= 0 && !twoNets && s.rule !== 'hole-to-copper';
        if (onPurpose || s.gapUm >= s.minUm - TOLERANCE_UM || s.gapUm >= (tightest.get(s.rule)?.gapUm ?? Infinity)) continue;
        tightest.set(s.rule, { ...s, a, b, gapUm: Math.max(0, s.gapUm) });
      }
    }
  });
  return [...tightest.values()];
}

const RULE_TEXT = { copper: 'shield.tightPadsCopper', holes: 'shield.tightPadsHoles', 'hole-to-copper': 'shield.tightPadsBareHole' } as const;

/** Rounded down, so a gap that is just too small never reads like the one that is needed. */
const mmText = (um: number): string => formatNumber(Math.floor(Math.round(um) / 10) / 100, 2);
const padText = (pad: FootprintPadDef): string => pad.name || pad.id;

function describeTightPads(part: PlacedShieldPart, fp: FootprintDef, tight: ReadonlyArray<TightPads>, milled: boolean, fabCanMakeIt: boolean): ShieldDiagnosticIssue {
  const isHolder = part.partDefId === BATTERY_PART_ID;
  const text = [
    ...tight.map((p) => t(RULE_TEXT[p.rule], { a: padText(p.a), b: padText(p.b), name: fp.name, gap: mmText(p.gapUm), min: mmText(p.minUm) })),
    ...(milled && tight.some((p) => p.rule === 'copper') ? [t('shield.tightPadsMilled')] : []),
    isHolder ? t('shield.tightPadsHolder') : canRemount(part, 'cable-breakout') ? t('shield.tightPadsModule', { mode: t('shield.modeCable') }) : t('shield.tightPadsPackage'),
    ...(fabCanMakeIt ? [t('shield.tightPadsFab', { profile: t('shield.fabStandard') })] : [])
  ];
  const [{ a, b }] = tight;
  return {
    id: `drc_part_pads_${part.id}`,
    code: 'DRC_PART_PADS',
    category: 'drc',
    severity: 'error',
    title: t('shield.tightPads', { ref: part.refDes }),
    explanation: text.join(' '),
    ...transformLocalToWorldUm(Math.round((a.xUm + b.xUm) / 2), Math.round((a.yUm + b.yUm) / 2), part),
    partId: part.id,
    ...(isHolder ? { fix: { kind: 'measure-holder', partId: part.id, label: t('holder.openCard') } as const } : {})
  };
}

/**
 * Parts whose own pads are too close for the board. A milled board checks every part. With plated boards the library is
 * held against the rules by `shield-footprint-spacing.test.ts`, so only breakout modules are checked, whose pads come
 * from catalog data (#118).
 */
export function checkPadsWithinParts(doc: ShieldDocument): ShieldDiagnosticIssue[] {
  const milled = isUnplatedBoard(doc.rules);
  return doc.parts.flatMap((part) => {
    const fp = getFootprintDef(part.footprintId);
    if (!fp || !(milled || isModuleBreakoutFootprintId(fp.id))) return [];
    const netOf = (pad: FootprintPadDef): string => part.padNets[pad.id] || '';
    const tight = findTightPads(fp.pads, doc.rules, netOf);
    if (tight.length === 0) return [];
    return [describeTightPads(part, fp, tight, milled, milled && findTightPads(fp.pads, FAB_STANDARD_RULES, netOf).length === 0)];
  });
}
