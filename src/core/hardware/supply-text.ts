// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The one place that puts a supply report into words, for the warnings bar, the supply card and the lab sheet
import { getLocale, t } from '../../i18n/index';
import type { Arrival, BatteryMonitor, BoardPowerInput, BoardProfile, HourRange, RaisedRail, SuppliedRail, SupplyFinding, SupplyReport, SupplySource, SupplyStatus } from '../../types';
import { resolveBoardNet } from '../board-nets';
import { formatOhm } from '../format-ohm';
import { cellPackLabel, readSupplySource } from '../power';
import { getCompDef, getDisplayLabel } from './catalog-queries';

export function formatNumber(value: number, minDigits = 0, maxDigits = minDigits): string {
  return value.toLocaleString(getLocale(), { minimumFractionDigits: minDigits, maximumFractionDigits: maxDigits });
}

export const formatVolts = (volts: number): string => formatNumber(volts, 1, 2);

/** `6× AA`, `9 V` or `9 V DC`: the same short name as on the canvas. */
export function sourceLabel(source: SupplySource): string {
  return source.kind === 'adapter' ? `${formatNumber(source.volts, 0, 1)} V DC` : cellPackLabel(source.cell, source.cells);
}

/** Where a voltage comes from: `BT1 (6× AA)`, `U1 (LM7805)` or `+5V`. */
export function originLabel(from: Arrival['from']): string {
  if ('rail' in from) return from.rail.label;
  const source = readSupplySource(from.part)?.source;
  return `${from.part.refDes} (${source ? sourceLabel(source) : from.part.valueLabel})`;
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

const loadName = (compId: string): string => getDisplayLabel(getCompDef(compId)) || compId;

type Loads = Pick<SupplyReport, 'consumers' | 'connectorLoads'>;

/** What a source feeds besides the board: servos and drivers, each kind once, and the connectors with a load, `Servo, 2× Motor driver, J2`. */
export function loadNames({ consumers, connectorLoads }: Loads): string {
  const kinds = [...new Set(consumers.map((c) => c.compId))];
  const modules = kinds
    .map((id) => ({ name: loadName(id), count: consumers.filter((c) => c.compId === id).length }))
    .map(({ name, count }) => (count > 1 ? `${count}× ${name}` : name));
  return [...modules, ...connectorLoads.map((l) => l.ref)].join(', ');
}

/** What is wrong with the two wires of a source, `null` when nothing is. The findings of its report are not in here. */
function wiringFaultText({ refDes: ref, state, short, report }: SupplyStatus): string | null {
  if (short) {
    const key = !short.isClosed ? 'supply.sup10Switch' : short.refs.length > 0 ? 'supply.sup10' : 'supply.sup10Wire';
    return t(key, { ref, parts: short.refs.join(', ') });
  }
  if (state === 'reversed') return t('supply.reversed', { ref });
  // A source that feeds a servo or a motor has a report, and SUP-07 in it says the same with their names
  return state === 'no-gnd' && !report ? t('supply.noGnd', { ref }) : null;
}

export function raisedRailText({ net, limitV, volts, from, refs }: RaisedRail): string {
  const values = { rail: net.label, max: formatNumber(limitV, 1), volts: formatNumber(volts, 1), from: originLabel(from), parts: refs.join(', ') };
  return t(refs.length > 0 ? 'warn.railVoltage' : 'warn.railVoltageDirect', values);
}

/** The rail a source feeds past the regulator of the board. When it brings too much voltage there, that is the fault, and nothing else is worth saying. */
const fedRail = ({ rail, raises = [] }: SupplyStatus): SuppliedRail | null => (rail && !raises.some(({ net }) => net.id === rail.net.id) ? rail : null);

/** A battery without a diode at 3.3 V, and where it belongs. */
function chargedText(board: BoardProfile, status: SupplyStatus): string | null {
  const rail = fedRail(status);
  if (!rail?.charging) return null;
  const [input] = board.powerInputs ?? [];
  const { over } = rail.charging;
  return [t(over.length > 0 ? 'supply.sup13Over' : 'supply.sup13', { ref: status.refDes, rail: rail.net.label, parts: over.join(', ') }), input ? t('supply.useInput', { input: inputLabel(board, input) }) : ''].filter(Boolean).join(' ');
}

/** Everything its wires do wrong, the finding of the report not included. While it is always shorted, it brings no voltage anywhere. */
export function wiringFaultTexts(board: BoardProfile, status: SupplyStatus): string[] {
  const own = wiringFaultText(status);
  const atRails = status.short?.isClosed ? [] : [...(status.raises ?? []).map(raisedRailText), chargedText(board, status)];
  return [own, ...atRails].filter((text) => text !== null);
}

/** What the card says about a source besides faults and report: what hangs there and nobody calculates. */
export function supplyNotes(status: SupplyStatus): string[] {
  const { unknownBehind } = status;
  const rail = fedRail(status);
  return [
    ...(unknownBehind ? [t('supply.unknownBehind', { parts: unknownBehind.join(', ') })] : []),
    ...(rail && !rail.charging ? [t('supply.atRail', { rail: rail.net.label, volts: formatNumber(rail.freshV, 1) })] : [])
  ];
}

type LoadFindingId = Exclude<SupplyFinding['id'], 'SUP-04' | 'SUP-06' | 'SUP-09'>;

/** The loads a finding names when it is not about a certain one. */
function concernedLoads(r: SupplyReport, id: SupplyFinding['id']): Loads {
  // Which voltage a load at a connector needs nobody knows
  if (id === 'SUP-02') return { consumers: r.consumers, connectorLoads: [] };
  if (id === 'SUP-08') return { consumers: r.consumers.filter((c) => !c.isSwitched), connectorLoads: r.connectorLoads.filter((l) => !l.isSwitched) };
  return r;
}

/** A finding about servos and motors instead of an input of the board. */
function loadFindingText({ refDes }: SupplyStatus, r: SupplyReport, { id, load, severity }: SupplyFinding): string {
  const { needs, motors } = load ?? { needs: null, motors: null };
  const isMotorLimit = id === 'SUP-03' && severity === 'warning' && motors !== null;
  const values = {
    ref: refDes,
    value: sourceLabel(r.source),
    input: load ? loadName(load.compId) : loadNames(concernedLoads(r, id)),
    pin: needs?.groundPin ?? '',
    motor: motors ? loadName(motors.compId) : '',
    nominal: formatVolts(load?.nominalV ?? r.nominalV),
    volts: formatVolts(load?.freshV ?? r.pinV),
    needed: formatVolts(severity === 'warning' ? r.requiredV : (needs?.minV ?? 0)),
    min: formatVolts(motors?.minV ?? needs?.minV ?? 0),
    max: formatVolts((isMotorLimit ? motors.maxV : needs?.maxV) ?? 0),
    amps: formatNumber((needs?.reducedMa ?? 0) / 1000, 1),
    pct: Math.round(r.cleanShare * 100),
    load: Math.round(r.limitedMa),
    limit: r.loadLimitMa,
    fuse: r.loadLimitRef ?? ''
  };
  const keys: Readonly<Record<LoadFindingId, string>> = {
    'SUP-01': severity === 'error' ? 'supply.sup01' : 'supply.sup01Reduced',
    'SUP-02': 'supply.sup02Load',
    'SUP-03': isMotorLimit ? 'supply.sup03Motor' : 'supply.sup03Load',
    'SUP-05': r.loadLimitRef ? 'supply.sup05Fuse' : 'supply.sup05Load',
    'SUP-07': load ? 'supply.sup07Load' : 'supply.sup07',
    'SUP-08': 'supply.sup08Load'
  };
  const hasBetterPack = r.betterPack && ['SUP-01', 'SUP-02', 'SUP-03', 'SUP-05'].includes(id);
  return [t(keys[id as LoadFindingId], values), hasBetterPack ? t('supply.better', { pack: r.betterPack ?? '' }) : ''].filter(Boolean).join(' ');
}

const ONLY_BOARD: ReadonlyArray<SupplyFinding['id']> = ['SUP-04', 'SUP-06', 'SUP-09'];

/** One finding as a sentence with the values it is based on, followed by the way out. */
export function supplyFindingText(board: BoardProfile, status: SupplyStatus, r: SupplyReport, finding: SupplyFinding): string {
  if (finding.id === 'SUP-09') {
    const m = status.monitor;
    return m ? t('supply.sup09', { pin: resolveBoardNet(board, m.pinId).label, volts: formatVolts(m.pinV), max: formatVolts(m.limitV) }) : '';
  }
  if (finding.id === 'SUP-07' || finding.load || (!r.input && !ONLY_BOARD.includes(finding.id))) return loadFindingText(status, r, finding);
  const values = {
    ref: status.refDes,
    value: sourceLabel(r.source),
    input: r.input ? inputLabel(board, (finding.id === 'SUP-04' ? r.charging?.input : undefined) ?? r.input) : '',
    parts: r.charging?.over.join(', ') ?? '',
    nominal: formatVolts(r.nominalV),
    needed: formatVolts(r.requiredV),
    rail: r.input ? railLabel(board, r.input) : '',
    pct: Math.round(r.cleanShare * 100),
    volts: formatVolts(r.pinV),
    max: formatVolts(r.pinLimitV ?? 0),
    part: r.input?.limitedBy && r.pinLimitV === r.input.maxV ? ` (${r.input.limitedBy})` : '',
    load: Math.round(r.limitedMa),
    limit: r.loadLimitMa,
    fuse: r.loadLimitRef ?? '',
    reg: r.heat?.ref ?? '',
    rise: Math.round((r.heat?.riseK ?? 0) / 5) * 5
  };
  const keys: Readonly<Record<Exclude<SupplyFinding['id'], 'SUP-07' | 'SUP-09'>, string>> = {
    'SUP-01': 'supply.sup01',
    'SUP-02': 'supply.sup02',
    'SUP-03': 'supply.sup03',
    'SUP-04': r.charging?.over.length ? 'supply.sup04Over' : 'supply.sup04',
    'SUP-05': r.loadLimitRef ? 'supply.sup05Fuse' : 'supply.sup05',
    'SUP-06': 'supply.sup06',
    'SUP-08': r.missingInLead.length > 1 ? 'supply.sup08' : r.missingInLead[0] === 'fuse' ? 'supply.sup08Fuse' : 'supply.sup08Switch'
  };
  return [t(keys[finding.id], values), wayOut(r, board, finding.id)].filter(Boolean).join(' ');
}
