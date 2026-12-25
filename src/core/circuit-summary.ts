// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lightweight Always-Loaded Circuit Thin Bridge (Validation, Signal Synthesis & Summary — Zero Heavy Imports)
import {
  CIRCUIT_SCHEMA_ID,
  FOOTPRINT_SCHEMA_ID,
  PART_SCHEMA_ID,
  type BoardProfile,
  type CircuitDocument,
  type CircuitNetDef,
  type CircuitPartInstance,
  type CircuitPatternRecord,
  type CircuitSummary,
  type DiscretePartDef,
  type FootprintDef,
  type ShieldLogicalSignal
} from '../types';
import { migrateCircuitNets } from './board-net-migration';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function sanitizeParams(raw: unknown): Record<string, number | string | boolean> {
  const out: Record<string, number | string | boolean> = {};
  if (!isRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'string' || typeof v === 'boolean') out[k] = v;
  }
  return out;
}

function sanitizeStringRecord(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (typeof k === 'string' && typeof v === 'string' && v.trim()) {
      out[k] = v.trim();
    }
  }
  return out;
}

function sanitizeWaypointsRecord(
  raw: unknown
): Record<string, Array<{ x: number; y: number }>> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, Array<{ x: number; y: number }>> = {};
  for (const [key, ptsRaw] of Object.entries(raw)) {
    if (!key || !Array.isArray(ptsRaw) || ptsRaw.length === 0) continue;
    const pts: Array<{ x: number; y: number }> = [];
    for (const pt of ptsRaw.slice(0, 32)) {
      if (!isRecord(pt)) continue;
      const x = Number(pt.x);
      const y = Number(pt.y);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        pts.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
      }
    }
    if (pts.length > 0) out[key] = pts;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function sanitizeCircuitDocument(raw: unknown): CircuitDocument | null {
  if (!isRecord(raw) || raw.schema !== CIRCUIT_SCHEMA_ID) return null;
  if (typeof raw.boardId !== 'string' || !raw.boardId.trim()) return null;
  if (!Array.isArray(raw.parts) || !Array.isArray(raw.nets)) return null;

  const parts: CircuitPartInstance[] = [];
  for (const item of raw.parts) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.partDefId !== 'string') continue;
    const wb = isRecord(item.workbenchPos) && typeof item.workbenchPos.x === 'number' && typeof item.workbenchPos.y === 'number'
      ? { x: Math.round(item.workbenchPos.x), y: Math.round(item.workbenchPos.y) }
      : undefined;
    const rawRot = typeof item.rotation === 'number' && Number.isFinite(item.rotation)
      ? (((Math.round(item.rotation / 90) * 90) % 360) + 360) % 360
      : 0;
    const wireWaypoints = sanitizeWaypointsRecord(item.wireWaypoints);
    parts.push({
      id: item.id,
      refDes: typeof item.refDes === 'string' && item.refDes.trim() ? item.refDes.trim() : item.id,
      partDefId: item.partDefId,
      valueLabel: typeof item.valueLabel === 'string' ? item.valueLabel : '',
      params: sanitizeParams(item.params),
      pinNets: sanitizeStringRecord(item.pinNets),
      ...(typeof item.preferredPackageId === 'string' && item.preferredPackageId.trim()
        ? { preferredPackageId: item.preferredPackageId.trim() }
        : {}),
      ...(typeof item.patternInstanceId === 'string' && item.patternInstanceId.trim()
        ? { patternInstanceId: item.patternInstanceId.trim() }
        : {}),
      ...(wb ? { workbenchPos: wb } : {}),
      ...(rawRot ? { rotation: rawRot } : {}),
      ...(wireWaypoints ? { wireWaypoints } : {})
    });
  }

  const patterns: CircuitPatternRecord[] = [];
  if (Array.isArray(raw.patterns)) {
    for (const p of raw.patterns) {
      if (!isRecord(p) || typeof p.id !== 'string' || typeof p.patternId !== 'string') continue;
      patterns.push({
        id: p.id,
        patternId: p.patternId,
        label: typeof p.label === 'string' && p.label.trim() ? p.label.trim() : p.patternId,
        boundBoardPins: sanitizeStringRecord(p.boundBoardPins),
        params: sanitizeParams(p.params),
        partIds: Array.isArray(p.partIds) ? p.partIds.filter((x): x is string => typeof x === 'string') : []
      });
    }
  }

  const nets: CircuitNetDef[] = [];
  for (const n of raw.nets) {
    if (!isRecord(n) || typeof n.id !== 'string' || !n.id.trim()) continue;
    const kind =
      n.kind === 'power' || n.kind === 'gnd' || n.kind === 'i2c' || n.kind === 'uart' || n.kind === 'reset'
        ? n.kind
        : 'signal';
    nets.push({
      id: n.id,
      label: typeof n.label === 'string' && n.label.trim() ? n.label.trim() : n.id,
      kind,
      scope: n.scope === 'board' ? 'board' : 'circuit-internal',
      boardPinIds: Array.isArray(n.boardPinIds) ? n.boardPinIds.filter((x): x is string => typeof x === 'string') : [],
      ...(typeof n.maxCurrentMa === 'number' && Number.isFinite(n.maxCurrentMa) ? { maxCurrentMa: n.maxCurrentMa } : {}),
      ...(typeof n.nominalVoltageV === 'number' && Number.isFinite(n.nominalVoltageV) ? { nominalVoltageV: n.nominalVoltageV } : {})
    });
  }

  const customParts = Array.isArray(raw.customParts)
    ? (raw.customParts.filter(
        (cp): cp is DiscretePartDef =>
          isRecord(cp) && cp.schema === PART_SCHEMA_ID && typeof cp.id === 'string' && Array.isArray(cp.pins)
      ) as DiscretePartDef[])
    : undefined;

  const customFootprints = Array.isArray(raw.customFootprints)
    ? (raw.customFootprints.filter(
        (fp): fp is FootprintDef =>
          isRecord(fp) && fp.schema === FOOTPRINT_SCHEMA_ID && typeof fp.id === 'string' && Array.isArray(fp.pads)
      ) as FootprintDef[])
    : undefined;

  return migrateCircuitNets({
    schema: CIRCUIT_SCHEMA_ID,
    boardId: raw.boardId,
    parts,
    patterns,
    nets,
    ...(customParts && customParts.length > 0 ? { customParts } : {}),
    ...(customFootprints && customFootprints.length > 0 ? { customFootprints } : {})
  });
}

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
