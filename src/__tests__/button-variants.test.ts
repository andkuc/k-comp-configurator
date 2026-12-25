// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #123 Buttons: `.btn` alone looks like the theme and not like the browser, no default beats a variant, and every variant
// the markup names has a rule.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { beats, cascade, declarations, selectors, specificity } from './helpers/css-cascade';

const RULES = cascade().filter((r) => r.media.length === 0 && r.container.length === 0);
const LIGHT = 'html[data-theme="light"]';
/** Declarations of all rules with exactly this selector, later ones win. */
const styleOf = (selector: string): Record<string, string> =>
  Object.assign({}, ...RULES.filter((r) => selectors(r).includes(selector)).map(declarations));
const PAINT = ['background', 'background-color', 'color', 'border', 'border-color', 'font', 'font-family'];

/** `.btn` states of a button without a variant. */
const PLAIN = '.btn';
const HOVER = '.btn:where(:hover:not(:disabled))';
const ACTIVE = '.btn:where(.active)';
const ACTIVE_HOVER = '.btn:where(.active:hover:not(:disabled))';

type Rgba = [number, number, number, number];
const THEMES: Record<string, Record<string, string>> = { dark: styleOf(':root'), light: { ...styleOf(':root'), ...styleOf(LIGHT) } };
const rgba = (value: string, theme: string): Rgba => {
  const v = value.replace(/var\((--[\w-]+)\)/, (_, name: string) => THEMES[theme][name] ?? `missing ${name}`).trim();
  if (v.includes('var(')) return rgba(v, theme);
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v)?.[1];
  if (hex) return [...(hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)!).map((h) => parseInt(h, 16)), 1] as Rgba;
  const parts = /^rgba\(([^)]+)\)$/.exec(v)?.[1].split(',').map(Number);
  if (parts?.length !== 4 || parts.some(Number.isNaN)) throw new Error(`no color: ${value} in ${theme}`);
  return parts as Rgba;
};
const over = (top: Rgba, below: Rgba): Rgba => [0, 1, 2, 3].map((i) => (i < 3 ? top[i] * top[3] + below[i] * (1 - top[3]) : 1)) as Rgba;
const luminance = (c: Rgba): number =>
  c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: Rgba, b: Rgba): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('#123 buttons without a variant', () => {
  it('.btn sets background, text color, border color and the UI font', () => {
    expect(styleOf(PLAIN)).toMatchObject({
      background: 'var(--surface-2)', color: 'var(--ink)', border: '1px solid var(--btn-border)', 'font-family': 'var(--sans)'
    });
    for (const [theme, vars] of Object.entries(THEMES)) for (const v of ['--btn-border', '--btn-on-bg', '--btn-on-ink', '--sans']) expect(vars[v], `${v} in ${theme}`).toBeTruthy();
  });

  it('has the colors of .btn-ghost in both themes', () => {
    const ghost: Record<string, Record<string, string>> = { dark: styleOf('.btn-ghost'), light: { ...styleOf('.btn-ghost'), ...styleOf(`${LIGHT} .btn-ghost`) } };
    for (const theme of Object.keys(THEMES)) {
      expect(rgba(styleOf(PLAIN).background, theme), `background, ${theme}`).toEqual(rgba(ghost[theme].background, theme));
      expect(rgba(styleOf(PLAIN).color, theme), `color, ${theme}`).toEqual(rgba(ghost[theme].color, theme));
      expect(rgba('var(--btn-border)', theme), `border, ${theme}`).toEqual(rgba(ghost[theme]['border-color'], theme));
    }
  });

  it('shows hover, switched on and danger, each in its own colors', () => {
    const looks = [PLAIN, HOVER, ACTIVE, '.btn-danger', '.btn-danger:hover:not(:disabled)'].map((s) => styleOf(s).background);
    expect(looks.every(Boolean), looks.join(' | ')).toBe(true);
    for (const theme of Object.keys(THEMES)) expect(new Set(looks.map((b) => rgba(b, theme).join())).size, theme).toBe(looks.length);
  });

  it('keeps the text readable (4.5:1) in every state and both themes', () => {
    for (const theme of Object.keys(THEMES)) for (const surface of ['var(--surface)', 'var(--surface-2)']) {
      const plain = styleOf(PLAIN), danger = styleOf('.btn-danger');
      const states: Record<string, Record<string, string>> = {
        plain, hover: styleOf(HOVER), active: styleOf(ACTIVE), 'active hover': { ...styleOf(ACTIVE), ...styleOf(ACTIVE_HOVER) },
        danger, 'danger hover': { ...danger, ...styleOf('.btn-danger:hover:not(:disabled)') }
      };
      for (const [name, s] of Object.entries(states)) {
        const back = over(rgba(s.background, theme), rgba(surface, theme));
        expect(contrast(rgba(s.color, theme), back), `${name}, ${theme}, on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('#123 variants', () => {
  it('no color or font of a plain .btn beats a variant', () => {
    const rules = cascade(); // with the rules in @media blocks
    const firstVariant = rules.findIndex((r) => selectors(r).some((s) => /^\.btn-(?!sm\b)/.test(s)));
    const plain = rules.flatMap((r, index) => selectors(r).map((selector) => ({ selector, index, props: Object.keys(declarations(r)) })))
      .filter(({ selector, props }) => /\.btn(?![\w-])(?::[^\s.]+(?:\([^\s]*\))?|\.active)*$/.test(selector) && props.some((p) => PAINT.includes(p)));
    expect(plain.map((p) => p.selector)).toEqual([PLAIN, HOVER, ACTIVE, ACTIVE_HOVER]);
    for (const { selector, index } of plain) {
      expect(beats(specificity(selector), specificity('.btn-primary')), `${selector} is not stronger than one class`).toBe(0);
      expect(index, `${selector} comes before the variants`).toBeLessThan(firstVariant);
    }
  });

  it('filled variants show no border of the default', () => {
    for (const v of ['.btn-primary', '.btn-danger']) expect(styleOf(v)['border-color'], v).toBe('transparent');
  });

  it('every btn-* class in the markup has a rule', () => {
    /** Named in the markup without a rule: the size of `.btn` applies (follow-up #148). */
    const WITHOUT_RULE = ['btn-xs'];
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).map((f) => f.replace(/\\/g, '/'))
      .filter((f) => f.endsWith('.ts') && !/(?:^|\/)(?:__tests__|packs|i18n)\//.test(f)).map((f) => `src/${f}`);
    const used = new Map<string, string>();
    for (const file of [...files, 'index.html']) {
      for (const [name] of readFileSync(file, 'utf8').matchAll(/(?<![\w-])btn-[a-z][a-z-]*/g)) if (!used.has(name)) used.set(name, file);
    }
    expect([...used.keys()]).toEqual(expect.arrayContaining(['btn-primary', 'btn-ghost', 'btn-danger', 'btn-danger-ghost', 'btn-accent-ghost']));
    const styled = new Set(cascade().flatMap(selectors).flatMap((s) => s.match(/\.btn-[\w-]+/g) ?? []).map((c) => c.slice(1)));
    expect([...used].filter(([name]) => !styled.has(name) && !WITHOUT_RULE.includes(name)).map(([name, file]) => `${name} (${file})`)).toEqual([]);
    expect(WITHOUT_RULE.filter((name) => styled.has(name) || !used.has(name)), 'exceptions that are no longer needed').toEqual([]);
  });
});
