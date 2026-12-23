// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #90 CSS partials: one ordered manifest, 03 holds the compact shell only, components keep their responsive rules next
// to their base rules, and each workspace owns one partial.
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STYLES_DIR, cascade, declarations, selectors, stylePartials, type CssRule } from './helpers/css-cascade';

const inWidthBlock = (r: CssRule): boolean => r.media.some((m) => /max-width/.test(m));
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
        '|body:has\\(> \\.mobile-nav\\.hidden\\)|\\.sheet(?:-[\\w-]+)?(?:\\[aria-current\\])?' +
        '|\\.workspace|\\.sidebar(?:-resizer)?|\\.stage-area|\\.inspector(?:-resizer|-tabs)?' +
        '|body\\[data-mobile-view="\\w+"\\] (?:\\.sidebar|\\.stage-area|\\.inspector|#tabPins|#tabCode)' +
        '|\\.status-toast|\\.modal(?:-card)?)$'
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

  it('keeps the order that equally specific phone rules rely on', () => {
    const rules = cascade();
    const at = (file: string, selector: string, prop: string, media = ''): number => {
      const i = rules.findIndex((r) => r.file === file && r.media.join() === media && selectors(r).includes(selector) && prop in declarations(r));
      expect(i, `${file} ${media} ${selector} { ${prop} }`).toBeGreaterThanOrEqual(0);
      return i;
    };
    const PHONE = '@media (max-width: 960px)';
    // The dialog frame overrides the lab sheet card, so it cannot move to .modal-card in 01.
    expect(at('03-mobile.css', '.modal-card', 'width', PHONE)).toBeGreaterThan(at('02-catalog-inspector.css', '.print-modal-card', 'width'));
    // The collapsible legend in 06 keeps winning the padding over the ≤ 560 px rule.
    expect(at('02-catalog-inspector.css', '.pin-legend', 'padding', '@media (max-width: 560px)')).toBeLessThan(at('06-usability-info.css', '.pin-legend', 'padding'));
    // The two-column card grid overrides both base layers of the catalog list.
    const grid = at('02-catalog-inspector.css', '.catalog-list', 'display', PHONE);
    expect(grid).toBeGreaterThan(at('01-base-layout.css', '.catalog-list', 'display'));
    expect(grid).toBeGreaterThan(at('02-catalog-inspector.css', '.catalog-list', 'gap'));
  });
});
