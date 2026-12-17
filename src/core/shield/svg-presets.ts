// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Built-In Inkscape-Safe Vector Symbol Presets (OSHW, ESD Warning, High Voltage, Pin-1 Arrow) — 100% DOM-Free
import type { IntUm } from '../../types';
import { sanitizeAndFlattenSvg, type SvgImportResult } from './svg-importer';

export type ShieldSvgPresetId = 'oshw' | 'esd' | 'high-voltage' | 'pin1-arrow' | 'qr-project';

const BUILTIN_PRESET_SVGS: Readonly<Record<Exclude<ShieldSvgPresetId, 'qr-project'>, { label: string; svg: string }>> = {
  oshw: {
    label: 'OSHW Logo',
    svg: `<svg viewBox="0 0 100 100"><path fill="none" stroke="#000" d="M44 10 L56 10 L59 22 L68 26 L79 19 L87 27 L80 38 L84 47 L96 50 L96 62 L84 65 L80 74 L87 85 L79 93 L68 86 L62 88 L59 74 A22 22 0 1 0 41 74 L38 88 L32 86 L21 93 L13 85 L20 74 L16 65 L4 62 L4 50 L16 47 L20 38 L13 27 L21 19 L32 26 L41 22 Z"/><circle cx="50" cy="54" r="14" fill="none" stroke="#000"/></svg>`
  },
  esd: {
    label: 'ESD Warning',
    svg: `<svg viewBox="0 0 100 90"><polygon fill="none" stroke="#000" points="50,6 94,84 6,84"/><path fill="none" stroke="#000" d="M36 68 L36 46 L42 46 L42 60 M42 44 L42 34 L48 34 L48 56 M48 38 L54 38 L54 58 M54 44 L60 44 L60 66 L50 74 L36 68"/><line x1="22" y1="74" x2="76" y2="26" stroke="#000"/></svg>`
  },
  'high-voltage': {
    label: 'Caution / HV',
    svg: `<svg viewBox="0 0 100 90"><polygon fill="none" stroke="#000" points="50,6 94,84 6,84"/><polyline fill="none" stroke="#000" points="54,26 40,52 54,52 44,74"/><polyline fill="none" stroke="#000" points="41,66 44,74 52,69"/></svg>`
  },
  'pin1-arrow': {
    label: 'Pin-1 / Arrow',
    svg: `<svg viewBox="0 0 100 100"><polygon fill="#000" points="50,10 86,78 50,62 14,78"/></svg>`
  }
};

export function getBuiltinSvgPreset(
  presetId: Exclude<ShieldSvgPresetId, 'qr-project'>,
  targetWidthUm: IntUm = 8000
): SvgImportResult & { readonly label: string } {
  const def = BUILTIN_PRESET_SVGS[presetId];
  const res = sanitizeAndFlattenSvg(def.svg, targetWidthUm);
  return { ...res, label: def.label };
}
