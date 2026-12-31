// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What a design needs: SRAM, current from the 5 V rail, and what its batteries and adapters have to deliver
import { boardOf, getActiveOnboardVariant } from '../../boards';
import { getDriverById, getDriverForComponent, getDriverPackForProfile } from '../../catalog';
import { t, tOnboard } from '../../i18n/index';
import type {
  BoardOnboardModeVariant, BoardOnboardPeripheral, BoardProfile, BudgetLine, CurrentBudget, CurrentLine, Design, RaisedRail, SramBreakdown, SupplyLoad, SupplyStatus, UsbCurrentEstimate
} from '../../types';
import { findInputAt } from '../board-nets';
import { computeCodeBlocksSramFromList } from '../code-blocks-sram';
import { normalizeCodeProfile } from '../code-profiles';
import { boardCurrentOf, computeSupplyStatuses, listBoardLoads, loadMaOf } from '../power';
import { formatRam } from '../ram-format';
import { getCompDef, getDisplayLabel, getModeLabel } from './catalog-queries';

/** The sum comes from the lines, so the two cannot differ. What takes nothing has no line. */
function addUp<T extends BudgetLine>(parts: ReadonlyArray<T>): { sum: number; lines: T[] } {
  const lines = parts.filter(({ amount }) => amount > 0);
  return { sum: lines.reduce((sum, { amount }) => sum + amount, 0), lines };
}

export function computeSramBreakdown(design: Design): SramBreakdown {
  const board = boardOf(design);
  const profile = normalizeCodeProfile(design.codeProfile, board);
  const pack = getDriverPackForProfile(profile, board.mcu, board.defaultDriverPackId);
  const sramOf = (id: string) => getDriverForComponent(id, profile, board.mcu, board.defaultDriverPackId)?.sramBytes;
  const sramOfMode = (ob: BoardOnboardPeripheral, mode: BoardOnboardModeVariant): number => {
    const ownDriver = pack && mode.driverId ? getDriverById(mode.driverId, pack.packId) : null;
    return sramOf(ob.id)?.variants?.[mode.id] ?? ownDriver?.sramBytes.default ?? mode.sramBytes;
  };

  const { sramBaseOverheadBytes, sramBytes } = board.electrical;
  const parts: BudgetLine[] = [
    { label: t(board.capabilities.hardwareUartCount > 0 ? 'sram.baseSerial' : 'sram.base'), amount: sramBaseOverheadBytes }
  ];
  let tip: string | null = null;
  for (const ob of board.onboardPeripherals) {
    if (!design.onboard[ob.id]) continue;
    const name = tOnboard(board, ob, 'shortName');
    const mode = getActiveOnboardVariant(ob, design.onboardVariants);
    if (!mode) {
      parts.push({ label: name, amount: sramOf(ob.id)?.default ?? ob.sram });
      continue;
    }
    const amount = sramOfMode(ob, mode);
    parts.push({ label: `${name} (${getModeLabel(mode)})`, amount });
    const smaller = mode.isLowMemory ? undefined : ob.modeVariants?.find((m) => m.isLowMemory);
    if (smaller) tip = t('sram.modeTip', { name, mode: getModeLabel(smaller), saved: formatRam(amount - sramOfMode(ob, smaller)) });
  }
  for (const { compId } of design.active) {
    const def = getCompDef(compId);
    if (def) parts.push({ label: getDisplayLabel(def), amount: sramOf(compId)?.default ?? def.sram ?? 0 });
  }
  parts.push({ label: t('sram.blocks'), amount: computeCodeBlocksSramFromList(design.codeBlocks) });

  const { sum, lines } = addUp(parts);
  return { used: sum, total: sramBytes, lines, tip };
}

/** Everything that draws its current from 5 V, 3.3 V or a signal pin of the board. `supplyLoads` hang on a source of their own. */
export function computeUsbCurrent(design: Design, supplyLoads: ReadonlyArray<SupplyLoad>): UsbCurrentEstimate {
  const board = boardOf(design);
  const { sum, lines } = addUp<CurrentLine>([
    { label: t('current.base', { board: board.shortName }), amount: board.electrical.baseCurrentMa },
    ...board.onboardPeripherals
      .filter((ob) => design.onboard[ob.id])
      .map((ob) => ({ label: t('current.onboard', { name: tOnboard(board, ob, 'shortName') }), amount: ob.currentMa ?? 0 })),
    ...design.active.flatMap((inst) => {
      const def = getCompDef(inst.compId);
      return def ? [{ label: getDisplayLabel(def), amount: boardCurrentOf(def, inst), target: { instanceId: inst.instanceId } }] : [];
    }),
    ...listBoardLoads(board, design.circuit, supplyLoads)
      .map((p) => ({ label: t('current.load', { ref: p.refDes }), amount: loadMaOf(p), target: { circuitPartId: p.id } }))
  ]);
  return { total: sum, lines };
}

/** The board pins that modules hang on. */
export const listModulePinIds = ({ active }: Pick<Design, 'active'>): string[] => active.flatMap((inst) => Object.values(inst.pinMap ?? {}).filter((id) => id !== null));

/** Batteries and adapters of the circuit, judged with the estimated current of the board (`boardMa`) and of the modules on them. */
export function computeSupplies(design: Design, boardMa: number, loads: ReadonlyArray<SupplyLoad>, raisedRails: ReadonlyArray<RaisedRail>): SupplyStatus[] {
  const board = boardOf(design);
  const isInReport = ({ report }: SupplyStatus, { net }: RaisedRail): boolean =>
    report?.input !== undefined && findInputAt(board, net.id) === report.input && report.findings.some(({ id, load }) => id === 'SUP-03' && !load);
  return computeSupplyStatuses(board, design.circuit, boardMa, listModulePinIds(design), loads).map((status) => {
    const raises = raisedRails.filter((raised) => 'part' in raised.from && raised.from.part.id === status.partId && !isInReport(status, raised));
    return raises.length > 0 ? { ...status, raises } : status;
  });
}

/** Current and its limit: those of the source that feeds the board (`ref`), otherwise those of USB. A second supply never counts. */
export function computeCurrentBudget(board: BoardProfile, usbMa: number, supplies: ReadonlyArray<SupplyStatus>): CurrentBudget {
  const source = supplies.find((s) => s.report?.input);
  if (source?.report) return { total: Math.round(source.report.limitedMa), max: source.report.loadLimitMa, ref: source.refDes };
  return { total: usbMa, max: board.electrical.usbMaxMa };
}
