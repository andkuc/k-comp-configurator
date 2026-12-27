// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The one place that puts a supply report into words, for the warnings bar, the supply card and the lab sheet
import { getLocale, t } from '../../i18n/index';
import type { BatteryMonitor, BoardPowerInput, BoardProfile, HourRange, SupplyFinding, SupplyReport, SupplySource, SupplyStatus } from '../../types';
import { resolveBoardNet } from '../board-nets';
import { formatOhm } from '../format-ohm';
import { cellPackLabel } from '../power';

export function formatNumber(value: number, minDigits = 0, maxDigits = minDigits): string {
  return value.toLocaleString(getLocale(), { minimumFractionDigits: minDigits, maximumFractionDigits: maxDigits });
}

export const formatVolts = (volts: number): string => formatNumber(volts, 1, 2);

/** `6× AA`, `9 V` or `9 V DC`: the same short name as on the canvas. */
export function sourceLabel(source: SupplySource): string {
  return source.kind === 'adapter' ? `${formatNumber(source.volts, 0, 1)} V DC` : cellPackLabel(source.cell, source.cells);
}

export function inputLabel(board: BoardProfile, input: BoardPowerInput): string {
  return input.connector === 'barrel-jack' ? t('supply.inputJack') : t('supply.inputPin', { pin: resolveBoardNet(board, input.plusPin).label });
}

/** Name of the rail behind an input, e.g. `+5V`. */
export function railLabel(board: BoardProfile, input: BoardPowerInput): string {
  const pinId = Object.keys(board.pins).find((id) => board.pins[id].caps.includes(input.feeds));
  return pinId ? resolveBoardNet(board, pinId).label : input.feeds;
}

/** Run times are an estimate: whole hours or days, one decimal only for a few hours. */
export function formatHours({ from, to }: HourRange): string {
  const inDays = from >= 72;
  const [a, b] = inDays ? [from / 24, to / 24] : [from, to];
  const digits = b < 3 ? 1 : 0;
  return t(inDays ? 'supply.days' : 'supply.hours', { from: formatNumber(a, digits), to: formatNumber(b, digits) });
}

function wayOut(r: SupplyReport, board: BoardProfile, id: SupplyFinding['id']): string {
  if (id === 'SUP-01' || id === 'SUP-02') return r.betterPack ? t('supply.better', { pack: r.betterPack }) : '';
  if (id === 'SUP-03') return board.powerInputs?.some((i) => i.connector === 'barrel-jack') ? t('supply.useJack') : '';
  return '';
}

/** Where the battery is measured, and below which voltage the code warns when there is a block for it. */
export function monitorText(board: BoardProfile, m: BatteryMonitor, warnV: number | null): string {
  const measured = t('supply.measured', { pin: resolveBoardNet(board, m.pinId).label, r1: formatOhm(m.r1Ohm), r2: formatOhm(m.r2Ohm) });
  return warnV === null ? measured : `${measured} ${t('supply.warnsBelow', { volts: formatVolts(warnV) })}`;
}

/** One finding as a sentence with the values it is based on, followed by the way out. */
export function supplyFindingText(board: BoardProfile, status: SupplyStatus, r: SupplyReport, finding: SupplyFinding): string {
  const base = { ref: status.refDes, value: sourceLabel(r.source), input: inputLabel(board, r.input) };
  if (finding.id === 'SUP-09') {
    const m = status.monitor;
    return m ? t('supply.sup09', { pin: resolveBoardNet(board, m.pinId).label, volts: formatVolts(m.pinV), max: formatVolts(m.limitV) }) : '';
  }
  const values = {
    ...base,
    nominal: formatVolts(r.nominalV),
    needed: formatVolts(r.requiredV),
    rail: railLabel(board, r.input),
    pct: Math.round(r.cleanShare * 100),
    volts: formatVolts(r.pinV),
    max: formatVolts(r.pinLimitV ?? 0),
    part: r.input.limitedBy && r.pinLimitV === r.input.maxV ? ` (${r.input.limitedBy})` : '',
    load: Math.round(r.loadMa),
    limit: r.loadLimitMa,
    fuse: r.loadLimitRef ?? '',
    reg: r.heat?.ref ?? '',
    rise: Math.round((r.heat?.riseK ?? 0) / 5) * 5
  };
  const keys: Readonly<Record<Exclude<SupplyFinding['id'], 'SUP-09'>, string>> = {
    'SUP-01': 'supply.sup01',
    'SUP-02': 'supply.sup02',
    'SUP-03': 'supply.sup03',
    'SUP-04': 'supply.sup04',
    'SUP-05': r.loadLimitRef ? 'supply.sup05Fuse' : 'supply.sup05',
    'SUP-06': 'supply.sup06',
    'SUP-08': r.missingInLead.length > 1 ? 'supply.sup08' : r.missingInLead[0] === 'fuse' ? 'supply.sup08Fuse' : 'supply.sup08Switch'
  };
  return [t(keys[finding.id], values), wayOut(r, board, finding.id)].filter(Boolean).join(' ');
}
