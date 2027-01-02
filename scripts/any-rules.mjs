// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// [ANY] for check-boundaries.mjs (#214): nobody switches the type check off. `any` does so for everything it touches, and nobody
// notices. Pure functions, unit-tested in any-rules.test.mjs. Where the standard library itself says `any`, for example for
// JSON.parse(), src/standard-library.d.ts says `unknown` instead, and the compiler does the rest.
import ts from 'typescript';
import { parse } from './complexity-rules.mjs';

/** A comment for the compiler. Tests may say @ts-expect-error, which fails itself as soon as there is no error any more. */
const SWITCH_OFF = /(?:\/\/|\*)\s*@(ts-ignore|ts-nocheck|ts-expect-error)\b/;

/** The errors of one source file, tests included. */
export function judgeAny(rel, code) {
  const source = parse(rel, code);
  const errors = [];
  const report = (line, problem) => errors.push(`[ANY] ${rel}:${line} ${problem}`);
  const visit = (node) => {
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      report(source.getLineAndCharacterOfPosition(node.getStart()).line + 1, 'uses `any`; say the type, or take `unknown` and check what it is');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  code.split('\n').forEach((text, i) => {
    const comment = SWITCH_OFF.exec(text)?.[1];
    if (comment && !(comment === 'ts-expect-error' && rel.includes('/__tests__/'))) report(i + 1, `switches the type check off with @${comment}; correct the types instead`);
  });
  return errors;
}
