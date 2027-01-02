// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #90 CSS partials: one ordered manifest, 03 holds the compact shell only, components keep their responsive rules next
// to their base rules, and each workspace owns one partial. #152: no rule of an @media block is dead because a plain rule comes later.
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STYLES_DIR, cascade, cssRules, declarations, element, selectors, stylePartials, valueAt, type CssRule } from './helpers/css-cascade';

const inWidthBlock = (r: CssRule): boolean => r.container.length > 0 || r.media.some((m) => /max-width/.test(m));
/** Classes and ids of the last compound that has any: `.cat-btn` for `.tabs > .cat-btn:hover`, `.row` for `.row input`. */
const subjectKeys = (selector: string): string[] =>
  selector.trim().replace(/::?[\w-]+(\([^)]*\))?/g, '').split(/[\s>+~]+/).map((c) => c.match(/[.#][\w-]+/g) ?? []).filter((k) => k.length).pop() ?? [];

describe('#90 CSS partials', () => {
  it('imports every partial exactly once, in numeric order (= cascade order)', () => {
    const files = readdirSync(STYLES_DIR, { recursive: true }).map(String).filter((f) => f.endsWith('.css') && f !== 'style.css');
    expect(stylePartials()).toEqual(files.sort());
    expect(stylePartials().map((f) => Number(f.slice(0, 2)))).toEqual(files.map((_, i) => i + 1));
  });

  it('keeps 03-mobile.css to the shell: page frame, topbar, ⋯ popover, panel switch, bottom nav, banner, sheet, toast and dialog frame', () => {
    const SHELL = new RegExp(
      '^(?:html|body|:root' +
        '|\\.topbar(?: h1)?|(?:\\.topbar )?\\.(?:brand|topbar-controls)|\\.brand-(?:badge|sub)' +
        '|\\.topbar-controls (?:\\.select-ctrl|#presetSelect)|\\.topbar-actions(?:\\.open)?(?: > \\*| \\.btn)?' +
        '|\\.topbar\\.is-narrow(?: \\.(?:brand|brand-badge|topbar-controls|mobile-[\\w-]+))?' +
        '|(?:\\.topbar-actions )?\\.mobile-[\\w-]+(?: input)?|\\.mnav-[\\w-]+(?:\\[aria-(?:current|disabled)\\])?' +
        '|body\\.is-keyboard-open \\.mobile-nav|\\.sheet(?:-[\\w-]+)?(?:\\[aria-current\\])?' +
        '|\\.workspace(?:-stage)?|\\.sidebar(?:-resizer)?|\\.stage-area|\\.inspector(?:-resizer|-tabs)?' +
        '|body\\[data-mobile-view="\\w+"\\] (?:\\.sidebar|\\.stage-area|\\.inspector|#tabPins|#tabCode)' +
        '|\\.status-toast|\\.error-box|\\.modal(?:-card)?)$'
    );
    const foreign = cascade().filter((r) => r.file === '03-mobile.css').flatMap(selectors).filter((s) => !SHELL.test(s));
    expect(foreign, 'component rules belong next to their base rules').toEqual([]);
  });

  it('never separates a component\'s max-width rules from its base rules', () => {
    const PARTIALS = ['01-base-layout.css', '02-catalog-inspector.css', '09-device.css', '10-settings.css', '11-shield.css', '12-circuit.css'];
    const rules = cascade();
    for (const file of PARTIALS) {
      const baseKeys = (here: boolean): Set<string> =>
        new Set(rules.filter((r) => !inWidthBlock(r) && (r.file === file) === here).flatMap(selectors).flatMap(subjectKeys));
      const own = baseKeys(true);
      const elsewhere = baseKeys(false);
      const separated = rules
        .filter((r) => r.file === file && inWidthBlock(r))
        .flatMap(selectors)
        .filter((s) => !subjectKeys(s).some((k) => own.has(k)) && subjectKeys(s).some((k) => elsewhere.has(k)));
      expect(separated, file).toEqual([]);
    }
  });

  it('gives Device, settings and Shield one partial each', () => {
    const OWNERS: Record<string, RegExp> = {
      '09-device.css': /\.dev-/,
      '10-settings.css': /\.(?:settings|sp-card)-/,
      '11-shield.css': /\.shield-/
    };
    for (const [owner, prefix] of Object.entries(OWNERS)) {
      const files = new Set(cascade().filter((r) => prefix.test(r.selector)).map((r) => r.file));
      expect([...files], String(prefix)).toEqual([owner]);
    }
  });

  it('#213 shows a message and the error box above every layer that covers the page', () => {
    const level = (r: CssRule): number => Number(declarations(r)['z-index'] ?? 0);
    const layers = cascade().filter((r) => declarations(r).position === 'fixed' && declarations(r).inset === '0');
    expect(layers.flatMap(selectors)).toEqual(expect.arrayContaining(['.modal', '.dev-flash-modal-backdrop']));
    for (const width of [360, 1440]) {
      const message = Number(valueAt(element('html body div.toast-region div.status-toast'), 'z-index', width));
      const box = Number(valueAt(element('html body div.toast-region section.error-box'), 'z-index', width));
      expect(box).toBeGreaterThan(Math.max(...layers.map(level)));
      expect(message, 'the box has buttons that answer with a message').toBeGreaterThan(box);
    }
  });

  it('keeps the order that equally specific phone rules rely on', () => {
    const rules = cascade();
    const at = (file: string, selector: string, prop: string, media = ''): number => {
      const i = rules.findIndex((r) => r.file === file && r.media.join() === media && selectors(r).includes(selector) && prop in declarations(r));
      expect(i, `${file} ${media} ${selector} { ${prop} }`).toBeGreaterThanOrEqual(0);
      return i;
    };
    const PHONE = '@media (max-width: 1023px)';
    // The dialog frame overrides the lab sheet card, so it cannot move to .modal-card in 01.
    expect(at('03-mobile.css', '.modal-card', 'width', PHONE)).toBeGreaterThan(at('02-catalog-inspector.css', '.print-modal-card', 'width'));
    // The two-column card grid overrides both base layers of the catalog list.
    const grid = at('02-catalog-inspector.css', '.catalog-list', 'display', PHONE);
    expect(grid).toBeGreaterThan(at('01-base-layout.css', '.catalog-list', 'display'));
    expect(grid).toBeGreaterThan(at('02-catalog-inspector.css', '.catalog-list', 'gap'));
  });
});

describe('#152 rules in @media and @container blocks take effect', () => {
  const isPlain = (r: CssRule): boolean => r.media.length === 0 && r.container.length === 0;
  /** Named like a part of a shorthand, but not set by it. */
  const NO_PART = /^(?:border-(?:radius|collapse|spacing)|flex-(?:direction|wrap|flow)|grid-(?:area|row|column)(?:-\w+)?|overflow-(?:wrap|anchor)|outline-offset)$/;
  const isPart = (long: string, short: string): boolean =>
    (long.startsWith(`${short}-`) && !NO_PART.test(long)) || (short === 'inset' && /^(?:top|right|bottom|left)$/.test(long)) || (short === 'gap' && /^(?:row|column)-gap$/.test(long));
  /** Whether a later declaration sets `prop` again, also as shorthand (`padding` for `padding-left`) or in part. */
  const setsAgain = (later: string, prop: string): boolean => later === prop || isPart(prop, later) || isPart(later, prop);
  /** Declarations of conditional rules that a later plain rule with the same selector overrides, so they never apply. */
  const dead = (rules: CssRule[]): string[] => {
    const plain = new Map<string, { index: number; rule: CssRule }[]>();
    rules.forEach((rule, index) => { if (isPlain(rule)) for (const s of selectors(rule)) plain.set(s, [...(plain.get(s) ?? []), { index, rule }]); });
    return rules.flatMap((rule, index) => isPlain(rule) ? [] : selectors(rule).flatMap((s) => {
      const later = (plain.get(s) ?? []).filter((p) => p.index > index);
      return Object.entries(declarations(rule)).filter(([prop, value]) => later.some((p) => Object.entries(declarations(p.rule))
        .some(([q, v]) => setsAgain(q, prop) && (/!important/.test(v) || !/!important/.test(value)))))
        .map(([prop]) => `${rule.file} ${[...rule.media, ...rule.container].join(' ')} ${s} { ${prop} }`);
    }));
  };

  it('no later plain rule with the same selector overrides them', () => {
    expect(cascade().filter((r) => !isPlain(r)).length, 'rules this test looks at').toBeGreaterThan(200);
    expect(dead(cascade()), 'move the block behind the plain rule, or delete the declaration').toEqual([]);
  });

  it('finds the same property, a shorthand, a part of it and @container, but no rule that wins', () => {
    const css = (text: string): string[] => dead(cssRules('x.css', text)).map((d) => d.replace(/^.* (\S+ \{)/, '$1'));
    const PHONE = '@media (max-width: 599px)';
    expect(css(`${PHONE} { .a { gap: 1px; } } .a { gap: 2px; }`)).toEqual(['.a { gap }']);
    expect(css(`${PHONE} { .a { padding-left: 1px; } } .b, .a { padding: 2px; }`)).toEqual(['.a { padding-left }']);
    expect(css(`${PHONE} { .a { overflow: auto; } } .a { overflow-x: hidden; }`)).toEqual(['.a { overflow }']);
    expect(css(`${PHONE} { .a { left: 0; } } .a { inset: 0; }`)).toEqual(['.a { left }']);
    expect(css('@container dialog (max-width: 600px) { .a { gap: 1px; } } .a { gap: 2px; }')).toEqual(['.a { gap }']);
    expect(css(`${PHONE} { .a { column-gap: 1px; } } .a { gap: 2px; }`)).toEqual(['.a { column-gap }']);
    expect(css(`.a { gap: 2px; } ${PHONE} { .a { gap: 1px; } }`), 'behind the plain rule').toEqual([]);
    expect(css(`${PHONE} { .a { border-radius: 0; flex-wrap: wrap; } } .a { border: none; flex: 1; }`), 'no part of the shorthand').toEqual([]);
    expect(css(`${PHONE} { .a { gap: 1px !important; } } .a { gap: 2px; }`), 'important').toEqual([]);
    expect(css(`${PHONE} { .a { gap: 1px; } } .a:hover { gap: 2px; } .a { color: red; }`), 'other selector or property').toEqual([]);
  });

  it('tightens the Shield header up to 1080 px, not above', () => {
    const at = (chain: string, prop: string, width: number): string | null => valueAt(element(`html body div.shield-header-bar ${chain}`), prop, width);
    for (const [chain, prop, tight, wide] of [
      ['div.shield-header-top', 'padding', '5px 8px', '6px 10px'], ['div.shield-header-top', 'gap', '6px', '8px'],
      ['button.shield-step-btn', 'padding', '0 7px', '0 10px'],
      ['div.shield-options-bar', 'padding', '4px 8px', '5px 10px'], ['div.shield-options-bar', 'gap', '5px', '6px']
    ] as const) {
      for (const width of [1024, 1080]) expect(at(chain, prop, width), `${chain} { ${prop} } at ${width}px`).toBe(tight);
      for (const width of [1081, 1440]) expect(at(chain, prop, width), `${chain} { ${prop} } at ${width}px`).toBe(wide);
    }
  });
});
