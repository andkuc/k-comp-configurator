// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What a design needs: SRAM, current from the 5 V rail, and what its batteries and adapters have to deliver
import { boardOf, getActiveOnboardVariant } from '../../boards';
import { getDriverById, getDriverForComponent, getDriverPackForProfile } from '../../catalog';
import { t, tOnboard } from '../../i18n/index';
import type { BoardProfile, CurrentBudget, Design, SramBreakdown, SupplyLoad, SupplyStatus, UsbCurrentEstimate } from '../../types';
import { computeCodeBlocksSramFromList } from '../code-blocks-sram';
import { normalizeCodeProfile } from '../code-profiles';
import { boardCurrentOf, computeSupplyStatuses } from '../power';
import { formatRamAmount } from '../ram-format';
import { summarizeShieldDocument } from '../shield-summary';
import { getCompDef, getDisplayLabel } from './catalog-queries';

export function computeSramBreakdown(design: Design): SramBreakdown {
  const board = boardOf(design);
  const activeProfile = normalizeCodeProfile(design.codeProfile, board);
  const base = board.electrical.sramBaseOverheadBytes;
  const total = board.electrical.sramBytes;
  let used = base;
  const fmtBase = formatRamAmount(base, total).usedStr;
  const breakdown: string[] = [
    t('sram.base', { bytes: total >= 16384 ? fmtBase : `${base} B` }).replace(' B B', ' B')
  ];

  const activePack = getDriverPackForProfile(activeProfile, board.mcu, board.defaultDriverPackId);
  let hasLowMemoryTip = false;
  for (const ob of board.onboardPeripherals) {
    if (!design.onboard[ob.id]) continue;
    const activeVariant = getActiveOnboardVariant(ob, design.onboardVariants);
    const packDrv = getDriverForComponent(ob.id, activeProfile, board.mcu, board.defaultDriverPackId);
    if (activeVariant && ob.modeVariants?.length) {
      const varDrv = activePack && activeVariant.driverId ? getDriverById(activeVariant.driverId, activePack.packId) : null;
      const fromPack = packDrv?.sramBytes.variants?.[activeVariant.id] ?? varDrv?.sramBytes.default;
      const b = fromPack ?? activeVariant.sramBytes;
      used += b;
      const modeLbl = activeVariant.shortLabelKey ? t(activeVariant.shortLabelKey) : activeVariant.shortLabel;
      breakdown.push(t('sram.oledItem', { mode: modeLbl, bytes: b }));
      if (!activeVariant.isLowMemory && ob.modeVariants.some((v) => v.isLowMemory)) {
        hasLowMemoryTip = true;
      }
    } else {
      const b = packDrv?.sramBytes.default ?? (ob.sram || 0);
      used += b;
      if (b > 0) {
        const bLbl = b >= 4096 ? `${(b / 1024).toFixed(1)} KB` : `${b} B`;
        breakdown.push(`${tOnboard(ob, 'shortName') || ob.name}: ${bLbl}`);
      }
    }
  }

  for (const inst of design.active) {
    const def = getCompDef(inst.compId);
    if (!def) continue;
    const packDrv = getDriverForComponent(inst.compId, activeProfile, board.mcu, board.defaultDriverPackId);
    const b = packDrv?.sramBytes.default ?? (def.sram || 0);
    used += b;
    if (b > 0) breakdown.push(`${getDisplayLabel(def)}: ${b} B`);
  }

  const blkBytes = computeCodeBlocksSramFromList(design.codeBlocks);
  if (blkBytes > 0) {
    used += blkBytes;
    breakdown.push(t('sram.blocksItem', { bytes: blkBytes }));
  }

  if (hasLowMemoryTip) {
    breakdown.push(t('sram.oledSaveTip'));
  }

  return { used, total, breakdown };
}

export function computeUsbCurrent(design: Design): UsbCurrentEstimate {
  const board = boardOf(design);
  const base = board.electrical.baseCurrentMa;
  let onboardMa = 0;
  const breakdown: string[] = [t('current.base', { ma: base })];

  for (const ob of board.onboardPeripherals) {
    if (!design.onboard[ob.id]) continue;
    const m = ob.currentMa || 0;
    onboardMa += m;
    if (m >= 10) breakdown.push(t('current.onboard', { name: tOnboard(ob, 'shortName') || ob.name, ma: m }));
  }

  let extMa = 0;
  for (const inst of design.active) {
    const def = getCompDef(inst.compId);
    if (!def) continue;
    const m = boardCurrentOf(def, inst);
    extMa += m;
    if (m > 0) breakdown.push(`${getDisplayLabel(def)}: ${m} mA`);
  }

  const shieldSum = summarizeShieldDocument(design.shield, board);
  if (shieldSum && shieldSum.estimatedCurrentMa > 0) {
    extMa += shieldSum.estimatedCurrentMa;
    breakdown.push(`Shield PCB: ${shieldSum.estimatedCurrentMa} mA`);
  }

  return { total: base + onboardMa + extMa, base, onboardMa, extMa, breakdown };
}

/** Batteries and adapters of the circuit, judged with the estimated current of the board (`boardMa`) and of the modules on them. */
export function computeSupplies(design: Design, boardMa: number, loads: ReadonlyArray<SupplyLoad>): SupplyStatus[] {
  const modulePins = design.active.flatMap((inst) => Object.values(inst.pinMap ?? {}).filter((id) => id !== null));
  return computeSupplyStatuses(boardOf(design), design.circuit, boardMa, modulePins, loads);
}

/** Current and its limit: those of the source that feeds the board (`ref`), otherwise those of USB. A second supply never counts. */
export function computeCurrentBudget(board: BoardProfile, usbMa: number, supplies: ReadonlyArray<SupplyStatus>): CurrentBudget {
  const source = supplies.find((s) => s.report?.input);
  if (source?.report) return { total: Math.round(source.report.loadMa), max: source.report.loadLimitMa, ref: source.refDes };
  return { total: usbMa, max: board.electrical.usbMaxMa };
}
