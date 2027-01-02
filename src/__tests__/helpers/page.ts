// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The real page for a test: the body of index.html. A page made by hand lacks elements the app relies on (#214).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Puts a fresh copy of the page into the document, without any listener. */
export function showPage(): void {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
  document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '');
}
