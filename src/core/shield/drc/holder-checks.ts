// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Battery holders on the Shield: positions nobody measured, a heavy pack on bare headers, cells nobody gets out (100% DOM-Free)
import { t } from '../../../i18n/index';
import type { AssemblySolidBody, IntUm, MechanicalAssemblyIR, PlacedShieldPart, ShieldDocument } from '../../../types';
import { BATTERY_PART_ID, cellPackLabel, getCellModel, readBatteryParams } from '../../power';
import { CELL_SHAPES, holderUm, resolveBatteryHolder } from '../battery-holder';
import { missingText } from '../holder-text';
import type { ShieldDiagnosticIssue } from './types';

/** Weight that a plug-in Shield may carry without standoffs. Pin headers hold it by friction alone. */
const MAX_FREE_WEIGHT_G = 100;
/** Room above the cells for the fingers. */
const FINGER_UM = 3000;
/** Two outlines that only touch each other do not cover anything. */
const TOUCH_UM = 1000;

const isHolder = (part: PlacedShieldPart): boolean => part.partDefId === BATTERY_PART_ID;
const place = (part: PlacedShieldPart): Pick<ShieldDiagnosticIssue, 'partId' | 'xUm' | 'yUm'> => ({ partId: part.id, xUm: part.xUm, yUm: part.yUm });

/** HOL-01: positions are asked for, never suggested, so the board would come without holes or pads. */
function findUnmeasured(part: PlacedShieldPart): ShieldDiagnosticIssue[] {
  const h = resolveBatteryHolder(part.electricalParams ?? {});
  if (h.gaps.length === 0) return [];
  return [{
    id: `hol_unmeasured_${part.id}`,
    code: 'HOL_NOT_MEASURED',
    category: 'mechanics',
    severity: 'warning',
    title: t('holder.lintMeasure', { ref: part.refDes }),
    explanation: `${t(h.mount === 'soldered' ? 'holder.lintNoPads' : 'holder.lintNoHoles')} ${missingText(h)}`,
    ...place(part),
    fix: { kind: 'measure-holder', partId: part.id, label: t('holder.openCard') }
  }];
}

function packWeightG(part: PlacedShieldPart): number {
  const { cellType, chemistry, cells } = readBatteryParams(part.electricalParams ?? {});
  return getCellModel(cellType, chemistry).weightG * (cellType === '9V' ? 1 : cells);
}

/** HOL-02: a carrier lies on the table, only a Shield on top of its board hangs on the headers. */
function findHeavyPack(doc: ShieldDocument, holders: ReadonlyArray<PlacedShieldPart>): ShieldDiagnosticIssue[] {
  const weightG = Math.round(holders.reduce((sum, p) => sum + packWeightG(p), 0));
  if (weightG <= MAX_FREE_WEIGHT_G || doc.outline.topology !== 'top-shield' || doc.parts.some((p) => p.standoff)) return [];
  const hasBoardHoles = doc.parts.some((p) => p.role === 'mounting-hole' && p.locked);
  const why = t('holder.lintHeavyWhy', { refs: holders.map((p) => p.refDes).join(', '), g: weightG });
  return [{
    id: `hol_heavy_${holders[0].id}`,
    code: 'HOL_HEAVY_PACK',
    category: 'mechanics',
    severity: 'warning',
    title: t('holder.lintHeavy', { g: weightG }),
    explanation: `${why} ${t(hasBoardHoles ? 'holder.lintHeavyHoles' : 'holder.lintHeavyOutline')}`,
    ...place(holders[0]),
    ...(hasBoardHoles ? { fix: { kind: 'equip-standoffs', label: t('holder.lintAddStandoffs') } as const } : {})
  }];
}

type Box = AssemblySolidBody['aabbUm'];
const coversFrom = (a: Box, b: Box): boolean =>
  Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > TOUCH_UM && Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) > TOUCH_UM;

/** What lies over the open side of a holder, too close to lift a cell out. What already touches it is a collision. */
function findCover(part: PlacedShieldPart, own: Box, cellUm: IntUm, asm: MechanicalAssemblyIR): string | null {
  const base = asm.layers.find((l) => l.id === 'base-board')!;
  const xs = base.outlinePolygon.map((p) => p.xUm);
  const ys = base.outlinePolygon.map((p) => p.yUm);
  const basePcb: Box = {
    minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys),
    minZ: base.zBottomUm, maxZ: base.zBottomUm + base.thicknessUm
  };
  const others = [{ label: t('holder.lintBaseBoard'), box: basePcb }, ...asm.bodies.filter((b) => b.id !== part.id).map((b) => ({ label: b.label, box: b.aabbUm }))];
  const hit = others.find(({ box }) => {
    const gapUm = part.side === 'top' ? box.minZ - own.maxZ : own.minZ - box.maxZ;
    return gapUm >= 0 && gapUm < cellUm + FINGER_UM && coversFrom(own, box);
  });
  return hit?.label ?? null;
}

/** HOL-03: a hint only, the circuit works. But the batteries will be empty one day. */
function findLockedCells(part: PlacedShieldPart, asm: MechanicalAssemblyIR): ShieldDiagnosticIssue[] {
  const body = asm.bodies.find((b) => b.id === part.id);
  if (!body) return [];
  const h = resolveBatteryHolder(part.electricalParams ?? {});
  const cover = findCover(part, body.aabbUm, holderUm(CELL_SHAPES[h.cell].heightMm), asm);
  const hasCellsBelow = h.layout.layers === 2;
  if (!cover && !hasCellsBelow) return [];
  const pack = cellPackLabel({ size: h.cell, chemistry: 'alkaline' }, h.cells);
  return [{
    id: `hol_locked_${part.id}`,
    code: 'HOL_CELLS_LOCKED',
    category: 'mechanics',
    severity: 'info',
    title: t('holder.lintLocked', { ref: part.refDes }),
    explanation: cover ? t('holder.lintCover', { what: cover }) : t('holder.lintBelow', { pack }),
    ...place(part)
  }];
}

/** Checks HOL-01 to HOL-03 of docs/BATTERY_POWER_CONCEPT.md §8. */
export function checkBatteryHolders(doc: ShieldDocument, asm: MechanicalAssemblyIR): ShieldDiagnosticIssue[] {
  const holders = doc.parts.filter(isHolder);
  if (holders.length === 0) return [];
  return [...holders.flatMap(findUnmeasured), ...findHeavyPack(doc, holders), ...holders.flatMap((p) => findLockedCells(p, asm))];
}
