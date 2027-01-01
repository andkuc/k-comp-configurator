// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which parts let the current pass, and in which direction: in the lead of a source, and on the way through a load (100% DOM-Free)
import type { CircuitPartInstance, SupplyStage } from '../../types';
import { FUSE_PART_ID, getFuseModel } from './fuse';
import type { StepTable } from './ways';

const GND = 'NET_GND';
const FIXED_REGULATORS: Readonly<Record<string, number>> = { LM7805: 5, LM7809: 9, LM7812: 12 };

/** A regulator with a fixed output voltage, `null` for any other part and as long as its ground pin is not at GND. */
export function readRegulator({ partDefId, refDes, params, pinNets }: CircuitPartInstance): Extract<SupplyStage, { kind: 'linear-regulator' }> | null {
  if (partDefId !== 'lm78xx' || pinNets.GND !== GND) return null;
  return { kind: 'linear-regulator', ref: refDes, outV: FIXED_REGULATORS[String(params.regModel)] ?? 5, dropoutV: 2, quiescentMa: 5, rthKPerW: 65 };
}

type StageOf<S> = (part: CircuitPartInstance) => S;
type StepsOf<S> = StepTable<S>[string];
/** Two pins the current passes between, and the position of the part in which it can, when it opens and closes. */
type Contact = readonly [from: string, to: string, at?: 0 | 1];

const oneWay = <S>(stageOf: StageOf<S>, ...[from, to, at]: Contact): StepsOf<S> => (part, net) =>
  (part.pinNets[from] === net ? [{ to: part.pinNets[to], stage: stageOf(part), ...(at === undefined ? {} : { needs: { partId: part.id, at } }) }] : []);

/** The current takes such a part only where nothing else leads: beside a fuse, a resistor carries next to nothing. */
const asDetour = <S>(stepsOf: StepsOf<S>): StepsOf<S> => (part, net) => stepsOf(part, net).map((step) => ({ ...step, isDetour: true }));

/** Contacts, coils and fuses do not ask for the direction. */
function bothWays<S>(stageOf: StageOf<S>, ...contacts: ReadonlyArray<Contact>): StepsOf<S> {
  const ways = contacts.flatMap(([a, b, at]) => [oneWay(stageOf, a, b, at), oneWay(stageOf, b, a, at)]);
  return (part, net) => ways.flatMap((way) => way(part, net));
}

/** The contacts of a slide switch: 0 is its first end. */
const SLIDE_CONTACTS = [['2', '1', 0], ['2', '3', 1]] as const;
/** The same for a relay with one or two contacts: 0 is a relay at rest. */
const RELAY_CONTACTS = [['COM', 'NO', 1], ['COM', 'NC', 0], ['COM1', 'NO1', 1], ['COM1', 'NC1', 0], ['COM2', 'NO2', 1], ['COM2', 'NC2', 0]] as const;

/** Parts that pass the current both ways, so they may also lie in the minus wire. */
export const TWO_WAY: StepTable<SupplyStage> = {
  switch: bothWays(({ refDes }) => ({ kind: 'switch', ref: refDes }), ...SLIDE_CONTACTS),
  [FUSE_PART_ID]: bothWays(({ refDes, params }) => {
    const { ohm, holdMa } = getFuseModel(params.fuseModel);
    return { kind: 'fuse', ref: refDes, ohm, holdMa };
  }, ['1', '2'])
};

/** Every part the lead of a source may lead through. */
export const LEAD_STEPS: StepTable<SupplyStage> = {
  ...TWO_WAY,
  diode: oneWay(({ refDes, params }) => ({ kind: 'diode', ref: refDes, dropV: Number(params.forwardVoltageV) || 0.7 }), 'A', 'K'),
  lm78xx: (part, from) => {
    const stage = part.pinNets.IN === from ? readRegulator(part) : null;
    return stage ? [{ to: part.pinNets.OUT, stage }] : [];
  }
};

/** A resistor that would lose more than this is not on the way of a load: a shunt carries a motor, a gate resistor or a pull-up does not. */
const MAX_RESISTOR_V = 5;

const switching: StageOf<SupplyStage> = ({ refDes }) => ({ kind: 'load-switch', ref: refDes });
const passing: StageOf<SupplyStage> = ({ refDes }) => ({ kind: 'other', ref: refDes });

/** What the current passes without being used: the parts of a lead, and those that switch a load. */
const JOINING_STEPS: StepTable<SupplyStage> = {
  ...LEAD_STEPS,
  lm317: asDetour(oneWay(passing, 'IN', 'OUT')),
  nmos: oneWay(switching, 'D', 'S', 1),
  npn: oneWay(switching, 'C', 'E', 1),
  pnp: oneWay(switching, 'E', 'C', 1),
  button: bothWays(switching, ['1', '2', 1]),
  relay: bothWays(switching, ...RELAY_CONTACTS)
};
/** Everything a load can hang on. */
const LOAD_STEPS: StepTable<SupplyStage> = { ...JOINING_STEPS, inductor: asDetour(bothWays(passing, ['1', '2'])) };
const throughResistor = asDetour(bothWays(passing, ['1', '2']));

/** What the current `ma` of a load can lead through. While it is not known (0), a resistor is no way. */
export const loadSteps = (ma: number): StepTable<SupplyStage> => ({
  ...LOAD_STEPS,
  resistor: (part, net) => (ma > 0 && (ma / 1000) * Number(part.params.resistanceOhm) <= MAX_RESISTOR_V ? throughResistor(part, net) : [])
});

/**
 * What can join plus and minus, with the names of the parts. A coil is not among them: an electromagnet is a load itself, and the
 * transistor behind the coil of a boost converter closes only for a moment.
 */
export const SHORT_STEPS: StepTable<string> = Object.fromEntries(Object.entries(JOINING_STEPS)
  .map(([partDefId, stepsOf]) => [partDefId, (part, net) => stepsOf(part, net).map((step) => ({ ...step, stage: part.refDes }))]));
