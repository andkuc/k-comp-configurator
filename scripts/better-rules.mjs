// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// [BETTER] for check-boundaries.mjs (#216, AGENTS.md §5.1): whoever changes a function or file of baselines.json lowers its number.
// Compares the working files with a commit. An exception stands in baseline-exceptions.json. Unit-tested in better-rules.test.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { BASELINES_FILE, RULES, entriesOf, parseList } from './baselines.mjs';
import { functionsOf, parse } from './complexity-rules.mjs';
import { findStart, openCommit, resolveCommit } from './shared/base-commit.mjs';

export const EXCEPTIONS_FILE = 'scripts/baseline-exceptions.json';

const K = ts.SyntaxKind;
/** What says nothing about what the code does: imports, exports, and comments of the kind the parser keeps */
const isLeftOut = (node) => ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || node.kind === K.ExportKeyword
  || ts.isJSDoc(node) || node.kind === K.EndOfFileToken;
/** The path in `import('./a')`, as a call or as a type */
const isPath = (node) => ts.isStringLiteralLike(node)
  && ((ts.isCallExpression(node.parent) && node.parent.expression.kind === K.ImportKeyword) || ts.isImportTypeNode(node.parent.parent));

/**
 * What code does, as text: without comments, imports and exports, and with the same word for every name. So a rename or a moved import
 * changes nothing. `skip`: parts that count for themselves.
 */
function shapeOf(root, source, skip = () => false) {
  const words = [];
  const visit = (node) => {
    if (isLeftOut(node) || (node !== root && skip(node))) return;
    const parts = node.getChildren(source);
    if (parts.length) parts.forEach(visit);
    else if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node) || isPath(node)) words.push('name');
    else words.push(node.getText(source));
  };
  visit(root);
  return words.join(' ');
}

/** The shapes of a file and of its functions, each without those inside of it: they have a number of their own. */
export function shapesOf(rel, text) {
  const source = parse(rel, text.replaceAll('\r\n', '\n'));
  const shapes = new Map([[rel, shapeOf(source, source)]]);
  for (const { key, node } of functionsOf(rel, source)) {
    const own = shapeOf(node, source, (inner) => ts.isFunctionLike(inner));
    shapes.set(key, shapes.has(key) ? `${shapes.get(key)} | ${own}` : own);
  }
  return shapes;
}

/** `src/a.ts#outer.inner` → `outer.inner`, `src/ui/a.ts` → `a.ts` */
const ownNameOf = (key) => key.split(/[#/]/).at(-1);

/** The entry an entry of the new list was before: the same key, or one that is gone with the same shape or the same name. */
function findBefore(entry, { gone, listed, shapeBefore, shapeNow }) {
  const same = listed.get(`${entry.rule} ${entry.key}`);
  if (same) return same;
  const candidates = gone.filter(({ rule }) => rule === entry.rule);
  return candidates.find(({ key }) => shapeBefore(key) === shapeNow(entry.key))
    ?? candidates.find(({ key }) => ownNameOf(key) === ownNameOf(entry.key));
}

/**
 * Functions and files that were changed and did not get better: `[{ what, why }]`. `before` and `now`: `{ list, read }`, `read` gives
 * the text of a file or null. `changed`: the files that differ at all.
 *
 * A function has to have fewer branches. For a file any of its numbers will do, also the branches of a function in it.
 */
export function findNotBetter({ before, now, changed }) {
  const cached = (read) => {
    const files = new Map();
    return (key) => {
      const [file] = key.split('#');
      if (!files.has(file)) files.set(file, shapesOf(file, read(file) ?? ''));
      return files.get(file).get(key);
    };
  };
  const [shapeBefore, shapeNow] = [cached(before.read), cached(now.read)];
  const keyOf = ({ rule, key }) => `${rule} ${key}`;
  const [entriesBefore, entries] = [entriesOf(before.list), entriesOf(now.list)];
  const listed = new Map(entriesBefore.map((entry) => [keyOf(entry), entry]));
  const isStillThere = new Set(entries.map(keyOf));
  const gone = entriesBefore.filter((entry) => !isStillThere.has(keyOf(entry)));

  const found = new Map();
  const report = (what, why) => { if (!found.has(what)) found.set(what, why); };
  const betterFiles = new Set();
  const sameFiles = new Map();
  for (const entry of entries) {
    const { rule, key, file, value } = entry;
    const old = findBefore(entry, { gone, listed, shapeBefore, shapeNow });
    if (old && old.key !== key) gone.splice(gone.indexOf(old), 1);
    const { counts } = RULES[rule];
    if (!old) {
      // The same code as before is only new in the list because the limit got lower
      if (shapeBefore(key) !== shapeNow(key)) report(key, `is new in the list with ${value} ${counts}`);
    } else if (value > old.value) report(key, `went from ${old.value} to ${value} ${counts}`);
    else if (value < old.value) betterFiles.add(file);
    else if (rule !== 'complexity') sameFiles.set(file, old.file);
    else if ((old.key !== key || changed.has(file)) && shapeBefore(old.key) !== shapeNow(key)) report(key, `has changed and still has ${value} ${counts}`);
  }
  for (const { file } of gone) betterFiles.add(file);
  for (const [file, oldFile] of sameFiles) {
    if (betterFiles.has(file) || (file === oldFile && !changed.has(file)) || shapeBefore(oldFile) === shapeNow(file)) continue;
    const numbers = entries.filter((entry) => entry.file === file).map(({ rule, value }) => `${rule} ${value}`);
    report(file, `has changed and none of its numbers is lower (${numbers.join(', ')})`);
  }
  return [...found].map(([what, why]) => ({ what, why }));
}

const FIELDS = { ticket: 'string', what: 'string', count: 'number', reason: 'string' };

export function checkExceptions(list) {
  for (const entry of list) {
    const isComplete = Object.entries(FIELDS).every(([field, type]) => typeof entry[field] === type) && Object.keys(entry).length === 4;
    if (!isComplete || !/^#\d+$/.test(entry.ticket) || !entry.reason.trim() || !entry.what.startsWith('src/')) {
      throw new Error(`${EXCEPTIONS_FILE}: an entry needs ticket ("#123"), what (a function, file or folder in src/), count and reason: ${JSON.stringify(entry)}`);
    }
  }
  return list;
}

/**
 * Compares what did not get better with the exceptions. One counts for all that starts with its `what`, and `count` says how many
 * these are. Those the commit has, too, are done: the change they were made for is in it. Returns `{ errors, hints }`.
 */
export function judgeNotBetter(notBetter, { exceptions, exceptionsBefore, commit }) {
  const done = new Set(exceptionsBefore.map((entry) => JSON.stringify(entry)));
  const [old, open] = [exceptions.filter((e) => done.has(JSON.stringify(e))), exceptions.filter((e) => !done.has(JSON.stringify(e)))];
  const left = new Set(notBetter);
  const errors = [];
  // The closest one first, so that a folder may have one entry and a function in it another one
  for (const { what, count, ticket } of open.toSorted((a, b) => b.what.length - a.what.length)) {
    const covered = [...left].filter((it) => it.what.startsWith(what));
    covered.forEach((it) => left.delete(it));
    if (covered.length !== count) {
      errors.push(`[BETTER] the exception of ${ticket} for ${what} is for ${count}, but there are ${covered.length}${covered.length ? `: ${covered.map((it) => it.what).join(', ')}` : ''}; correct it in ${EXCEPTIONS_FILE}`);
    }
  }
  errors.push(...[...left].map(({ what, why }) => `[BETTER] ${what} ${why} since ${commit}; make it a bit simpler than it was, or give the reason in ${EXCEPTIONS_FILE}`));
  return { errors, hints: old.map(({ ticket, what }) => `[BETTER] the exception of ${ticket} for ${what} is in ${commit} already — remove it from ${EXCEPTIONS_FILE} once that commit is online`) };
}

/**
 * Compares the working files, with their `list`, with the commit `base` (a commit, a branch or `published`), without one with where
 * the work on origin/main began. Returns `{ errors, hints, note }`, `note` says what it was compared with. It cannot compare in a
 * folder without git, or with a commit that has no list yet: the note says so, and only a `base` that was asked for has to exist.
 */
export async function checkBetter(list, { root, base }) {
  const read = (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf-8') : null);
  const readExceptions = (text) => checkExceptions(JSON.parse(text ?? '[]'));
  try {
    const found = base ? await resolveCommit(base, { root }) : findStart(root);
    if (!found && base) throw new Error(`--base=${base} is no commit and no branch`);
    if (!found) return { errors: [], hints: [], note: 'not compared, there is no origin/main here' };
    const commit = openCommit(root, found, 'src');
    const listBefore = parseList(commit.read(BASELINES_FILE));
    if (!listBefore) return { errors: [], hints: [], note: `not compared, ${commit.name} has no list like this one` };
    const notBetter = findNotBetter({ before: { list: listBefore, read: commit.read }, now: { list, read }, changed: commit.changed });
    const [exceptions, exceptionsBefore] = [read, commit.read].map((from) => readExceptions(from(EXCEPTIONS_FILE)));
    return { ...judgeNotBetter(notBetter, { exceptions, exceptionsBefore, commit: commit.name }), note: `compared with ${commit.name}` };
  } catch (err) {
    return { errors: [`[BETTER] ${err.message}`], hints: [], note: 'not compared' };
  }
}
