// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free IPC-2221 Current-Density, Trace Heating & 1-Click Width-Fix Physics Engine
import type { IntUm, ShieldDocument } from '../../../types';
import { calcIpc2221MinWidthMm } from '../patterns/e24';
import type { ShieldDiagnosticIssue } from './types';

export interface TraceThermalMetric {
  readonly traceId: string;
  readonly netId: string;
  readonly netLabel: string;
  readonly widthUm: IntUm;
  readonly currentMa: number;
  readonly requiredWidthUm: IntUm;
  readonly recommendedWidthUm: IntUm;
  readonly estimatedDeltaTC: number;
  readonly loadRatio: number;
  readonly status: 'ok' | 'warn' | 'critical';
}

export interface NetCurrentBudget {
  readonly netId: string;
  readonly netLabel: string;
  readonly currentMa: number;
  readonly requiredWidthUm: IntUm;
  readonly recommendedWidthUm: IntUm;
  readonly minRoutedWidthUm: IntUm | null;
  readonly maxDeltaTC: number;
}

export interface Ipc2221Report {
  readonly copperWeightOz: 1 | 2;
  readonly targetDeltaTC: number;
  readonly netBudgets: ReadonlyArray<NetCurrentBudget>;
  readonly traceMetrics: ReadonlyMap<string, TraceThermalMetric>;
  readonly issues: ReadonlyArray<ShieldDiagnosticIssue>;
}

const IPC_EXT_K = 0.048;
const IPC_EXT_B = 0.44;
const IPC_EXT_C = 0.725;

/** Exact IPC-2221 external-layer minimum width in µm (unrounded floor of 200 µm). */
export function calcIpc2221RequiredWidthUm(
  currentMa: number,
  copperOz: 1 | 2 = 1,
  maxDeltaTC = 10
): IntUm {
  if (!Number.isFinite(currentMa) || currentMa <= 0) return 200;
  const mm = calcIpc2221MinWidthMm(currentMa / 1000, copperOz, maxDeltaTC);
  return Math.max(200, Math.ceil(mm * 1000));
}

/** Rounds a required width up to a clean manufacturing increment (0.10 mm steps, respecting rules). */
export function recommendSafeTraceWidthUm(requiredUm: IntUm, minRuleWidthUm: IntUm): IntUm {
  const padded = Math.max(requiredUm + 50, minRuleWidthUm);
  return Math.ceil(padded / 100) * 100;
}

/** Inverse IPC-2221 external-layer formula: estimated copper temperature rise ΔT (°C) for given current & width. */
export function calcIpc2221TempRiseC(
  currentMa: number,
  widthUm: IntUm,
  copperOz: 1 | 2 = 1
): number {
  if (!Number.isFinite(currentMa) || currentMa <= 0 || widthUm <= 0) return 0;
  const currentA = currentMa / 1000;
  const widthMils = widthUm / 25.4;
  const thicknessMils = copperOz * 1.378;
  const areaMils2 = Math.max(0.1, widthMils * thicknessMils);
  const denom = IPC_EXT_K * areaMils2 ** IPC_EXT_C;
  const deltaT = (currentA / denom) ** (1 / IPC_EXT_B);
  return Number(Math.min(250, Math.max(0, deltaT)).toFixed(1));
}

/** Infers per-net current load (mA) from explicit net specs, Circuit Patterns & part electricalParams. */
export function inferNetCurrentsMa(doc: ShieldDocument): Map<string, number> {
  const currents = new Map<string, number>();
  const bump = (netId: string | undefined, ma: number): void => {
    if (!netId || !Number.isFinite(ma) || ma <= 0) return;
    currents.set(netId, Math.max(currents.get(netId) ?? 0, Math.round(ma)));
  };

  for (const net of doc.nets) {
    if (net.maxCurrentMa && net.maxCurrentMa > 0) bump(net.id, net.maxCurrentMa);
  }

  for (const pat of doc.patterns) {
    if (pat.patternId === 'nmos-lowside') {
      const loadMa = Number(pat.params.loadCurrentMa ?? 1200);
      bump('NET_GND', loadMa);
      for (const pid of pat.partIds) {
        const part = doc.parts.find((p) => p.id === pid);
        if (!part) continue;
        if (part.footprintId.startsWith('MOSFET_')) {
          bump(part.padNets.D, loadMa);
          bump(part.padNets.S, loadMa);
        } else if (part.footprintId.startsWith('Terminal_')) {
          bump(part.padNets['1'], loadMa);
          bump(part.padNets['2'], loadMa);
        }
      }
    } else if (pat.patternId === 'status-led') {
      const ledMa = Number(pat.params.actualMa ?? pat.params.targetMa ?? 10);
      for (const pid of pat.partIds) {
        const part = doc.parts.find((p) => p.id === pid);
        if (!part) continue;
        for (const nid of Object.values(part.padNets)) bump(nid, ledMa);
      }
    } else if (pat.patternId === 'power-input') {
      const extMa = Number(pat.params.maxCurrentMa ?? 1000);
      for (const pid of pat.partIds) {
        const part = doc.parts.find((p) => p.id === pid);
        if (!part) continue;
        for (const nid of Object.values(part.padNets)) bump(nid, extMa);
      }
    }
  }

  for (const part of doc.parts) {
    const estMa = Number(part.electricalParams?.estimatedCurrentMa);
    if (Number.isFinite(estMa) && estMa > 0) {
      for (const nid of Object.values(part.padNets)) bump(nid, estMa);
    }
  }

  return currents;
}

/**
 * Evaluates IPC-2221 copper current capacity & heating across all traces and emits
 * didactic warnings/errors with 1-click net-width fixes whenever ΔT > 10 K.
 */
export function analyzeIpc2221Traces(doc: ShieldDocument, targetDeltaTC = 10): Ipc2221Report {
  const copperOz = doc.rules.copperWeightOz;
  const currents = inferNetCurrentsMa(doc);
  const netLabels = new Map(doc.nets.map((n) => [n.id, n.label]));

  const traceMetrics = new Map<string, TraceThermalMetric>();
  const tracesByNet = new Map<string, Array<{ id: string; widthUm: IntUm; xUm: IntUm; yUm: IntUm; layer: 'F.Cu' | 'B.Cu' }>>();

  for (const tr of doc.traces) {
    const currentMa = currents.get(tr.netId) ?? 0;
    const reqUm = currentMa > 0 ? calcIpc2221RequiredWidthUm(currentMa, copperOz, targetDeltaTC) : doc.rules.minTraceWidthUm;
    const recUm = recommendSafeTraceWidthUm(reqUm, doc.rules.minTraceWidthUm);
    const deltaT = calcIpc2221TempRiseC(currentMa, tr.widthUm, copperOz);
    const loadRatio = tr.widthUm > 0 ? Number((reqUm / tr.widthUm).toFixed(2)) : 0;
    const status: TraceThermalMetric['status'] =
      currentMa > 0 && tr.widthUm < reqUm
        ? (deltaT >= 20 ? 'critical' : 'warn')
        : 'ok';

    traceMetrics.set(tr.id, {
      traceId: tr.id,
      netId: tr.netId,
      netLabel: netLabels.get(tr.netId) || tr.netId,
      widthUm: tr.widthUm,
      currentMa,
      requiredWidthUm: reqUm,
      recommendedWidthUm: recUm,
      estimatedDeltaTC: deltaT,
      loadRatio,
      status
    });

    let arr = tracesByNet.get(tr.netId);
    if (!arr) {
      arr = [];
      tracesByNet.set(tr.netId, arr);
    }
    arr.push({
      id: tr.id,
      widthUm: tr.widthUm,
      xUm: Math.round((tr.x1Um + tr.x2Um) / 2),
      yUm: Math.round((tr.y1Um + tr.y2Um) / 2),
      layer: tr.layer
    });
  }

  const netBudgets: NetCurrentBudget[] = [];
  const issues: ShieldDiagnosticIssue[] = [];

  for (const [netId, currentMa] of currents.entries()) {
    const label = netLabels.get(netId) || netId;
    const reqUm = calcIpc2221RequiredWidthUm(currentMa, copperOz, targetDeltaTC);
    const recUm = recommendSafeTraceWidthUm(reqUm, doc.rules.minTraceWidthUm);
    const trList = tracesByNet.get(netId) || [];
    const minW = trList.length > 0 ? Math.min(...trList.map((t) => t.widthUm)) : null;
    const maxDelta = minW !== null ? calcIpc2221TempRiseC(currentMa, minW, copperOz) : 0;

    netBudgets.push({
      netId,
      netLabel: label,
      currentMa,
      requiredWidthUm: reqUm,
      recommendedWidthUm: recUm,
      minRoutedWidthUm: minW,
      maxDeltaTC: maxDelta
    });

    if (minW !== null && minW < reqUm) {
      const worst = trList.reduce((a, b) => (b.widthUm < a.widthUm ? b : a));
      const severe = maxDelta >= 20;
      issues.push({
        id: `ipc_${netId}`,
        code: 'IPC2221_TRACE_UNDERSIZED',
        category: 'ipc2221',
        severity: severe ? 'error' : 'warning',
        title: `${label}: ${(minW / 1000).toFixed(2)} mm trace too narrow for ${(currentMa / 1000).toFixed(2)} A`,
        explanation: `At ${(currentMa / 1000).toFixed(2)} A on ${copperOz} oz copper, a ${(minW / 1000).toFixed(2)} mm trace heats by ~${maxDelta.toFixed(1)} K (IPC-2221 limit: ${targetDeltaTC} K requires >= ${(reqUm / 1000).toFixed(2)} mm). Widen this net to ${(recUm / 1000).toFixed(2)} mm.`,
        xUm: worst.xUm,
        yUm: worst.yUm,
        layer: worst.layer,
        netId,
        traceId: worst.id,
        fix: {
          kind: 'widen-net',
          netId,
          targetWidthUm: recUm,
          label: `Widen ${label} to ${(recUm / 1000).toFixed(2)} mm`
        }
      });
    }
  }

  netBudgets.sort((a, b) => b.currentMa - a.currentMa);

  return {
    copperWeightOz: copperOz,
    targetDeltaTC,
    netBudgets,
    traceMetrics,
    issues
  };
}
