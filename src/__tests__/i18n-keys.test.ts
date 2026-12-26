// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #98 Every text the code asks for exists. `i18n:check` compares the languages with each other, so it cannot see a key that
// is missing in all three. Here the parser of the class scan (#158) reads the keys of `t(…)`, also composed ones like
// `bguide.tier.${tier}`. A key that comes from data (`labelKey` of a board) is not known here and is left out.
import { readdirSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import en from '../i18n/en';
import { lastName, openSources, walk, type Sources } from './helpers/string-values';

/** Keys the code asks for as `key (file)`; `t(0)` of the 3D view is no text. */
function askedKeys({ files, strings }: Sources): string[] {
  const found = new Set<string>();
  for (const file of files) {
    walk(file, (n) => {
      if (!ts.isCallExpression(n) || lastName(n) !== 't' || !n.arguments[0] || ts.isNumericLiteral(n.arguments[0])) return;
      for (const key of strings(n.arguments[0]) ?? []) found.add(`${key} (${file.fileName.replace(/^.*\/src\//, 'src/')})`);
    });
  }
  return [...found];
}
const missing = (asked: string[]): string[] => asked.filter((a) => !(a.split(' (')[0] in en.strings));
/** The guide shows the note on MicroPython only where one exists, and asks for that itself. */
const isOptional = (asked: string): boolean => /^cb\.\w+\.pyNote /.test(asked);

describe('#98 texts the code asks for', () => {
  it('exist, also when the key is composed', () => {
    const root = `${process.cwd().replace(/\\/g, '/')}/src/`;
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).map((f) => root + f.replace(/\\/g, '/'))
      .filter((f) => f.endsWith('.ts') && !/\/__tests__\/|\/catalog\/packs\//.test(f));
    const asked = askedKeys(openSources(files));
    expect(asked).toContain('bguide.tier.L3 (src/ui/patterns/guide-modal.ts)'); // composed
    expect(asked.length).toBeGreaterThan(1500);
    expect(missing(asked).filter((a) => !isOptional(a))).toEqual([]);
  }, 120_000);

  it('the scan finds a key that is missing in all languages', () => {
    const code = "declare const tier: 'L1' | 'L2'; t(`bguide.filter${tier}`); t(`bguide.tier.${tier}`); t(on ? 'app.title' : 'app.gone'); t(0);";
    expect(missing(askedKeys(openSources([], { 'x.ts': code })))).toEqual(['bguide.filterL1 (x.ts)', 'bguide.filterL2 (x.ts)', 'app.gone (x.ts)']);
  });
});
