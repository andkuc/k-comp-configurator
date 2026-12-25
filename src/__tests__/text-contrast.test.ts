// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #151 Text has at least 4.5:1 (WCAG AA) in both themes: every color rule of the partials and of the AI assistant on the
// background it stands on, badges inside colored controls, the placeholders, and the exported HTML pages.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { createShieldFromBoard, generatePrintablePaperTemplateHtml, generateShieldIBomHtml } from '../core/shield';
import { beats, cascade, cssRules, declarations, element, selectors, specificity, valueAt, type CssRule } from './helpers/css-cascade';
import { THEMES, contrast, over, rgba, styleOf, type Rgba, type Theme } from './helpers/css-contrast';

const AI_CSS = 'src/extensions/ai-assistant/ai-assistant.css';
const RULES: CssRule[] = [...cascade(), ...cssRules('ai-assistant.css', readFileSync(AI_CSS, 'utf8'))].filter((r) => !r.media.some((m) => /print/.test(m)));
const NAMES = Object.keys(THEMES) as Theme[];
const FOR_LIGHT = /^(?::where\()?(?:html|:root)\[data-theme="light"\]\)? /;
const bare = (selector: string): string => selector.replace(FOR_LIGHT, '');
/** The same control without its state: `.itab` for `.itab.active` and `.itab:hover`. */
const atRest = (selector: string): string => selector.replace(/:(?:hover|active|focus|focus-visible|disabled)(?![\w-])|:not\([^)]*\)|:where\([^)]*\)|\.(?:active|is-[\w-]+)|\[aria-[^\]]*\]/g, '');

/** What stands behind a text whose rule has no opaque background of its own. Default: the two panel colors. */
const GROUNDS: [RegExp, (theme: Theme) => string][] = [
  [/^\.(?:charter-banner) /, () => '#0f172a'],
  [/^\.stop-banner /, () => '#991b1b'],
  [/^\.(?:charter|ch-pin|print)-/, () => '#ffffff'], // sheets of paper, white in both themes
  [/^(?:#codeOutput|\.code-block) /, (theme) => winner('.code-block', 'background', theme) ?? ''],
  [/^\.(?:btn-accent-ghost|shield-step-btn|shield-status-btn|shield-outline-dd-btn|lang-menu-popover \.lang-item)(?:\.active|:where\(:hover, \.active, \.is-open\)) /, () => 'var(--accent-fill)'],
  [/^\.api-toggle-btn:where\(\.is-open\) /, () => winner('.api-toggle-btn.is-open', 'background', 'dark') ?? '']
];
const NOT_CHECKED: Record<string, string> = {
  '.brand-sep': 'the slash between brand and project name is decoration',
  '.tip-muted': 'only in .board-tooltip, which sets its color for light',
  '.carrier-toggle-btn': 'also a .zoom-btn-text, which sets its color for light'
};

interface Paint {
  light: boolean;
  spec: [number, number, number];
  order: number;
  color?: string;
  background?: string;
}
/** Text colors and backgrounds by selector without the theme, so a lookup does not walk through all rules. */
const PAINTS = new Map<string, Paint[]>();
RULES.forEach((rule, order) => {
  const d = declarations(rule);
  const [color, background] = [d.color, d.background ?? d['background-color']].map((v) => v?.replace(/\s*!important$/, ''));
  if (color || background) for (const s of selectors(rule)) PAINTS.set(bare(s), [...(PAINTS.get(bare(s)) ?? []), { light: FOR_LIGHT.test(s), spec: specificity(s), order, color, background }]);
});

/** The value that wins for a control in a state, over the rules of the state and of the control at rest. */
function winner(selector: string, prop: 'color' | 'background', theme: Theme): string | null {
  const best = [...new Set([selector, atRest(selector)])].flatMap((s) => PAINTS.get(s) ?? [])
    .filter((p) => p[prop] && (theme === 'light' || !p.light))
    .reduce<Paint | null>((a, b) => (a && (beats(a.spec, b.spec) || a.order - b.order) > 0 ? a : b), null);
  return best?.[prop] ?? null;
}
/** Inherited colors, and variables nobody defines, say nothing about the text. */
const isColor = (value: string | null, theme: Theme): value is string =>
  value !== null && !/inherit|currentcolor|gradient|url\(/i.test(value) && [...value.matchAll(/var\((--[\w-]+)/g)].every(([, name]) => name in THEMES[theme]);

/** Contrast of a rule's text on the least favorable ground, or null without a color. */
function textContrast(selector: string, theme: Theme): number | null {
  const color = winner(selector, 'color', theme);
  if (!isColor(color, theme)) return null;
  const background = winner(selector, 'background', theme);
  if (background !== null && !isColor(background, theme)) return null;
  const ground = GROUNDS.find(([pattern]) => pattern.test(selector))?.[1](theme);
  return Math.min(...(ground ? [ground] : ['var(--surface)', 'var(--surface-2)']).map((g) => {
    const back = over(background ? rgba(background, theme) : [0, 0, 0, 0], rgba(g, theme));
    return contrast(over(rgba(color, theme), back), back);
  }));
}

describe('#151 text colors', () => {
  // Also rules that change only the background, such as the hover of a button
  const PAINTED = [...PAINTS.keys()].filter((s) => !(s in NOT_CHECKED));

  it('every rule with a color or a background keeps 4.5:1 in both themes', () => {
    for (const theme of NAMES) {
      const checked = PAINTED.map((s) => ({ s, ratio: textContrast(s, theme) })).filter((c): c is { s: string; ratio: number } => c.ratio !== null);
      expect(checked.length, `rules this test looks at, ${theme}`).toBeGreaterThan(400);
      expect(checked.filter((c) => c.ratio < 4.5).map((c) => `${c.s} (${c.ratio.toFixed(2)})`), theme).toEqual([]);
    }
  });

  it('text in the accent color takes --accent-ink, the variant that is darker in light', () => {
    expect(RULES.filter((r) => /^var\(--accent\)/.test(declarations(r).color ?? '')).map((r) => r.selector)).toEqual([]);
    expect(rgba('var(--accent-ink)', 'dark')).toEqual(rgba('var(--accent)', 'dark'));
    for (const ground of ['--bg', '--surface', '--surface-2', '--surface-3']) {
      expect(contrast(rgba('var(--accent-ink)', 'light'), rgba(`var(${ground})`, 'light')), ground).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('#151 text inside colored controls', () => {
  /** Backgrounds of the elements of a chain laid over each other, from the outside in. */
  const onGround = (chain: string, theme: Theme): { color: Rgba; back: Rgba } => {
    const parts = chain.split(' ');
    const at = (n: number, prop: string): string | null => valueAt(element(`html${theme === 'light' ? '[data-theme="light"]' : ''} body ${parts.slice(0, n).join(' ')}`), prop, 1440);
    const back = parts.reduce<Rgba>((below, _, i) => over(rgba(at(i + 1, 'background') ?? 'none', theme), below), rgba('var(--surface)', theme));
    const own = parts.map((_, i) => at(parts.length - i, 'color')).find((c) => c && c !== 'inherit');
    if (!own) throw new Error(`no color for ${chain}`);
    return { color: over(rgba(own, theme), back), back };
  };

  it('badges, counts and warnings are readable in every state', () => {
    const CHAINS = [
      'button.shield-part-btn span.shield-part-meta span.shield-badge', 'button.shield-part-btn.active span.shield-part-meta span.shield-badge',
      'button.btn.btn-xs.shield-outline-dd-btn.active span.shield-badge',
      ...['', '.is-ok', '.is-warn', '.is-err'].flatMap((s) => ['button.shield-step-btn', 'button.shield-step-btn.active'].map((b) => `div.shield-stepper ${b} span.shield-step-badge${s}`)),
      ...['button.shield-status-btn', 'button.shield-status-btn.active', 'button.btn.btn-xs.shield-outline-dd-btn', 'button.btn.btn-xs.shield-outline-dd-btn.active'].map((b) => `${b} span.shield-status-pill-badge`)
    ];
    for (const theme of NAMES) for (const chain of CHAINS) {
      const { color, back } = onGround(chain, theme);
      expect(contrast(color, back), `${chain}, ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the count on the open API button is readable on its purple', () => {
    const count = styleOf('.api-toggle-btn:where(.is-open) .btn-count-badge');
    const purple = rgba(styleOf('.api-toggle-btn.is-open').background, 'dark');
    expect(contrast(rgba(count.color ?? 'missing', 'dark'), over(rgba(count.background, 'dark'), purple))).toBeGreaterThanOrEqual(4.5);
  });

  it('the badges of the stepper stay readable on the tint of a hovered step', () => {
    const tint = RULES.filter((r) => selectors(r).includes('.shield-step-btn:hover')).map((r) => declarations(r).background).join();
    for (const s of ['.shield-step-badge', '.shield-step-badge.is-ok', '.shield-step-badge.is-warn', '.shield-step-badge.is-err']) {
      const back = over(rgba(winner(s, 'background', 'dark') ?? '', 'dark'), over(rgba(tint, 'dark'), rgba('var(--surface-2)', 'dark')));
      expect(contrast(rgba(winner(s, 'color', 'dark') ?? '', 'dark'), back), s).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('#151 placeholders', () => {
  const color = (selector: string, theme: Theme): Rgba => rgba(winner(selector, 'color', theme) ?? 'missing', theme);

  it('every field has a readable placeholder, on the dark panels and on the white sheets', () => {
    for (const theme of NAMES) {
      for (const field of ['input', 'textarea']) for (const ground of ['--bg', '--surface', '--surface-2']) {
        expect(contrast(color(`${field}::placeholder`, theme), rgba(`var(${ground})`, theme)), `${field} on ${ground}, ${theme}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const field of ['.charter-input', '.charter-textarea']) {
        expect(contrast(color(`${field}::placeholder`, theme), color(field, theme)), `${field}, ${theme}: not like typed text`).toBeGreaterThan(3);
        expect(contrast(color(`${field}::placeholder`, theme), rgba(winner(field, 'background', theme) ?? '', theme)), `${field}, ${theme}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('the fields of the AI assistant have the colors of the settings fields', () => {
    for (const file of ['settings-panel.ts', 'drawer-view.ts']) {
      const inputs = [...readFileSync(`src/extensions/ai-assistant/${file}`, 'utf8').matchAll(/<input id="\w+" type="(?:text|password)" class="([^"]+)"/g)].map((m) => m[1]);
      expect(inputs.length, file).toBeGreaterThan(0);
      expect(new Set(inputs), file).toEqual(new Set(['settings-input']));
    }
  });
});

describe('#151 exported pages', () => {
  const doc = createShieldFromBoard(BOARDS['kcomp-v2']);
  const PAGES = {
    iBOM: generateShieldIBomHtml(doc, BOARDS['kcomp-v2'], 'Test'),
    'paper test-fit': generatePrintablePaperTemplateHtml(doc, BOARDS['kcomp-v2'], 'Test')
  };

  for (const [name, html] of Object.entries(PAGES)) {
    const rules = cssRules(name, /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '').filter((r) => r.media.length === 0);
    const of = (selector: string, prop: string): string | undefined => rules.filter((r) => selectors(r).includes(selector)).map((r) => declarations(r)[prop]).filter(Boolean).pop();
    const page = rgba(of('body', 'background') ?? '', 'dark');

    it(`${name}: buttons and text have 4.5:1`, () => {
      const button = of('button', 'color') ?? '';
      const pairs = [['button', button, of('button', 'background')], ['button.active', of('button.active', 'color') ?? button, of('button.active', 'background') ?? of('button', 'background')],
        ...['body', '.meta', 'th', '.sub'].filter((s) => of(s, 'color')).map((s) => [s, of(s, 'color'), of(s, 'background')])];
      for (const [selector, ink, ground] of pairs) {
        const back = ground ? rgba(ground, 'dark') : page;
        expect(contrast(rgba(ink ?? '', 'dark'), back), `${selector}: ${ink} on ${ground ?? 'the page'}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it('iBOM: the small text of a soldered row stays readable, also when the row is selected', () => {
    const rule = (selector: string): Record<string, string> => Object.assign({}, ...cssRules('iBOM', /<style>([\s\S]*?)<\/style>/.exec(PAGES.iBOM)?.[1] ?? '').filter((r) => r.media.length === 0 && r.selector === selector).map(declarations));
    const page = rgba(rule('body').background, 'dark');
    const opacity = Number(rule('tr.ib-row.is-done').opacity);
    const faded = (c: Rgba): Rgba => over([c[0], c[1], c[2], opacity], page);
    const ink = rgba(rule('tr.ib-row.is-done .sub').color, 'dark');
    for (const row of [page, over(rgba(rule('tr.ib-row.is-hi').background, 'dark'), page)]) {
      expect(contrast(faded(ink), faded(row))).toBeGreaterThanOrEqual(4.5);
    }
  });
});
