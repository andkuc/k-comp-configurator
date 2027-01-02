// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Markup that escapes by itself (#211): html`<b title="${name}">${name}</b>` shows any name as text, for the page as for SVG files.
//
// `Html` is a type of its own, not a string, so nobody mixes up finished markup with a text: `setHtml()` (src/ui/markup.ts) takes
// nothing else, and a string in a template is always a text.

export function escapeHtml(str: unknown): string {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Finished markup: all texts in it are escaped. Only `html` and `rawHtml` make it. */
class Html {
  constructor(private readonly markup: string) {}
  toString(): string { return this.markup; }
}
export type { Html };

/** What a template takes. `false`, `null` and `undefined` show nothing, so `${isOpen && html`…`}` works. */
export type HtmlValue = Html | string | number | false | null | undefined | ReadonlyArray<HtmlValue>;

const isList = (value: HtmlValue): value is ReadonlyArray<HtmlValue> => Array.isArray(value);

function toMarkup(value: HtmlValue): string {
  if (value === false || value === null || value === undefined) return '';
  if (isList(value)) return value.map(toMarkup).join('');
  return value instanceof Html ? value.toString() : escapeHtml(value);
}

/** Markup with values in it. A value stands between tags or in an attribute with quotes, never in a tag, `<script>` or `<style>`. */
export function html(texts: TemplateStringsArray, ...values: HtmlValue[]): Html {
  return new Html(texts.reduce((markup, text, i) => markup + toMarkup(values[i - 1]) + text));
}

/** Several pieces with something between them: a text such as `', '`, or html`<br>`. */
export const joinHtml = (parts: ReadonlyArray<HtmlValue>, between: Html | string): Html =>
  html`${parts.map((part, i) => [i > 0 && between, part])}`;

/**
 * Takes a string as finished markup, nothing in it is escaped. Only for what the app brings along: drawings, guides, symbols.
 * Never for anything out of a project, a file, a server or a serial port.
 */
export const rawHtml = (markup: string): Html => new Html(markup);
