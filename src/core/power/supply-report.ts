// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Source + way to the board + load → voltages at every station, run time, heat and findings (100% DOM-Free)
import type {
  BatteryMonitor,
  BoardPowerInput,
  BoardProfile,
  CellModel,
  CircuitDocument,
  CircuitPartInstance,
  HourRange,
  LeadProtection,
  SupplyConsumer,
  SupplyFinding,
  SupplyLoad,
  SupplyReport,
  SupplySource,
  SupplyStage,
  SupplyStation,
  SupplyStatus
} from '../../types';
import { maxInputVoltage, minInputVoltage, resolveBoardNet } from '../board-nets';
import { adcLimitV, findMonitorDivider } from './battery-monitor';
import { capacityAt, cellPackLabel, getCellModel, usedShareAt } from './cells';
import { canSwitchOff } from './connector-loads';
import { partsOf, splitCurrent, type Branch, type CurrentSplit } from './current-split';
import { peakMaOf, totalMaOf } from './load-peak';
import { readSupplySource } from './source';
import { traceSupplyLead, type ConnectorLead, type LoadLead, type SupplyLead } from './supply-path';

/** Above this temperature rise a regulator without a heat sink burns fingers and soon switches itself off. */
const MAX_RISE_K = 60;
/** A pack that keeps the rail clean for less than this share of its capacity is a poor choice. */
const MIN_CLEAN_SHARE = 0.5;
/** Data sheets show typical cells, and the current is an estimate: run times are given as a range. */
const RUNTIME_SPREAD = 0.15;
/** Packs for which holders are easy to get; only these are recommended. */
const USUAL_PACKS = [2, 3, 4, 6, 8, 10] as const;
/** The pack the app proposes for servos and motors: 4 AA stay within the 4.8 to 6 V of a small servo. */
export const MOTOR_PACK = 4;

export interface SupplySetup {
  readonly sourceRef: string;
  readonly source: SupplySource;
  /** Parts between the source and the board. */
  readonly lead: ReadonlyArray<SupplyStage>;
  /** Without it the source feeds only `loads`: a second supply. */
  readonly input?: BoardPowerInput;
  /** The positions of the switches in which the source feeds the board. Without them it always does. */
  readonly boardRuns?: Branch['runs'];
  /** Servos and motors that hang on the source. */
  readonly loads?: ReadonlyArray<Pick<LoadLead, 'load' | 'stages' | 'hasWayBack' | 'runs'>>;
  readonly connectors?: ReadonlyArray<Pick<ConnectorLead, 'load' | 'stages' | 'runs'>>;
  /** False when the minus wire is missing. */
  readonly hasCommonGnd?: boolean;
  /** Estimated current of board and modules. */
  readonly boardMa: number;
  /** Measured current from the source; 0 = not measured. */
  readonly measuredMa: number;
  /** True when a module hangs on the same pin and therefore gets the voltage of the source. */
  readonly modulesOnInput: boolean;
}

/** `ma` is the current through the part; only the fuse needs it, because its drop follows from its resistance. */
export function voltageBehind(stage: SupplyStage, volts: number, ma: number): number {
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

/** The voltage a source is named after, or `null` for any other part. */
export function nominalVoltage(part: Parameters<typeof readSupplySource>[0]): number | null {
  const read = readSupplySource(part);
  return read ? sourceVoltages(read.source).nominal : null;
}

/** The highest voltage a source delivers, with new or fully charged cells, or `null` for any other part. */
export function freshVoltage(part: Parameters<typeof readSupplySource>[0]): number | null {
  const read = readSupplySource(part);
  return read ? sourceVoltages(read.source).fresh : null;
}

function buildStations(setup: SupplySetup, stages: ReadonlyArray<SupplyStage>, requiredV: number, { into }: CurrentSplit): SupplyStation[] {
  const { fresh, empty } = sourceVoltages(setup.source);
  let here = { fresh, limit: requiredV, empty };
  const out: SupplyStation[] = [{ ref: setup.sourceRef, kind: 'source', ...here }];
  for (const stage of stages) {
    if (stage.kind === 'switch' || stage.kind === 'load-switch' || stage.kind === 'selector' || stage.kind === 'other') continue;
    const ma = into(stage);
    here = {
      fresh: voltageBehind(stage, here.fresh, ma),
      limit: voltageBehind(stage, here.limit, ma),
      empty: voltageBehind(stage, here.empty, ma)
    };
    out.push({ ref: stage.ref, kind: stage.kind, ...here });
  }
  return out;
}

function hottestRegulator(branches: ReadonlyArray<Branch>, freshV: number, { into, usedBehind }: CurrentSplit): SupplyReport['heat'] {
  let hottest: SupplyReport['heat'] = null;
  for (const { stages } of branches) {
    let volts = freshV;
    for (const stage of stages) {
      if (stage.kind === 'linear-regulator' && stage.rthKPerW) {
        const watts = (Math.max(0, volts - stage.outV) * usedBehind(stage)) / 1000;
        const riseK = watts * stage.rthKPerW;
        if (!hottest || riseK > hottest.riseK) hottest = { ref: stage.ref, watts, riseK };
      }
      volts = voltageBehind(stage, volts, into(stage));
    }
  }
  return hottest;
}

function hours(value: number): HourRange {
  return { from: value * (1 - RUNTIME_SPREAD), to: value * (1 + RUNTIME_SPREAD) };
}

type Draft = Omit<SupplyReport, 'findings' | 'betterPack'>;

/** The load that suffers most: the one with the narrowest limit. */
function worst(consumers: ReadonlyArray<SupplyConsumer>, isHit: (c: SupplyConsumer) => boolean, limit: (c: SupplyConsumer) => number): SupplyConsumer | undefined {
  return consumers.filter(isHit).sort((a, b) => limit(a) - limit(b))[0];
}

function findTooWeak(r: Draft, boardV: number): SupplyFinding | null {
  const load = worst(r.consumers, (c) => c.fit === 'weak', (c) => -c.needs.minV);
  if (load) return { id: 'SUP-01', severity: 'error', load };
  if (r.input && r.nominalV < boardV) return { id: 'SUP-01', severity: 'error' };
  const reduced = worst(r.consumers, (c) => c.fit === 'reduced', (c) => -(c.needs.fullV ?? 0));
  return reduced ? { id: 'SUP-01', severity: 'warning', load: reduced } : null;
}

function findTooStrong(r: Draft): SupplyFinding | null {
  const load = worst(r.consumers, (c) => c.fit === 'strong', (c) => c.needs.maxV);
  if (load) return { id: 'SUP-03', severity: 'error', load };
  if (r.pinLimitV !== null && r.pinV >= r.pinLimitV) return { id: 'SUP-03', severity: 'error' };
  // The driver itself takes the voltage and can keep the motors slower, so this one is only a warning.
  const fast = worst(r.consumers, (c) => c.motorsTooFast, (c) => c.motors?.maxV ?? 0);
  return fast ? { id: 'SUP-03', severity: 'warning', load: fast } : null;
}

/** What is missing for a common ground: the minus wire, the ground wire of a module (then `load` names it), or both. */
function findMissingGnd({ hasCommonGnd = true, loads = [] }: SupplySetup, consumers: ReadonlyArray<SupplyConsumer>): SupplyFinding[] {
  const out: SupplyFinding[] = [];
  if (!hasCommonGnd) out.push({ id: 'SUP-07', severity: 'error' });
  const load = consumers.find((_, i) => !loads[i].hasWayBack);
  if (load) out.push({ id: 'SUP-07', severity: 'error', load });
  return out;
}

/** `boardV`: the source voltage the board needs. */
function findProblems(r: Draft, stages: ReadonlyArray<SupplyStage>, boardV: number): SupplyFinding[] {
  const wrongVoltage = [findTooWeak(r, boardV), findTooStrong(r)].filter((f) => f !== null);
  const out: SupplyFinding[] = [...wrongVoltage];
  // The diode keeps USB away from the battery; a source that only feeds modules never meets USB.
  if (r.input && r.source.kind === 'battery' && !stages.some((s) => s.kind === 'diode')) out.push({ id: 'SUP-04', severity: 'error' });
  // With the wrong voltage the pack has to be replaced anyway; its run time and heat would only distract.
  if (wrongVoltage.some((f) => f.severity === 'error')) return out;
  if (r.cleanShare < MIN_CLEAN_SHARE && !wrongVoltage.some((f) => f.id === 'SUP-01')) out.push({ id: 'SUP-02', severity: 'warning' });
  if (r.limitedMa > r.loadLimitMa) out.push({ id: 'SUP-05', severity: 'warning' });
  if (r.heat && r.heat.riseK > MAX_RISE_K) out.push({ id: 'SUP-06', severity: 'warning' });
  if (r.missingInLead.length > 0) out.push({ id: 'SUP-08', severity: 'hint' });
  return out;
}

type LoadLimit = Pick<SupplyReport, 'limitedMa' | 'loadLimitMa' | 'loadLimitRef'>;

/** The weakest link: a fuse that trips earlier than the source gives up, otherwise the source itself. */
function findLoadLimit(source: SupplySource, parts: ReadonlyArray<SupplyStage>, { loadMa, into }: CurrentSplit): LoadLimit {
  const ofSource = { limitedMa: loadMa, loadLimitMa: source.kind === 'battery' ? source.cell.maxLoadMa : source.maxMa };
  const ofFuses = parts.flatMap((s): LoadLimit[] => (s.kind === 'fuse' ? [{ limitedMa: into(s), loadLimitMa: s.holdMa, loadLimitRef: s.ref }] : []));
  const usedShare = (l: LoadLimit): number => l.limitedMa / l.loadLimitMa;
  return [ofSource, ...ofFuses].sort((a, b) => usedShare(b) - usedShare(a) || a.loadLimitMa - b.loadLimitMa)[0];
}

/**
 * An adapter has a switch-off of its own and is unplugged; a battery delivers until it is empty. A motor battery only
 * misses its switch: it starts with a multiple of the running current, so a fuse for it is a science of its own.
 * `boardLead` is the lead to the board, if there is one; otherwise `branches` are the ways to the motors. A relay or a transistor
 * takes the battery off as well as a switch.
 */
function findMissingInLead(source: SupplySource, boardLead: ReadonlyArray<SupplyStage> | null, branches: ReadonlyArray<Branch>): LeadProtection[] {
  if (source.kind !== 'battery') return [];
  if (!boardLead) return branches.every((b) => canSwitchOff(b.stages)) ? [] : ['switch'];
  return [...(canSwitchOff(boardLead) ? [] : ['switch' as const]), ...(boardLead.some(({ kind }) => kind === 'fuse') ? [] : ['fuse' as const])];
}

const NOT_THE_PACK: ReadonlyArray<SupplyFinding['id']> = ['SUP-04', 'SUP-07', 'SUP-08'];

/** A usual AA pack that works here. Diode, switch, fuse and ground are not a question of the pack. */
function findBetterPack(setup: SupplySetup): string | null {
  const chemistry = setup.source.kind === 'battery' ? setup.source.cell.chemistry : 'alkaline';
  const isFine = (cell: CellModel, cells: number): boolean =>
    evaluateSupply({ ...setup, source: { kind: 'battery', cell, cells } }).findings.every((f) => NOT_THE_PACK.includes(f.id));
  if (setup.input) {
    const cell = getCellModel('AA', chemistry);
    const cells = USUAL_PACKS.find((n) => isFine(cell, n));
    return cells ? cellPackLabel(cell, cells) : null;
  }
  // Motors and servos: 4 AA suit nearly all of them. When the cells are too weak for the current, rechargeable ones deliver more.
  for (const cell of [getCellModel('AA', chemistry), getCellModel('AA', 'nimh')]) {
    const cells = [MOTOR_PACK, ...USUAL_PACKS].find((n) => isFine(cell, n));
    if (cells) return cellPackLabel(cell, cells);
  }
  return null;
}

/** A load at a connector needs a voltage nobody knows, so with one there is no advice on another pack. */
function needsBetterPack({ source, input, connectors = [] }: SupplySetup, findings: ReadonlyArray<SupplyFinding>): boolean {
  if (connectors.length > 0) return false;
  const reasons: ReadonlyArray<SupplyFinding['id']> = input ? ['SUP-01', 'SUP-02'] : ['SUP-01', 'SUP-02', 'SUP-03', 'SUP-05'];
  return source.kind === 'battery' && findings.some((f) => reasons.includes(f.id));
}

export function computeSupplyReport(setup: SupplySetup): SupplyReport {
  const report = evaluateSupply(setup);
  return { ...report, betterPack: needsBetterPack(setup, report.findings) ? findBetterPack(setup) : null };
}

const round = (v: number): number => Math.round(v * 100) / 100;

/** The source voltage that is needed so that `volts` arrive behind the parts of a lead. */
function sourceVoltageFor(lead: ReadonlyArray<SupplyStage>, volts: number, { into }: CurrentSplit): number {
  return round(lead.reduceRight((v, stage) => voltageBefore(stage, v, into(stage)), volts));
}

const behindLead = (lead: ReadonlyArray<SupplyStage>, volts: number): number => round(lead.reduce((v, stage) => voltageBehind(stage, v, 0), volts));

/** A load with the voltage it gets, against the limits of its data sheet. */
function judgeLoad(load: SupplyLoad, lead: ReadonlyArray<SupplyStage>, source: SupplySource, split: CurrentSplit): SupplyConsumer {
  const { nominal, fresh } = sourceVoltages(source);
  const { needs, motors } = load;
  const nominalV = behindLead(lead, nominal);
  const freshV = behindLead(lead, fresh);
  const reaches = (volts: number): boolean => round(nominal) >= sourceVoltageFor(lead, volts, split);
  const fit = nominalV > needs.maxV || freshV > needs.peakV ? 'strong'
    : !reaches(needs.minV) ? 'weak'
    : !reaches(needs.fullV ?? needs.minV) ? 'reduced' : 'ok';
  return { ...load, nominalV, freshV, fit, motorsTooFast: fit !== 'strong' && motors !== null && nominalV > motors.maxV, isSwitched: canSwitchOff(lead) };
}

function evaluateSupply(setup: SupplySetup): Omit<SupplyReport, 'betterPack'> {
  const { source, input, lead, loads = [], connectors = [] } = setup;
  const stages: ReadonlyArray<SupplyStage> = [...lead, ...(input?.stages ?? [])];
  const motors: ReadonlyArray<Branch> = [...loads, ...connectors].map(({ stages: own, load, runs }) => ({ stages: own, ma: load.currentMa, runs }));
  const branches: ReadonlyArray<Branch> = [...(input ? [{ stages, ma: setup.boardMa, runs: setup.boardRuns }] : []), ...motors];
  const allParts = partsOf(branches);
  const { nominal, fresh } = sourceVoltages(source);
  const split = splitCurrent(branches, setup.measuredMa);
  const { loadMa, ownMa } = split;
  const boardV = input ? sourceVoltageFor(lead, minInputVoltage(input), split) : 0;
  const requiredV = Math.max(boardV, ...loads.map((l) => sourceVoltageFor(l.stages, l.load.needs.fullV ?? l.load.needs.minV, split)));

  let cleanShare = source.kind === 'adapter' && source.volts >= requiredV ? 1 : 0;
  let runtime: SupplyReport['runtime'] = null;
  if (source.kind === 'battery') {
    cleanShare = requiredV > 0 ? usedShareAt(source.cell, requiredV / source.cells, loadMa) : 1;
    if (loadMa > 0) {
      const total = capacityAt(source.cell, loadMa) / loadMa;
      runtime = { clean: hours(total * cleanShare), total: hours(total) };
    }
  }

  const longest = motors.reduce<ReadonlyArray<SupplyStage>>((best, l) => (l.stages.length > best.length ? l.stages : best), []);
  const way = input ? stages : longest;
  const switchedBy = [...new Set(lead.filter(({ kind }) => kind === 'load-switch').map(({ ref }) => ref))];
  const draft: Draft = {
    source,
    ...(input ? { input } : {}),
    consumers: loads.map(({ load, stages: own }) => judgeLoad(load, own, source, split)),
    connectorLoads: connectors.map(({ load }) => load),
    stations: buildStations(setup, way, requiredV, split),
    nominalV: round(nominal),
    requiredV,
    // Without load nothing drops at a fuse: this is the highest voltage the pin can get.
    pinV: behindLead(input ? lead : longest, fresh),
    pinLimitV: input ? maxInputVoltage(input, setup.modulesOnInput) : null,
    loadMa,
    ownMa,
    ...findLoadLimit(source, allParts, split),
    loadMeasured: setup.measuredMa > 0,
    takesTurns: peakMaOf(branches) < totalMaOf(branches),
    ...(switchedBy.length > 0 ? { switchedBy } : {}),
    stallMa: peakMaOf(loads.map(({ load, runs }) => ({ ma: load.stallMa, runs }))),
    cleanShare,
    runtime,
    heat: hottestRegulator(branches, fresh, split),
    missingInLead: findMissingInLead(source, input ? lead : null, motors)
  };
  // Without a common ground nothing works, whatever the voltage.
  return { ...draft, findings: [...findMissingGnd(setup, draft.consumers), ...findProblems(draft, stages, boardV)] };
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

function suppliedRail(circuit: CircuitDocument, source: SupplySource, { rail }: SupplyLead): Pick<SupplyStatus, 'rail'> {
  const net = circuit.nets.find(({ id }) => id === rail?.netId);
  if (!rail || !net) return {};
  return { rail: { net, freshV: behindLead(rail.stages, sourceVoltages(source).fresh), isProtected: source.kind !== 'battery' || rail.hasDiode } };
}

/**
 * Every source of a circuit with the state of its lead, and a report for those that reach the board, a module or a load at a connector.
 * `boardMa` is the current of the board without the pins in `loads`.
 */
export function computeSupplyStatuses(
  board: BoardProfile,
  circuit: CircuitDocument | null | undefined,
  boardMa: number,
  modulePinIds: ReadonlyArray<string>,
  loads: ReadonlyArray<SupplyLoad> = []
): SupplyStatus[] {
  if (!circuit || circuit.boardId !== board.id) return [];
  const out: SupplyStatus[] = [];
  for (const part of circuit.parts) {
    const read = readSupplySource(part);
    if (!read) continue;
    const { source, measuredMa } = read;
    const lead = traceSupplyLead(board, circuit, part, loads);
    // A transistor or a relay switches the load, but is no part of the lead.
    const inLead = [lead, ...lead.loads, ...lead.connectors, ...(lead.rail ? [lead.rail] : [])].flatMap((l) => l.stages).filter(({ kind }) => kind !== 'load-switch' && kind !== 'other');
    const base = {
      partId: part.id,
      refDes: part.refDes,
      source,
      state: lead.state,
      leadRefs: [...new Set(inLead.map((s) => s.ref))],
      ...(lead.short ? { short: lead.short } : {}),
      ...(lead.unknownBehind.length > 0 ? { unknownBehind: lead.unknownBehind } : {}),
      ...suppliedRail(circuit, source, lead)
    };
    if (!lead.input && lead.loads.length === 0 && lead.connectors.length === 0) {
      out.push({ ...base, ...(lead.waitsFor ? { waitsFor: lead.waitsFor } : {}) });
      continue;
    }
    const inputNet = lead.input ? resolveBoardNet(board, lead.input.plusPin).id : null;
    const report = computeSupplyReport({
      sourceRef: part.refDes,
      source,
      lead: lead.stages,
      input: lead.input,
      boardRuns: lead.runs,
      loads: lead.loads,
      connectors: lead.connectors,
      hasCommonGnd: lead.hasCommonGnd,
      boardMa,
      measuredMa,
      modulesOnInput: modulePinIds.some((id) => resolveBoardNet(board, id).id === inputNet)
    });
    const monitor = lead.input ? findBatteryMonitor(board, circuit, part, report) : null;
    if (!monitor) {
      out.push({ ...base, report });
      continue;
    }
    const isTooHigh = monitor.pinV > monitor.limitV;
    out.push({ ...base, monitor, report: isTooHigh ? { ...report, findings: [...report.findings, { id: 'SUP-09', severity: 'error' }] } : report });
  }
  return out;
}
