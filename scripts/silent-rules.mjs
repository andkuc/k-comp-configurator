// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// [SILENT] for check-boundaries.mjs (#213, AGENTS.md §5.6): a swallowed error says in a comment why it does no harm. Pure functions,
// unit-tested in silent-rules.test.mjs. What gives back something instead, like `catch { return null; }`, is a question of the review.
// The clipboard has one way, because every button that took its own forgot to say when it did not copy.
import ts from 'typescript';
import { parse } from './complexity-rules.mjs';

const isPlainFunction = (node) => ts.isArrowFunction(node) || ts.isFunctionExpression(node);

/** A block without a statement. Whatever else stands between its braces is a comment. */
const isSilentBlock = (node) => ts.isBlock(node) && node.statements.length === 0 && !/\p{L}/u.test(node.getText().slice(1, -1));

/** The function that gets the error of a promise: of `.catch(…)`, or the second one of `.then(…, …)`. */
function rejectionHandler(node) {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined;
  const at = { catch: 0, then: 1 }[node.expression.name.text];
  return at === undefined ? undefined : node.arguments[at];
}

function isSilent(node) {
  if (ts.isCatchClause(node)) return isSilentBlock(node.block);
  const handler = rejectionHandler(node);
  return Boolean(handler && isPlainFunction(handler) && (isSilentBlock(handler.body) || handler.body.getText() === 'undefined'));
}

/** The file that may use the clipboard of the browser. */
const CLIPBOARD_MODULE = 'src/ui/clipboard.ts';

const isClipboard = (node) => ts.isPropertyAccessExpression(node) && node.name.text === 'clipboard' && /(?:^|\.)navigator$/.test(node.expression.getText());

/** The errors of one source file. */
export function judgeSilence(rel, code) {
  const source = parse(rel, code);
  const errors = [];
  const report = (node, problem) => errors.push(`[SILENT] ${rel}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${problem}`);
  const visit = (node) => {
    if (isSilent(node)) report(ts.isCatchClause(node) ? node : rejectionHandler(node), 'swallows an error; tell the user what happened, or say in a comment inside why it does no harm');
    if (rel !== CLIPBOARD_MODULE && isClipboard(node)) report(node, `uses the clipboard itself; copyOrSay() in ${CLIPBOARD_MODULE} tells the user when it does not work`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return errors;
}
