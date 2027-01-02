// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What comes from outside is `unknown` until somebody checks it (src/standard-library.d.ts, #214). The compiler checks these tests:
// where it finds no error any more, @ts-expect-error is one.
import { describe, expect, it } from 'vitest';

describe('#214 the standard library says `unknown`, not `any`', () => {
  it('for what is read from a text or an answer', async () => {
    const read = JSON.parse('{"name":"Station"}');
    // @ts-expect-error nobody has looked what it is
    expect(read.name).toBe('Station');
    const answer = await new Response('{"ok":true}').json();
    // @ts-expect-error
    expect(answer.ok).toBe(true);
  });

  it('for the entries of a list that nobody has looked at', () => {
    const list: unknown = ['a'];
    if (!Array.isArray(list)) throw new Error('is a list');
    // @ts-expect-error
    expect(list[0].length).toBe(1);
    const names: string | string[] = ['a'].concat('b');
    if (Array.isArray(names)) expect(names[0].length).toBe(1); // what is known stays known
  });

  it('for a map that does not say what is in it', () => {
    const byId = new Map();
    byId.set('a', { name: 'A' });
    // @ts-expect-error
    expect(byId.get('a').name).toBe('A');
    const typed: Map<string, number> = new Map();
    expect(typed.get('a')?.toFixed()).toBeUndefined();
  });
});
