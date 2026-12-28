// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Declarative DIP Switch Calculator, SRAM Breakdown & 5V USB Current Estimator
import { formatRamAmount } from '../ram-format';
import { state } from '../state';
import { computeCodeBlocksSramFromList } from '../code-blocks-sram';
import { normalizeCodeProfile } from '../code-profiles';
import { getDriverById, getDriverForComponent, getDriverPackForProfile } from '../../catalog';
import { t, tOnboard, tDipName } from '../../i18n/index';
import { getActiveBoard, getActiveOnboardDefs, getActiveOnboardVariant } from '../../boards';
import type { ActiveComponentInstance, BatteryMonitor, DipSwitchState, SramBreakdown, SupplyLoad, SupplyStatus, UsbCurrentEstimate } from '../../types';
import { getCompDef, getDisplayLabel } from './catalog-queries';
import { getExternalPinClaims } from './pin-allocator';
import { heaviestOnBoard } from './supply-nets';
import { boardCurrentOf, computeSupplyStatuses, listModuleLoads } from '../power';
import { summarizeShieldDocument } from '../shield-summary';

export function computeDipStates(): DipSwitchState[] {
  const board = getActiveBoard();
  if (!board.dipSwitches || !board.dipSwitches.length) return [];
  const extClaims = getExternalPinClaims();
  const hasWirelessComp = state.active.some((i) => getCompDef(i.compId)?.onboardWirelessSlot);

  const obById = new Map(getActiveOnboardDefs().map((o) => [o.id, o]));
  return board.dipSwitches.map((d) => {
    if (d.lockedOn) return { ...d, on: true, reason: t('dip.autoResetLocked') };
    const ob = d.onboardId ? obById.get(d.onboardId) : undefined;
    if (ob?.isWirelessSlot) {
      if (hasWirelessComp) return { ...d, on: true, reason: t('dip.wirelessActive') };
      if (extClaims[d.pin]) {
        return { ...d, on: false, forcedOff: true, reason: t('dip.external', { comp: extClaims[d.pin].compName }) };
      }
      const wOn = Boolean(state.onboard[ob.id]);
      return { ...d, on: wOn, reason: wOn ? t('dip.wirelessEnabled') : t('dip.off') };
    }
    if (extClaims[d.pin]) {
      return { ...d, on: false, forcedOff: true, reason: t('dip.external', { comp: extClaims[d.pin].compName }) };
    }
    const obOn = Boolean(d.onboardId && state.onboard[d.onboardId]);
    return { ...d, on: obOn, reason: obOn ? t('dip.active', { name: tDipName(d) }) : t('dip.off') };
  });
}

export function computeSramBreakdown(): SramBreakdown {
  const board = getActiveBoard();
  const activeProfile = normalizeCodeProfile(state.codeProfile, board);
  const base = board.electrical.sramBaseOverheadBytes;
  const total = board.electrical.sramBytes;
  let used = base;
  const fmtBase = formatRamAmount(base, total).usedStr;
  const breakdown: string[] = [
    t('sram.base', { bytes: total >= 16384 ? fmtBase : `${base} B` }).replace(' B B', ' B')
  ];

  const activePack = getDriverPackForProfile(activeProfile, board.mcu, board.defaultDriverPackId);
  let hasLowMemoryTip = false;
  for (const ob of getActiveOnboardDefs()) {
    if (!state.onboard[ob.id]) continue;
    const activeVariant = getActiveOnboardVariant(ob, state.onboardVariants);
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

  for (const inst of state.active) {
    const def = getCompDef(inst.compId);
    if (!def) continue;
    const packDrv = getDriverForComponent(inst.compId, activeProfile, board.mcu, board.defaultDriverPackId);
    const b = packDrv?.sramBytes.default ?? (def.sram || 0);
    used += b;
    if (b > 0) breakdown.push(`${getDisplayLabel(def)}: ${b} B`);
  }

  const blkBytes = computeCodeBlocksSramFromList(state.codeBlocks);
  if (blkBytes > 0) {
    used += blkBytes;
    breakdown.push(t('sram.blocksItem', { bytes: blkBytes }));
  }

  if (hasLowMemoryTip) {
    breakdown.push(t('sram.oledSaveTip'));
  }

  return { used, total, breakdown };
}

export function computeSram(): number {
  return computeSramBreakdown().used;
}

export function computeUsbCurrent(): UsbCurrentEstimate {
  const board = getActiveBoard();
  const base = board.electrical.baseCurrentMa;
  let onboardMa = 0;
  const breakdown: string[] = [t('current.base', { ma: base })];

  for (const ob of getActiveOnboardDefs()) {
    if (!state.onboard[ob.id]) continue;
    const m = ob.currentMa || 0;
    onboardMa += m;
    if (m >= 10) breakdown.push(t('current.onboard', { name: tOnboard(ob, 'shortName') || ob.name, ma: m }));
  }

  let extMa = 0;
  for (const inst of state.active) {
    const def = getCompDef(inst.compId);
    if (!def) continue;
    const m = boardCurrentOf(def, inst);
    extMa += m;
    if (m > 0) breakdown.push(`${getDisplayLabel(def)}: ${m} mA`);
  }

  const shieldSum = summarizeShieldDocument(state.shield, board);
  if (shieldSum && shieldSum.estimatedCurrentMa > 0) {
    extMa += shieldSum.estimatedCurrentMa;
    breakdown.push(`Shield PCB: ${shieldSum.estimatedCurrentMa} mA`);
  }

  return { total: base + onboardMa + extMa, base, onboardMa, extMa, breakdown };
}

/** Servos and motors of the design that hang on a source of the circuit. */
export function getSupplyLoads(): SupplyLoad[] {
  return listModuleLoads(state.active, getCompDef);
}

/** The servo a supply of its own would help most, `null` when none hangs on the board. */
export const getHeaviestServo = (): ActiveComponentInstance | null => heaviestOnBoard(state.active);

/** Batteries and adapters of the circuit, judged with the estimated current of board and modules. */
export function computeSupplies(): SupplyStatus[] {
  const modulePins = state.active.flatMap((inst) => Object.values(inst.pinMap ?? {}).filter((id) => id !== null));
  return computeSupplyStatuses(getActiveBoard(), state.circuit, computeUsbCurrent().total, modulePins, getSupplyLoads());
}

/** The first battery with a divider; a second one would need a pin and a warning of its own. */
export function getBatteryMonitor(): BatteryMonitor | null {
  return computeSupplies().find((s) => s.monitor)?.monitor ?? null;
}

/** Current and its limit: those of the source that feeds the board (`ref`), otherwise those of USB. A second supply never counts. */
export function computeCurrentBudget(supplies: ReadonlyArray<SupplyStatus> = computeSupplies()): { total: number; max: number; ref?: string } {
  const source = supplies.find((s) => s.report?.input);
  if (source?.report) return { total: Math.round(source.report.loadMa), max: source.report.loadLimitMa, ref: source.refDes };
  return { total: computeUsbCurrent().total, max: getActiveBoard().electrical.usbMaxMa };
}
