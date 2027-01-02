// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The texts of index.html in the language of the user. An element names its text: data-i18n, or data-i18n-title for its tooltip.
import { t } from '../i18n/index';
import { setHtml, tHtml } from './markup';

const PLACES: Readonly<Record<string, (el: Element, key: string) => void>> = {
  'data-i18n': (el, key) => { el.textContent = t(key); },
  'data-i18n-html': (el, key) => setHtml(el, tHtml(key)),
  'data-i18n-title': (el, key) => el.setAttribute('title', t(key)),
  'data-i18n-placeholder': (el, key) => el.setAttribute('placeholder', t(key)),
  'data-i18n-aria': (el, key) => el.setAttribute('aria-label', t(key))
};

export function showPageTexts(): void {
  for (const [attribute, show] of Object.entries(PLACES)) {
    document.querySelectorAll(`[${attribute}]`).forEach((el) => show(el, el.getAttribute(attribute)!));
  }
}
