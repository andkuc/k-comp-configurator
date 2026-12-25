// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #123 Buttons: `.btn` alone looks like the theme and not like the browser, no default beats a variant, and every variant
// the markup names has a rule. #149: white text on the blue fill, and the blue text of a chosen tab, have at least 4.5:1.
// #148: `.btn-xs` is the small size of the Shield bars, and touch keeps its own minimum.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { beats, cascade, declarations, element, selectors, specificity, valueAt } from './helpers/css-cascade';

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
    const firstVariant = rules.findIndex((r) => selectors(r).some((s) => /^\.btn-(?!(?:sm|xs)\b)/.test(s)));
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
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).map((f) => f.replace(/\\/g, '/'))
      .filter((f) => f.endsWith('.ts') && !/(?:^|\/)(?:__tests__|packs|i18n)\//.test(f)).map((f) => `src/${f}`);
    const used = new Map<string, string>();
    for (const file of [...files, 'index.html']) {
      for (const [name] of readFileSync(file, 'utf8').matchAll(/(?<![\w-])btn-[a-z][a-z-]*/g)) if (!used.has(name)) used.set(name, file);
    }
    expect([...used.keys()]).toEqual(expect.arrayContaining(['btn-xs', 'btn-primary', 'btn-ghost', 'btn-danger', 'btn-danger-ghost', 'btn-accent-ghost']));
    const styled = new Set(cascade().flatMap(selectors).flatMap((s) => s.match(/\.btn-[\w-]+/g) ?? []).map((c) => c.slice(1)));
    expect([...used].filter(([name]) => !styled.has(name)).map(([name, file]) => `${name} (${file})`)).toEqual([]);
  });
});

describe('#149 the blue of chosen and primary controls', () => {
  const FOR_LIGHT = /^(?:html|:root)\[data-theme="light"\] /;
  /** Selectors whose background the light theme replaces with a rule of its own. */
  const REPLACED = new Set(cascade().filter((r) => declarations(r).background).flatMap(selectors).filter((s) => FOR_LIGHT.test(s)).map((s) => s.replace(FOR_LIGHT, '')));
  /** Themes in which the background of a rule can be seen. */
  const themesOf = (selector: string): string[] => (FOR_LIGHT.test(selector) ? ['light'] : REPLACED.has(selector) ? ['dark'] : ['dark', 'light']);
  const WHITE = /^#fff(?:fff)?$/i;
  /** What the cascade gives an element in a theme, 1440 px wide. */
  const shown = (theme: string, chain: string, prop: string): Rgba => {
    const value = valueAt(element(`html${theme === 'light' ? '[data-theme="light"]' : ''} body ${chain}`), prop, 1440);
    if (!value) throw new Error(`no ${prop} for ${chain} in ${theme}`);
    return rgba(value, theme);
  };

  it('no rule puts white text on a blue below 4.5:1', () => {
    const found = cascade().flatMap((r) => {
      const { background, color } = declarations(r);
      if (!background || !WHITE.test(color ?? '') || /gradient|url\(|transparent|none/.test(background)) return [];
      return selectors(r).flatMap((s) => themesOf(s).map((theme) => ({ s, theme, back: rgba(background, theme) })));
    }).filter(({ back: [r, g, b, a] }) => a === 1 && b > r && b > g);
    expect(new Set(found.map((f) => f.s)).size, 'rules this test looks at').toBeGreaterThan(40);
    expect(found.filter((f) => contrast([255, 255, 255, 1], f.back) < 4.5).map((f) => `${f.s} (${f.theme})`)).toEqual([]);
  });

  it('primary buttons, tabs, rail, stepper and switches share one fill', () => {
    const CHOSEN = [
      'button.btn.btn-primary', 'button.btn.btn-accent-ghost.active', 'button.ws-tab-btn.active', 'button.hw-stage-btn.active', 'button.cat-src-btn.active',
      'button.dev-vmode-btn.active', 'button.dev-pmode-btn.active', 'button.shield-rail-btn.active', 'button.shield-step-btn.active',
      'button.shield-hud-btn.active', 'button.shield-status-btn.active', 'button.btn.btn-xs.shield-outline-dd-btn.active'
    ];
    for (const theme of Object.keys(THEMES)) for (const chain of CHOSEN) {
      expect(shown(theme, chain, 'background'), `${chain}, ${theme}`).toEqual(rgba('var(--accent-fill)', theme));
      expect(shown(theme, chain, 'color'), `${chain}, ${theme}`).toEqual([255, 255, 255, 1]);
    }
    expect(shown('light', 'button.print-mode-tab.active', 'background')).toEqual(rgba('var(--accent-fill)', 'light'));
  });

  it('hover of a primary button is another blue and stays readable', () => {
    for (const theme of Object.keys(THEMES)) {
      const hover = rgba(styleOf('.btn-primary:hover').background, theme);
      expect(hover, theme).not.toEqual(shown(theme, 'button.btn.btn-primary', 'background'));
      expect(contrast([255, 255, 255, 1], hover), theme).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('badges on the fill are readable', () => {
    const BADGES = ['button.shield-step-btn.active span.shield-step-badge', 'button.shield-step-btn.active span.shield-step-badge.is-err', 'button.btn.btn-primary span.dev-beta-badge'];
    for (const theme of Object.keys(THEMES)) for (const chain of BADGES) {
      const back = over(shown(theme, chain, 'background'), rgba('var(--accent-fill)', theme));
      expect(contrast(shown(theme, chain, 'color'), back), `${chain}, ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
    // Drawer button "+ Blocks": hover, active and open, dark theme
    const count = styleOf('.btn-accent-ghost:where(:hover, .active, .is-open) .btn-count-badge');
    expect(contrast(rgba(count.color, 'dark'), over(rgba(count.background, 'dark'), rgba('var(--accent-fill)', 'dark')))).toBeGreaterThanOrEqual(4.5);
  });

  it('a chosen tab with blue text is readable', () => {
    for (const theme of Object.keys(THEMES)) for (const chain of ['button.itab.active', 'nav.mobile-nav button.mnav-btn[aria-current]', 'div.sheet button.sheet-item[aria-current]']) {
      const width = chain.includes('mnav') ? 390 : 1440;
      const at = (prop: string): Rgba => rgba(valueAt(element(`html${theme === 'light' ? '[data-theme="light"]' : ''} body ${chain}`), prop, width) ?? 'missing', theme);
      const back = over(at('background'), rgba('var(--surface)', theme));
      expect(contrast(at('color'), back), `${chain}, ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('#148 the size of .btn-xs', () => {
  const at = (chain: string, prop: string, viewport = {}): string => {
    const value = valueAt(element(chain), prop, 1024, viewport);
    if (value === null) throw new Error(`no ${prop} for ${chain}`);
    return value;
  };
  const px = (value: string): number => parseFloat(value.replace(/var\((--[\w-]+)\)/, (_, name: string) => THEMES.dark[name] ?? '').replace(/^calc\(/, ''));
  /** Font size and padding (at the sides, above and below the text) of a button. */
  const size = (cls: string): { font: number; side: number; vertical: number } => {
    const [vertical, side] = at(`html body button.${cls}`, 'padding').split(' ').map(px);
    return { font: px(at(`html body button.${cls}`, 'font-size')), side, vertical };
  };

  it('is smaller than .btn-sm, which is smaller than .btn', () => {
    const [xs, sm, md] = ['btn.btn-xs', 'btn.btn-sm', 'btn'].map(size);
    for (const key of ['font', 'side', 'vertical'] as const) {
      expect(xs[key], `xs < sm: ${key}`).toBeLessThan(sm[key]);
      expect(sm[key], `sm < md: ${key}`).toBeLessThan(md[key]);
    }
  });

  it('is as high as the fields beside it in the options bar', () => {
    const { font, vertical } = size('btn.btn-xs');
    const height = font * Number(at('html body button.btn.btn-xs', 'line-height')) + 2 * vertical + 2;
    for (const field of ['input.shield-opt-num', 'input.shield-opt-text', 'select.shield-select.shield-opt-select']) {
      expect(Math.abs(height - px(at(`html body div.shield-options-bar ${field}`, 'height'))), field).toBeLessThan(0.5);
    }
  });

  it('a button with a single character is at least 24 px wide', () => {
    for (const group of ['shield-opt-seg', 'shield-pop-chips', 'shield-layer-row']) {
      expect(at(`html body div.${group} button.btn.btn-xs`, 'min-width'), group).toBe('24px');
      expect(at(`html body div.${group} button.btn.btn-xs`, 'justify-content'), group).toBe('center');
    }
  });

  it('keeps the touch sizes: --tap-min, and --tap-comfort in a sheet of the Shield view', () => {
    const coarse = { coarse: true };
    expect(at('html body div.shield-options-bar button.btn.btn-xs', 'min-height', coarse)).toBe('var(--tap-min)');
    expect(at('html body div.shield-sheet div.shield-options-bar button.btn.btn-xs', 'min-height', coarse)).toBe('var(--tap-comfort)');
    for (const prop of ['padding', 'font-size']) {
      expect(at('html body div.shield-sheet div.shield-pop-chips button.btn.btn-xs', prop, coarse), `sheet, ${prop}`).toBe(at('html body button.btn', prop));
      expect(at('html body div.shield-pop-chips button.btn.btn-xs', prop, coarse), `popover, ${prop}`).toBe(at('html body button.btn.btn-xs', prop));
    }
    expect(cascade().filter((r) => selectors(r).some((s) => /\.btn-xs/.test(s))).flatMap((r) => Object.keys(declarations(r))).filter((p) => /height$/.test(p) && p !== 'line-height')).toEqual([]);
  });
});
