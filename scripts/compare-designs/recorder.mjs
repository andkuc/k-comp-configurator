// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Loads the design recorder (`src/__tests__/design-record/`) of one version of the app
import { openAppCode } from '../app-code.mjs';

/** `rollDesign` and `repeatDesign` of the version in `root`. */
export async function loadRecorder(root) {
  const { load, close } = await openAppCode(root);
  const { rollDesign, repeatDesign } = await load('/src/__tests__/design-record/random-designs.ts');
  return { rollDesign, repeatDesign, close };
}
