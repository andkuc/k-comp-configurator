// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Structural access to the CSS partials for tests (#90): rules in cascade order instead of regex matches on one file,
// so a rule may move between partials without breaking a test that is about the rule.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface CssRule {
  file: string;
  selector: string;
  body: string;
  /** Enclosing `@media` preludes, outermost first, whitespace-normalised. */
  media: string[];
}

export const STYLES_DIR = resolve(process.cwd(), 'src/styles');
export const readStyle = (file: string): string => readFileSync(resolve(STYLES_DIR, file), 'utf-8');
/** The partials in cascade order, as style.css imports them. */
export const stylePartials = (): string[] =>
  [...readStyle('style.css').matchAll(/@import\s+'\.\/([^']+)'/g)].map((m) => m[1]);

/** Flat list of style rules with their enclosing `@media` blocks; enough for the hand-written partials in src/styles. */
export function cssRules(file: string, css: string): CssRule[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: CssRule[] = [];
  const stack: string[] = [];
  let buf = '';
  for (const ch of src) {
    if (ch === '{') {
      stack.push(buf.trim().replace(/\s+/g, ' '));
      buf = '';
    } else if (ch === '}') {
      const prelude = stack.pop() ?? '';
      if (!prelude.startsWith('@')) {
        rules.push({ file, selector: prelude, body: buf, media: stack.filter((p) => p.startsWith('@media')) });
      }
      buf = '';
    } else if (ch === ';' && (stack.length === 0 || stack[stack.length - 1].startsWith('@'))) {
      buf = '';
    } else {
      buf += ch;
    }
  }
  return rules;
}

/** Every rule of the app stylesheet in cascade order. */
export const cascade = (): CssRule[] => stylePartials().flatMap((f) => cssRules(f, readStyle(f)));
export const selectors = (r: CssRule): string[] => r.selector.split(',').map((s) => s.trim());
/** `{ property: value }` of a rule body (last declaration wins, like the browser). */
export const declarations = (r: CssRule): Record<string, string> =>
  Object.fromEntries(
    r.body
      .split(';')
      .map((d) => [d.slice(0, d.indexOf(':')).trim().toLowerCase(), d.slice(d.indexOf(':') + 1).trim()])
      .filter(([p]) => p.length > 0)
  );
/** Preludes of the top-level blocks of a stylesheet in source order (`@media …`, selectors). */
export function topLevelPreludes(css: string): string[] {
  const preludes: string[] = [];
  let depth = 0;
  let buf = '';
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (ch === '{') {
      if (depth === 0) preludes.push(buf.trim().replace(/\s+/g, ' '));
      depth++;
      buf = '';
    } else if (ch === '}') {
      depth--;
      buf = '';
    } else if (ch === ';' && depth === 0) {
      buf = '';
    } else {
      buf += ch;
    }
  }
  return preludes;
}
