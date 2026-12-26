// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Every string an expression of the source can become (#158): from its type if that names the values (`'a' | 'b'`),
// otherwise from the code that builds it. The parser is the `typescript` package that the build needs anyway.
import ts from 'typescript';

/** Stands for a part of a text that only the running app knows. */
export const UNKNOWN = '\ufffc';
/** An expression a name can stand for; with `each`, an element of that list. */
export interface Origin { node: ts.Expression; each: boolean }

export interface Sources {
  files: ts.SourceFile[];
  checker: ts.TypeChecker;
  /** The strings an expression can become, or null if the code does not say. */
  strings(node: ts.Node): string[] | null;
  /** The same, with `UNKNOWN` for the parts of a template the code does not say. */
  outline(node: ts.Node): string[] | null;
  /** What a variable, parameter or property was given, or null if that is not in the code. */
  origins(node: ts.Expression): Origin[] | null;
  /** The function a call runs, if its code is here. */
  calledFunction(call: ts.CallExpression): ts.SignatureDeclaration | undefined;
  returnsOf(fn: ts.SignatureDeclaration): ts.Expression[];
  declarationOf(node: ts.Expression): ts.Declaration | undefined;
}

export const walk = (node: ts.Node, visit: (n: ts.Node) => void): void => {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
};
/** `a!`, `a as T` and `(a)` are `a`. */
export const bare = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node) ? bare(node.expression) : node;
/** `x` of `a.b.x`, `x()` and `a.x()`. */
export const lastName = (node: ts.Node): string =>
  ts.isCallExpression(node) ? lastName(node.expression) : ts.isPropertyAccessExpression(node) ? node.name.text : ts.isIdentifier(node) ? node.text : '';

/** Reads source files with their types. `extra` are sources that are no files: the script of an exported page, or an example. */
export function openSources(names: string[], extra: Record<string, string> = {}): Sources {
  const config = ts.getParsedCommandLineOfConfigFile('tsconfig.json', {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
  const options: ts.CompilerOptions = { ...config!.options, allowJs: true, types: [], noLib: names.length === 0 };
  const host = ts.createCompilerHost(options, true);
  // Packages and data files say nothing about classes, and reading their types takes longer than the rest.
  host.resolveModuleNameLiterals = (literals, from) => literals.map(({ text }) =>
    (/^\..*(?<!\.json)$/.test(text) ? ts.resolveModuleName(text, from, options, host) : { resolvedModule: undefined }));
  const { getSourceFile, fileExists } = host;
  host.fileExists = (f) => f in extra || fileExists(f);
  host.getSourceFile = (f, ...rest) => (f in extra ? ts.createSourceFile(f, extra[f], ts.ScriptTarget.ES2022, true) : getSourceFile(f, ...rest));
  const program = ts.createProgram([...names, ...Object.keys(extra)], options, host);
  const wanted = new Set([...names, ...Object.keys(extra)]);
  const files = program.getSourceFiles().filter((f) => wanted.has(f.fileName));
  const checker = program.getTypeChecker();
  return { files, checker, ...values(files, checker) };
}

const product = (a: string[], b: string[]): string[] => a.flatMap((x) => b.map((y) => x + y));
/** All of them together, or null as soon as one is unknown. No list at all (a function without a body, `[]` that is filled later) is unknown too. */
export const union = <T>(lists: (T[] | null)[]): T[] | null => (lists.length > 0 && lists.every((l) => l !== null) ? [...new Set(lists.flat() as T[])] : null);

/** The values a type names; `false`, `null` and `undefined` count as no text. */
function fromType(type: ts.Type, checker: ts.TypeChecker): string[] | null {
  const found = (type.isUnion() ? type.types : [type]).map((t) => {
    if (t.isStringLiteral() || t.isNumberLiteral()) return String(t.value);
    if (t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)) return '';
    return t.flags & ts.TypeFlags.BooleanLiteral ? checker.typeToString(t).replace('false', '') : null;
  });
  return found.length > 0 && !found.includes(null) ? [...new Set(found as string[])] : null;
}

type Property = ts.PropertyAssignment | ts.ShorthandPropertyAssignment;
function values(files: ts.SourceFile[], checker: ts.TypeChecker): Omit<Sources, 'files' | 'checker'> {
  // Calls, assignments and properties by name; whether they mean the same thing is checked when one is needed.
  const calls = new Map<string, ts.CallExpression[]>();
  const writes = new Map<string, ts.BinaryExpression[]>();
  const props = new Map<string, Property[]>();
  const add = <T>(map: Map<string, T[]>, key: string, value: T): void => { map.get(key)?.push(value) ?? map.set(key, [value]); };
  for (const file of files) {
    walk(file, (n) => {
      if (ts.isCallExpression(n)) add(calls, lastName(n), n);
      else if (ts.isBinaryExpression(n) && [ts.SyntaxKind.EqualsToken, ts.SyntaxKind.QuestionQuestionEqualsToken].includes(n.operatorToken.kind)) add(writes, lastName(n.left), n);
      else if (ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n)) add(props, n.name.getText(), n);
    });
  }

  const symbolOf = (node: ts.Node): ts.Symbol | undefined => {
    const at = ts.isPropertyAccessExpression(node) ? node.name : node;
    const symbol = checker.getSymbolAtLocation(at);
    return symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  };
  const functionIn = (d: ts.Declaration | undefined): ts.SignatureDeclaration | undefined => {
    const held = d && (ts.isVariableDeclaration(d) || ts.isPropertyAssignment(d)) ? d.initializer : d;
    return held && ts.isFunctionLike(held) ? held : undefined;
  };

  const ofParameter = (parameter: ts.ParameterDeclaration): Origin[] | null => {
    const fn = parameter.parent;
    const index = fn.parameters.indexOf(parameter);
    // `list.map((x) => …)`: the parameter becomes every element.
    if (ts.isCallExpression(fn.parent) && ts.isPropertyAccessExpression(fn.parent.expression)) return index === 0 ? [{ node: fn.parent.expression.expression, each: true }] : null;
    const owner = ts.isVariableDeclaration(fn.parent) || ts.isPropertyAssignment(fn.parent) ? fn.parent.name : (fn as ts.FunctionLikeDeclaration).name;
    const target = owner && symbolOf(owner);
    if (!owner || !target) return null;
    const given = (calls.get(owner.getText()) ?? []).filter((c) => symbolOf(c.expression) === target);
    return given.flatMap((c) => (parameter.dotDotDotToken ? c.arguments.slice(index) : [c.arguments[index] ?? parameter.initializer]))
      .filter(Boolean).map((node) => ({ node: node!, each: false }));
  };
  const ofDeclaration = (d: ts.Declaration, symbol: ts.Symbol): Origin[] | null => {
    if (ts.isParameter(d)) return ofParameter(d);
    if (ts.isVariableDeclaration(d)) {
      if (ts.isForOfStatement(d.parent.parent)) return [{ node: d.parent.parent.expression, each: true }];
      const written = (writes.get(symbol.name) ?? []).filter((w) => symbolOf(w.left) === symbol).map((w) => w.right);
      return [...(d.initializer ? [d.initializer] : []), ...written].map((node) => ({ node, each: false }));
    }
    if (ts.isPropertyAssignment(d)) return [{ node: d.initializer, each: false }];
    if (ts.isShorthandPropertyAssignment(d)) return [{ node: d.name, each: false }];
    if (ts.isPropertySignature(d)) {
      const belongs = (p: Property): boolean => !!checker.getContextualType(p.parent)?.getNonNullableType().getProperty(symbol.name)?.declarations?.includes(d);
      return (props.get(symbol.name) ?? []).filter(belongs).map((p) => ({ node: ts.isPropertyAssignment(p) ? p.initializer : p.name, each: false }));
    }
    if (ts.isBindingElement(d) && ts.isArrayBindingPattern(d.parent)) {
      // `for (const [a, b] of [[…], […]])`: `a` is the first of every pair.
      const loop = d.parent.parent.parent.parent;
      const list = ts.isForOfStatement(loop) ? bare(loop.expression) : null;
      const index = d.parent.elements.indexOf(d);
      if (!list || !ts.isArrayLiteralExpression(list)) return null;
      return list.elements.map(bare).flatMap((pair) => (ts.isArrayLiteralExpression(pair) ? [{ node: pair.elements[index], each: false }] : []));
    }
    if (ts.isBindingElement(d)) {
      const property = checker.getTypeAtLocation(d.parent).getProperty((d.propertyName ?? d.name).getText());
      return property?.declarations?.[0] ? ofDeclaration(property.declarations[0], property) : null;
    }
    return null;
  };
  const origins = (node: ts.Expression): Origin[] | null => {
    // The name in `{ name }` is the variable, not the property it makes.
    const symbol = ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent) : symbolOf(node);
    const found = symbol?.valueDeclaration ? ofDeclaration(symbol.valueDeclaration, symbol) : null;
    return found && found.length > 0 ? found : null;
  };
  const returnsOf = (fn: ts.SignatureDeclaration): ts.Expression[] => {
    const body = (fn as ts.FunctionLikeDeclaration).body;
    if (!body || !ts.isBlock(body)) return body ? [body] : [];
    const out: ts.Expression[] = [];
    const visit = (n: ts.Node): void => {
      if (ts.isReturnStatement(n) && n.expression) out.push(n.expression);
      if (!ts.isFunctionLike(n)) ts.forEachChild(n, visit);
    };
    ts.forEachChild(body, visit);
    return out;
  };
  const calledFunction = (call: ts.CallExpression): ts.SignatureDeclaration | undefined => functionIn(symbolOf(call.expression)?.valueDeclaration);

  /** What the elements of a list can be. */
  const elements = (list: ts.Expression): string[] | null => {
    const node = bare(list);
    const type = checker.getIndexTypeOfType(checker.getTypeAtLocation(node), ts.IndexKind.Number);
    const named = type && fromType(type, checker);
    if (named) return named;
    if (ts.isArrayLiteralExpression(node)) return union(node.elements.map((e) => (ts.isSpreadElement(e) ? elements(e.expression) : strings(e))));
    if (ts.isIdentifier(node)) {
      const d = symbolOf(node)?.valueDeclaration;
      const rest = !!d && ts.isParameter(d) && !!d.dotDotDotToken;
      return union(origins(node)?.map((o) => (rest ? strings(o.node) : o.each ? null : elements(o.node))) ?? [null]);
    }
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return null;
    const [first] = node.arguments;
    if (lastName(node) === 'map' && ts.isArrowFunction(first)) return union(returnsOf(first).map(strings));
    return lastName(node) === 'filter' ? elements(node.expression.expression) : null;
  };

  const ofCall = (node: ts.CallExpression): string[] | null => {
    const on = ts.isPropertyAccessExpression(node.expression) ? node.expression.expression : null;
    const name = lastName(node);
    if (on && name === 'trim') return strings(on);
    if (on && name === 'toLowerCase') return strings(on)?.map((s) => s.toLowerCase()) ?? null;
    if (on && name === 'join') { const list = elements(on); return list && [list.join(' ')]; }
    // Escaping leaves the names of classes as they are.
    if (/^esc(?:ape)?(?:Html|Xml)$/.test(name)) return strings(node.arguments[0]);
    const fn = calledFunction(node);
    return fn ? union(returnsOf(fn).map(strings)) : null;
  };
  const ofOperator = (node: ts.BinaryExpression): string[] | null => {
    const [left, right] = [node.left, node.right].map(strings);
    if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return union([[''], right]);
    if ([ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind)) return union([left, right]);
    return node.operatorToken.kind === ts.SyntaxKind.PlusToken && left && right ? product(left, right) : null;
  };
  const fromCode = (node: ts.Expression): string[] | null => {
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (ts.isTemplateExpression(node)) return template(node, strings);
    if (ts.isConditionalExpression(node)) return union([strings(node.whenTrue), strings(node.whenFalse)]);
    if (ts.isBinaryExpression(node)) return ofOperator(node);
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) return union(origins(node)?.map((o) => (o.each ? elements(o.node) : strings(o.node))) ?? [null]);
    if (ts.isElementAccessExpression(node)) {
      // `NAMES[key]`: every value of the table.
      const table = origins(node.expression)?.map((o) => bare(o.node))[0];
      return table && ts.isObjectLiteralExpression(table) ? union(table.properties.map((p) => (ts.isPropertyAssignment(p) ? strings(p.initializer) : null))) : null;
    }
    return ts.isCallExpression(node) ? ofCall(node) : null;
  };
  const template = (node: ts.TemplateExpression, part: (n: ts.Expression) => string[] | null): string[] | null =>
    node.templateSpans.reduce<string[] | null>((done, span) => {
      const value = done && part(span.expression);
      return done && value && product(product(done, value), [span.literal.text]);
    }, [node.head.text]);

  /** `x ? \`is-${x}\` : ''`: where `x` has been asked for, it is not empty. */
  const isAsked = (node: ts.Expression): boolean => {
    if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node)) return false;
    for (let n: ts.Node = node; !ts.isStatement(n.parent) && !ts.isFunctionLike(n.parent); n = n.parent) {
      const asked = ts.isConditionalExpression(n.parent) && n === n.parent.whenTrue ? n.parent.condition
        : ts.isBinaryExpression(n.parent) && n === n.parent.right && n.parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? n.parent.left : null;
      if (asked?.getText() === node.getText()) return true;
    }
    return false;
  };
  const known = new Map<ts.Node, string[] | null>();
  const strings = (at: ts.Node): string[] | null => {
    const node = bare(at as ts.Expression);
    if (known.has(node)) return known.get(node)!;
    known.set(node, []); // a value that is made from itself adds nothing new
    const found = fromType(checker.getTypeAtLocation(node), checker) ?? fromCode(node);
    known.set(node, found && isAsked(node) ? found.filter(Boolean) : found);
    return known.get(node)!;
  };
  const outline = (at: ts.Node): string[] | null => {
    const node = bare(at as ts.Expression);
    const part = (n: ts.Expression): string[] => strings(n) ?? [UNKNOWN];
    if (ts.isIdentifier(node)) return strings(node) ?? union(origins(node)?.map((o) => (o.each ? null : outline(o.node))) ?? [null]);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return product(part(node.left), part(node.right));
    return ts.isTemplateExpression(node) ? template(node, part) : strings(node);
  };
  return { strings, outline, origins, calledFunction, returnsOf, declarationOf: (n) => symbolOf(n)?.valueDeclaration };
}
