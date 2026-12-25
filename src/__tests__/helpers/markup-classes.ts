// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Class names in the markup of a TypeScript source, and whether a stylesheet has a rule for them (#154).
import { selectors, type CssRule } from './css-cascade';

export interface ClassUse {
  /** The class attribute as written, for messages. */
  source: string;
  /** Every class the element can get. */
  classes: string[];
  /** Set by script on an element whose other classes this place does not show. */
  scripted: boolean;
}

const LITERAL = /'([^']*)'|"([^"]*)"/g;
/** String literals an expression can return; the ones it only compares with do not count. */
const results = (expression: string): string[] =>
  [...expression.replace(/[=!]==?\s*(?:'[^']*'|"[^"]*")/g, '').matchAll(LITERAL)].map((m) => m[1] ?? m[2]);

/** The value of `class="…"` from `start`; a quote inside `${…}` does not end it. */
function attributeAt(source: string, start: number): string {
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    if (source[i] === '{' && (depth > 0 || source[i - 1] === '$')) depth++;
    else if (source[i] === '}' && depth > 0) depth--;
    else if (source[i] === '"' && depth === 0) return source.slice(start, i);
  }
  throw new Error(`class attribute without an end: ${source.slice(start, start + 60)}`);
}

/**
 * Every class attribute, `className` and `classList` call of a source. `${a ? 'x' : ''}` gives `x`, and a name is looked up
 * in its `const`. `composed` lists the values of names built from data, such as `is-${m.role}`; anything else throws.
 */
export function classUses(source: string, composed: Record<string, readonly string[]> = {}): ClassUse[] {
  const resolve = (attribute: string): string[] => {
    const parts = attribute.match(/(?:\$\{[^{}]*\}|[^\s$])+/g) ?? [];
    return parts.flatMap((part) => {
      if (composed[part]) return composed[part];
      if (!part.includes('${')) return [part];
      const expression = /^\$\{([^{}]*)\}$/.exec(part)?.[1].trim();
      const constant = expression && /^\w+$/.test(expression) ? new RegExp(`const ${expression} = ([^;]*);`).exec(source)?.[1] : expression;
      const found = constant ? results(constant) : [];
      if (found.length === 0) throw new Error(`which classes does ${part} give? List them as composed.`);
      return found.flatMap((f) => f.split(/\s+/)).filter(Boolean);
    });
  };
  const attributes = [...source.matchAll(/\bclass="/g)].map((m) => attributeAt(source, m.index + m[0].length));
  const names = [...source.matchAll(/\.className = '([^']*)'/g)].map((m) => m[1]);
  const scripted = [...source.matchAll(/\.classList\.(?:add|remove|toggle)\(([^)]*)/g)].map((m) => m[1]);
  return [
    ...[...attributes, ...names].map((a) => ({ source: a, classes: resolve(a), scripted: false })),
    ...scripted.map((s) => ({ source: s, classes: results(s), scripted: true }))
  ];
}

/** The classes of every compound selector: `.a.is-on > .b` gives [a, is-on] and [b]; `:where(.x, .y)` is one of them each. */
export function compounds(rules: CssRule[]): string[][] {
  const classesOf = (s: string): string[] => [...s.matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]);
  return rules.flatMap(selectors)
    .flatMap((s) => s.replace(/:not\([^)]*\)|\[[^\]]*\]/g, '').split(/[\s>+~]+(?![^()]*\))/))
    .flatMap((compound) => {
      const group = /:(?:where|is)\(([^)]*)\)/.exec(compound);
      const own = classesOf(compound.replace(group?.[0] ?? '', ''));
      return (group ? group[1].split(',') : ['']).map((choice) => [...own, ...classesOf(choice)]);
    })
    .filter((c) => c.length > 0);
}

/** Classes no rule can style: `is-ok` counts only with a rule for it alone or together with other classes of the element. */
export function withoutRule(uses: ClassUse[], styled: string[][]): string[] {
  const inFile = new Set(uses.flatMap((u) => u.classes));
  return [...new Set(uses.flatMap(({ classes, scripted }) => {
    const element = scripted ? inFile : new Set(classes);
    return classes.filter((name) => !styled.some((c) => c.includes(name) && c.every((other) => element.has(other))));
  }))];
}
