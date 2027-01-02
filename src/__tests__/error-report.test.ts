// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #213: which errors nobody has to hear about, and what stands in the text for a report
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../core/constants';
import { isNoFault, readError, writeErrorReport } from '../core/error-report';

const withStack = (stack: string, message = 'x is not a function'): Error => Object.assign(new TypeError(message), { stack });

describe('what an error says about itself', () => {
  it('is one line and the places, without the address of the app and without the project of a share link', () => {
    const chrome = withStack('TypeError: x is not a function\n    at draw (https://school.example/app/assets/index-1.js:1:20)\n    at async https://school.example/app/assets/index-1.js:2:30');
    expect(readError(chrome, 'https://school.example')).toEqual({
      title: 'TypeError: x is not a function', places: ['at draw (/app/assets/index-1.js:1:20)', 'at async /app/assets/index-1.js:2:30']
    });
    expect(readError(withStack('draw@https://a.b/c.js:1:2\n@https://a.b/c.js:3:4\n')).places).toEqual(['draw@https://a.b/c.js:1:2', '@https://a.b/c.js:3:4']);
    expect(readError(new Error('cannot open https://a.b/#cfg=j.SECRET now')).title).toBe('Error: cannot open https://a.b/#cfg=… now');
    expect(readError(new Error(`two\nlines ${'y'.repeat(999)}`)).title).toMatch(/^Error: two lines y+$/);
    expect(readError(new Error('y'.repeat(999))).title).toHaveLength(300);
  });

  it.each([
    ['a text', 'a text'], [undefined, 'undefined'], [null, 'null'], [7, '7'], [Symbol('s'), 'Symbol(s)'],
    [{ a: 1 }, '[object Object]'], [Object.create(null), '[object Object]'], [new DOMException('gone', 'NetworkError'), 'NetworkError: gone']
  ])('anything can be thrown: %s', (thrown, title) => {
    expect(readError(thrown)).toMatchObject({ title });
  });
});

describe('what is no fault of the app', () => {
  it('cancelled dialogs, notes about the layout and scripts of extensions', () => {
    expect(isNoFault(new DOMException('The user aborted a request.', 'AbortError'))).toBe(true);
    expect(isNoFault(null, { message: 'ResizeObserver loop completed with undelivered notifications.' })).toBe(true);
    expect(isNoFault(null, { message: 'Script error.' })).toBe(true);
    expect(isNoFault(new Error('x'), { file: 'chrome-extension://abc/inject.js' })).toBe(true);
    expect(isNoFault(withStack('TypeError: x\n    at f (moz-extension://abc/inject.js:1:2)\n    at g (https://a.b/c.js:1:2)'))).toBe(true);
  });

  it('everything else is one, also when an extension only stands further down', () => {
    for (const thrown of [new Error('x'), 'a text', undefined, null, new DOMException('no', 'NotAllowedError')]) expect(isNoFault(thrown)).toBe(false);
    expect(isNoFault(withStack('TypeError: x\n    at g (https://a.b/c.js:1:2)\n    at f (chrome-extension://abc/inject.js:1:2)'))).toBe(false);
    expect(isNoFault(null, { message: 'Uncaught SyntaxError', file: 'https://a.b/c.js' })).toBe(false);
  });
});

it('the report names version, surroundings and each error once', () => {
  const surroundings = { time: '2027-01-02T10:00:00.000Z', browser: 'Chrome', window: '1024 x 768', language: 'de', board: 'kcomp-v2', workspace: 'hardware' };
  expect(writeErrorReport(surroundings, [{ title: 'TypeError: a', places: ['at f (/c.js:1:2)'], times: 3 }, { title: 'Error: b', places: [], times: 1 }])).toBe(
    `K-Comp Configurator ${APP_VERSION}
Time: 2027-01-02T10:00:00.000Z
Browser: Chrome
Window: 1024 x 768, language de
Board: kcomp-v2, workspace hardware

TypeError: a (3 times)
  at f (/c.js:1:2)

Error: b`);
});
