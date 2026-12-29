// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// [COMPLEXITY] for check-boundaries.mjs (#150): branches per function, which the LOC budget per file cannot see. 1 + every if, loop,
// case, catch, ?:, &&, ||, ?? (and &&=, ||=, ??=) of its own body. The limit stands in baselines.mjs. Pure functions, unit-tested in
// scripts.test.mjs. The parser is the `typescript` package that the build needs anyway.
import ts from 'typescript';

const K = ts.SyntaxKind;
const BRANCHING_NODES = new Set([
  K.IfStatement, K.ConditionalExpression, K.CaseClause, K.CatchClause,
  K.ForStatement, K.ForOfStatement, K.ForInStatement, K.WhileStatement, K.DoStatement
]);
const BRANCHING_OPERATORS = new Set([
  K.AmpersandAmpersandToken, K.BarBarToken, K.QuestionQuestionToken,
  K.AmpersandAmpersandEqualsToken, K.BarBarEqualsToken, K.QuestionQuestionEqualsToken
]);

function isBranch(node) {
  return BRANCHING_NODES.has(node.kind) || (ts.isBinaryExpression(node) && BRANCHING_OPERATORS.has(node.operatorToken.kind));
}

/** Name of a function, class or object that holds functions, or null for a node that only passes the name of its parent on. */
function ownName(node) {
  if (ts.isClassLike(node)) return node.name?.text ?? '*';
  if (!ts.isFunctionLike(node)) return null;
  if (ts.isConstructorDeclaration(node)) return 'constructor';
  const named = node.name ?? (ts.isVariableDeclaration(node.parent) || ts.isPropertyAssignment(node.parent) ? node.parent.name : null);
  return named ? named.getText() : '*';
}

/**
 * Every function of a source file with its complexity: `{ key, node, complexity }`, the key is `file#outer.inner` and `*` stands for a
 * function without a name. Nested functions count for themselves, not for the outer one.
 */
export function functionsOf(rel, source) {
  const found = [];
  const visit = (node, path, current) => {
    let fn = current;
    let inner = path;
    const name = ownName(node);
    if (name !== null) {
      inner = [...path, name];
      if (ts.isFunctionLike(node) && node.body) {
        fn = { key: `${rel}#${inner.join('.')}`, node, complexity: 1 };
        found.push(fn);
      }
    } else if (fn && isBranch(node)) {
      fn.complexity++;
    }
    ts.forEachChild(node, (child) => visit(child, inner, fn));
  };
  visit(source, [], null);
  return found;
}

export const parse = (rel, code) => ts.createSourceFile(rel, code, ts.ScriptTarget.ES2022, true);

/** The branches of a source file as `judgeNumbers()` takes them. Two callbacks can share a key: the more complex one counts. */
export function countBranches(rel, code) {
  const source = parse(rel, code);
  const counted = {};
  for (const { key, node, complexity } of functionsOf(rel, source)) {
    if (complexity <= (counted[key]?.value ?? 0)) continue;
    counted[key] = { value: complexity, at: `line ${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}` };
  }
  return counted;
}
