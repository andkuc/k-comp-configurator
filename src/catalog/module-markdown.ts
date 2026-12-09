// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency, DOM-Free XSS-Safe Markdown-to-HTML Renderer for catalog/modules/<id>/guide.<lang>.md
import type { LocalizedDocSection, LocalizedPhysicsGuide, ModuleGuideDoc } from '../types';

function escapeHtmlSafe(str: string): string {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderInlineMarkdown(raw: string): string {
  const inlineCodes: string[] = [];
  let s = escapeHtmlSafe(raw);
  s = s.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const idx = inlineCodes.length;
    inlineCodes.push(`<code>${code}</code>`);
    return `@@IC_${idx}@@`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  s = s.replace(/@@IC_(\d+)@@/g, (_m, idx: string) => inlineCodes[Number(idx)] || '');
  return s;
}

export function renderGuideMarkdownToSafeHtml(markdown: string): string {
  const src = String(markdown || '').replace(/\r\n/g, '\n').trim();
  if (!src) return '';

  const lines = src.split('\n');
  const out: string[] = [];
  let listTag: 'ul' | 'ol' | null = null;
  let paraBuf: string[] = [];

  const flushPara = (): void => {
    if (!paraBuf.length) return;
    out.push(`<p>${renderInlineMarkdown(paraBuf.join(' '))}</p>`);
    paraBuf = [];
  };
  const closeList = (): void => {
    if (!listTag) return;
    out.push(`</${listTag}>`);
    listTag = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      flushPara();
      closeList();
      continue;
    }

    if (line.startsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
      flushPara();
      closeList();
      const splitRow = (r: string): string[] =>
        r.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => renderInlineMarkdown(c.trim()));
      const headers = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(splitRow(lines[i].trim()));
        i++;
      }
      i--;
      const thead = `<thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>`;
      const tbody = rows.length
        ? `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody>`
        : '';
      out.push(`<table>${thead}${tbody}</table>`);
      continue;
    }

    const hMatch = line.match(/^(#{3,4})\s+(.+)$/);
    if (hMatch) {
      flushPara();
      closeList();
      out.push(`<h4>${renderInlineMarkdown(hMatch[2])}</h4>`);
      continue;
    }

    const ulMatch = line.match(/^[-*+]\s+(.+)$/);
    if (ulMatch) {
      flushPara();
      if (listTag !== 'ul') {
        closeList();
        out.push('<ul>');
        listTag = 'ul';
      }
      out.push(`<li>${renderInlineMarkdown(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = line.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      flushPara();
      if (listTag !== 'ol') {
        closeList();
        out.push('<ol>');
        listTag = 'ol';
      }
      out.push(`<li>${renderInlineMarkdown(olMatch[1])}</li>`);
      continue;
    }

    closeList();
    paraBuf.push(line);
  }
  flushPara();
  closeList();
  return out.join('\n');
}

export function moduleGuideToPhysicsGuide(guide: ModuleGuideDoc): LocalizedPhysicsGuide {
  const electricalSections: LocalizedDocSection[] | undefined = guide.principleSections.length
    ? guide.principleSections.map((sec) => ({
        ...(sec.id ? { id: sec.id } : {}),
        title: sec.title,
        bodyHtml: renderGuideMarkdownToSafeHtml(sec.markdown)
      }))
    : (guide.principleMarkdown.trim()
        ? [{ id: 'electrical', title: '', bodyHtml: renderGuideMarkdownToSafeHtml(guide.principleMarkdown) }]
        : undefined);

  return {
    ...(guide.summary ? { summary: guide.summary } : {}),
    ...(guide.ideas.length ? { ideas: guide.ideas } : {}),
    electrical: guide.principleMarkdown.replace(/\s+/g, ' ').trim(),
    ...(electricalSections ? { electricalSections } : {}),
    flowDir: guide.flowDir,
    flow: guide.flow,
    ...(guide.flowNote ? { flowNote: guide.flowNote } : {}),
    ...(guide.hardwarePitfalls.length ? { hardwarePitfalls: guide.hardwarePitfalls } : {})
  };
}
