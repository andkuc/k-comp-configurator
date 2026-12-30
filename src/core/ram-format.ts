// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// An amount of RAM as text, always with its unit

/** Up to 4 KB to the byte, because on a small controller each one counts: `1030 B`, `48 KB`, `80.4 KB`. */
export function formatRam(bytes: number): string {
  return bytes < 4096 ? `${bytes} B` : `${Number((bytes / 1024).toFixed(1))} KB`;
}
