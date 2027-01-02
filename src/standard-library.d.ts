// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What comes from outside is `unknown` until somebody checks it (AGENTS.md §5.5). The types of the standard library say `any`
// here, and `any` switches the type check off for everything it touches (#214).

interface JSON {
  parse(text: string, reviver?: (this: unknown, key: string, value: unknown) => unknown): unknown;
}

interface Body {
  json(): Promise<unknown>;
}

interface ArrayConstructor {
  isArray(value: unknown): value is unknown[];
}

interface MapConstructor {
  new <K = unknown, V = unknown>(): Map<K, V>;
}
