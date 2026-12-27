// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure, Deterministic PatternContribution Assembler (Slot Merging, Name Scope & Non-Invasive Hints)
import type {
  CodeBlockInstance,
  PatternContribution,
  PatternEvalContext,
  PatternId,
  PatternSpec,
  SketchLine
} from '../../../types';
import {
  PatternNameScope,
  getPatternSpec,
  isPatternId,
  isPatternProfileCompatible,
  normalizePatternConfig
} from '../../patterns';
import { makeLine, trimTrailingEmpty } from '../types';

export interface PatternEmitArgs {
  readonly instance: CodeBlockInstance;
  readonly spec: PatternSpec;
  readonly config: Record<string, unknown>;
  readonly ctx: PatternEvalContext;
  readonly scope: PatternNameScope;
  readonly hints: boolean;
}

export type PatternEmitterFn = (args: PatternEmitArgs) => PatternContribution;

export interface AssembledPatterns {
  evaBlk: CodeBlockInstance | null;
  activePatternIds: PatternId[];
  includes: SketchLine[];
  defines: SketchLine[];
  types: SketchLine[];
  globals: SketchLine[];
  isr: SketchLine[];
  helpers: SketchLine[];
  setup: SketchLine[];
  service: SketchLine[];
  input: SketchLine[];
  logic: SketchLine[];
  output: SketchLine[];
  pythonMeta: {
    machineImports: string[];
    stdImports: string[];
    needsI2c: boolean;
    setupGlobals: string[];
    inputGlobals: string[];
    logicGlobals: string[];
    outputGlobals: string[];
  };
}

export function createEmptyContribution(blockId: string, patternId: PatternId): PatternContribution {
  return {
    blockId,
    patternId,
    includes: [],
    defines: [],
    types: [],
    globals: [],
    isr: [],
    helpers: [],
    setup: [],
    service: [],
    input: [],
    logic: [],
    output: []
  };
}

export function pushLine(target: SketchLine[], text: string, blockId: string): void {
  target.push(makeLine(text, blockId));
}

export function pushHint(target: SketchLine[], hints: boolean, text: string, blockId: string): void {
  if (hints) target.push(makeLine(text, blockId));
}

/** Claims all names a longer template uses and returns the template function that puts in the ones really given out. */
export function claimNames(
  scope: PatternNameScope,
  style: 'camel' | 'snake',
  names: { readonly macros: ReadonlyArray<string>; readonly vars: ReadonlyArray<string>; readonly fns: ReadonlyArray<string> }
): (text: string) => string {
  const claimed = new Map<string, string>([
    ...names.macros.map((n) => [n, scope.claimMacro(n, n)] as const),
    ...names.vars.map((n) => [n, scope.claimVar(n, n, style)] as const),
    ...names.fns.map((n) => [n, scope.claimFn(n, n, style)] as const)
  ]);
  return (text) => text.replace(/\w+/g, (word) => claimed.get(word) ?? word);
}

function appendUniqueLines(dest: SketchLine[], seen: Set<string>, src: ReadonlyArray<SketchLine>): void {
  for (const ln of src) {
    if (ln.text === '') {
      dest.push(ln);
      continue;
    }
    if (!seen.has(ln.text)) {
      seen.add(ln.text);
      dest.push(ln);
    }
  }
}

function appendSection(dest: SketchLine[], src: ReadonlyArray<SketchLine>): void {
  if (!src.length) return;
  if (dest.length && dest[dest.length - 1].text !== '') {
    dest.push(makeLine(''));
  }
  dest.push(...src);
}

export function assemblePatternContributions(
  blocks: ReadonlyArray<CodeBlockInstance>,
  ctx: PatternEvalContext,
  emitters: Record<PatternId, PatternEmitterFn>,
  hints: boolean,
  commentPrefix: '//' | '#'
): AssembledPatterns {
  const scope = new PatternNameScope();
  const includes: SketchLine[] = [];
  const includesSeen = new Set<string>();
  const defines: SketchLine[] = [];
  const types: SketchLine[] = [];
  const globals: SketchLine[] = [];
  const isr: SketchLine[] = [];
  const helpers: SketchLine[] = [];
  const setup: SketchLine[] = [];
  const service: SketchLine[] = [];
  const serviceSeen = new Set<string>();
  const input: SketchLine[] = [];
  const logic: SketchLine[] = [];
  const output: SketchLine[] = [];

  const machineImports = new Set<string>();
  const stdImports = new Set<string>();
  let needsI2c = false;
  const setupGlobals = new Set<string>();
  const inputGlobals = new Set<string>();
  const logicGlobals = new Set<string>();
  const outputGlobals = new Set<string>();
  let needsLogicNow = false;

  let evaBlk: CodeBlockInstance | null = null;
  const activePatternIds: PatternId[] = [];
  const perTypeCount = new Map<PatternId, number>();

  for (const instance of blocks) {
    if (!isPatternId(instance.type)) continue;
    const spec = getPatternSpec(instance.type);
    if (!spec) continue;
    if (!isPatternProfileCompatible(spec, ctx)) continue;

    const idx = perTypeCount.get(spec.id) ?? 0;
    perTypeCount.set(spec.id, idx + 1);
    activePatternIds.push(spec.id);
    if (spec.id === 'eva' && !evaBlk) evaBlk = instance;

    const config = normalizePatternConfig(spec, instance.config || {}, ctx, idx);
    const contrib = emitters[spec.id]({ instance, spec, config, ctx, scope, hints });

    appendUniqueLines(includes, includesSeen, contrib.includes);
    if (contrib.defines.length) defines.push(...contrib.defines);
    appendSection(types, contrib.types);
    if (contrib.globals.length) globals.push(...contrib.globals);
    appendSection(isr, contrib.isr);
    appendSection(helpers, contrib.helpers);
    if (contrib.setup.length) setup.push(...contrib.setup);
    appendUniqueLines(service, serviceSeen, contrib.service);
    appendSection(input, contrib.input);
    appendSection(logic, contrib.logic);
    appendSection(output, contrib.output);

    const pm = contrib.pythonMeta;
    if (pm) {
      pm.machineImports?.forEach((m) => machineImports.add(m));
      pm.stdImports?.forEach((m) => stdImports.add(m));
      if (pm.needsI2c) needsI2c = true;
      pm.setupGlobals?.forEach((g) => setupGlobals.add(g));
      pm.inputGlobals?.forEach((g) => inputGlobals.add(g));
      pm.logicGlobals?.forEach((g) => logicGlobals.add(g));
      pm.outputGlobals?.forEach((g) => outputGlobals.add(g));
      if (pm.needsLogicNow) needsLogicNow = true;
    }
  }

  // Prepend shared `now = time.ticks_ms()` once for MicroPython logic blocks that check elapsed time
  if (needsLogicNow && logic.length > 0) {
    logic.unshift(makeLine('now = time.ticks_ms()'));
  }

  // Optional non-invasive combination tips (strictly comments, zero hidden code nesting)
  if (hints) {
    const idSet = new Set<PatternId>(activePatternIds);
    if (idSet.has('fsm') && idSet.has('timer')) {
      logic.push(
        makeLine(''),
        makeLine(`${commentPrefix} Tip: To run a timer only in one FSM state, move its interval check into that state branch.`)
      );
    }
    if (idSet.has('safety_guard') && idSet.has('kcomp_btn_callbacks')) {
      logic.push(
        makeLine(''),
        makeLine(`${commentPrefix} Tip: Toggle the safety guard flag inside onStartClicked() to arm or disarm outputs.`)
      );
    }
    if (idSet.has('pin_interrupt') && idSet.has('safety_guard')) {
      logic.push(
        makeLine(''),
        makeLine(`${commentPrefix} Tip: Use the interrupt event flag in your main loop to arm or disarm the safety guard.`)
      );
    }
  }

  trimTrailingEmpty(types);
  trimTrailingEmpty(isr);
  trimTrailingEmpty(helpers);
  trimTrailingEmpty(input);
  trimTrailingEmpty(logic);
  trimTrailingEmpty(output);

  return {
    evaBlk,
    activePatternIds,
    includes,
    defines,
    types,
    globals,
    isr,
    helpers,
    setup,
    service,
    input,
    logic,
    output,
    pythonMeta: {
      machineImports: [...machineImports],
      stdImports: [...stdImports],
      needsI2c,
      setupGlobals: [...setupGlobals],
      inputGlobals: [...inputGlobals],
      logicGlobals: [...logicGlobals],
      outputGlobals: [...outputGlobals]
    }
  };
}
