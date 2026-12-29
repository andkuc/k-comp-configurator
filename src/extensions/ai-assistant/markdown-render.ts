// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Markdown Renderer for AI Assistant Chat Replies (100% DOM-Free): all that is not Markdown stays text
import { html, joinHtml, type Html } from '../../core/html';

/** Stands in a line for a piece that is finished already. A private character, so it is taken out of the text before. */
const MARK = '\uE000';
const MARKED = new RegExp(`${MARK}(\\d+)${MARK}`);

function renderInline(rawText: string): Html {
  const pieces: Html[] = [];
  const withPieces = (text: string): Html => html`${text.split(MARKED).map((part, i) => (i % 2 ? pieces[Number(part)] : part))}`;
  const takeOut = (text: string, pattern: RegExp, wrap: (inner: Html) => Html): string =>
    text.replace(pattern, (_match, inner: string) => `${MARK}${pieces.push(wrap(withPieces(inner))) - 1}${MARK}`);

  let line = rawText.replaceAll(MARK, '');
  line = takeOut(line, /`([^`\n]+)`/g, (code) => html`<code class="ai-inline-code">${code}</code>`);
  line = takeOut(line, /\*\*([^*]+)\*\*/g, (text) => html`<strong>${text}</strong>`);
  line = takeOut(line, /\*([^*\n]+)\*/g, (text) => html`<em>${text}</em>`);
  return withPieces(line);
}

function renderLines(text: string): Html[] {
  const blocks: Html[] = [];
  let items: Html[] = [];
  const closeList = (): void => {
    if (items.length > 0) blocks.push(html`<ul class="ai-md-list">${items}</ul>`);
    items = [];
  };

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    const item = /^(?:[-*+]|\d+\.)\s+(.+)$/.exec(line);
    if (item) {
      items.push(html`<li>${renderInline(item[1])}</li>`);
      continue;
    }
    closeList();
    if (!line) continue;
    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    if (heading) {
      const title = renderInline(heading[2]);
      blocks.push(heading[1].length < 3 ? html`<h3 class="ai-md-h">${title}</h3>` : html`<h4 class="ai-md-h">${title}</h4>`);
    } else if (line.startsWith('>')) {
      blocks.push(html`<blockquote class="ai-md-quote">${renderInline(line.replace(/^>\s?/, ''))}</blockquote>`);
    } else {
      blocks.push(html`<p class="ai-md-p">${renderInline(line)}</p>`);
    }
  }
  closeList();
  return blocks;
}

function renderCode(lang: string, code: string, copyLabel: string): Html {
  return html`<div class="ai-code-wrap"><div class="ai-code-head"><span>${lang || 'text'}</span><button type="button" class="ai-code-copy" data-ai-copy="${encodeURIComponent(code)}">${copyLabel}</button></div><pre class="ai-code-pre"><code>${code}</code></pre></div>`;
}

export function renderAssistantMarkdown(rawMarkdown: string, copyLabel = 'Copy'): Html {
  // Text, language and code of a block, text, language …
  const parts = String(rawMarkdown || '').replace(/\r\n/g, '\n').split(/```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/);
  const blocks: Html[] = [];
  for (let i = 0; i < parts.length; i += 3) {
    blocks.push(...renderLines(parts[i]));
    if (i + 2 < parts.length) blocks.push(renderCode(parts[i + 1], parts[i + 2].replace(/\n$/, ''), copyLabel));
  }
  return joinHtml(blocks, '\n');
}
