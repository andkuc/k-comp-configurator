// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Tests of the [MARKUP] rules (#211): what counts as a direct write, and where a value in a template is not protected
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { evaluateMarkup, measureMarkup, placesOfValues } from './markup-rules.mjs';

const { compilerOptions } = JSON.parse(readFileSync('tsconfig.json', 'utf-8'));
const KNOWN = `import { html, rawHtml, type Html } from './html';
declare const el: HTMLElement; declare const popup: Window; declare const stream: { write(text: string): void };
declare const name: string; declare const anything: any; declare const piece: Html; declare const maybe: Html | null; declare const n: number;
declare const word: 'checked' | ''; declare const pieces: Html[]; declare const names: string[];
export { el, html, maybe, n, name, names, anything, piece, pieces, popup, rawHtml, stream, word };
`;

/** Code → what is counted in it. All in one run of the compiler, which takes most of the time. */
const WRITES = {
  'el.innerHTML = name;': 1,
  'el.outerHTML = name;': 1,
  "el['innerHTML'] = name;": 1,
  'el.innerHTML += name;': 1,
  "el.innerHTML = name ? name : '';": 1,
  'Object.assign(el, { innerHTML: name });': 1,
  "el.insertAdjacentHTML('beforeend', name);": 1,
  'popup.document.write(name); document.writeln(name);': 2,
  'document.createRange().createContextualFragment(name);': 1,
  "new DOMParser().parseFromString(name, 'text/html');": 1,
  'const frame = document.createElement("iframe"); frame.srcdoc = name;': 1,
  "el.setAttribute('onclick', name); el.setAttribute('srcdoc', name);": 2,
  "el.innerHTML = ''; el.innerHTML = ``;": 0,
  "el.textContent = name; el.setAttribute('title', name); el.title = el.innerHTML;": 0,
  'stream.write(name);': 0,
  '// el.innerHTML = name;': 0
};
const VALUES = {
  '`<b>${name}</b> ${n}`;': 2,
  '`<option value="${name}">`;': 1,
  '`${name}<br>`;': 1,
  "'<b>' + name + '</b>';": 1,
  'html`<b>${name}</b>`;': 0,
  "'<b>fixed</b>';": 0,
  '`Usage: MOVE <refDes> <x${n}> <y>, ${n} < ${n}`;': 0
};
const RAW = {
  'rawHtml(name);': 1,
  'names.map(rawHtml);': 1,
  'const make = rawHtml; make(name);': 1,
  'anything as Html;': 1,
  "import { rawHtml as fine } from './html'; fine(name);": 1,
  'html`${name}`;': 0
};
const CODE = {
  'html`<button onclick="window.print()">Print</button>`;': 1,
  "'<img src=x onerror=\"go()\">';": 1,
  "html`onclick='go()'`;": 1,
  'html`<script>go();</script><b>${name}</b>`;': 1,
  "'javascript:go()';": 1,
  'html`<b title="on = off" data-on="1">${name}</b>`;': 0,
  'el.onclick = () => n; `turn it on: ${name}`;': 0
};
const UNPROTECTED = {
  'html`<b ${name}>`;': /^\$\{name\} stands in a tag, outside of quotes/,
  'html`<b ${anything}>`;': /in a tag, outside of quotes/,
  'html`<b ${names}>`;': /in a tag, outside of quotes/,
  'html`<b title=${word}>`;': /without quotes around it/,
  'html`<${word}>`;': /as the name of a tag/,
  'html`<b onclick="show(${n})">`;': /in an event handler/,
  'html`<!-- ${name} -->`;': /in a comment/,
  'html`<style>a { color: ${name}; }</style>`;': /in a <style>/,
  'html`<script>var a = "${name}";</script>`;': /in a <script>/,
  'html`class="${name}" ${name}`;': /in a tag, outside of quotes/,
  '`<b>${maybe}</b>`;': /shows "null"/
};
const PROTECTED = [
  "html`<b title=\"${name}\" class='${name} on' ${word} ${n > 1 && 'hidden'} ${piece} ${maybe} ${pieces}>${name}</b>${names}`;",
  'html`<a href="x>y" title="${name}">${name}</a><!-- note --><style>b { top: ${word}; }</style>${name}`;',
  'html`class="${name}" ${piece}`;',
  'html`1 < 2 ${name} <b>${name}</b>`;',
  '`<b>${piece}</b> ${maybe ?? piece}`;'
];

let dir = '';
/** Code → its record. */
const measured = new Map();
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'kcomp-markup-'));
  copyFileSync('src/core/html.ts', join(dir, 'html.ts'));
  writeFileSync(join(dir, 'known.ts'), KNOWN);
  const all = [...[WRITES, VALUES, RAW, CODE, UNPROTECTED].flatMap(Object.keys), ...PROTECTED];
  const files = all.map((code, i) => {
    const path = join(dir, `case${i}.ts`);
    writeFileSync(path, `import { el, html, maybe, n, name, names, anything, piece, pieces, popup, rawHtml, stream, word } from './known';\nimport type { Html } from './html';\n${code}\n`);
    return { rel: code, path };
  });
  for (const record of measureMarkup(files, { ...compilerOptions, types: [] })) measured.set(record.rel, record);
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('markup-rules: counts every way of a string into the page, but not an element that is emptied', () => {
  for (const [code, count] of Object.entries(WRITES)) assert.equal(measured.get(code).writes.length, count, code);
  assert.deepEqual(measured.get('el.innerHTML = name;').writes, [3], 'the line');
});

test('markup-rules: counts the values in markup of ordinary strings, but no placeholder in a message', () => {
  for (const [code, count] of Object.entries(VALUES)) assert.equal(measured.get(code).values.length, count, code);
});

test('markup-rules: counts what is declared to be finished markup', () => {
  for (const [code, count] of Object.entries(RAW)) assert.equal(measured.get(code).raw.length, count, code);
});

test('markup-rules: counts the strings with a script in their markup, which the policy of the page does not run', () => {
  for (const [code, count] of Object.entries(CODE)) assert.equal(measured.get(code).code.length, count, code);
});

test('markup-rules: a value in a place of a template where escaping does not help is an error', () => {
  for (const [code, message] of Object.entries(UNPROTECTED)) {
    const { misplaced } = measured.get(code);
    assert.equal(misplaced.length, 1, code);
    assert.match(misplaced[0].message, message, code);
  }
  for (const code of PROTECTED) assert.deepEqual(measured.get(code).misplaced, [], code);
});

test('markup-rules: knows where a value stands, also after a > in quotes and in a piece of a tag', () => {
  assert.deepEqual(placesOfValues(['<a title="x>', '" ', '>', '</a>']), ['quotes', 'tag', 'text']);
  assert.deepEqual(placesOfValues(['<input data-a=', ' onfocus="', '" class=\'', "'><", '>']), ['unquoted', 'handler', 'quotes', 'name']);
  assert.deepEqual(placesOfValues(['<!-- <b title="', '" --> ', '']), ['comment', 'text']);
  assert.deepEqual(placesOfValues(['<style>', '</style>', '<script>', '</script>', '']), ['style', 'text', 'script', 'text']);
  assert.deepEqual(placesOfValues(['x="', '" ', '']), ['quotes', 'tag'], 'a piece for a tag');
  assert.deepEqual(placesOfValues(['']), []);
});

test('markup-rules: [MARKUP] a file off the list writes nothing past the template, a listed one may only write less', () => {
  const file = (rel, writes = 0, values = 0, raw = 0) => ({
    rel, writes: Array(writes).fill(4), values: Array(values).fill(5), raw: Array(raw).fill(6), code: [], misplaced: []
  });
  // One of the two writes belongs there, the other one is from before the template
  const evaluate = (records) => evaluateMarkup(records, { 'src/ui/old.ts': { writes: 1, values: 3 } }, { 'src/ui/old.ts': { writes: 1 } });
  assert.deepEqual(evaluate([file('src/ui/old.ts', 2, 3), file('src/ui/new.ts')]), { errors: [], hints: [], total: { writes: 2, values: 3, raw: 0, code: 0 } });

  const { errors } = evaluate([file('src/ui/old.ts', 2, 4), file('src/ui/new.ts', 1, 0, 1)]);
  assert.equal(errors.length, 3);
  assert.match(errors[0], /^\[MARKUP\] src\/ui\/old\.ts puts values into markup in ordinary strings: 4 \(ratchet ceiling: 3\), lines 5; use html`…`/);
  assert.match(errors[1], /^\[MARKUP\] src\/ui\/new\.ts writes markup into the page directly: 1 \(ratchet ceiling: 0\), lines 4; use setHtml\(\)/);
  assert.match(errors[2], /^\[MARKUP\] src\/ui\/new\.ts declares strings to be finished markup: 1/);

  const misplaced = [{ line: 9, message: '${x} stands in a tag' }];
  assert.deepEqual(evaluate([{ ...file('src/ui/old.ts', 2, 3), misplaced }]).errors, ['[MARKUP] src/ui/old.ts:9 ${x} stands in a tag']);

  const shrunk = evaluate([file('src/ui/old.ts', 1, 3)]);
  assert.deepEqual(shrunk.errors, []);
  assert.match(shrunk.hints[0], /only 1 now — lower `writes` in baselines\.json from 2/);
  assert.match(evaluate([file('src/ui/old.ts', 0, 3)]).hints[0], /lower `writes` in MARKUP_PLACES from 2/);
  assert.match(evaluateMarkup([], { 'src/ui/old.ts': { writes: 1 } }, {}).hints[0], /old\.ts no longer exists — remove it from baselines\.json/);
});
