// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure E24/E96 Resistance Parser, Inductance/Capacitance Formatters & 5-Band Metal-Film Resistor Color-Code Engine (100% DOM-Free)

export interface ResistorColorBand {
  readonly name: string;
  readonly hex: string;
  readonly role: 'digit1' | 'digit2' | 'digit3' | 'multiplier' | 'tolerance';
}

export interface ResistorColorCode {
  readonly ohms: number;
  readonly tolerancePct: number;
  readonly formatted: string;
  readonly bodyHex: string;
  readonly bands: ReadonlyArray<ResistorColorBand>;
}

export const RESISTOR_TOLERANCE_OPTIONS: ReadonlyArray<{
  readonly value: number;
  readonly label: string;
  readonly colorName: string;
  readonly hex: string;
}> = [
  { value: 0.1, label: '±0.1% (Violet)', colorName: 'Violet', hex: '#7c3aed' },
  { value: 0.25, label: '±0.25% (Blue)', colorName: 'Blue', hex: '#2563eb' },
  { value: 0.5, label: '±0.5% (Green)', colorName: 'Green', hex: '#16a34a' },
  { value: 1, label: '±1% (Brown, Metal Film)', colorName: 'Brown', hex: '#78350f' },
  { value: 2, label: '±2% (Red)', colorName: 'Red', hex: '#dc2626' },
  { value: 5, label: '±5% (Gold, Carbon)', colorName: 'Gold', hex: '#d97706' }
];

export const E24_CLASSROOM_OHMS: ReadonlyArray<number> = [
  10, 22, 47, 100, 150, 220, 270, 330, 470, 680,
  1000, 1500, 2200, 3300, 4700, 6800,
  10000, 15000, 22000, 33000, 39000, 47000, 68000,
  100000, 220000, 470000, 1000000
];

/** One decade of the E24 series: every value there is in a common set of resistors. */
const E24_DECADE = [10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75, 82, 91, 100] as const;

/** The smallest resistor of the E24 series that is not below this value. */
export function nextE24Ohm(ohm: number): number {
  const factor = 10 ** (Math.floor(Math.log10(ohm)) - 1);
  return Number((E24_DECADE.find((value) => value * factor >= ohm - 1e-9)! * factor).toPrecision(4));
}

const DIGIT_COLORS: ReadonlyArray<{ readonly name: string; readonly hex: string }> = [
  { name: 'Black', hex: '#1e293b' },
  { name: 'Brown', hex: '#78350f' },
  { name: 'Red', hex: '#dc2626' },
  { name: 'Orange', hex: '#ea580c' },
  { name: 'Yellow', hex: '#eab308' },
  { name: 'Green', hex: '#16a34a' },
  { name: 'Blue', hex: '#2563eb' },
  { name: 'Violet', hex: '#7c3aed' },
  { name: 'Grey', hex: '#64748b' },
  { name: 'White', hex: '#f8fafc' }
];

const MULTIPLIER_SPECIAL: Readonly<Record<string, { readonly name: string; readonly hex: string }>> = {
  '-1': { name: 'Gold', hex: '#d97706' },
  '-2': { name: 'Silver', hex: '#94a3b8' }
};

/**
 * Parses human-friendly resistance input such as `330`, `"330R"`, `"4.7k"`, `"4k7"`, `"10k Ω"`, `"1M"`.
 * Returns positive resistance in Ohms or `null` if invalid.
 */
export function parseResistanceOhm(input: string | number): number | null {
  if (typeof input === 'number') {
    return Number.isFinite(input) && input > 0 ? Math.min(100_000_000, input) : null;
  }
  const clean = input.trim().replaceAll(',', '.').replace(/\s*Ω\s*/gi, '').replace(/\s+/g, '');
  if (!clean) return null;

  const euroMatch = clean.match(/^(\d+)([rRkKmM])(\d+)$/);
  if (euroMatch) {
    const val = Number(`${euroMatch[1]}.${euroMatch[3]}`);
    const u = euroMatch[2].toLowerCase();
    const mult = u === 'm' ? 1_000_000 : (u === 'k' ? 1_000 : 1);
    const out = val * mult;
    return Number.isFinite(out) && out > 0 ? Math.min(100_000_000, out) : null;
  }

  const stdMatch = clean.match(/^(\d+(?:\.\d+)?)([rRkKmM])?$/);
  if (!stdMatch) return null;
  const val = Number(stdMatch[1]);
  const u = (stdMatch[2] || '').toLowerCase();
  const mult = u === 'm' ? 1_000_000 : (u === 'k' ? 1_000 : 1);
  const out = val * mult;
  return Number.isFinite(out) && out > 0 ? Math.min(100_000_000, out) : null;
}

export function formatResistanceOhm(ohms: number): string {
  const safe = Math.max(0.1, ohms);
  if (safe >= 1_000_000) {
    const v = safe / 1_000_000;
    return `${Number(v.toFixed(v >= 10 ? 1 : 2))} MΩ`;
  }
  if (safe >= 1_000) {
    const v = safe / 1_000;
    return `${Number(v.toFixed(v >= 100 ? 0 : (v >= 10 ? 1 : 2)))} kΩ`;
  }
  return `${Number(safe.toFixed(safe < 10 ? 1 : 0))} Ω`;
}

export function formatCapacitanceLabel(valueNf: number): string {
  const safe = Math.max(0.001, valueNf);
  if (safe >= 1000) {
    const uf = safe / 1000;
    return `${Number(uf.toFixed(uf >= 10 ? 0 : 1))} µF`;
  }
  if (safe < 1) {
    const pf = safe * 1000;
    return `${Math.round(pf)} pF`;
  }
  return `${Number(safe.toFixed(safe < 10 ? 1 : 0))} nF`;
}

export function formatInductanceLabel(valueUh: number): string {
  const safe = Math.max(0.01, valueUh);
  if (safe >= 1000) {
    const mh = safe / 1000;
    return `${Number(mh.toFixed(mh >= 10 ? 0 : 1))} mH`;
  }
  if (safe < 1) {
    return `${Math.round(safe * 1000)} nH`;
  }
  return `${Number(safe.toFixed(safe < 10 ? 1 : 0))} µH`;
}

/**
 * Computes the standard 5-band metal-film color code (3 significant digits + multiplier + configurable tolerance).
 * Defaults to 1% (Brown, blue metal-film body); 5% renders the classic beige carbon-film body.
 */
export function computeResistorColorBands(ohms: number, tolerancePct = 1): ResistorColorCode {
  const safe = Math.max(1, Math.min(99_900_000, ohms));
  let exp = Math.floor(Math.log10(safe)) - 2;
  let sig = Math.round(safe / Math.pow(10, exp));
  if (sig >= 1000) {
    sig = Math.round(sig / 10);
    exp += 1;
  }
  if (sig < 100) {
    sig = Math.min(999, sig * 10);
    exp -= 1;
  }

  const d1 = Math.max(0, Math.min(9, Math.floor(sig / 100)));
  const d2 = Math.max(0, Math.min(9, Math.floor((sig % 100) / 10)));
  const d3 = Math.max(0, Math.min(9, sig % 10));
  const clampedExp = Math.max(-2, Math.min(7, exp));
  const multColor =
    clampedExp < 0
      ? MULTIPLIER_SPECIAL[String(clampedExp)] || DIGIT_COLORS[0]
      : DIGIT_COLORS[clampedExp] || DIGIT_COLORS[0];

  const tolSpec =
    RESISTOR_TOLERANCE_OPTIONS.find((o) => Math.abs(o.value - tolerancePct) < 0.001) ||
    RESISTOR_TOLERANCE_OPTIONS[3]; // 1% Brown default

  const bodyHex = tolSpec.value >= 5 ? '#e7cfa0' : '#6cb4ee';

  return {
    ohms: safe,
    tolerancePct: tolSpec.value,
    formatted: `${formatResistanceOhm(safe)} ${tolSpec.value}%`,
    bodyHex,
    bands: [
      { ...DIGIT_COLORS[d1], role: 'digit1' },
      { ...DIGIT_COLORS[d2], role: 'digit2' },
      { ...DIGIT_COLORS[d3], role: 'digit3' },
      { ...multColor, role: 'multiplier' },
      { name: `${tolSpec.colorName} (±${tolSpec.value}%)`, hex: tolSpec.hex, role: 'tolerance' }
    ]
  };
}
