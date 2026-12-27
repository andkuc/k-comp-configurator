// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Short text for a resistance, used by the generated code, the supply card and the Shield
export function formatOhm(ohm: number): string {
  if (ohm >= 1_000_000) return `${Number((ohm / 1_000_000).toFixed(2))} MΩ`;
  if (ohm >= 1_000) return `${Number((ohm / 1_000).toFixed(2))} kΩ`;
  return `${Number(ohm.toFixed(1))} Ω`;
}
