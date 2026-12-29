// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// [COMPLEXITY] ratchet for check-boundaries.mjs (#150): branches per function, which the LOC budget per file cannot see.
// The functions that were above the limit when the ratchet came stand in baselines.json. Pure functions, unit-tested in
// scripts.test.mjs. The parser is the `typescript` package that the build needs anyway.
import ts from 'typescript';

/** Most branches a function may have: 1 + every if, loop, case, catch, ?:, &&, ||, ?? (and &&=, ||=, ??=) of its own body. */
export const COMPLEXITY_LIMIT = 40;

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

/** Every function of a source file with its complexity. Nested functions count for themselves, not for the outer one. */
export function measureFunctions(rel, code) {
  const source = ts.createSourceFile(rel, code, ts.ScriptTarget.ES2022, true);
  const found = [];
  const visit = (node, path, current) => {
    let fn = current;
    let inner = path;
    const name = ownName(node);
    if (name !== null) {
      inner = [...path, name];
      if (ts.isFunctionLike(node) && node.body) {
        fn = { key: `${rel}#${inner.join('.')}`, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, complexity: 1 };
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

/**
 * Compares measured functions with the limit and the `complexity` of baselines.json: `file#outer.inner` → branches, `*` stands for a
 * function without a name. Returns `{ errors, hints, overLimit }`.
 */
export function evaluateComplexity(functions, baseline, limit = COMPLEXITY_LIMIT) {
  const errors = [];
  const hints = [];
  const worst = new Map();
  for (const fn of functions) {
    if (fn.complexity > limit && fn.complexity > (worst.get(fn.key)?.complexity ?? 0)) worst.set(fn.key, fn);
  }
  for (const { key, line, complexity } of worst.values()) {
    const ceiling = baseline[key];
    if (ceiling === undefined) {
      errors.push(`[COMPLEXITY] ${key} (line ${line}) has ${complexity} branches (limit: ${limit}); move a part of it into a function of its own. Only renamed or moved? Then rename its entry in baselines.json`);
    } else if (complexity > ceiling) {
      errors.push(`[COMPLEXITY] ${key} (line ${line}) grew to ${complexity} branches (ratchet ceiling: ${ceiling}); move the new part into a function of its own`);
    } else if (complexity < ceiling) {
      hints.push(`[COMPLEXITY] ${key} is down to ${complexity} branches — lower its entry in baselines.json from ${ceiling}`);
    }
  }
  for (const key of Object.keys(baseline)) {
    if (!worst.has(key)) hints.push(`[COMPLEXITY] ${key} is within the limit of ${limit} or gone — remove it from baselines.json`);
  }
  return { errors, hints, overLimit: worst.size };
}
