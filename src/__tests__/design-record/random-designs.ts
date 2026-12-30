// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Random designs as `scripts/compare-designs.mjs` asks for them (#210). The published version rolls them and says what they come
// to, the version under test repeats them. Only plain data goes from one to the other, so both may look different inside.
import { boardOf, listBoards } from '../../boards';
import { CATALOG } from '../../catalog';
import { measureCircuit } from '../../core/circuit';
import { getAddBlockedReason, getCompDef, getEffectiveMaxPerDesign, getSuitableBoardPins, pickBatteryPin, planComponentInstance } from '../../core/hardware';
import { runShieldPreflightCheck } from '../../core/shield';
import { loadLocale, setLocale } from '../../i18n';
import { openProject, serializeProjectDocument } from '../../store/project';
import type { ProjectDocument } from '../../types';
import { state } from '../helpers/project-state';
import { createDice, type Dice } from './dice';
import { recordDesign, startFresh } from './record';
import { rollStep, takeStep, type DesignStep } from './steps';

export interface DesignPlan {
  readonly seed: number;
  readonly boardId: string;
  readonly language: 'en' | 'de';
  readonly steps: ReadonlyArray<DesignStep>;
  /** A project file, close to what the steps lead to. */
  readonly file: ProjectDocument;
  /** The modules both versions are asked about. One that is new in the version under test makes no difference. */
  readonly modules: ReadonlyArray<string>;
}

/** Name of the result → what it is. A sketch is a list of lines. */
export type Results = Readonly<Record<string, unknown>>;

export interface DesignResults {
  /** After the steps. */
  readonly built: Results;
  /** After opening the file, with what the app offers next, the values of the multimeter and what the coach says of the Shield. */
  readonly opened: Results;
}

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** What the app would do next: which modules still fit and where they would go, and which pins the others could have. */
function recordOffers(modules: ReadonlyArray<string>): Results {
  const known = modules.filter((id) => getCompDef(id));
  return {
    'offers.limits': Object.fromEntries(known.map((id) => [id, { max: getEffectiveMaxPerDesign(state, id), blocked: getAddBlockedReason(state, id) }])),
    'offers.plans': Object.fromEntries(known.map((id) => {
      const { unassignedPins, ...plan } = planComponentInstance(state, id);
      return [id, { ...plan, unassignedPins: unassignedPins.map((pin) => pin.id) }];
    })),
    'offers.pins': state.active.map(({ instanceId, compId }) => {
      const def = getCompDef(compId)!;
      return Object.fromEntries(def.pins.map((spec) => [spec.id, getSuitableBoardPins(state, { spec, def, instanceId })]));
    }),
    'offers.batteryPin': pickBatteryPin(state)
  };
}

function recordResults(): Results {
  const { project, results, sketches } = recordDesign();
  return {
    project,
    ...Object.fromEntries(Object.entries(results).map(([name, value]) => [`results.${name}`, value])),
    ...Object.fromEntries(Object.entries(sketches).map(([name, text]) => [name, text.split('\n')]))
  };
}

const recordCoach = (): Results => (state.shield ? { 'shield.coach': runShieldPreflightCheck(state.shield, boardOf(state)) } : {});

/** What the virtual multimeter shows. */
function recordMeter(): Results {
  if (!state.circuit) return {};
  const { nets, parts, ...rest } = measureCircuit(boardOf(state), state.circuit);
  return { 'circuit.meter': { ...rest, nets: Object.fromEntries(nets), parts: Object.fromEntries(parts) } };
}

/** An empty project on this board, in this language: a preset gets its name in it. */
async function begin({ boardId, language }: Pick<DesignPlan, 'boardId' | 'language'>): Promise<void> {
  await loadLocale(language);
  setLocale(language);
  startFresh(boardId);
}

/** The results after `run`. A design the app breaks on is a result, too: the other version may not break on it. */
async function resultsAfter(plan: DesignPlan, run: () => Promise<Results>): Promise<Results> {
  await begin(plan);
  try {
    return plain(await run());
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** Builds the design again and opens its file: what this version makes of both. */
export async function repeatDesign(plan: DesignPlan): Promise<DesignResults> {
  return {
    built: await resultsAfter(plan, async () => {
      for (const [n, step] of plan.steps.entries()) await takeStep(step, n);
      return recordResults();
    }),
    opened: await resultsAfter(plan, async () => {
      await openProject(plain(plan.file));
      return { ...recordResults(), ...recordOffers(plan.modules), ...recordMeter(), ...recordCoach() };
    })
  };
}

/** Files come from outside, too: a pin without a wire, a part of the board that is on although a module has its pin. */
function roughen(file: ProjectDocument, dice: Dice): ProjectDocument {
  const [node] = file.nodes;
  const openPins = dice.onceIn(4);
  const partsOn = dice.onceIn(6);
  const modules = node.modules.map((m) => {
    const pin = openPins && dice.onceIn(2) ? dice.pick(Object.keys(m.pinMap)) : undefined;
    return pin ? { ...m, pinMap: { ...m.pinMap, [pin]: null } } : m;
  });
  const onboard = Object.fromEntries(Object.entries(node.onboard).map(([id, on]) => [id, on || (partsOn && dice.onceIn(3))]));
  return { ...file, uiPrefs: { ...file.uiPrefs, codeHints: !dice.onceIn(5) }, nodes: [{ ...node, modules, onboard }] };
}

/** The same `seed` leads to the same design as long as the app offers the same things. */
export async function rollDesign(seed: number): Promise<DesignPlan> {
  const dice = createDice(seed);
  const boardId = dice.pick(listBoards())!.id;
  const language = seed % 3 === 0 ? 'de' : 'en';
  await begin({ boardId, language });
  const steps: DesignStep[] = [];
  const length = 3 + dice.below(14);
  while (steps.length < length) {
    const step = rollStep(dice);
    steps.push(step);
    try {
      await takeStep(step, steps.length - 1);
    } catch {
      break; // Not lost: `repeatDesign` runs into the same error and records it
    }
  }
  return {
    seed,
    boardId,
    language,
    steps,
    file: roughen(plain(serializeProjectDocument()), dice),
    modules: CATALOG.components.map((c) => c.id)
  };
}
