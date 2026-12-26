// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #154, #158 What the scan of extension-classes.test.ts reads, in small examples.
import { describe, expect, it } from 'vitest';
import { cssRules } from './helpers/css-cascade';
import { byClass, compounds, idleClasses, scanMarkup, type Markup } from './helpers/markup-classes';
import { openSources } from './helpers/string-values';

const scan = (code: string): Markup => scanMarkup(openSources([], { 'x.ts': code }));
/** Classes per use, in the order of the source; what scripts set comes last. */
const names = (code: string): string[][] => scan(code).uses.map((u) => u.names);
/** Names without a rule in `css` that no script looks for. */
const idle = (css: string, code: string, isIsolated = false): string[] =>
  idleClasses(scan(code), () => byClass(compounds(cssRules('x.css', css))), () => isIsolated).map((found) => found.split(' ')[0]);

describe('class names in the code', () => {
  it('conditions, constants, nested templates and text after a tag', () => {
    expect(names(`const mark = kind === 'compiler' && bad ? 'is-alert' : '';
      \`<b class="a \${on ? 'is-on' : ''} \${mark}">\${on ? \`<i class="b">ONLY</i>\` : ''}</b>\`;`)).toEqual([['a', 'is-on', 'is-alert'], ['b']]);
    expect(names("`<b class='x'><i class=\"a${on ? ' is-on' : ''}\"></i>`; `<i ${on ? 'class=\"is-only\"' : ''}>`;")).toEqual([['a', 'is-on'], ['is-only']]);
  });

  it('operators: `&&` adds a name, `||` and `??` have two, `+` joins them', () => {
    expect(names("`<i class=\"a ${on && 'is-on'}\">`;")).toEqual([['a', 'is-on']]);
    expect(names("const f = (tone: string): string => `<i class=\"${tone || 'is-none'}\">`; f('is-ok');")).toEqual([['is-ok', 'is-none']]);
    expect(names("const f = (tone?: string): string => `<i class=\"${tone ?? 'is-none'}\">`; f('is-ok');")).toEqual([['is-ok', 'is-none']]);
    expect(names("el.className = 'is-' + (on ? 'on' : 'off');")).toEqual([['is-on', 'is-off']]);
  });

  it('a composed name gets its values from the type', () => {
    expect(names("type Role = 'user' | 'error'; interface M { role: Role } const f = (m: M): string => `<i class=\"is-${m.role}\">`;")).toEqual([['is-user', 'is-error']]);
    expect(names("const f = (n: 1 | 2, on: boolean): string => `<i class=\"col-${n} is-${on}\">`;")).toEqual([['col-1', 'col-2', 'is-', 'is-true']]);
  });

  it('or from the code: tables, parameters, lists, returned values and later assignments', () => {
    expect(names("const TONE: Record<string, string> = { a: 'is-ok', b: 'is-bad' }; const f = (k: string): string => `<i class=\"${TONE[k]}\">`;")).toEqual([['is-ok', 'is-bad']]);
    expect(names("const f = (tone: string): string => `<i class=\"is-${tone}\">`; f('ok'); f(x ? 'warn' : 'bad');")).toEqual([['is-ok', 'is-warn', 'is-bad']]);
    expect(names("const f = (n: number): string => { if (n > 1) return 'is-many'; return 'is-one'; }; `<i class=\"${f(2)}\">`;")).toEqual([['is-many', 'is-one']]);
    expect(names("let cls = 'is-a'; if (x) cls = 'is-b'; `<i class=\"${cls}\">`;")).toEqual([['is-a', 'is-b']]);
    expect(names("const f = ({ cls }: { cls: string }): string => `<i class=\"${cls}\">`; f({ cls: 'is-a' }); f({ cls: 'is-b' });")).toEqual([['is-a', 'is-b']]);
    expect(names("`<i class=\"${['a', on ? 'is-on' : ''].filter(Boolean).join(' ')}\">`;")).toEqual([['a', 'is-on']]);
  });

  it('a value that was asked for is not empty', () => {
    expect(names("const f = (h: '' | 'cu'): string => `<i class=\"a ${h ? `is-${h}` : ''}\">`;")).toEqual([['a', 'is-cu']]);
    expect(names("interface R { h: string } const f = (r: R): string => `<i class=\"a ${r.h ? `is-${r.h}` : ''}\">`; const r: R = { h: on ? 'cu' : '' }; f(r);")).toEqual([['a', 'is-cu']]);
  });

  it('classes that a script sets, also from a template or a variable', () => {
    expect(names("el.className = `c ${on ? 'is-on' : ''}`; el.setAttribute('class', `d ${on ? 'is-on' : ''}`); const cls = on ? 'x' : 'y'; el.classList.add(cls, 'z'); el.classList.toggle('is-open', on); svgEl('g', { class: 'e' });"))
      .toEqual([['e'], ['c', 'is-on'], ['d', 'is-on'], ['x', 'y', 'z'], ['is-open']]);
  });

  it('reports what it cannot read', () => {
    const unread = (code: string): string[] => scan(code).unread.map((u) => u.replace(/^x\.ts:\d+ /, ''));
    expect(unread('`<i class="is-${role}">`; el.classList.add(name); el.className = other;')).toEqual(['role', 'name', 'other']);
    expect(unread('root.querySelector(sel);')).toEqual(['sel']);
    expect(unread('declare const store: { get(key: string): string }; el.className = store.get("x");')).toEqual(['store.get("x")']);
    expect(unread("const list: string[] = []; list.push('a'); el.className = list.join(' ');")).toEqual(["list.join(' ')"]);
    expect(unread("'<i class=\"a ' + b + '\">';")).toHaveLength(1);
  });
});

describe('rules and scripts that need a class', () => {
  it('a state counts only with a rule for this element', () => {
    const css = '.a.is-on > .b:hover, .c, .c:where(.is-open, .is-shut):not(.d), p.e, .f:has(> .g), .h:not(.k) {}';
    const of = (html: string): string[] => idle(css, `\`${html}\``);
    expect(of('<i class="a is-on">')).toEqual([]);
    expect(of('<i class="b is-on">')).toEqual(['is-on']);
    expect(of('<i class="c is-shut">')).toEqual([]);
    expect(of('<i class="c d">')).toEqual(['d']);
    expect(of('<i class="h k">')).toEqual(['k']);
    expect(of('<p class="e"><i class="e">')).toEqual(['e']);
    expect(of('<i class="f"><i class="g">')).toEqual([]);
  });

  it('a class set by a script counts for the elements the script finds or makes', () => {
    const html = '`<i class="a" id="one"></i><i class="b" data-b></i>`;';
    const css = '.a, .b, .a.is-on {}';
    const of = (code: string): string[] => idle(css, `${html} ${code}`);
    expect(of("root.querySelector('.a')!.classList.add('is-on');")).toEqual([]);
    expect(of("root.querySelector('.b')!.classList.add('is-on');")).toEqual(['is-on']);
    expect(of("document.getElementById('one')!.classList.add('is-on');")).toEqual([]);
    expect(of("const el = root.querySelector('[data-b]'); if (el) el.classList.add('is-on');")).toEqual(['is-on']);
    expect(of("const one = (sel: string) => root.querySelector(sel); one('.b')!.classList.add('is-on');")).toEqual(['is-on']);
    expect(of("for (const el of root.querySelectorAll('.b')) el.classList.add('is-on');")).toEqual(['is-on']);
    expect(of("const el = document.createElement('i'); el.className = 'b is-on';")).toEqual(['is-on']);
    expect(of("const el = document.createElement('i'); el.className = 'a'; el.classList.add('is-on');")).toEqual([]);
    expect(of("event.target.classList.add('is-on');"), 'unknown: any element of the file').toEqual([]);
  });

  it('an element that has the id beats one that might have it', () => {
    const of = (html: string): string[] => idle('.a, .b, .a.is-on {}', `\`${html}\`; document.getElementById('row-7')!.classList.add('is-on');`);
    expect(of('<i class="a" id="row-${n}">')).toEqual([]);
    expect(of('<i class="b" id="row-${n}">')).toEqual(['is-on']);
    expect(of('<i class="a" id="${id}"><i class="b" id="row-7">')).toEqual(['is-on']);
    expect(of('<i class="a" id="col-${n}"><i class="b" id="${id}">')).toEqual(['is-on']);
    const open = (html: string): string[] => idle('.a, .b, .a.is-on {}', `\`${html}\`; root.querySelector(\`#row-\${n}\`)!.classList.add('is-on');`);
    expect(open('<i class="b" id="row-7"><i class="a" id="col-7">')).toEqual(['is-on']);
    expect(open('<i class="b" id="row-${n}"><i class="a" id="col-${n}">')).toEqual(['is-on']);
    expect(open('<i class="b" id="${id}"><i class="a" id="col-${n}">')).toEqual(['is-on']);
  });

  it('a class that a script looks for needs no rule', () => {
    const of = (code: string): string[] => idle('.a {}', `\`<i class="a x">\`; ${code}`);
    expect(of('')).toEqual(['x']);
    expect(of("root.querySelector('.x');")).toEqual([]);
    expect(of("const SEL = '.a.x'; root.querySelectorAll(SEL);")).toEqual([]);
    expect(of("el.closest('.x, .y');")).toEqual([]);
    expect(of("el.matches('.a:not(.x)');")).toEqual([]);
    expect(of("el.classList.contains('x');")).toEqual([]);
    expect(of("root.querySelector('.b.x');"), 'on another element').toEqual(['x']);
    expect(of("root.querySelector('.b').classList.contains('x');"), 'on another element').toEqual(['x']);
    expect(of("log('.x');"), 'a string is no question').toEqual(['x']);
    expect(idle('', "`<i class=\"is-left is-far\">`; el.classList.contains('is-' + side);")).toEqual([]);
    expect(idle('', "`<i class=\"is-left at-left\">`; root.querySelector(`.is-${side}`);")).toEqual(['at-left']);
    expect(idle('', "`<i class=\"x\">`; root.querySelector('.x');", true), 'an extension needs a rule').toEqual(['x']);
  });

  it('a page of its own and a style element bring their rules', () => {
    const page = scan("const f = (rows: string): string => `<!DOCTYPE html><html><head><style>.a { color: red; }</style></head><body class=\"a\">${rows}</body></html>`;");
    expect([...page.styles.entries()]).toEqual([['x.ts', '.a { color: red; }']]);
    expect([...page.pages]).toEqual(['x.ts']);
    const drawing = scanMarkup(openSources([]), { 'board.svg': '<svg><style id="s1">.a { opacity: 0; }</style><g class="a"/></svg>' });
    expect([[...drawing.styles.values()], drawing.uses.map((u) => u.names)]).toEqual([['.a { opacity: 0; }'], [['a']]]);
    const editor = scan("const s = document.createElement('style'); s.textContent = '.a { color: red; }';");
    expect([[...editor.styles.values()], editor.pages.size]).toEqual([['.a { color: red; }'], 0]);
  });
});
