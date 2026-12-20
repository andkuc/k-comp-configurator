// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Text Rules for Automatic Silkscreen Labels (#75): Option Defaults, Pin & Value Shortening, Term Hygiene
import type { ShieldDocument } from '../../types';

export interface ResolvedSilkscreenOptions {
  readonly showNames: boolean;
  readonly showValues: boolean;
  readonly showPinLabels: boolean;
}

/** Missing flags (or a missing `silkscreenOptions` object) mean "on". */
export function resolveSilkscreenOptions(
  doc: Pick<ShieldDocument, 'silkscreenOptions'> | null | undefined
): ResolvedSilkscreenOptions {
  const o = doc?.silkscreenOptions;
  return {
    showNames: o?.showNames !== false,
    showValues: o?.showValues !== false,
    showPinLabels: o?.showPinLabels !== false
  };
}

const FORBIDDEN_SILK_TERM_RE = /\b(?:Arduino|SPI)\b/gi;

/** Removes policy-forbidden vendor/bus terms, collapses whitespace and trims. */
export function sanitizeSilkText(raw: string): string {
  return raw.replace(FORBIDDEN_SILK_TERM_RE, '').replace(/\s+/g, ' ').trim();
}

const PIN_LABEL_MAX = 5;
const VALUE_LABEL_MAX = 10;

/**
 * Shortens a board pin id to its printed form (at most 5 characters), e.g.
 * `TOP_SDA` → `SDA`, `PWR_RESET` → `RST`, `PWR_GND2` → `GND`, `3V3_L1` → `3V3`, `GPIO4` → `IO4`.
 * Returns `null` for pins that must stay unlabelled (`NC`) or would end up empty.
 */
export function shortenBoardPinLabel(pinId: string): string | null {
  let s = pinId.trim().toUpperCase().replace(/^(?:TOP|PWR)_/, '').replace(/_[LR]\d*$/, '');
  if (s === 'NC' || !s) return null;
  if (/^GND\d+$/.test(s)) s = 'GND';
  else if (s === 'RESET') s = 'RST';
  else if (s === 'IOREF') s = 'IO';
  s = s.replace(/^GPIO(\d+)$/, 'IO$1');
  const clean = sanitizeSilkText(sanitizeSilkText(s).slice(0, PIN_LABEL_MAX));
  return clean || null;
}

/**
 * Picks and shortens the label of a connector or module pin: a meaningful pad name (`VCC`, `SDA`)
 * wins, otherwise the label of the pad's net (`I2C_SCL` → `SCL`, `+12V_LOAD` → `LOAD`).
 * Bracket notes and the PWM tilde of board net labels go first (#77): `~D9 (PWM)` → `D9`,
 * `GPIO17 (UART1 TX)` → `IO17`; a space separates words like `_` does: `POWER VIN` → `VIN`.
 */
export function shortenConnectorPinLabel(padName: string, netLabel?: string): string | null {
  const name = padName.trim();
  const raw = name && !/^\d+$/.test(name) ? name : (netLabel ?? '').trim();
  if (!raw) return null;
  let s = raw.replace(/\([^)]*\)?/g, ' ').replace(/\s+/g, ' ').trim().replace(/^~\s*/, '');
  s = s.replace(/^NET_/i, '').replace(/^(?:I2C|UART)_/i, '');
  if (s.length > PIN_LABEL_MAX && /[_ ]/.test(s)) {
    const tail = s.slice(s.search(/[_ ][^_ ]*$/) + 1);
    if (tail) s = tail;
  }
  return shortenBoardPinLabel(s);
}

/**
 * Compacts a part value for the silkscreen (at most 10 characters), e.g.
 * `10 kΩ 1%` → `10k`, `220 Ω` → `220R`, `100 nF` → `100nF`, `4.7 µF` → `4.7µF`, `RGB (CC)` → `RGB`.
 */
export function compactSilkValueLabel(valueLabel: string): string {
  let s = sanitizeSilkText(valueLabel)
    .replace(/μ/g, 'µ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/±?\s*\d+(?:[.,]\d+)?\s*%/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const ohm = s.match(/^(\d+(?:[.,]\d+)?)\s*([kKmM]?)\s*(?:Ω|Ohm|ohm)$/);
  if (ohm) {
    const num = ohm[1].replace(',', '.');
    const prefix = ohm[2] === 'K' ? 'k' : ohm[2] === 'm' ? 'm' : ohm[2];
    s = prefix ? `${num}${prefix}` : `${num}R`;
  } else {
    s = s.replace(/(\d)\s+(?=[A-Za-zµΩ])/g, '$1');
  }
  return sanitizeSilkText(s.slice(0, VALUE_LABEL_MAX)); // re-check: truncation could expose a term
}
