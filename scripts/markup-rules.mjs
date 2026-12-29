// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// [MARKUP] rules for check-boundaries.mjs (#211): markup is written with html`…` and gets into the page through setHtml(), so
// every text in it is escaped. What goes past that is counted per file and may only shrink; a value in a place where escaping
// does not help is an error everywhere. Unit-tested in markup-rules.test.mjs.
import ts from 'typescript';
import { CODE_IN_MARKUP } from './policy-rules.mjs';

/**
 * Files that go past html`…` and setHtml(). Numbers may only shrink and no entry may be added; a renamed or moved file takes its
 * entry along. None of them puts a text of a project into markup by hand.
 * - `writes`: markup put into the page directly (innerHTML, insertAdjacentHTML, document.write …). Emptying with `''` is free.
 * - `values`: `${…}` in ordinary strings with markup, where nothing escapes by itself.
 * - `raw`: uses of rawHtml(), and casts to `Html`.
 * - `code`: strings with a script in their markup, which the policy of the page (index.html) does not run. The iBOM is a page of its
 *   own with a policy of its own.
 */
export const MARKUP_BASELINE = {
  'src/catalog/module-markdown.ts': { values: 12 },
  'src/core/shield/export/ibom.ts': { code: 1 },
  'src/i18n/index.ts': { writes: 3, values: 4 },
  'src/ui/api-browser.ts': { writes: 2, values: 88 },
  'src/ui/api-compat-badge.ts': { values: 5 },
  'src/ui/component-art.ts': { writes: 1 },
  'src/ui/inspector/catalog-panel.ts': { writes: 2, values: 49 },
  'src/ui/markup.ts': { writes: 2, raw: 1 },
  'src/ui/modals/about.ts': { writes: 1, values: 15 },
  'src/ui/modals/info-sections.ts': { raw: 3 },
  'src/ui/modals/svg-library.ts': { writes: 1, values: 6 },
  'src/ui/patterns/diagram-primitives.ts': { values: 32 },
  'src/ui/patterns/diagrams-core.ts': { values: 104 },
  'src/ui/patterns/diagrams-signal-hw.ts': { values: 48 },
  'src/ui/patterns/guide-modal.ts': { writes: 3, values: 61 },
  'src/ui/project-actions.ts': { writes: 1, values: 1 },
  'src/ui/topbar-chrome.ts': { writes: 2, values: 6 },
  'src/ui/workbench/board-layer.ts': { writes: 1 },
  'src/ui/workbench/svg-export.ts': { writes: 1 },
  'src/workspaces/mobile-nav.ts': { writes: 2, values: 8 },
  'src/workspaces/shell.ts': { writes: 3, values: 12 },
  'src/workspaces/views/device/device-flash-info-modal.ts': { writes: 1, values: 30 },
  'src/workspaces/views/device/device-shell-template.ts': { values: 118 },
  'src/workspaces/views/device-view.ts': { writes: 2, values: 1 },
  'src/workspaces/views/shield/export-panel.ts': { writes: 1 }
};

/** Properties and methods that take a string as markup. `write` and `writeln` count on a document only. */
const MARKUP_PROPERTIES = new Set(['innerHTML', 'outerHTML', 'srcdoc']);
const MARKUP_METHODS = new Set(['insertAdjacentHTML', 'createContextualFragment', 'parseFromString', 'setHTMLUnsafe', 'parseHTMLUnsafe']);
const DOCUMENT_METHODS = new Set(['write', 'writeln']);

/** A closing tag, a tag with an attribute, or one that ends itself. Not `<name>` alone: that is a placeholder in a message. */
const HAS_TAG = /<\/[a-z][\w:-]*\s*>|<[a-z][\w:-]*\s[^<>]*=|<[a-z][^<>]*\/>|<[bh]r>/i;

const WHAT_TO_DO = {
  writes: ['writes markup into the page directly', 'use setHtml() or appendHtml() of src/ui/markup.ts'],
  values: ['puts values into markup in ordinary strings', 'use html`…` of src/core/html.ts, which escapes by itself'],
  raw: ['declares strings to be finished markup', 'use html`…`; rawHtml() is only for markup that comes with the app'],
  code: ['has a script in its markup, which the policy of the page does not run', 'use addEventListener()']
};
const KINDS = Object.keys(WHAT_TO_DO);

const K = ts.SyntaxKind;
const nameOf = (node) => (ts.isPropertyAccessExpression(node) ? node.name.text
  : ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : null);
const isAssignment = (node) => ts.isBinaryExpression(node)
  && node.operatorToken.kind >= K.FirstAssignment && node.operatorToken.kind <= K.LastAssignment;

/** Whether a node puts a string into the page as markup. */
function isDirectWrite(node, checker) {
  if (isAssignment(node)) {
    const empties = node.operatorToken.kind === K.EqualsToken && ts.isStringLiteralLike(node.right) && node.right.text === '';
    return MARKUP_PROPERTIES.has(nameOf(node.left)) && !empties;
  }
  // Object.assign(el, { innerHTML: … })
  if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) return MARKUP_PROPERTIES.has(node.name.text);
  if (!ts.isCallExpression(node)) return false;
  const method = nameOf(node.expression);
  if (method === 'setAttribute') {
    const [name] = node.arguments;
    return ts.isStringLiteralLike(name) && /^(?:on|srcdoc$)/i.test(name.text);
  }
  if (DOCUMENT_METHODS.has(method)) return checker.getTypeAtLocation(node.expression.expression).symbol?.name === 'Document';
  return MARKUP_METHODS.has(method);
}

/** Whether a node takes a string for finished markup: rawHtml(…), rawHtml handed on or imported by another name, `… as Html`. */
function isRaw(node) {
  if (ts.isAsExpression(node)) return node.type.getText() === 'Html';
  if (!ts.isIdentifier(node) || node.text !== 'rawHtml') return false;
  const isPlainImport = ts.isImportSpecifier(node.parent) && !node.parent.propertyName;
  const isDeclaration = ts.isVariableDeclaration(node.parent) && node.parent.name === node;
  return !isPlainImport && !isDeclaration;
}

const textsOf = (template) => (ts.isTemplateExpression(template) ? [template.head.text, ...template.templateSpans.map((span) => span.literal.text)] : [template.text]);

/** The values that an ordinary string puts between its markup: `<b>${name}</b>` or '<b>' + name. */
function valuesInString(node) {
  if (ts.isTemplateExpression(node) && !ts.isTaggedTemplateExpression(node.parent)) {
    return HAS_TAG.test(textsOf(node).join('…')) ? node.templateSpans.map((span) => span.expression) : [];
  }
  const isSum = ts.isBinaryExpression(node) && node.operatorToken.kind === K.PlusToken;
  return isSum && [node.left, node.right].some((side) => ts.isStringLiteralLike(side) && HAS_TAG.test(side.text)) ? [node] : [];
}

/** Whether a string has a script in its markup: an element, onclick="…" or javascript: */
const hasCode = (node) => (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) && CODE_IN_MARKUP.test(textsOf(node).join('…'));

/**
 * Where each value of a template stands: `text`, `quotes` (of an attribute), `tag` (outside of quotes), `unquoted` (right after
 * `=`), `name` (of a tag), `handler` (in the quotes of onclick="…"), `comment`, `script` or `style`.
 */
export function placesOfValues(texts) {
  const all = texts.join('');
  // Without any tag, but with an attribute: a piece that another template puts into a tag
  let place = !all.includes('<') && /[\w-]="/.test(all) ? 'tag' : 'text';
  let tag = '';
  let quote = '';
  const next = {
    text(rest) {
      const start = /^(?:<!--|<\/?([a-z][\w:-]*)?)/i.exec(rest);
      if (!start) return 1;
      place = start[0] === '<!--' ? 'comment' : start[1] || rest.length === start[0].length ? 'tag' : 'text';
      tag = start[0].startsWith('</') ? '' : (start[1] ?? '').toLowerCase();
      return start[0].length;
    },
    tag(rest) {
      const named = /^([\w:@-]+)\s*=\s*(["'])/.exec(rest);
      if (named) {
        quote = named[2];
        place = /^on/i.test(named[1]) ? 'handler' : 'quotes';
        return named[0].length;
      }
      if (rest[0] === '>') place = tag === 'script' || tag === 'style' ? tag : 'text';
      return /^[\w:@-]+/.exec(rest)?.[0].length ?? 1;
    },
    quotes(rest) {
      if (rest[0] === quote) place = 'tag';
      return 1;
    },
    handler: (rest) => next.quotes(rest),
    comment(rest) {
      if (!rest.startsWith('-->')) return 1;
      place = 'text';
      return 3;
    },
    script: (rest) => endOf(rest, '</script'),
    style: (rest) => endOf(rest, '</style')
  };
  const endOf = (rest, end) => {
    if (!rest.toLowerCase().startsWith(end)) return 1;
    place = 'tag';
    tag = '';
    return end.length;
  };
  return texts.slice(0, -1).map((text) => {
    for (let at = 0; at < text.length;) at += next[place](text.slice(at));
    if (place === 'tag' && /=\s*$/.test(text)) return 'unquoted';
    return place === 'tag' && /<\/?$/.test(text) ? 'name' : place;
  });
}

const isHtml = (type) => type.symbol?.name === 'Html';
const membersOf = (type, checker) => (type.isUnion() ? type.types.flatMap((member) => membersOf(member, checker))
  : checker.isArrayType(type) ? checker.getTypeArguments(type).flatMap((item) => membersOf(item, checker)) : [type]);

/** Finished markup, a number, a word the code itself names, or nothing at all. Any other string could say `onclick=…`. */
const FIXED = ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLike | ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.BooleanLiteral;
const isFixed = (type, checker) => membersOf(type, checker).every((member) => isHtml(member) || (member.flags & FIXED) !== 0);

const ESCAPED = new Set(['text', 'quotes']);
const NEVER = { unquoted: 'without quotes around it', name: 'as the name of a tag', handler: 'in an event handler' };
const ONLY_FIXED = { tag: 'in a tag, outside of quotes', comment: 'in a comment', script: 'in a <script>', style: 'in a <style>' };

/** Values of a template that escaping does not protect, and markup that may be missing in an ordinary string. */
function misplacedIn(node, checker) {
  if (ts.isTaggedTemplateExpression(node) && node.tag.getText() === 'html' && ts.isTemplateExpression(node.template)) {
    const spans = node.template.templateSpans;
    return placesOfValues(textsOf(node.template)).flatMap((place, i) => {
      const value = spans[i].expression;
      if (ESCAPED.has(place) || (ONLY_FIXED[place] && isFixed(checker.getTypeAtLocation(value), checker))) return [];
      return [{ node: value, why: `stands ${NEVER[place] ?? ONLY_FIXED[place]}, where escaping does not help; write name="\${value}"` }];
    });
  }
  if (!ts.isTemplateExpression(node) || ts.isTaggedTemplateExpression(node.parent)) return [];
  return node.templateSpans.map((span) => span.expression).filter((value) => {
    const members = membersOf(checker.getTypeAtLocation(value), checker);
    return members.some(isHtml) && members.some((member) => member.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined));
  }).map((value) => ({ node: value, why: 'is markup or null in an ordinary string, which then shows "null"; use html`…`' }));
}

/**
 * Measures source files with the types of the compiler. `files`: `[{ rel, path }]`, `compilerOptions` as in tsconfig.json.
 * Returns `{ rel, writes, values, raw, code, misplaced }` per file: line numbers, and messages for `misplaced`.
 */
export function measureMarkup(files, compilerOptions) {
  const { options } = ts.convertCompilerOptionsFromJson(compilerOptions, process.cwd());
  const program = ts.createProgram(files.map(({ path }) => path), options);
  const checker = program.getTypeChecker();
  return files.map(({ rel, path }) => {
    const source = program.getSourceFile(path);
    const lineOf = (node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const found = { rel, writes: [], values: [], raw: [], code: [], misplaced: [] };
    const visit = (node) => {
      if (isDirectWrite(node, checker)) found.writes.push(lineOf(node));
      if (isRaw(node)) found.raw.push(lineOf(node));
      if (hasCode(node)) found.code.push(lineOf(node));
      found.values.push(...valuesInString(node).map(lineOf));
      found.misplaced.push(...misplacedIn(node, checker).map((it) => ({ line: lineOf(it.node), message: `\${${it.node.getText()}} ${it.why}` })));
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
  });
}

/** Compares measured files with the baseline and returns `{ errors, hints, total }`. */
export function evaluateMarkup(records, baseline = MARKUP_BASELINE) {
  const errors = [];
  const hints = [];
  const total = Object.fromEntries(KINDS.map((kind) => [kind, 0]));
  for (const record of records) {
    const { rel, misplaced } = record;
    errors.push(...misplaced.map(({ line, message }) => `[MARKUP] ${rel}:${line} ${message}`));
    for (const kind of KINDS) {
      const count = record[kind].length;
      const ceiling = baseline[rel]?.[kind] ?? 0;
      const [what, instead] = WHAT_TO_DO[kind];
      total[kind] += count;
      if (count > ceiling) {
        errors.push(`[MARKUP] ${rel} ${what}: ${count} (ratchet ceiling: ${ceiling}), lines ${[...new Set(record[kind])].join(', ')}; ${instead}`);
      } else if (count < ceiling) {
        hints.push(`[MARKUP] ${rel} ${what}: only ${count} now — lower \`${kind}\` in MARKUP_BASELINE from ${ceiling}`);
      }
    }
  }
  const measured = new Set(records.map(({ rel }) => rel));
  for (const rel of Object.keys(baseline)) {
    if (!measured.has(rel)) hints.push(`[MARKUP] ${rel} no longer exists — remove it from MARKUP_BASELINE`);
  }
  return { errors, hints, total };
}
