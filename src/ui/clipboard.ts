// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The one way to the clipboard (#213)
import { hasCapability } from '../services';

/** False when the browser has no clipboard for this page (no HTTPS) or refuses it. Whoever asks has to tell the user, or offer another way. */
export async function copyText(text: string): Promise<boolean> {
  if (!hasCapability('clipboardWrite')) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) {
    console.warn('The browser did not let the page copy:', err);
    return false;
  }
}
