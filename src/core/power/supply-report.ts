// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Source + way to the board + load → voltages at every station, run time, heat and findings (100% DOM-Free)
import type {
  BatteryMonitor,
  BoardPowerInput,
  BoardProfile,
  CircuitDocument,
  CircuitPartInstance,
  HourRange,
  LeadProtection,
  SupplyFinding,
  SupplyReport,
  SupplySource,
  SupplyStage,
  SupplyStation,
  SupplyStatus
} from '../../types';
import { minInputVoltage, resolveBoardNet } from '../board-nets';
import { adcLimitV, findMonitorDivider } from './battery-monitor';
import { capacityAt, cellPackLabel, getCellModel, usedShareAt } from './cells';
import { readSupplySource } from './source';
import { traceSupplyLead } from './supply-path';

/** Above this temperature rise a regulator without a heat sink burns fingers and soon switches itself off. */
const MAX_RISE_K = 60;
/** A pack that keeps the rail clean for less than this share of its capacity is a poor choice. */
const MIN_CLEAN_SHARE = 0.5;
/** Data sheets show typical cells, and the current is an estimate: run times are given as a range. */
const RUNTIME_SPREAD = 0.15;
/** Packs for which holders are easy to get; only these are recommended. */
const USUAL_PACKS = [2, 3, 4, 6, 8, 10] as const;

export interface SupplySetup {
  readonly sourceRef: string;
  readonly source: SupplySource;
  /** Parts between the source and the board. */
  readonly lead: ReadonlyArray<SupplyStage>;
  readonly input: BoardPowerInput;
  /** Estimated current of board and modules. */
  readonly boardMa: number;
  /** Measured current from the source; 0 = not measured. */
  readonly measuredMa: number;
  /** True when a module hangs on the same pin and therefore gets the voltage of the source. */
  readonly modulesOnInput: boolean;
}

/** `ma` is the current through the lead; only the fuse needs it, because its drop follows from its resistance. */
function voltageBehind(stage: SupplyStage, volts: number, ma: number): number {
  if (stage.kind === 'fuse') return Math.max(0, volts - (stage.ohm * ma) / 1000);
  if (stage.kind === 'diode') return Math.max(0, volts - stage.dropV);
  if (stage.kind === 'linear-regulator') return Math.min(stage.outV, Math.max(0, volts - stage.dropoutV));
  return volts;
}

/** Voltage a stage needs at its entrance so that `volts` come out. */
function voltageBefore(stage: SupplyStage, volts: number, ma: number): number {
  if (stage.kind === 'fuse') return volts + (stage.ohm * ma) / 1000;
  if (stage.kind === 'diode') return volts + stage.dropV;
  if (stage.kind === 'linear-regulator') return stage.outV + stage.dropoutV;
  return volts;
}

function sourceVoltages(source: SupplySource): { nominal: number; fresh: number; empty: number } {
  if (source.kind === 'adapter') return { nominal: source.volts, fresh: source.volts, empty: source.volts };
  const { cell, cells } = source;
  return { nominal: cells * cell.nominalV, fresh: cells * cell.freshV, empty: cells * cell.emptyV };
}

function buildStations(setup: SupplySetup, stages: ReadonlyArray<SupplyStage>, requiredV: number, ma: number): SupplyStation[] {
  const { fresh, empty } = sourceVoltages(setup.source);
  let here = { fresh, limit: requiredV, empty };
  const out: SupplyStation[] = [{ ref: setup.sourceRef, kind: 'source', ...here }];
  for (const stage of stages) {
    if (stage.kind === 'switch' || stage.kind === 'selector') continue;
    here = {
      fresh: voltageBehind(stage, here.fresh, ma),
      limit: voltageBehind(stage, here.limit, ma),
      empty: voltageBehind(stage, here.empty, ma)
    };
    out.push({ ref: stage.ref, kind: stage.kind, ...here });
  }
  return out;
}

function hottestRegulator(stages: ReadonlyArray<SupplyStage>, freshV: number, ma: number): SupplyReport['heat'] {
  let volts = freshV;
  let hottest: SupplyReport['heat'] = null;
  for (const stage of stages) {
    if (stage.kind === 'linear-regulator' && stage.rthKPerW) {
      const watts = (Math.max(0, volts - stage.outV) * ma) / 1000;
      const riseK = watts * stage.rthKPerW;
      if (!hottest || riseK > hottest.riseK) hottest = { ref: stage.ref, watts, riseK };
    }
    volts = voltageBehind(stage, volts, ma);
  }
  return hottest;
}

function hours(value: number): HourRange {
  return { from: value * (1 - RUNTIME_SPREAD), to: value * (1 + RUNTIME_SPREAD) };
}

type Draft = Omit<SupplyReport, 'findings' | 'betterPack'>;

function findProblems(r: Draft, stages: ReadonlyArray<SupplyStage>): SupplyFinding[] {
  const out: SupplyFinding[] = [];
  const tooWeak = r.nominalV < r.requiredV;
  const tooStrong = r.pinLimitV !== null && r.pinV >= r.pinLimitV;
  if (tooWeak) out.push({ id: 'SUP-01', severity: 'error' });
  if (tooStrong) out.push({ id: 'SUP-03', severity: 'error' });
  if (r.source.kind === 'battery' && !stages.some((s) => s.kind === 'diode')) out.push({ id: 'SUP-04', severity: 'error' });
  // With the wrong voltage the pack has to be replaced anyway; its run time and heat would only distract.
  if (tooWeak || tooStrong) return out;
  if (r.cleanShare < MIN_CLEAN_SHARE) out.push({ id: 'SUP-02', severity: 'warning' });
  if (r.loadMa > r.loadLimitMa) out.push({ id: 'SUP-05', severity: 'warning' });
  if (r.heat && r.heat.riseK > MAX_RISE_K) out.push({ id: 'SUP-06', severity: 'warning' });
  if (r.missingInLead.length > 0) out.push({ id: 'SUP-08', severity: 'hint' });
  return out;
}

/** The weakest link of the lead: a fuse that trips earlier than the source gives up, otherwise the source itself. */
function findLoadLimit(source: SupplySource, lead: ReadonlyArray<SupplyStage>): Pick<SupplyReport, 'loadLimitMa' | 'loadLimitRef'> {
  let limit: Pick<SupplyReport, 'loadLimitMa' | 'loadLimitRef'> = { loadLimitMa: source.kind === 'battery' ? source.cell.maxLoadMa : source.maxMa };
  for (const s of lead) if (s.kind === 'fuse' && s.holdMa < limit.loadLimitMa) limit = { loadLimitMa: s.holdMa, loadLimitRef: s.ref };
  return limit;
}

/** An adapter has a switch-off of its own and is unplugged; a battery delivers until it is empty. */
function findMissingInLead(source: SupplySource, lead: ReadonlyArray<SupplyStage>): LeadProtection[] {
  if (source.kind !== 'battery') return [];
  return (['switch', 'fuse'] as const).filter((kind) => !lead.some((s) => s.kind === kind));
}

/** The smallest usual AA pack of the same chemistry that works here. Diode, switch and fuse are not a question of the pack. */
function findBetterPack(setup: SupplySetup): string | null {
  const cell = getCellModel('AA', setup.source.kind === 'battery' ? setup.source.cell.chemistry : 'alkaline');
  const cells = USUAL_PACKS.find((n) =>
    evaluateSupply({ ...setup, source: { kind: 'battery', cell, cells: n } }).findings.every((f) => f.id === 'SUP-04' || f.id === 'SUP-08')
  );
  return cells ? cellPackLabel(cell, cells) : null;
}

export function computeSupplyReport(setup: SupplySetup): SupplyReport {
  const report = evaluateSupply(setup);
  const isWeakBattery = setup.source.kind === 'battery' && report.findings.some((f) => f.id === 'SUP-01' || f.id === 'SUP-02');
  return { ...report, betterPack: isWeakBattery ? findBetterPack(setup) : null };
}

function evaluateSupply(setup: SupplySetup): Omit<SupplyReport, 'betterPack'> {
  const { source, input, lead } = setup;
  const stages: ReadonlyArray<SupplyStage> = [...lead, ...input.stages];
  const round = (v: number): number => Math.round(v * 100) / 100;
  const { nominal, fresh } = sourceVoltages(source);

  const ownMa = stages.reduce((sum, s) => sum + (s.kind === 'linear-regulator' ? (s.quiescentMa ?? 0) : 0), 0);
  const loadMeasured = setup.measuredMa > 0;
  const loadMa = loadMeasured ? setup.measuredMa : setup.boardMa + ownMa;
  const requiredV = round(lead.reduceRight((v, stage) => voltageBefore(stage, v, loadMa), minInputVoltage(input)));

  let cleanShare = source.kind === 'adapter' && source.volts >= requiredV ? 1 : 0;
  let runtime: SupplyReport['runtime'] = null;
  if (source.kind === 'battery') {
    const total = capacityAt(source.cell, loadMa) / loadMa;
    cleanShare = usedShareAt(source.cell, requiredV / source.cells, loadMa);
    runtime = { clean: hours(total * cleanShare), total: hours(total) };
  }

  const draft: Draft = {
    source,
    input,
    stations: buildStations(setup, stages, requiredV, loadMa),
    nominalV: round(nominal),
    requiredV,
    // Without load nothing drops at a fuse: this is the highest voltage the pin can get.
    pinV: round(lead.reduce((v, stage) => voltageBehind(stage, v, 0), fresh)),
    pinLimitV: (setup.modulesOnInput ? input.moduleMaxV : undefined) ?? input.maxV ?? null,
    loadMa,
    ownMa,
    ...findLoadLimit(source, lead),
    loadMeasured,
    cleanShare,
    runtime,
    heat: hottestRegulator(stages, fresh, Math.max(0, loadMa - ownMa)),
    missingInLead: findMissingInLead(source, lead)
  };
  return { ...draft, findings: findProblems(draft, stages) };
}

/** The code warns this much before the rail loses its full voltage, so there is time to change the cells. */
const WARN_MARGIN = 1.05;

function findBatteryMonitor(board: BoardProfile, circuit: CircuitDocument, part: CircuitPartInstance, report: SupplyReport): BatteryMonitor | null {
  if (report.source.kind !== 'battery') return null;
  const divider = findMonitorDivider(board, circuit, part);
  if (!divider) return null;
  const { fresh, empty } = sourceVoltages(report.source);
  return {
    ...divider,
    // A diode without load loses next to nothing, so the pin may get the whole share of the battery.
    pinV: fresh / divider.ratio,
    limitV: adcLimitV(board),
    warnV: Math.round(Math.max(report.requiredV * WARN_MARGIN, empty) * 10) / 10,
    presentV: Math.round(empty * 5) / 10
  };
}

/** Every source of a circuit with the state of its lead, and a report for those that reach the board. */
export function computeSupplyStatuses(
  board: BoardProfile,
  circuit: CircuitDocument | null | undefined,
  boardMa: number,
  modulePinIds: ReadonlyArray<string>
): SupplyStatus[] {
  if (!circuit || circuit.boardId !== board.id) return [];
  const out: SupplyStatus[] = [];
  for (const part of circuit.parts) {
    const read = readSupplySource(part);
    if (!read) continue;
    const { source, measuredMa } = read;
    const lead = traceSupplyLead(board, circuit, part);
    const base = { partId: part.id, refDes: part.refDes, source, state: lead.state, leadRefs: lead.stages.map((s) => s.ref) };
    if (!lead.input) {
      out.push(base);
      continue;
    }
    const inputNet = resolveBoardNet(board, lead.input.plusPin).id;
    const modulesOnInput = modulePinIds.some((id) => resolveBoardNet(board, id).id === inputNet);
    const setup = { sourceRef: part.refDes, source, lead: lead.stages, input: lead.input, boardMa, measuredMa, modulesOnInput };
    const report = computeSupplyReport(setup);
    const monitor = findBatteryMonitor(board, circuit, part, report);
    if (!monitor) {
      out.push({ ...base, report });
      continue;
    }
    const isTooHigh = monitor.pinV > monitor.limitV;
    out.push({ ...base, monitor, report: isTooHigh ? { ...report, findings: [...report.findings, { id: 'SUP-09', severity: 'error' }] } : report });
  }
  return out;
}
