// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency, XSS-Safe Markdown-to-HTML Renderer for AI Assistant Chat Replies (100% DOM-Free)

function escapeHtmlSafe(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInline(rawText: string): string {
  const inlineCode: string[] = [];
  let s = escapeHtmlSafe(rawText);

  s = s.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const idx = inlineCode.length;
    inlineCode.push(`<code class="ai-inline-code">${code}</code>`);
    return `@@IC_${idx}@@`;
  });

  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  s = s.replace(/@@IC_(\d+)@@/g, (_m, idx: string) => inlineCode[Number(idx)] || '');
  return s;
}

export function renderAssistantMarkdown(rawMarkdown: string, copyLabel = 'Copy'): string {
  const src = String(rawMarkdown || '').replace(/\r\n/g, '\n');
  const fencedBlocks: string[] = [];

  const withPlaceholders = src.replace(/```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g, (_m, lang: string, body: string) => {
    const idx = fencedBlocks.length;
    const cleanLang = escapeHtmlSafe((lang || 'text').trim());
    const cleanCode = escapeHtmlSafe(body.replace(/\n$/, ''));
    const encoded = encodeURIComponent(body.replace(/\n$/, ''));
    fencedBlocks.push(
      `<div class="ai-code-wrap">` +
        `<div class="ai-code-head"><span class="ai-code-lang">${cleanLang}</span>` +
        `<button type="button" class="ai-code-copy" data-ai-copy="${encoded}">${escapeHtmlSafe(copyLabel)}</button></div>` +
        `<pre class="ai-code-pre"><code>${cleanCode}</code></pre>` +
      `</div>`
    );
    return `\n@@FB_${idx}@@\n`;
  });

  const lines = withPlaceholders.split('\n');
  const htmlParts: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      htmlParts.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    const fbMatch = line.match(/^@@FB_(\d+)@@$/);
    if (fbMatch) {
      closeList();
      htmlParts.push(fencedBlocks[Number(fbMatch[1])] || '');
      continue;
    }
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      closeList();
      const level = Math.min(4, Math.max(3, hMatch[1].length + 1));
      htmlParts.push(`<h${level} class="ai-md-h">${renderInline(hMatch[2])}</h${level}>`);
      continue;
    }
    const liMatch = line.match(/^[-*+]\s+(.+)$/) || line.match(/^\d+\.\s+(.+)$/);
    if (liMatch) {
      if (!inList) {
        htmlParts.push('<ul class="ai-md-list">');
        inList = true;
      }
      htmlParts.push(`<li>${renderInline(liMatch[1])}</li>`);
      continue;
    }
    if (line.startsWith('&gt;') || line.startsWith('>')) {
      closeList();
      htmlParts.push(`<blockquote class="ai-md-quote">${renderInline(line.replace(/^>\s?/, ''))}</blockquote>`);
      continue;
    }
    closeList();
    htmlParts.push(`<p class="ai-md-p">${renderInline(line)}</p>`);
  }
  closeList();

  return htmlParts.join('\n');
}
