// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Tests of the [POLICY] rules (#211) with the real files: each fault put into them is reported
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PAGE, TEMPLATES, evaluatePolicy, parsePolicy } from './policy-rules.mjs';

const read = (file) => readFileSync(file, 'utf-8');
const real = { page: read(PAGE), templates: Object.fromEntries(TEMPLATES.map((file) => [file, read(file)])) };

/** The errors after one change. The text to change has to be there, or the test proves nothing. */
function errorsAfter(file, from, to) {
  const text = file === PAGE ? real.page : real.templates[file];
  assert.ok(text.includes(from), `${file} has no ${from}`);
  const changed = text.replace(from, to);
  return evaluatePolicy(file === PAGE ? { page: changed, templates: {} } : { ...real, templates: { [file]: changed } });
}

test('policy-rules: the page and both templates agree', () => {
  assert.deepEqual(evaluatePolicy(real), []);
});

test('policy-rules: a page that would run a script from its markup, or whose policy allows one, is reported', () => {
  const meta = /<meta http-equiv="Content-Security-Policy"[^>]*>/.exec(real.page)[0];
  const faults = [
    [meta, '', /needs one <meta http-equiv/],
    [meta, `<!-- ${meta} -->`, /has 0/],
    [meta, `<link rel="stylesheet" href="x.css">${meta}`, /after something it should apply to/],
    ["script-src 'self'", "script-src 'self' 'unsafe-inline'", /"script-src 'self' 'unsafe-inline'" instead of "script-src 'self'"/],
    ["base-uri 'none'; ", '', /"base-uri \(missing\)"/],
    ['</body>', '<script>start()</script></body>', /a script in its markup \(<script/],
    ['<button id="btnUndo"', '<button onclick="undo()" id="btnUndo"', /a script in its markup \(onclick=/],
    ['<button id="btnUndo"', '<a href="javascript:undo()">x</a><button id="btnUndo"', /a script in its markup/]
  ];
  for (const [from, to, message] of faults) {
    const errors = errorsAfter(PAGE, from, to);
    assert.equal(errors.length, 1, to);
    assert.match(errors[0], message);
    assert.ok(errors[0].startsWith('[POLICY] index.html '));
  }
});

test('policy-rules: a template that sends another policy than the page is reported', () => {
  for (const file of TEMPLATES) {
    const faults = [
      ["img-src 'self' data: blob:", "img-src 'self'", /has "img-src 'self'", index\.html has "img-src 'self' data: blob:"/],
      ["form-action 'none'", "form-action 'none'; media-src *", /has "media-src \*", index\.html has "media-src \(missing\)"/],
      ["connect-src 'self'", "connect-src 'self' https:", /allows every address/],
      ["; frame-ancestors 'self'", '', /no frame-ancestors/]
    ];
    for (const [from, to, message] of faults) {
      const errors = errorsAfter(file, from, to);
      assert.equal(errors.length, 1, `${file}: ${to}`);
      assert.match(errors[0], message);
    }
    const line = real.templates[file].split(/\r?\n/).find((l) => l.includes('Content-Security-Policy "'));
    assert.match(errorsAfter(file, line, `# ${line}`)[0], /needs one header .* has 0/);
  }
});

test('policy-rules: the templates allow the compile service the app is set to at first', () => {
  const [, address] = /url: '(http:\/\/[^']+)'/.exec(read('src/store/settings-types.ts'));
  for (const [file, text] of Object.entries(real.templates)) {
    const sources = parsePolicy(/Content-Security-Policy "([^"]*)"/.exec(text)[1])['connect-src'].split(' ');
    assert.ok(sources.includes("'self'") && sources.includes(address), `${file}: ${sources}`);
  }
});
