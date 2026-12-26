// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Class names in the markup of the sources, and whether a stylesheet has a rule for them or a script reads them (#154, #158).
import ts from 'typescript';
import { selectors, type CssRule } from './css-cascade';
import { bare, lastName, UNKNOWN, walk, type Sources } from './string-values';

export interface MarkupElement {
  /** `''` if the code does not say. */
  tag: string;
  ids: string[];
  /** Names of the attributes. */
  attributes: string[];
  classes: Set<string>;
  /** Classes a script gives to it later. */
  scripted: Set<string>;
}
export interface ClassUse {
  file: string;
  line: number;
  names: string[];
  /** The element, or for a class set by a script every element it can be; null if the code does not say which one. */
  on: MarkupElement[] | null;
}
/** One step of a selector: `tr.row.is-done` of `table > tr.row.is-done`. */
export interface Compound { tag: string; id: string; attributes: string[]; classes: string[] }
export interface Markup {
  uses: ClassUse[];
  elements: { file: string; element: MarkupElement }[];
  /** What scripts look for with `querySelector`, `closest`, `matches` and `classList.contains`. */
  reads: Compound[];
  /** CSS that a file brings itself. */
  styles: Map<string, string>;
  /** Files that write a page of their own, without the stylesheet of the app. */
  pages: Set<string>;
  /** Classes and selectors the scan cannot read; a test keeps this list empty. */
  unread: string[];
}

const GROUP = /:(where|is|not|has)\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/;
const commaList = (s: string): string[] => s.split(/,(?![^(]*\))/).map((x) => x.trim()).filter(Boolean);
/**
 * The steps of a selector, the element itself last. `.x:where(.a, .b)` is `.x.a` and `.x.b`, `:has(…)` gives steps of its own.
 * What stands in `:not(…)` styles nothing, but a script that asks for it does read it (`negated`).
 */
export function steps(selector: string, negated = false): Compound[] {
  const group = GROUP.exec(selector);
  if (group) {
    const [all, kind, inner] = group;
    const rest = (put: string): string => selector.slice(0, group.index) + put + selector.slice(group.index + all.length);
    if (kind === 'has') return [...commaList(inner).flatMap((s) => steps(s, negated)), ...steps(rest(''), negated)];
    if (kind === 'not' && !negated) return steps(rest(''), negated);
    const chosen = commaList(inner).flatMap((s) => {
      const parts = s.split(/[\s>+~]+(?![^(]*\))/).filter(Boolean);
      return [...parts.slice(0, -1).flatMap((p) => steps(p, negated)), ...steps(rest(parts[parts.length - 1].replace(/^[a-z]+(?=\W|$)/i, '')), negated)];
    });
    return kind === 'not' ? [...chosen, ...steps(rest(''), negated)] : chosen;
  }
  return selector.replace(/"[^"]*"|'[^']*'/g, '').split(/[\s>+~]+(?![^[]*\])/).filter(Boolean).map((step) => ({
    tag: step.startsWith(':root') ? 'html' : /^[a-z][\w-]*/i.exec(step)?.[0].toLowerCase() ?? '',
    id: /#([\w\ufffc-]+)/.exec(step)?.[1] ?? '',
    attributes: [...step.matchAll(/\[([\w-]+)/g)].map((m) => m[1]),
    classes: [...step.replace(/\[[^\]]*\]/g, '').matchAll(/\.([a-z][\w\ufffc-]*)/gi)].map((m) => m[1])
  }));
}
/** Steps of selectors by every class they name. */
export type Styled = Map<string, Compound[]>;
export function byClass(...lists: Compound[][]): Styled {
  const out: Styled = new Map();
  for (const c of lists.flat()) for (const name of c.classes) out.get(name)?.push(c) ?? out.set(name, [c]);
  return out;
}
export const compounds = (rules: CssRule[]): Compound[] => rules.flatMap(selectors).flatMap((s) => steps(s));

/** Whether two ids can be the same: `row-${id}` can be `row-7`, but not `col-7`. */
const canBe = (a: string, b: string): boolean => {
  const [x, y] = [a.split(UNKNOWN), b.split(UNKNOWN)];
  if (x.length > 1 && y.length > 1) return x[0].startsWith(y[0]) || y[0].startsWith(x[0]);
  const [open, id] = x.length > 1 ? [x, b] : [y, a];
  return new RegExp(`^${open.map((s) => s.replace(/[^\w-]/g, '\\$&')).join('.*')}$`).test(id);
};
const has = (c: Compound, e: MarkupElement, classes: (name: string) => boolean): boolean =>
  (!c.tag || !e.tag || c.tag === e.tag) && (!c.id || e.ids.some((id) => canBe(id, c.id))) && c.classes.every(classes);

/** Classes of a use that no rule can style: `is-ok` counts only with a rule for it alone or together with what the element has. */
export function withoutRule(use: ClassUse, styled: Styled, others: MarkupElement[]): string[] {
  const fits = (name: string, e: MarkupElement): boolean =>
    !!styled.get(name)?.some((c) => has(c, e, (x) => x === name || e.classes.has(x) || e.scripted.has(x)));
  return use.names.filter((name) => !(use.on ?? others).some((e) => fits(name, e)));
}

/**
 * Every use of a class that has no rule and that no script looks for, as `name (file)`. An element the scan cannot tell can be
 * any of its file, then any of the app. An `isolated` file counts alone: scripts of the app do not know its classes.
 */
export function idleClasses(markup: Markup, styledOf: (file: string) => Styled, isIsolated: (file: string) => boolean = () => false): string[] {
  const all = markup.elements.map((x) => x.element);
  const reads = byClass(markup.reads);
  const byFile = new Map<string, MarkupElement[]>();
  for (const { file, element: e } of markup.elements) byFile.get(file)?.push(e) ?? byFile.set(file, [e]);
  return markup.uses.flatMap((use) => {
    const own = byFile.get(use.file) ?? [];
    let names = withoutRule(use, styledOf(use.file), own);
    if (!isIsolated(use.file)) {
      names = withoutRule({ ...use, names }, reads, own);
      if (!use.on) names = withoutRule({ ...use, names }, styledOf(use.file), all);
    }
    return names.map((name) => `${name} (${use.file})`);
  });
}

/** What a script calls an element: selectors that find it, and elements that it makes. */
interface Target { found: string[]; made: MarkupElement[] }
const HOLE = 0xe000;
const HOLES = String.fromCharCode(HOLE);
const element = (tag: string, classes: string[] = []): MarkupElement => ({ tag, ids: [], attributes: [], classes: new Set(classes), scripted: new Set() });
const words = (s: string): string[] => s.split(/\s+/).filter(Boolean);

/**
 * Reads every way a source gives a class to an element: markup in strings, `className`, `classList`, `setAttribute` and `svgEl`.
 * `html` are files that are markup themselves.
 */
export function scanMarkup(sources: Sources, html: Record<string, string> = {}): Markup {
  const { checker, strings, outline, origins } = sources;
  const out: Markup = { uses: [], elements: [], reads: [], styles: new Map(), pages: new Set(), unread: [] };
  /** The script of an exported page belongs to the file that writes the page. */
  const fileOf = (n: ts.Node): string => n.getSourceFile().fileName.replace(/\.script\.js$/, '');
  const lineOf = (n: ts.Node): number => n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line + 1;
  const unread = (n: ts.Node): void => { out.unread.push(`${fileOf(n)}:${lineOf(n)} ${n.getText().slice(0, 80)}`); };
  const classesOf = (n: ts.Node): string[] => {
    const found = strings(n);
    if (!found) unread(n);
    return [...new Set((found ?? []).flatMap(words))];
  };

  /** What an argument can ask for. If it was passed on, a selector nobody can read is reported where it comes from. */
  const selectorsOf = (n: ts.Expression): string[] => {
    const found = outline(n);
    if (found) return found;
    const given = ts.isIdentifier(bare(n)) ? origins(bare(n)) : null;
    if (given && !given.some((o) => o.each)) return given.flatMap((o) => selectorsOf(o.node));
    if (lastName(n) !== 'localName') unread(n); // the name of a tag is no class
    return [];
  };

  // ---- Markup in strings. `text` has one character of the private use area for every `${…}`.
  const readHtml = (text: string, holes: ts.Expression[], file: string, line: number): void => {
    const fill = (value: string): string[] => words(value).flatMap((word) => [...word].reduce<string[]>((done, ch) => {
      const hole = holes[ch.charCodeAt(0) - HOLE];
      if (hole && !strings(hole)) unread(hole);
      return done.flatMap((d) => (hole ? strings(hole) ?? [] : [ch]).map((v) => d + v));
    }, [''])).flatMap(words);
    if (/<!DOCTYPE html/i.test(text) && holes.length > 0) out.pages.add(file);
    for (const [, css] of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) out.styles.set(file, `${out.styles.get(file) ?? ''}${css}`);
    const rest = text.replace(/<([a-z][\w-]*)((?:[^<>"]|"[^"]*")*)/gi, (_all, tag: string, attributes: string) => {
      const value = (name: string): string | undefined => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1];
      const e = element(tag.toLowerCase(), fill(value('class') ?? ''));
      const id = value('id');
      if (id) e.ids.push(id.replace(/[\ue000-\uefff]/g, UNKNOWN));
      e.attributes.push(...[...attributes.replace(/"[^"]*"/g, '').matchAll(/[a-z][\w:-]*|[\ue000-\uefff]/gi)].map((m) => (m[0] < HOLES ? m[0] : UNKNOWN)));
      out.elements.push({ file, element: e });
      if (e.classes.size > 0) out.uses.push({ file, line, names: [...e.classes], on: [e] });
      return attributes.replace(/\bclass="[^"]*"/, '');
    });
    // An attribute that is put into a tag elsewhere: `${on ? 'class="is-on"' : ''}`.
    for (const m of rest.matchAll(/\bclass="([^"]*)("?)/g)) {
      if (!m[2]) out.unread.push(`${file}:${line} class attribute without an end: ${m[0].slice(0, 60)}`);
      const e = element('', fill(m[1]));
      out.elements.push({ file, element: e });
      out.uses.push({ file, line, names: [...e.classes], on: [e] });
    }
  };

  // ---- Elements that scripts find or make.
  const made = new Map<ts.CallExpression, MarkupElement>();
  const make = (call: ts.CallExpression): MarkupElement => {
    if (!made.has(call)) {
      const e = element(strings(call.arguments[/NS$/.test(lastName(call)) ? 1 : 0])?.[0] ?? '');
      e.attributes.push(UNKNOWN);
      made.set(call, e);
      out.elements.push({ file: fileOf(call), element: e });
    }
    return made.get(call)!;
  };
  const both = (list: (Target | null)[]): Target | null =>
    list.includes(null) ? null : { found: list.flatMap((t) => t!.found), made: list.flatMap((t) => t!.made) };
  const busy = new Set<ts.Node>();
  const target = (at: ts.Expression): Target | null => {
    const node = bare(at);
    if (busy.has(node)) return { found: [], made: [] };
    busy.add(node);
    const found = targetOf(node);
    busy.delete(node);
    return found;
  };
  const query = (argument: ts.Expression, prefix = ''): Target | null => {
    const found = outline(argument);
    return found && { found: found.map((s) => prefix + s), made: [] };
  };
  const targetOfCall = (node: ts.CallExpression): Target | null => {
    const [first] = node.arguments;
    const name = lastName(node);
    if (/^(?:querySelector(?:All)?|closest)$/.test(name)) return query(first);
    if (name === 'getElementById') return query(first, '#');
    if (/^createElement(?:NS)?$|^(?:createS|s)vgEl$/.test(name)) return { found: [], made: [make(node)] };
    if (name === 'from' || name === 'appendChild') return target(first);
    if (name === 'filter' && ts.isPropertyAccessExpression(node.expression)) return target(node.expression.expression);
    const fn = sources.calledFunction(node);
    if (!fn) return null;
    return both(sources.returnsOf(fn).map((r) => {
      // `const one = (selector) => root.querySelector(selector)`: the selector of this call, not of every call.
      let inner = bare(r);
      while (ts.isCallExpression(inner) && lastName(inner) === 'from') inner = bare(inner.arguments[0]);
      const passed = ts.isCallExpression(inner) && /^querySelector(?:All)?$/.test(lastName(inner)) ? inner.arguments[0] : undefined;
      const index = passed ? fn.parameters.findIndex((p) => p === sources.declarationOf(passed)) : -1;
      return index >= 0 && node.arguments[index] ? query(node.arguments[index]) : target(r);
    }));
  };
  const targetOf = (node: ts.Expression): Target | null => {
    if (node.kind === ts.SyntaxKind.NullKeyword) return { found: [], made: [] };
    if (ts.isConditionalExpression(node)) return both([target(node.whenTrue), target(node.whenFalse)]);
    if (ts.isBinaryExpression(node)) return both([target(node.left), target(node.right)]);
    if (ts.isArrayLiteralExpression(node)) return both(node.elements.map((e) => target(ts.isSpreadElement(e) ? e.expression : e)));
    if (node.getText() === 'document.body') return { found: ['body'], made: [] };
    if (node.getText() === 'document.documentElement') return { found: ['html'], made: [] };
    if (ts.isCallExpression(node)) return targetOfCall(node);
    return both(origins(node)?.map((o) => target(o.node)) ?? [null]);
  };

  // ---- Classes that scripts set and ask for.
  const later: { n: ts.Node; names: string[]; at: ts.Expression; replaces: boolean }[] = [];
  const isElement = (n: ts.Expression): boolean => {
    const type = checker.getTypeAtLocation(n);
    return !!(type.flags & ts.TypeFlags.Any) || !!checker.getNonNullableType(type).getProperty('classList');
  };
  const readAssignment = (n: ts.BinaryExpression): void => {
    if (!ts.isPropertyAccessExpression(n.left) || !isElement(n.left.expression)) return;
    const [on, name] = [n.left.expression, n.left.name.text];
    if (name === 'className') later.push({ n, names: classesOf(n.right), at: on, replaces: true });
    if (name === 'id') target(on)?.made.forEach((e) => e.ids.push(...(outline(n.right) ?? [])));
    if (name === 'textContent' && target(on)?.made.some((e) => e.tag === 'style')) out.styles.set(fileOf(n), (strings(n.right) ?? []).join(''));
  };
  const readCall = (n: ts.CallExpression): void => {
    const name = lastName(n);
    const on = ts.isPropertyAccessExpression(n.expression) ? n.expression.expression : null;
    if (/^(?:querySelector(?:All)?|closest|matches)$/.test(name) && on) out.reads.push(...selectorsOf(n.arguments[0]).flatMap(commaList).flatMap((s) => steps(s, true)));
    if (name === 'setAttribute' && on && strings(n.arguments[0])?.includes('class')) later.push({ n, names: classesOf(n.arguments[1]), at: on, replaces: true });
    if (!on || !ts.isPropertyAccessExpression(on) || on.name.text !== 'classList') return;
    if (name === 'contains') {
      const asked = target(on.expression)?.found.flatMap(commaList).map((s) => steps(s).pop()!) ?? [];
      const classes = selectorsOf(n.arguments[0]);
      out.reads.push(...(asked.length > 0 ? asked : [{ tag: '', id: '', attributes: [], classes: [] }]).map((c) => ({ ...c, classes: [...c.classes, ...classes] })));
    } else {
      later.push({ n, names: (name === 'toggle' ? [n.arguments[0]] : [...n.arguments]).flatMap(classesOf), at: on.expression, replaces: false });
    }
  };
  /** `{ class: 'x' }` of `svgEl('g', { class: 'x' })`. */
  const readProperty = (n: ts.PropertyAssignment): void => {
    if (n.name.getText().replace(/'/g, '') !== 'class') return;
    let call: ts.Node = n.parent;
    while (!ts.isCallExpression(call) && !ts.isStatement(call)) call = call.parent;
    const e = ts.isCallExpression(call) && /vgEl$/.test(lastName(call)) ? make(call) : element('');
    const names = classesOf(n.initializer);
    names.forEach((c) => e.classes.add(c));
    out.uses.push({ file: fileOf(n), line: lineOf(n), names, on: [e] });
  };

  for (const [file, text] of Object.entries(html)) readHtml(text, [], file, 0);
  for (const source of sources.files) {
    walk(source, (n) => {
      if (ts.isStringLiteralLike(n) && n.text.includes('<')) readHtml(n.text, [], fileOf(n), lineOf(n));
      else if (ts.isStringLiteralLike(n) && n.text.includes('class="')) readHtml(n.text, [], fileOf(n), lineOf(n));
      else if (ts.isTemplateExpression(n)) {
        const text = n.head.text + n.templateSpans.map((s, i) => String.fromCharCode(HOLE + i) + s.literal.text).join('');
        if (/<|class="/.test(text)) readHtml(text, n.templateSpans.map((s) => s.expression), fileOf(n), lineOf(n));
      } else if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken) readAssignment(n);
      else if (ts.isPropertyAssignment(n)) readProperty(n);
      else if (ts.isCallExpression(n)) readCall(n);
    });
  }

  // Now every element is known, so that a script can find them.
  const matching = (selector: string): MarkupElement[] => {
    const last = steps(selector).pop();
    if (!last) return [];
    const found = out.elements.map((x) => x.element)
      .filter((e) => last.attributes.every((a) => e.attributes.includes(a) || e.attributes.includes(UNKNOWN)) && has(last, e, (c) => e.classes.has(c) || e.scripted.has(c)));
    // An element that has this id beats those that only might have it.
    const named = last.id ? found.filter((e) => e.ids.includes(last.id)) : [];
    return named.length > 0 ? named : found;
  };
  const found = later.map(({ n, names, at, replaces }) => {
    const t = target(at);
    const on = t && [...t.made, ...[...new Set(t.found.flatMap(commaList))].flatMap(matching)];
    on?.forEach((e) => names.forEach((c) => e.scripted.add(c)));
    return { n, names, on: on && on.length > 0 ? on : null, replaces };
  });
  for (const { n, names, on, replaces } of found) {
    const whole = (e: MarkupElement): MarkupElement => ({ ...e, classes: new Set(names) });
    out.uses.push({ file: fileOf(n), line: lineOf(n), names, on: replaces ? (on ?? [element('')]).map(whole) : on });
  }
  // `contains('is-' + side)` asks for every class that begins like this.
  const names = [...new Set(out.elements.flatMap(({ element: e }) => [...e.classes, ...e.scripted]))];
  out.reads = [...new Map(out.reads.map((c) => [JSON.stringify(c), c])).values()].flatMap((c) => {
    const open = c.classes.find((x) => x.includes(UNKNOWN));
    return open ? names.filter((x) => x.startsWith(open.split(UNKNOWN)[0])).map((x) => ({ ...c, classes: c.classes.map((y) => (y === open ? x : y)) })) : [c];
  });
  return out;
}
