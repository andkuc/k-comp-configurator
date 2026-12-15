// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Multi-Language Code Generator — Pluggable CodeEmitter Orchestrator & Public Barrel
import { getActiveOnboardDefs, getCleanProjectName, state } from './state';
import { getActiveBoard, getOnboardDipIds } from '../boards';
import { getDriverPackForProfile } from '../catalog';
import { computeUartAssignments, getCompDef } from './hardware';
import { getCodeProfileMeta, normalizeCodeProfile } from './code-profiles';
import { mergeLogicalSignals, synthesizeCircuitLogicalSignals } from './circuit-summary';
import { synthesizeShieldLogicalSignals } from './shield-summary';
import type { CodeBlockInstance, ComponentDef, DipSwitchState, PatternEvalContext } from '../types';
import { getCodeEmitter, listCodeEmitters, registerCodeEmitter } from './codegen/registry';
import type { CodeEmitter, HardwareSnapshot, SketchContext, SketchModel } from './codegen/types';

export type { CodeEmitter, CodeJumpAnchor, HardwareSnapshot, SketchContext, SketchLine, SketchModel } from './codegen/types';
export { highlightCppCode, highlightCppSignature } from './codegen/cpp-highlighter';
export { highlightPythonCode } from './codegen/python-highlighter';
export { getCodeEmitter, listCodeEmitters, registerCodeEmitter } from './codegen/registry';

export function buildHardwareSnapshot(): HardwareSnapshot {
  const board = getActiveBoard();
  const onboardDefs = getActiveOnboardDefs();
  const active = state.active.slice();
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
    onboardDefs,
    active,
    onboardVariants: { ...(state.onboardVariants || {}) },
    uartAssignments: computeUartAssignments(),
    componentDefs,
    activeCountsByCompId,
    shieldSignals: mergeLogicalSignals(
      synthesizeCircuitLogicalSignals(state.circuit, board),
      synthesizeShieldLogicalSignals(state.shield, board)
    )
  };
}

export function buildSketchContext(dipStates: ReadonlyArray<DipSwitchState>): SketchContext {
  const hints = state.codeHints !== false;
  const blocks: CodeBlockInstance[] = state.codeBlocks || [];
  const hardware = buildHardwareSnapshot();
  const { board, onboardDefs } = hardware;
  const activeProfile = normalizeCodeProfile(state.codeProfile, board);
  const profileMeta = getCodeProfileMeta(activeProfile, board);
  const activePack = getDriverPackForProfile(activeProfile, board.mcu, board.defaultDriverPackId);
  const useBoardDriverPack = activeProfile === 'board-driver-cpp' && Boolean(activePack);

  const isOnboardActive = (obId: string): boolean => {
    if (!state.onboard[obId]) return false;
    const ob = onboardDefs.find((o) => o.id === obId);
    if (!ob) return false;
    const dipIds = getOnboardDipIds(ob);
    if (!dipIds.length) return true;
    const dips = dipIds.map((id) => dipStates.find((d) => d.id === id)).filter((d): d is DipSwitchState => Boolean(d));
    return !dips.length || dips.some((d) => d.on);
  };

  const activeOnboardIds = new Set<string>();
  for (const ob of onboardDefs) {
    if (isOnboardActive(ob.id)) activeOnboardIds.add(ob.id);
  }
  const activeCompIds = new Set<string>(hardware.active.map((inst) => inst.compId));

  const patternCtx: PatternEvalContext = {
    board,
    codeProfile: activeProfile,
    language: profileMeta.language,
    activeCompIds,
    activeOnboardIds,
    onboardVariants: hardware.onboardVariants,
    existingInstances: blocks,
    driverPack: activePack
  };

  return {
    board,
    hardware,
    activeProfile,
    useBoardDriverPack,
    hints,
    dipStates,
    blocks,
    projTitle: getCleanProjectName(),
    isOnboardActive,
    patternCtx
  };
}

export interface SketchRenderData {
  emitter: CodeEmitter;
  model: SketchModel;
}

export function buildSketchRenderData(dipStates: ReadonlyArray<DipSwitchState>): SketchRenderData {
  const ctx = buildSketchContext(dipStates);
  const emitter = getCodeEmitter(ctx.activeProfile);
  return { emitter, model: emitter.buildModel(ctx) };
}

export function buildSketchModel(dipStates: ReadonlyArray<DipSwitchState>): SketchModel {
  return buildSketchRenderData(dipStates).model;
}

export function buildSketchString(dipStates: ReadonlyArray<DipSwitchState>): string {
  return buildSketchModel(dipStates).plainText;
}
