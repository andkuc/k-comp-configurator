// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #211: templates that escape by themselves, their way into the page, and translations with markup of their own
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { html, joinHtml, rawHtml } from '../core/html';
import { t } from '../i18n';
import de from '../i18n/de';
import en from '../i18n/en';
import sq from '../i18n/sq';
import { appendHtml, setHtml, tHtml } from '../ui/markup';

const EVIL = `<img src=x onerror="alert('1')">&amp;`;
const EVIL_AS_TEXT = '&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;amp;';

const page = (markup: Parameters<typeof setHtml>[1]): HTMLElement => {
  const el = document.createElement('div');
  setHtml(el, markup);
  return el;
};

describe('html`…`', () => {
  it('shows any string as text, between tags and in an attribute', () => {
    expect(String(html`<b title="${EVIL}">${EVIL}</b>`)).toBe(`<b title="${EVIL_AS_TEXT}">${EVIL_AS_TEXT}</b>`);
    const b = page(html`<b title="${EVIL}">${EVIL}</b>`).querySelector('b')!;
    expect([b.title, b.textContent, b.children.length]).toEqual([EVIL, EVIL, 0]);
  });

  it('takes finished markup as it is, also in lists within lists', () => {
    const row = (name: string) => html`<li>${name}</li>`;
    expect(String(html`<ul>${['a', '<b>'].map(row)}${[[row('c')], '&']}</ul>`)).toBe('<ul><li>a</li><li>&lt;b&gt;</li><li>c</li>&amp;</ul>');
  });

  it('shows 0, but nothing for a value that is not there', () => {
    expect(String(html`${0}|${''}|${null}|${undefined}|${false}|${[null, false, 1]}`)).toBe('0|||||1');
  });

  it('does not take what has no meaning as a text', () => {
    // @ts-expect-error `true` would show nothing or "true": an attribute such as aria-pressed says String(isOn)
    html`${true}`;
    // @ts-expect-error
    html`${{ name: 'R1' }}`;
  });

  it('joinHtml puts a text or markup between the pieces', () => {
    expect(String(joinHtml(['a<', html`<b>c</b>`], ' & '))).toBe('a&lt; &amp; <b>c</b>');
    expect(String(joinHtml(['a', 'b'], html`<br>`))).toBe('a<br>b');
    expect(String(joinHtml([], ', '))).toBe('');
  });

  it('only rawHtml takes a string as markup', () => {
    expect(String(html`<p>${rawHtml('<b>&amp;</b>')}</p>`)).toBe('<p><b>&amp;</b></p>');
  });
});

describe('the way into the page', () => {
  it('replaces, adds and empties', () => {
    const el = page(html`<i>1</i>`);
    appendHtml(el, html`<i>2</i>`);
    expect(el.innerHTML).toBe('<i>1</i><i>2</i>');
    setHtml(el, html`<i>3</i>`);
    expect(el.innerHTML).toBe('<i>3</i>');
    setHtml(el, null);
    expect(el.childNodes).toHaveLength(0);
  });

  it('takes no string, so nobody forgets to escape one', () => {
    // @ts-expect-error
    setHtml(document.createElement('div'), '<b>1</b>');
    // @ts-expect-error
    appendHtml(document.createElement('div'), '<b>1</b>');
  });
});

describe('translations', () => {
  it('put a value in as it is: neither a pattern of replace() nor another placeholder in it means anything', () => {
    expect(t('tip.wireHandleDirect', { dest: "$& $' $1" })).toContain("$& $' $1");
    expect(t('card.rotHandleTip', { name: '{deg}', deg: 90 })).toContain('{deg}');
  });

  it('tHtml keeps the markup of the translation and shows the values as text', () => {
    const tip = page(tHtml('card.infoTip', { name: EVIL }));
    expect(tip.querySelector('strong')?.textContent).toContain(EVIL);
    expect(tip.querySelector('img')).toBeNull();
    expect(String(tHtml('card.infoTip', { name: html`<i>x</i>` }))).toContain('<i>x</i>');
  });

  it('a translation with markup is shown through tHtml or data-i18n-html, in every other place its tags would be seen', () => {
    const MARKUP = /<\/?(?:a|b|br|code|em|i|kbd|p|small|span|strong|sub|sup)\b[^>]*>|&(?:amp|lt|gt|quot|nbsp|#\d+);/;
    const keys = new Set([en, de, sq].flatMap(({ strings }) => Object.entries(strings).filter(([, text]) => MARKUP.test(text)).map(([key]) => key)));
    expect(keys).toContain('card.infoTip');
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !/__tests__|i18n|packs/.test(f)).map((f) => readFileSync(`src/${f}`, 'utf8'));
    const shownAsText = files.flatMap((code) => [...code.matchAll(/(?<!\w)t\(\s*'([\w.]+)'/g)].map(([, key]) => key)).filter((key) => keys.has(key));
    expect(shownAsText).toEqual([]);
  });
});
