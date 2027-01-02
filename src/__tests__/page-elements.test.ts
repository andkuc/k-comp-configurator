// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #214 `$()` and `must()` only name the type of an element, `tsc` cannot see the page. This test can: it compares them with index.html.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { $, must } from '../ui/dom-utils';

interface Lookup { place: string; helper: '$' | 'must'; type: string; selector: string | null }

/** Every `$(…)` and `must(…)` of the code; `selector` is `null` when it is not written out. */
function readLookups(file: string, code: string): Lookup[] {
  return [...code.matchAll(/(?<![\w$.'`])(\$|must)(?:<(\w+)>)?\((?:'([^']*)'\))?/g)].map((m) => ({
    place: `${file}:${code.slice(0, m.index).split('\n').length}`, helper: m[1] as '$' | 'must', type: m[2] ?? 'HTMLElement', selector: m[3] ?? null
  }));
}

const sources = readdirSync('src', { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/'))
  .filter((f) => f.endsWith('.ts') && !f.startsWith('__tests__/') && f !== 'ui/dom-utils.ts');
const lookups = sources.flatMap((f) => readLookups(f, readFileSync(join('src', f), 'utf8')));
const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');

/** jsdom has no class of its own for most SVG elements. */
const SVG_TAGS: Readonly<Record<string, string>> = { SVGGElement: 'g' };
const isOfType = (el: Element, type: string): boolean => {
  const known = (window as unknown as Record<string, (new () => Element) | undefined>)[type];
  return SVG_TAGS[type] ? el.localName === SVG_TAGS[type] : known !== undefined && el instanceof known;
};

describe('#214 the elements the code asks for', () => {
  it('must() only asks for what always stands in the page', () => {
    const asked = lookups.filter((l) => l.helper === 'must');
    expect(asked.length).toBeGreaterThan(30);
    expect(asked.filter((l) => !l.selector || !page.querySelector(l.selector)).map((l) => `${l.place} ${l.selector}`)).toEqual([]);
  });

  it('each of them has the type the code names', () => {
    const known = lookups.flatMap((l) => { const el = l.selector && page.querySelector(l.selector); return el ? [{ ...l, el }] : []; });
    expect(known.length).toBeGreaterThan(200);
    expect(known.filter((l) => !isOfType(l.el, l.type)).map((l) => `${l.place} ${l.selector} is <${l.el.localName}>, not ${l.type}`)).toEqual([]);
  });
});

describe('#214 $() and must()', () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('find the same element', () => {
    document.body.innerHTML = '<input id="name">';
    expect($<HTMLInputElement>('#name')).toBe(document.body.firstChild);
    expect(must<HTMLInputElement>('#name')).toBe(document.body.firstChild);
  });

  it('a missing one is null for $(), and must() says which it is', () => {
    expect($('#name')).toBeNull();
    expect(() => must('#name')).toThrow('#name');
  });
});
