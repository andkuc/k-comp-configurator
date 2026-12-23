// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Browser capability IDs a workspace or section may require (#91). src/services/capabilities.ts answers them (#93).

/** docs/MOBILE_UI_CONCEPT.md §8.6; viewport features stay with src/ui/layout/viewport.ts. */
export const CAPABILITY_IDS = [
  'serial',
  'serialSignals',
  'usb',
  'hid',
  'saveFilePicker',
  'compression',
  'decompression',
  'wasm',
  'worker',
  'share',
  'wakeLock',
  'clipboardWrite',
  'webgl2'
] as const;

export type CapabilityId = (typeof CAPABILITY_IDS)[number];
