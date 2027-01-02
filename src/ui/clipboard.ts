// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The one way to the clipboard (#213), a gate finds every other one ([SILENT] in npm run check:arch)
import { t } from '../i18n/index';
import { hasCapability } from '../services';
import { READING_MS } from '../store/bus';
import { showToast } from './dom-utils';

/** False when the browser has no clipboard for this page (no HTTPS) or refuses it. Whoever asks offers another way then, or takes `copyOrSay()`. */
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

/** For a button that copies: false when it did not work, and the user knows why and what to do instead. */
export async function copyOrSay(text: string, problem: string = t('api.toastCopyFail')): Promise<boolean> {
  const isCopied = await copyText(text);
  if (!isCopied) showToast(problem, { duration: READING_MS });
  return isCopied;
}
