// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lightweight Always-Loaded Shield Thin Bridge (Logical Signal Synthesis & Summary — Zero Heavy PCB Imports)
import type { BoardProfile, ShieldDocument, ShieldLogicalSignal, ShieldSummary } from '../types';

/**
 * Deterministically synthesizes typed `ShieldLogicalSignal` semantics from CircuitPatternInstances
 * so Codegen, Hardware Rules, ElectricalNetlist, and Layer-0 `@KTEST` Self-Test stay 100% synced.
 */
export function synthesizeShieldLogicalSignals(
  doc: ShieldDocument | null | undefined,
  board?: BoardProfile
): ShieldLogicalSignal[] {
  if (!doc) return [];
  if (board && doc.boardId !== board.id) return [];

  const out: ShieldLogicalSignal[] = [];
  for (const pat of doc.patterns || []) {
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
        estimatedCurrentMa: 2, // Gate drive current on MCU rail (power load is on external rail)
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

/** Whether somebody worked on this Shield. Opening the tab alone puts one there with the headers and holes of the board. */
export function hasShieldWork(doc: ShieldDocument): boolean {
  return doc.parts.some((p) => !p.locked) || doc.traces.length > 0 || doc.vias.length > 0 || doc.zones.length > 0 || doc.graphics.length > 0
    || doc.outline.baseRectUm !== undefined || doc.outline.mode === 'custom-edge-cuts';
}

/**
 * Pure, O(N) projection of a ShieldDocument into lightweight summary metrics, pin claims
 * & logical signals used by DerivedWorkspace without loading the heavy Shield PCB engine.
 */
export function summarizeShieldDocument(doc: ShieldDocument | null | undefined, board?: BoardProfile): ShieldSummary | null {
  if (!doc) return null;
  if (board && doc.boardId !== board.id) return null;

  const discreteParts = doc.parts.filter(
    (p) => p.role !== 'base-header' && p.role !== 'mounting-hole' && p.role !== 'standoff' && p.role !== 'jumper'
  );
  const logicalSignals = synthesizeShieldLogicalSignals(doc, board);

  const activeNetIds = new Set<string>();
  for (const part of discreteParts) {
    for (const netId of Object.values(part.padNets)) {
      if (netId) activeNetIds.add(netId);
    }
  }

  const claimedPins = new Set<string>();
  for (const sig of logicalSignals) {
    if (sig.kind !== 'i2c-bus-tap' && sig.kind !== 'power-input' && sig.boardPinId) {
      claimedPins.add(sig.boardPinId);
    }
  }

  let internalNetCount = 0;
  for (const net of doc.nets) {
    if (net.scope === 'shield-internal') {
      internalNetCount++;
    } else if (activeNetIds.has(net.id) && net.kind !== 'power' && net.kind !== 'gnd' && net.kind !== 'i2c') {
      for (const bpId of net.boardPinIds) {
        claimedPins.add(bpId);
      }
    }
  }

  let estimatedCurrentMa = 0;
  const accountedPartIds = new Set<string>();
  for (const sig of logicalSignals) {
    estimatedCurrentMa += sig.estimatedCurrentMa;
    for (const pid of sig.partIds) accountedPartIds.add(pid);
  }
  for (const part of discreteParts) {
    if (accountedPartIds.has(part.id)) continue;
    const ma = Number(part.electricalParams?.estimatedCurrentMa);
    if (Number.isFinite(ma) && ma > 0) estimatedCurrentMa += ma;
  }

  return {
    boardId: doc.boardId,
    partCount: doc.parts.length,
    discretePartCount: discreteParts.length,
    traceCount: doc.traces.length,
    viaCount: doc.vias.length,
    internalNetCount,
    claimedBoardPinIds: Array.from(claimedPins).sort(),
    logicalSignals,
    estimatedCurrentMa: Math.round(estimatedCurrentMa)
  };
}
