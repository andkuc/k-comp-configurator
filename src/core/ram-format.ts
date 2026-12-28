// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Used and available RAM as text, in KB from 16 KB on

export function formatRamAmount(bytes: number, totalBytes: number): { usedStr: string; totalStr: string } {
  if (totalBytes >= 16384) {
    return {
      usedStr: `${(bytes / 1024).toFixed(1)} KB`,
      totalStr: `${Math.round(totalBytes / 1024)} KB`
    };
  }
  return {
    usedStr: `${bytes} B`,
    totalStr: `${totalBytes} B`
  };
}
