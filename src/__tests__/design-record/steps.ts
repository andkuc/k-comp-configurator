// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What a person can do to a design, each thing as plain data (#210): one version of the app rolls the dice and writes the steps
// down, another one only repeats them. So a new module or a pin that is chosen differently does not make another design of it.
import { boardOf, listAllPresets } from '../../boards';
import { CATALOG } from '../../catalog';
import {
  addDiscretePart, assignPartPinNet, canMeasureBattery, connectPartPins, connectToJack, createEmptyCircuit, getDiscretePartDef, insertBatteryDivider,
  resolvePartChoice, resolvePartPins, syncHardwareAndCircuitToShield, wireModuleSource
} from '../../core/circuit';
import { getSupportedProfiles } from '../../core/code-profiles';
import { connectModuleToSource, getCompDef, getModuleRefusal } from '../../core/hardware';
import { PATTERN_LIST } from '../../core/patterns';
import { isOptionalPin } from '../../core/pin-tiers';
import { listAdcPins } from '../../core/power';
import { boardSupportsShield, cmdUpsertCopperZone, createDefaultGndZone, routeAirwire, runShieldPreflightCheck } from '../../core/shield';
import * as api from '../../store/project';
import type { BoardProfile, CircuitDocument, ComponentDef, ShieldDocument } from '../../types';
import { derive, state } from '../helpers/project-state';
import { withFixedChance, type Dice } from './dice';

type StepData = Readonly<Record<string, string | number | boolean>>;

export interface DesignStep {
  readonly do: string;
  readonly with: StepData;
}

interface StepKind<D extends StepData = StepData> {
  /** How often it comes, compared with the others. */
  readonly weight: number;
  /** Rolls the details for the design as it is. `null`: not possible in this design. */
  readonly choose: (dice: Dice) => D | null;
  readonly take: (data: D) => unknown;
}

/** Ties the data of `choose` to that of `take`; the table below only knows plain data. */
const kind = <D extends StepData>(step: StepKind<D>): StepKind => step as unknown as StepKind;

const board = (): BoardProfile => boardOf(state);
const circuit = (): CircuitDocument => state.circuit ?? createEmptyCircuit(state.boardId);
/** Modules are named by their place in the design. A number without a module is an ID nobody has. */
const idOf = (module: number): string => state.active[module]?.instanceId ?? '';
const hasOwnSupply = (def: ComponentDef): boolean => def.pins.some((pin) => pin.supply);

/** One module of the design and its definition. */
function pickModule(dice: Dice, fits: (def: ComponentDef) => boolean = () => true): { module: number; def: ComponentDef } | null {
  const module = dice.pick(state.active.map((_, i) => i).filter((i) => fits(getCompDef(state.active[i].compId)!)));
  return module === undefined ? null : { module, def: getCompDef(state.active[module].compId)! };
}

/** `null` as soon as one of the details is missing. */
function complete<D extends Record<string, string | number | boolean | undefined>>(data: D): { [K in keyof D]: NonNullable<D[K]> } | null {
  return Object.values(data).includes(undefined) ? null : (data as { [K in keyof D]: NonNullable<D[K]> });
}

const PARTS = ['resistor', 'led', 'button', 'capacitor-ceramic'] as const;
const BATTERIES = ['battery:8xAA', 'battery:4xAA', 'battery:9V'] as const;
const LAYERS = ['F.Cu', 'B.Cu'] as const;

const groundPins = (): string[] => Object.keys(board().pins).filter((id) => board().pins[id].caps.includes('GND'));
const pickUsablePin = (dice: Dice): string | undefined => dice.pick(Object.keys(board().pins).filter((id) => !board().pins[id].blocked));

/** These parts one behind the other, from a pin of the board to ground. One this version does not know is left out, as in a file. */
function addChain(parts: ReadonlyArray<string>, boardPin: string): void {
  let doc = circuit();
  let end: { partId: string; pinId: string } | null = null;
  for (const choice of parts) {
    const { partDefId, params } = resolvePartChoice(choice);
    const def = getDiscretePartDef(partDefId);
    if (!def) continue;
    const added = addDiscretePart(doc, partDefId, { params });
    const [from, to] = resolvePartPins(def, added.part.params);
    doc = end
      ? connectPartPins(added.doc, end.partId, end.pinId, added.part.id, from.id).doc
      : assignPartPinNet(added.doc, board(), added.part.id, from.id, { kind: 'board-pin', boardPinId: boardPin });
    end = { partId: added.part.id, pinId: to.id };
  }
  if (end) api.setCircuit(assignPartPinNet(doc, board(), end.partId, end.pinId, { kind: 'board-pin', boardPinId: groundPins()[0] }));
}

const chooseLayer = (dice: Dice): { layer: (typeof LAYERS)[number] } | null => (state.shield ? { layer: dice.pick(LAYERS)! } : null);

function editShield(change: (doc: ShieldDocument) => ShieldDocument): void {
  if (state.shield) api.setShield(change(state.shield));
}

const STEP_KINDS: Readonly<Record<string, StepKind>> = {
  loadPreset: kind({
    weight: 1,
    choose: (dice) => complete({ id: dice.pick(listAllPresets().filter((p) => p.boardId === state.boardId))?.id }),
    take: ({ id }) => api.loadPreset(id)
  }),
  addModule: kind({
    weight: 12,
    choose: (dice) => {
      const taken = CATALOG.components.filter((def) => !getModuleRefusal(board(), def.id));
      return complete({ compId: dice.pick(dice.onceIn(6) ? taken.filter(hasOwnSupply) : taken)?.id });
    },
    take: ({ compId }) => api.addComponent(compId)
  }),
  removeModule: kind({
    weight: 1,
    choose: (dice) => complete({ module: pickModule(dice)?.module }),
    take: ({ module }) => api.removeComponent(idOf(module))
  }),
  moveModule: kind({
    weight: 1,
    choose: (dice) => complete({ module: pickModule(dice)?.module, x: 20 * dice.below(60), y: 20 * dice.below(40), rotation: 90 * dice.below(4) }),
    take: ({ module, x, y, rotation }) => api.editModule(idOf(module), (inst) => Object.assign(inst, { customPos: { x, y }, rotation }))
  }),
  movePin: kind({
    weight: 3,
    choose: (dice) => {
      const found = pickModule(dice);
      return complete({ module: found?.module, pin: dice.pick(found?.def.pins ?? [])?.id, boardPin: dice.pick(Object.keys(board().pins)) });
    },
    take: ({ module, pin, boardPin }) => api.reassignComponentPin(idOf(module), pin, boardPin)
  }),
  moveToHeader: kind({
    weight: 1,
    choose: (dice) => complete({ module: pickModule(dice, (def) => Boolean(def.i2cAddr))?.module, header: dice.pick(Object.keys(board().i2cHeaders)) }),
    take: ({ module, header }) => api.moveToI2CHeader(idOf(module), header)
  }),
  connectOptionalPin: kind({
    weight: 1,
    choose: (dice) => {
      const found = pickModule(dice, (def) => def.pins.some(isOptionalPin));
      return complete({ module: found?.module, pin: dice.pick(found?.def.pins.filter(isOptionalPin) ?? [])?.id });
    },
    take: ({ module, pin }) => api.activateOptionalPin(idOf(module), pin)
  }),
  setModuleVoltage: kind({
    weight: 1,
    choose: (dice) => complete({ module: pickModule(dice)?.module, is3V3: dice.onceIn(2) }),
    take: ({ module, is3V3 }) => api.setInstancePowerRail(idOf(module), is3V3 ? '3V3' : '5V')
  }),
  setAddress: kind({
    weight: 3,
    choose: (dice) => {
      const found = pickModule(dice, (def) => Boolean(def.i2cAddrOptions?.length));
      return complete({ module: found?.module, addr: dice.pick(found?.def.i2cAddrOptions ?? [])?.addr });
    },
    take: ({ module, addr }) => api.setInstanceI2CAddress(idOf(module), addr)
  }),
  setPowerRails: kind({
    weight: 1,
    choose: (dice) => ({ rails: dice.onceIn(2) }),
    take: ({ rails }) => api.setPowerRailMode(rails ? 'rail' : 'smart')
  }),
  switchBoardPart: kind({
    weight: 2,
    choose: (dice) => complete({ onboardId: dice.pick(board().onboardPeripherals)?.id }),
    take: ({ onboardId }) => api.toggleOnboardComponent(onboardId)
  }),
  setBoardPartMode: kind({
    weight: 1,
    choose: (dice) => {
      const part = dice.pick(board().onboardPeripherals.filter((ob) => ob.modeVariants?.length));
      return complete({ onboardId: part?.id, variant: dice.pick(part?.modeVariants ?? [])?.id });
    },
    take: ({ onboardId, variant }) => api.setOnboardVariant(onboardId, variant)
  }),
  setCodeProfile: kind({
    weight: 1,
    choose: (dice) => complete({ profile: dice.pick(getSupportedProfiles(board()))?.id }),
    take: ({ profile }) => api.setCodeProfile(profile)
  }),
  addCodeBlock: kind({
    weight: 1,
    choose: (dice) => complete({ type: dice.pick(PATTERN_LIST)?.id }),
    take: ({ type }) => api.addCodeBlock(type)
  }),
  useBreadboard: kind({
    weight: 1,
    choose: (dice) => (board().carrier ? { on: dice.onceIn(2) } : null),
    take: ({ on }) => api.setCarrierEnabled(on)
  }),
  addPart: kind({
    weight: 2,
    choose: (dice) => complete({ part: dice.pick(PARTS), boardPin: pickUsablePin(dice) }),
    take: ({ part, boardPin }) => addChain([part], boardPin)
  }),
  /** Such as a resistor and an LED, with a net of the circuit between them. */
  addPartsInSeries: kind({
    weight: 2,
    choose: (dice) => complete({ first: dice.pick(PARTS), second: dice.pick(PARTS), boardPin: pickUsablePin(dice) }),
    take: ({ first, second, boardPin }) => addChain([first, second], boardPin)
  }),
  /** A battery for the board, half of the time with the divider that measures it. */
  addBattery: kind({
    weight: 1,
    choose: (dice) => complete({ battery: dice.pick(BATTERIES), measured: dice.onceIn(2), adcPin: dice.pick(listAdcPins(board())) }),
    take: ({ battery, measured, adcPin }) => {
      const { partDefId, params } = resolvePartChoice(battery);
      const { doc, part } = addDiscretePart(circuit(), partDefId, { params });
      const wired = connectToJack(doc, board(), part.id);
      api.setCircuit(measured && canMeasureBattery(wired, board(), part.id) ? insertBatteryDivider(wired, board(), part.id, adcPin) : wired);
    }
  }),
  /** Servos and motors with a battery of their own. */
  addMotorBattery: kind({
    weight: 1,
    choose: (dice) => complete({
      module: pickModule(dice, hasOwnSupply)?.module,
      gndPin: dice.pick(groundPins())
    }),
    take: ({ module, gndPin }) => {
      const source = wireModuleSource(circuit(), board(), { gndPinId: gndPin });
      if (source) api.setCircuit(source.doc, (p) => { if (p.active[module]) connectModuleToSource(p.active[module], source); });
    }
  }),
  openShield: kind({
    weight: 2,
    choose: () => (boardSupportsShield(board()) ? {} : null),
    take: () => api.setShield(syncHardwareAndCircuitToShield({
      board: board(), catalog: CATALOG, activeModules: state.active, circuit: state.circuit, existingShield: state.shield,
      boardMa: derive().usbCurrent.total
    }).doc)
  }),
  pourGround: kind({
    weight: 3,
    choose: chooseLayer,
    take: ({ layer }) => editShield((doc) => cmdUpsertCopperZone(null, createDefaultGndZone(doc, layer)).apply(doc))
  }),
  /** The routing assist closes the shortest connection that is still open. */
  routeConnection: kind({
    weight: 3,
    choose: chooseLayer,
    take: ({ layer }) => editShield((doc) => {
      const { connectivity, pours } = runShieldPreflightCheck(doc, board());
      const [shortest] = [...connectivity.airwires].sort((a, b) => a.lengthUm - b.lengthUm);
      const route = shortest && routeAirwire(doc, board(), shortest, pours.islands, layer);
      return route?.ok ? { ...doc, traces: [...doc.traces, ...route.traces], vias: [...doc.vias, ...route.vias] } : doc;
    })
  })
};

const BY_WEIGHT = Object.entries(STEP_KINDS).flatMap(([name, { weight }]) => Array<string>(weight).fill(name));
export const STEP_NAMES: ReadonlyArray<string> = Object.keys(STEP_KINDS);

/** One of the things that are possible in the design as it is. */
export function rollStep(dice: Dice): DesignStep {
  for (;;) {
    const name = dice.pick(BY_WEIGHT)!;
    const data = STEP_KINDS[name].choose(dice);
    if (data) return { do: name, with: data };
  }
}

/** `n` is the place of the step in the design: the IDs in it depend on nothing else. */
export async function takeStep(step: DesignStep, n: number): Promise<void> {
  const found = STEP_KINDS[step.do];
  if (!found) throw new Error(`this version knows no step "${step.do}"`);
  await withFixedChance(n, () => found.take(step.with));
}
