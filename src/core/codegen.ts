// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Multi-Language Code Generator — Pluggable CodeEmitter Orchestrator & Public Barrel
import { $, escapeHtml, getActiveOnboardDefs, getCleanProjectName, state } from './state';
import { getActiveBoard } from '../boards';
import { getDriverPackForProfile } from '../catalog';
import { t } from '../i18n';
import { getCodeProfileMeta, normalizeCodeProfile } from './code-profiles';
import type { CodeBlockInstance, DipSwitchState, PatternEvalContext } from '../types';
import { getCodeEmitter, listCodeEmitters, registerCodeEmitter } from './codegen/registry';
import type { SketchContext, SketchModel } from './codegen/types';

export type { CodeEmitter, CodeJumpAnchor, SketchLine, SketchModel } from './codegen/types';
export { highlightCppCode, highlightCppSignature } from './codegen/cpp-highlighter';
export { highlightPythonCode } from './codegen/python-highlighter';
export { getCodeEmitter, listCodeEmitters, registerCodeEmitter } from './codegen/registry';

function buildSketchContext(dipStates: ReadonlyArray<DipSwitchState>): SketchContext {
  const hints = state.codeHints !== false;
  const blocks: CodeBlockInstance[] = state.codeBlocks || [];
  const board = getActiveBoard();
  const activeProfile = normalizeCodeProfile(state.codeProfile, board);
  const profileMeta = getCodeProfileMeta(activeProfile, board);
  const isAvrKcomp = board.mcu === 'atmega328p' && activeProfile === 'kcomp-avr';
  const activeOnboards = getActiveOnboardDefs();

  const isOnboardActive = (obId: string): boolean => {
    if (!state.onboard[obId]) return false;
    const ob = activeOnboards.find((o) => o.id === obId);
    if (!ob) return false;
    const dip = ob.dip ? dipStates.find((d) => d.id === ob.dip) : null;
    return !dip || dip.on;
  };

  const activeOnboardIds = new Set<string>();
  for (const ob of activeOnboards) {
    if (isOnboardActive(ob.id)) activeOnboardIds.add(ob.id);
  }
  const activeCompIds = new Set<string>(state.active.map((inst) => inst.compId));

  const patternCtx: PatternEvalContext = {
    board,
    codeProfile: activeProfile,
    language: profileMeta.language,
    activeCompIds,
    activeOnboardIds,
    oledPaged: Boolean(state.oledPaged),
    existingInstances: blocks,
    driverPack: getDriverPackForProfile(activeProfile, board.mcu)
  };

  return {
    board,
    activeProfile,
    isAvrKcomp,
    hints,
    dipStates,
    blocks,
    projTitle: getCleanProjectName(),
    isOnboardActive,
    patternCtx
  };
}

export function buildSketchModel(dipStates: ReadonlyArray<DipSwitchState>): SketchModel {
  const ctx = buildSketchContext(dipStates);
  return getCodeEmitter(ctx.activeProfile).buildModel(ctx);
}

export function buildSketchString(dipStates: ReadonlyArray<DipSwitchState>): string {
  return buildSketchModel(dipStates).plainText;
}

export function renderSketchCode(dipStates: ReadonlyArray<DipSwitchState>): void {
  const ctx = buildSketchContext(dipStates);
  const emitter = getCodeEmitter(ctx.activeProfile);
  const model = emitter.buildModel(ctx);
  state.latestSketch = model.plainText;

  // Sync language-aware UI labels (jump anchor, download button & tab badge)
  const incBtn = $('#codeJumpBar [data-jump-target="includes"]') as HTMLElement | null;
  if (incBtn) incBtn.textContent = emitter.importsJumpLabel;
  const dlBtn = $('#btnDownloadIno') as HTMLElement | null;
  if (dlBtn) {
    dlBtn.textContent = emitter.fileExt === '.py' ? t('inspector.downloadPy') : t('inspector.downloadIno');
  }
  const tabLbl = $('[data-tab="tabCode"] span') as HTMLElement | null;
  if (tabLbl) {
    tabLbl.textContent = emitter.fileExt === '.py' ? t('inspector.tabCodePy') : t('inspector.tabCode');
  }

  const codeEl = $('#codeOutput code') as HTMLElement | null;
  if (!codeEl) return;

  // Render per-line spans with line numbers, Multi-Spot Hover Highlighting, TODO zones & jump anchors
  let seenInc = false;
  const html = model.lines
    .map((ln, idx) => {
      const inner = ln.text ? emitter.highlightLine(ln.text) : '';
      const cls = `code-line${ln.isTodo ? ' is-todo' : ''}${ln.hwId ? ' has-hw-link' : ''}`;
      const attr = ln.blockId ? ` data-block-id="${escapeHtml(ln.blockId)}"` : '';
      const hwAttr = ln.hwId ? ` data-hw-id="${escapeHtml(ln.hwId)}"` : '';
      const trimmed = (ln.text || '').trim();
      const jump = emitter.detectJumpAnchor(trimmed, seenInc);
      if (jump === 'includes') seenInc = true;
      const jumpAttr = jump ? ` data-jump="${jump}"` : '';
      return `<span class="${cls}" data-ln="${idx + 1}"${attr}${hwAttr}${jumpAttr}>${inner}</span>`;
    })
    .join('\n');

  codeEl.innerHTML = html;
}
