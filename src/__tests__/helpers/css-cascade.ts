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
  /** Enclosing `@container <name> (…)` preludes, outermost first (#92). */
  container: string[];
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
        rules.push({
          file, selector: prelude, body: buf,
          media: stack.filter((p) => p.startsWith('@media')),
          container: stack.filter((p) => p.startsWith('@container'))
        });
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
/** Selectors of a rule; a comma inside `:where(…)` does not separate them. */
export const selectors = (r: CssRule): string[] => r.selector.split(/,(?![^()]*\))/).map((s) => s.trim());
const parsedBodies = new WeakMap<CssRule, Record<string, string>>();
/** `{ property: value }` of a rule body (last declaration wins, like the browser), parsed once per rule. */
export const declarations = (r: CssRule): Record<string, string> => {
  const known = parsedBodies.get(r);
  if (known) return known;
  const parsed = Object.fromEntries(
    r.body
      .split(';')
      .map((d) => [d.slice(0, d.indexOf(':')).trim().toLowerCase(), d.slice(d.indexOf(':') + 1).trim()])
      .filter(([p]) => p.length > 0)
  );
  parsedBodies.set(r, parsed);
  return parsed;
};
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

/** [ids, classes + attributes + pseudo-classes, types]; enough for the hand-written partials. `:where(…)` counts nothing. */
export function specificity(selector: string): [number, number, number] {
  const s = selector.replace(/::[\w-]+/g, '').replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '');
  const ids = s.match(/#[\w-]+/g)?.length ?? 0;
  const classes =
    (s.match(/\.[\w-]+/g)?.length ?? 0) +
    (s.match(/\[[^\]]*\]/g)?.length ?? 0) +
    (s.match(/:(?!not\(|is\(|has\(|where\()[\w-]+/g)?.length ?? 0);
  const types = s.replace(/\[[^\]]*\]|[#.:][\w-]+/g, ' ').match(/(^|[\s>+~(])[a-z][\w-]*/gi)?.length ?? 0;
  return [ids, classes, types];
}
export const beats = (a: [number, number, number], b: [number, number, number]): number =>
  a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** One element of the page as the cascade sees it: simple selectors of the element and of all its ancestors. */
export interface CssElement {
  subject: Set<string>;
  ancestors: Set<string>;
}
/** `#id`, `.class`, `[attr]`, `:pseudo`, `tag` and `*` of one compound selector. */
const simples = (compound: string): string[] =>
  compound.match(/#[\w-]+|\.[\w-]+|\[[^\]]*\]|::?[\w-]+(?:\([^)]*\))?|^[a-z][\w-]*|\*/gi) ?? [];
/** `'html body[data-workspace="device"] div.dev-workspace-shell'`: compounds from the root down to the element. */
export const element = (chain: string): CssElement => {
  const parts = chain.trim().split(/\s+/);
  return { subject: new Set(simples(parts.pop() ?? '')), ancestors: new Set(parts.flatMap(simples)) };
};
/** Combinators are ignored (descendant ≈ child); `:not(.x)` and `:not([x])` are evaluated, `:root` is `html`, state pseudo-classes never match. */
const matchesElement = (selector: string, el: CssElement): boolean => {
  const compounds = selector.trim().split(/\s*[>+~]\s*|\s+/).filter(Boolean);
  const subject = compounds.pop() ?? '';
  const within = (compound: string, pool: Set<string>): boolean => {
    const parts = simples(compound);
    return parts.length > 0 && parts.every((p) => {
      const negated = /^:not\(([.#][\w-]+|\[[^\]]*\])\)$/.exec(p)?.[1];
      return p === '*' || (p === ':root' && pool.has('html')) || (negated ? !pool.has(negated) : !p.startsWith(':') && pool.has(p));
    });
  };
  return within(subject, el.subject) && compounds.every((c) => within(c, el.ancestors));
};
/** Window and pointer a rule is tested against; the default height is a phone in portrait or anything taller. */
export interface CssViewport {
  height?: number;
  coarse?: boolean;
  /** Widths of the named containers around the element; `@container` rules of any other container do not apply. */
  containers?: Record<string, number>;
}
const containerApplies = (prelude: string, containers: Record<string, number> = {}): boolean => {
  const [, name, limit, px] = /^@container ([\w-]+) \((max|min)-width: (\d+)px\)$/.exec(prelude) ?? [];
  if (!name) throw new Error(`name the container and use one max-width or min-width: ${prelude}`);
  if (!(name in containers)) return false;
  return limit === 'max' ? containers[name] <= Number(px) : containers[name] >= Number(px);
};
/** Media blocks in src/styles only test sizes, the pointer, print and reduced motion (default: no preference). */
export const mediaAppliesAt = (prelude: string, width: number, { height = 900, coarse = false }: CssViewport = {}): boolean =>
  prelude.split(',').some((query) => {
    const limits = (feature: string): number[] => [...query.matchAll(new RegExp(`${feature}:\\s*(\\d+)px`, 'g'))].map((m) => Number(m[1]));
    return (
      !/print|prefers-/.test(query) &&
      (coarse || !/pointer:\s*coarse/.test(query)) &&
      (!coarse || !/pointer:\s*fine/.test(query)) &&
      limits('max-width').every((px) => width <= px) &&
      limits('min-width').every((px) => width >= px) &&
      limits('max-height').every((px) => height <= px)
    );
  });
const SHORTHANDS: Record<string, string[]> = {
  overflow: ['overflow-x', 'overflow-y'],
  flex: ['flex-grow', 'flex-shrink', 'flex-basis'],
  inset: ['top', 'right', 'bottom', 'left'],
  border: ['border-width', 'border-style', 'border-color']
};
let parsedCascade: CssRule[] | null = null;
/** The value that wins `prop` for `el` at a viewport `width` (specificity, then source order), or null. */
export function valueAt(el: CssElement, prop: string, width: number, viewport: CssViewport = {}): string | null {
  parsedCascade ??= cascade();
  let best: { value: string; spec: [number, number, number] } | null = null;
  for (const rule of parsedCascade) {
    // The cheapest question first: few rules set the property at all.
    const decl = declarations(rule);
    const hit = Object.keys(decl).filter((p) => p === prop || SHORTHANDS[p]?.includes(prop)).pop();
    if (!hit) continue;
    if (!rule.media.every((m) => mediaAppliesAt(m, width, viewport))) continue;
    if (!rule.container.every((c) => containerApplies(c, viewport.containers))) continue;
    for (const selector of selectors(rule).filter((s) => matchesElement(s, el))) {
      const spec = specificity(selector);
      // Rules come in cascade order, so an equally specific later rule wins.
      if (!best || beats(spec, best.spec) >= 0) best = { value: decl[hit], spec };
    }
  }
  return best?.value ?? null;
}
