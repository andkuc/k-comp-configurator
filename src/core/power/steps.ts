// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which parts let the current pass, and in which direction: in the lead of a source, and on the way through a load (100% DOM-Free)
import type { CircuitPartInstance, SupplyStage } from '../../types';
import { FUSE_PART_ID, getFuseModel } from './fuse';
import { RELAY_CONTACTS } from './part-paths';
import type { Step, StepTable } from './ways';

const GND = 'NET_GND';
const FIXED_REGULATORS: Readonly<Record<string, number>> = { LM7805: 5, LM7809: 9, LM7812: 12 };

const regulatedV = ({ params }: CircuitPartInstance): number => FIXED_REGULATORS[String(params.regModel)] ?? 5;

/** What a regulator with a fixed output makes, `null` for any other part. */
export const fixedRegulatorV = (part: CircuitPartInstance): number | null => (part.partDefId === 'lm78xx' ? regulatedV(part) : null);

type LeadStep = Step<SupplyStage>;

function switchSteps(part: CircuitPartInstance, from: string): LeadStep[] {
  const { '1': a, '2': com, '3': b } = part.pinNets;
  const stage: SupplyStage = { kind: 'switch', ref: part.refDes };
  // A lead that arrives at COM leaves at one of the two positions, and the other way round.
  if (from === com) return [{ to: a, stage }, { to: b, stage }];
  return from === a || from === b ? [{ to: com, stage }] : [];
}

function fuseSteps(part: CircuitPartInstance, from: string): LeadStep[] {
  const { '1': a, '2': b } = part.pinNets;
  const { ohm, holdMa } = getFuseModel(part.params.fuseModel);
  return from === a || from === b ? [{ to: from === a ? b : a, stage: { kind: 'fuse', ref: part.refDes, ohm, holdMa } }] : [];
}

/** Parts that pass the current both ways, so they may also lie in the minus wire. */
export const TWO_WAY: StepTable<SupplyStage> = { switch: switchSteps, [FUSE_PART_ID]: fuseSteps };

/** Every part the lead of a source may lead through. */
export const LEAD_STEPS: StepTable<SupplyStage> = {
  ...TWO_WAY,
  diode: (part, from) => {
    if (part.pinNets.A !== from) return [];
    return [{ to: part.pinNets.K, stage: { kind: 'diode', ref: part.refDes, dropV: Number(part.params.forwardVoltageV) || 0.7 } }];
  },
  lm78xx: (part, from) => {
    if (part.pinNets.IN !== from || part.pinNets.GND !== GND) return [];
    const stage: SupplyStage = { kind: 'linear-regulator', ref: part.refDes, outV: regulatedV(part), dropoutV: 2, quiescentMa: 5, rthKPerW: 65 };
    return [{ to: part.pinNets.OUT, stage }];
  }
};

type LoadSteps = StepTable<SupplyStage | null>;

/** A resistor that would lose more than this is not on the way of a load: a shunt carries a motor, a gate resistor or a pull-up does not. */
const MAX_RESISTOR_V = 5;

type StageOf = (part: CircuitPartInstance) => SupplyStage | null;
const switching: StageOf = ({ refDes }) => ({ kind: 'load-switch', ref: refDes });
const passing: StageOf = () => null;

const oneWay = (from: string, to: string, stageOf: StageOf): LoadSteps[string] => (part, net) =>
  (part.pinNets[from] === net ? [{ to: part.pinNets[to], stage: stageOf(part) }] : []);

/** Contacts and coils do not ask for the direction. */
function bothWays(stageOf: StageOf, ...pairs: ReadonlyArray<readonly [string, string]>): LoadSteps[string] {
  const ways = pairs.flatMap(([a, b]) => [oneWay(a, b, stageOf), oneWay(b, a, stageOf)]);
  return (part, net) => ways.flatMap((way) => way(part, net));
}

/** Everything a load can hang on: the parts of a lead, and those that switch it. */
const LOAD_STEPS: LoadSteps = {
  ...LEAD_STEPS,
  lm317: oneWay('IN', 'OUT', passing),
  nmos: oneWay('D', 'S', switching),
  npn: oneWay('C', 'E', switching),
  pnp: oneWay('E', 'C', switching),
  button: bothWays(switching, ['1', '2']),
  inductor: bothWays(passing, ['1', '2']),
  relay: bothWays(switching, ...RELAY_CONTACTS.map(([a, b]) => [a, b] as const))
};
const throughResistor = bothWays(passing, ['1', '2']);

/** What the current `ma` of a load can lead through. While it is not known (0), a resistor is no way. */
export const loadSteps = (ma: number): LoadSteps => ({
  ...LOAD_STEPS,
  resistor: (part, net) => (ma > 0 && (ma / 1000) * Number(part.params.resistanceOhm) <= MAX_RESISTOR_V ? throughResistor(part, net) : [])
});
