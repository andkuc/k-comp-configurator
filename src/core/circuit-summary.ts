// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lightweight Always-Loaded Circuit Thin Bridge (Signal Synthesis & Summary — Zero Heavy Imports)
import type { BoardProfile, CircuitDocument, CircuitSummary, ShieldLogicalSignal } from '../types';

export function synthesizeCircuitLogicalSignals(
  doc: CircuitDocument | null | undefined,
  board?: BoardProfile
): ShieldLogicalSignal[] {
  if (!doc) return [];
  if (board && doc.boardId !== board.id) return [];

  const out: ShieldLogicalSignal[] = [];
  for (const pat of doc.patterns) {
    const label = pat.label || pat.patternId;
    if (pat.patternId === 'status-led' && pat.boundBoardPins.ctrl) {
      out.push({
        id: pat.id,
        label,
        boardPinId: pat.boundBoardPins.ctrl,
        kind: 'digital-output',
        activeLow: false,
        estimatedCurrentMa: Math.max(1, Math.round(Number(pat.params.actualMa ?? pat.params.targetMa ?? 10))),
        sourcePatternId: pat.patternId,
        partIds: pat.partIds
      });
    } else if (pat.patternId === 'nmos-lowside' && pat.boundBoardPins.ctrl) {
      out.push({
        id: pat.id,
        label,
        boardPinId: pat.boundBoardPins.ctrl,
        kind: 'pwm-power-stage',
        activeLow: false,
        inductiveLoad: pat.params.inductive !== false,
        estimatedCurrentMa: 2,
        sourcePatternId: pat.patternId,
        partIds: pat.partIds
      });
    } else if (pat.patternId === 'adc-divider' && pat.boundBoardPins.adc) {
      out.push({
        id: pat.id,
        label,
        boardPinId: pat.boundBoardPins.adc,
        kind: 'scaled-analog-input',
        dividerRatio: Number(pat.params.dividerRatio ?? 1),
        unit: 'V',
        maxInputV: Number(pat.params.maxSafeV ?? pat.params.maxInputV ?? 16),
        estimatedCurrentMa: 1,
        sourcePatternId: pat.patternId,
        partIds: pat.partIds
      });
    } else if (pat.patternId === 'debounced-button' && pat.boundBoardPins.btn) {
      out.push({
        id: pat.id,
        label,
        boardPinId: pat.boundBoardPins.btn,
        kind: 'digital-input',
        activeLow: true,
        pullMode: 'external-pullup',
        estimatedCurrentMa: 1,
        sourcePatternId: pat.patternId,
        partIds: pat.partIds
      });
    } else if (pat.patternId === 'i2c-bus-tap') {
      const sda = board?.defaultI2cPins?.sda || 'A4';
      out.push({
        id: pat.id,
        label,
        boardPinId: sda,
        kind: 'i2c-bus-tap',
        estimatedCurrentMa: 1,
        sourcePatternId: pat.patternId,
        partIds: pat.partIds
      });
    }
  }
  return out;
}

export function mergeLogicalSignals(
  primary: ReadonlyArray<ShieldLogicalSignal>,
  fallback: ReadonlyArray<ShieldLogicalSignal>
): ShieldLogicalSignal[] {
  if (primary.length === 0) return [...fallback];
  if (fallback.length === 0) return [...primary];
  const seen = new Set(primary.map((s) => s.id));
  const out = [...primary];
  for (const s of fallback) {
    if (!seen.has(s.id)) {
      seen.add(s.id);
      out.push(s);
    }
  }
  return out;
}

export function summarizeCircuitDocument(
  doc: CircuitDocument | null | undefined,
  board?: BoardProfile
): CircuitSummary | null {
  if (!doc) return null;
  if (board && doc.boardId !== board.id) return null;

  const logicalSignals = synthesizeCircuitLogicalSignals(doc, board);
  const activeNetIds = new Set<string>();
  for (const part of doc.parts) {
    for (const netId of Object.values(part.pinNets)) {
      if (netId) activeNetIds.add(netId);
    }
  }

  const claimedPins = new Set<string>();
  for (const sig of logicalSignals) {
    if (sig.boardPinId) claimedPins.add(sig.boardPinId);
  }
  for (const net of doc.nets) {
    if (!activeNetIds.has(net.id)) continue;
    if (net.kind === 'power' || net.kind === 'gnd' || net.kind === 'reset') continue;
    for (const bpId of net.boardPinIds) claimedPins.add(bpId);
  }

  const estimatedCurrentMa = logicalSignals.reduce((sum, s) => sum + s.estimatedCurrentMa, 0);
  const internalNetCount = doc.nets.filter((n) => n.scope === 'circuit-internal').length;

  return {
    boardId: doc.boardId,
    partCount: doc.parts.length,
    patternCount: doc.patterns.length,
    internalNetCount,
    claimedBoardPinIds: Array.from(claimedPins).sort(),
    logicalSignals,
    estimatedCurrentMa
  };
}
