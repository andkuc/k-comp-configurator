// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Multi-Language Code Generator — Pluggable CodeEmitter Orchestrator & Public Barrel
import { boardOf } from '../boards';
import type { ComponentDef, DerivedWorkspace, Design, ProjectView } from '../types';
import { mergeLogicalSignals, synthesizeCircuitLogicalSignals } from './circuit-summary';
import { buildPatternContext } from './code-blocks';
import { getCompDef } from './hardware';
import { getCleanProjectName } from './project-name';
import { synthesizeShieldLogicalSignals } from './shield-summary';
import { getCodeEmitter } from './codegen/registry';
import type { CodeEmitter, HardwareSnapshot, SketchContext, SketchModel } from './codegen/types';

export type { CodeEmitter, CodeJumpAnchor, HardwareSnapshot, SketchContext, SketchLine, SketchModel } from './codegen/types';
export { highlightCppCode, highlightCppSignature } from './codegen/cpp-highlighter';
export { highlightPythonCode } from './codegen/python-highlighter';
export { getCodeEmitter } from './codegen/registry';

/** The project a sketch is written for. */
export type SketchProject = Design & Pick<ProjectView, 'projectName' | 'codeHints'>;

/** What is worked out from it already (`deriveWorkspace()`). */
export type SketchFacts = Pick<DerivedWorkspace, 'dipStates' | 'uartAssignments' | 'batteryMonitor'>;

function buildHardwareSnapshot(design: Design, uartAssignments: SketchFacts['uartAssignments']): HardwareSnapshot {
  const board = boardOf(design);
  const { active } = design;
  const componentDefs = new Map<string, ComponentDef>();
  const activeCountsByCompId = new Map<string, number>();

  for (const inst of active) {
    activeCountsByCompId.set(inst.compId, (activeCountsByCompId.get(inst.compId) || 0) + 1);
    if (!componentDefs.has(inst.compId)) {
      const def = getCompDef(inst.compId);
      if (def) componentDefs.set(inst.compId, def);
    }
  }

  return {
    board,
    onboardDefs: board.onboardPeripherals,
    active,
    onboardVariants: design.onboardVariants,
    uartAssignments,
    componentDefs,
    activeCountsByCompId,
    shieldSignals: mergeLogicalSignals(
      synthesizeCircuitLogicalSignals(design.circuit, board),
      synthesizeShieldLogicalSignals(design.shield, board)
    )
  };
}

export function buildSketchContext(project: SketchProject, facts: SketchFacts): SketchContext {
  const patternCtx = buildPatternContext(project, facts);
  return {
    board: patternCtx.board,
    hardware: buildHardwareSnapshot(project, facts.uartAssignments),
    activeProfile: patternCtx.codeProfile,
    useBoardDriverPack: patternCtx.codeProfile === 'board-driver-cpp' && Boolean(patternCtx.driverPack),
    hints: project.codeHints,
    dipStates: facts.dipStates,
    blocks: project.codeBlocks,
    projTitle: getCleanProjectName(project),
    isOnboardActive: (obId) => patternCtx.activeOnboardIds.has(obId),
    patternCtx
  };
}

export interface SketchRenderData {
  emitter: CodeEmitter;
  model: SketchModel;
}

export function buildSketchRenderData(project: SketchProject, facts: SketchFacts): SketchRenderData {
  const ctx = buildSketchContext(project, facts);
  const emitter = getCodeEmitter(ctx.activeProfile);
  return { emitter, model: emitter.buildModel(ctx) };
}

export function buildSketchModel(project: SketchProject, facts: SketchFacts): SketchModel {
  return buildSketchRenderData(project, facts).model;
}

export function buildSketchString(project: SketchProject, facts: SketchFacts): string {
  return buildSketchModel(project, facts).plainText;
}
