// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lightweight Always-Loaded Shield Thin Bridge (Validation, Logical Signal Synthesis & Summary — Zero Heavy PCB Imports)
import {
  SHIELD_SCHEMA_ID,
  type BoardProfile,
  type ShieldBoardOutline,
  type ShieldDocument,
  type ShieldLogicalSignal,
  type ShieldOutlineMode,
  type ShieldOutlineRectUm,
  type ShieldSilkscreenOptions,
  type ShieldSummary
} from '../types';
import { migrateShieldNets } from './board-net-migration';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Synthetic Edge.Cuts graphics written by `convertOutlineToCustomEdgeCuts` (outer outline + frozen cutouts). */
export const FROZEN_OUTER_OUTLINE_ID = 'edge_outer_outline';
export const FROZEN_CUTOUT_ID_PREFIX = 'edge_auto_cutout_';

/** True for the synthetic custom-mode outline graphics; in parametric mode they are always stale (#111, #113). */
export function isFrozenOutlineGraphicId(id: string): boolean {
  return id === FROZEN_OUTER_OUTLINE_ID || id.startsWith(FROZEN_CUTOUT_ID_PREFIX);
}

function sanitizeOutlineMode(raw: unknown): ShieldOutlineMode | undefined {
  return raw === 'parametric' || raw === 'custom-edge-cuts' ? raw : undefined;
}

function sanitizeOutlineRect(raw: unknown): ShieldOutlineRectUm | undefined {
  if (!isRecord(raw)) return undefined;
  const { minX, minY, maxX, maxY } = raw;
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!finite(minX) || !finite(minY) || !finite(maxX) || !finite(maxY)) return undefined;
  return { minX: Math.round(minX), minY: Math.round(minY), maxX: Math.round(maxX), maxY: Math.round(maxY) };
}

/**
 * Optional outline fields (#113): the outline mode and the rectangle-outline settings of *Fit to Baseboard* /
 * *Compact to Parts* (`baseRectUm`, ignored keep-out zones, auto-cutout flag). Invalid values are dropped.
 */
function sanitizeOutlineExtras(
  raw: Record<string, unknown>
): Pick<ShieldBoardOutline, 'mode' | 'baseRectUm' | 'ignoredCutoutZoneIds' | 'autoCutoutKeepOuts'> {
  const mode = sanitizeOutlineMode(raw.mode);
  const baseRectUm = sanitizeOutlineRect(raw.baseRectUm);
  const ignored = Array.isArray(raw.ignoredCutoutZoneIds)
    ? raw.ignoredCutoutZoneIds.filter((id): id is string => typeof id === 'string')
    : undefined;
  const auto = raw.autoCutoutKeepOuts;
  return {
    ...(mode ? { mode } : {}),
    ...(baseRectUm ? { baseRectUm } : {}),
    ...(ignored ? { ignoredCutoutZoneIds: ignored } : {}),
    ...(typeof auto === 'boolean' ? { autoCutoutKeepOuts: auto } : {})
  };
}

/** Outside custom mode the frozen outline loops would become user cutouts, so they are dropped on load (#113). */
function withoutStaleFrozenGraphics(graphics: ShieldDocument['graphics'], mode: ShieldOutlineMode | undefined): ShieldDocument['graphics'] {
  if (mode === 'custom-edge-cuts') return graphics;
  return graphics.filter((g) => !(isRecord(g) && typeof g.id === 'string' && isFrozenOutlineGraphicId(g.id)));
}

const SILK_OPTION_KEYS = ['showNames', 'showValues', 'showPinLabels'] as const;

/** Keeps only the known boolean flags of `ShieldDocument.silkscreenOptions` (#75). */
function sanitizeSilkscreenOptions(raw: unknown): ShieldSilkscreenOptions | undefined {
  if (!isRecord(raw)) return undefined;
  const out: { -readonly [K in keyof ShieldSilkscreenOptions]: ShieldSilkscreenOptions[K] } = {};
  for (const key of SILK_OPTION_KEYS) {
    const v = raw[key];
    if (typeof v === 'boolean') out[key] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Lightweight schema sanitizer for persisted `ProjectNode.shield` documents.
 * Returns null if the raw payload is absent or structurally invalid.
 */
export function sanitizeShieldDocument(raw: unknown): ShieldDocument | null {
  if (!isRecord(raw) || raw.schema !== SHIELD_SCHEMA_ID) return null;
  if (typeof raw.boardId !== 'string' || !raw.boardId.trim()) return null;
  if (!isRecord(raw.rules) || !isRecord(raw.outline) || !Array.isArray(raw.outline.polygon)) return null;
  if (!Array.isArray(raw.parts) || !Array.isArray(raw.nets)) return null;
  const silkscreenOptions = sanitizeSilkscreenOptions(raw.silkscreenOptions);
  const outlineExtras = sanitizeOutlineExtras(raw.outline);
  const graphics = Array.isArray(raw.graphics) ? (raw.graphics as ShieldDocument['graphics']) : [];
  return migrateShieldNets({
    schema: SHIELD_SCHEMA_ID,
    boardId: raw.boardId,
    rules: raw.rules as unknown as ShieldDocument['rules'],
    outline: {
      presetId: typeof raw.outline.presetId === 'string' ? raw.outline.presetId : 'custom',
      topology:
        raw.outline.topology === 'carrier-baseboard' || raw.outline.topology === 'wing-carrier'
          ? raw.outline.topology
          : 'top-shield',
      thicknessUm: typeof raw.outline.thicknessUm === 'number' ? Math.round(raw.outline.thicknessUm) : 1600,
      cornerRadiusUm: typeof raw.outline.cornerRadiusUm === 'number' ? Math.round(raw.outline.cornerRadiusUm) : 1500,
      polygon: raw.outline.polygon as ShieldDocument['outline']['polygon'],
      cutouts: Array.isArray(raw.outline.cutouts) ? (raw.outline.cutouts as ShieldDocument['outline']['cutouts']) : [],
      ...outlineExtras
    },
    nets: raw.nets as ShieldDocument['nets'],
    parts: raw.parts as ShieldDocument['parts'],
    patterns: Array.isArray(raw.patterns) ? (raw.patterns as ShieldDocument['patterns']) : [],
    traces: Array.isArray(raw.traces) ? (raw.traces as ShieldDocument['traces']) : [],
    vias: Array.isArray(raw.vias) ? (raw.vias as ShieldDocument['vias']) : [],
    zones: Array.isArray(raw.zones) ? (raw.zones as ShieldDocument['zones']) : [],
    graphics: withoutStaleFrozenGraphics(graphics, outlineExtras.mode),
    ...(silkscreenOptions ? { silkscreenOptions } : {})
  });
}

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
