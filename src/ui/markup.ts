// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The way of markup into the page (#211). It takes `Html` only, so every text in it has been escaped (src/core/html.ts).
import { html, rawHtml, type Html, type HtmlValue } from '../core/html';
import { t } from '../i18n/index';

/** Replaces all that is in the element; `null` leaves it empty. */
export function setHtml(el: Element, markup: Html | null): void {
  el.innerHTML = markup?.toString() ?? '';
}

/** Adds to what is in the element. */
export function appendHtml(el: Element, markup: Html): void {
  el.insertAdjacentHTML('beforeend', markup.toString());
}

/** A translation that contains markup of its own, such as `<b>`. The values put into it are escaped as in `html`. */
export function tHtml(key: string, params: Record<string, HtmlValue> = {}): Html {
  return rawHtml(t(key, Object.fromEntries(Object.entries(params).map(([name, value]) => [name, html`${value}`]))));
}
