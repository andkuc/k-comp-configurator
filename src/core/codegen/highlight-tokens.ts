// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Colors source code: the C/C++ and the Python highlighter differ only in the pattern and the classes of its groups
import { html, type Html } from '../html';

/** Styled in the panel of the code and in the API cards. */
export type TokenClass = 'tok-com' | 'tok-const' | 'tok-fn' | 'tok-hdr' | 'tok-kw' | 'tok-num' | 'tok-prep' | 'tok-str' | 'tok-type';

/** Group n of the pattern gets class n of the list. What no group matches stays plain text. */
export function highlightTokens(src: string, tokenRe: RegExp, classes: readonly TokenClass[]): Html {
  const parts: Array<Html | string> = [];
  let lastIdx = 0;
  for (const match of src.matchAll(tokenRe)) {
    const cls = classes.find((_, i) => match[i + 1]);
    parts.push(src.slice(lastIdx, match.index), cls ? html`<span class="${cls}">${match[0]}</span>` : match[0]);
    lastIdx = match.index + match[0].length;
  }
  return html`${parts}${src.slice(lastIdx)}`;
}
