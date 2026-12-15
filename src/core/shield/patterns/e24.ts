// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Electronics Physics Calculators: E24 Standard Series, LED Resistor, ADC Voltage Divider & IPC-2221 Trace Width

const E24_MANTISSAS = [
  1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0,
  2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3,
  4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1
] as const;

export function snapToE24(targetOhm: number, mode: 'nearest' | 'ceil' = 'nearest'): number {
  if (!Number.isFinite(targetOhm) || targetOhm <= 0) return 10;
  const exp = Math.floor(Math.log10(targetOhm));
  const candidates: number[] = [];
  for (let e = exp - 1; e <= exp + 1; e++) {
    const scale = 10 ** e;
    for (const m of E24_MANTISSAS) {
      candidates.push(Number((m * scale).toPrecision(4)));
    }
  }
  if (mode === 'ceil') {
    const ge = candidates.find((c) => c >= targetOhm - 1e-9);
    return ge ?? candidates[candidates.length - 1];
  }
  let best = candidates[0];
  let bestDiff = Math.abs(best - targetOhm);
  for (const c of candidates) {
    const diff = Math.abs(c - targetOhm);
    if (diff < bestDiff) {
      best = c;
      bestDiff = diff;
    }
  }
  return best;
}

export function formatOhm(ohm: number): string {
  if (ohm >= 1_000_000) return `${Number((ohm / 1_000_000).toFixed(2))} MΩ`;
  if (ohm >= 1_000) return `${Number((ohm / 1_000).toFixed(2))} kΩ`;
  return `${Number(ohm.toFixed(1))} Ω`;
}

export interface LedResistorCalc {
  readonly exactOhm: number;
  readonly e24Ohm: number;
  readonly actualMa: number;
  readonly powerMw: number;
  readonly formula: string;
}

export function calcLedSeriesResistor(supplyV: number, vfV: number, targetMa: number): LedResistorCalc {
  const safeMa = Math.max(1, Math.min(25, targetMa));
  const dropV = Math.max(0.2, supplyV - vfV);
  const exactOhm = dropV / (safeMa / 1000);
  const e24Ohm = snapToE24(exactOhm, 'ceil');
  const actualMa = (dropV / e24Ohm) * 1000;
  const powerMw = dropV * actualMa;
  const formula = `R = (${supplyV.toFixed(1)}V − ${vfV.toFixed(1)}V) / ${safeMa.toFixed(0)}mA = ${Math.round(exactOhm)}Ω → E24 ${formatOhm(e24Ohm)} (${actualMa.toFixed(1)}mA, ${Math.round(powerMw)}mW)`;
  return {
    exactOhm: Number(exactOhm.toFixed(1)),
    e24Ohm,
    actualMa: Number(actualMa.toFixed(2)),
    powerMw: Number(powerMw.toFixed(1)),
    formula
  };
}

export interface AdcDividerCalc {
  readonly r1E24Ohm: number;
  readonly r2E24Ohm: number;
  readonly ratio: number;
  readonly maxSafeV: number;
  readonly sourceImpedanceOhm: number;
  readonly formula: string;
}

export function calcAdcDivider(maxInputV: number, adcRefV: number, r2Ohm = 10000): AdcDividerCalc {
  const safeIn = Math.max(adcRefV * 1.1, maxInputV);
  const r2E24Ohm = snapToE24(r2Ohm, 'nearest');
  const r1Exact = r2E24Ohm * (safeIn / adcRefV - 1);
  const r1E24Ohm = snapToE24(r1Exact, 'ceil');
  const ratio = (r1E24Ohm + r2E24Ohm) / r2E24Ohm;
  const maxSafeV = adcRefV * ratio;
  const sourceImpedanceOhm = (r1E24Ohm * r2E24Ohm) / (r1E24Ohm + r2E24Ohm);
  const formula = `R1=${formatOhm(r1E24Ohm)}, R2=${formatOhm(r2E24Ohm)} → Ratio ×${ratio.toFixed(2)} (0..${maxSafeV.toFixed(1)}V → 0..${adcRefV.toFixed(1)}V, Z_src=${formatOhm(sourceImpedanceOhm)})`;
  return {
    r1E24Ohm,
    r2E24Ohm,
    ratio: Number(ratio.toFixed(4)),
    maxSafeV: Number(maxSafeV.toFixed(2)),
    sourceImpedanceOhm: Math.round(sourceImpedanceOhm),
    formula
  };
}

/** IPC-2221 external-layer minimum copper trace width in mm for given current (A), copper oz & ΔT (°C). */
export function calcIpc2221MinWidthMm(currentA: number, copperOz: 1 | 2 = 1, deltaTC = 10): number {
  const safeI = Math.max(0.01, currentA);
  const k = 0.048;
  const b = 0.44;
  const c = 0.725;
  const areaMils2 = (safeI / (k * deltaTC ** b)) ** (1 / c);
  const thicknessMils = copperOz * 1.378;
  const widthMils = areaMils2 / thicknessMils;
  return Number(Math.max(0.2, widthMils * 0.0254).toFixed(2));
}
