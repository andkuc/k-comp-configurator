// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #88 / #92 Breakpoint contract: every `@media` width or height in the app styles is a size class from
// ui/layout/breakpoints.ts or a legacy width on a shrinking allowlist, and only ui/layout/viewport.ts reads the window
// size or media queries.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMPACT_MAX_PX,
  EXPANDED_MIN_PX,
  MEDIUM_MAX_PX,
  MEDIUM_MIN_PX,
  PIN_LEGEND_COMPACT_MAX_PX,
  SHORT_MAX_HEIGHT_PX,
  VIEWPORT_QUERIES
} from '../ui/layout/breakpoints';

const ROOT = process.cwd();
const SRC = resolve(ROOT, 'src');

/** Standalone documents the app exports (iBOM, paper template): their CSS never styles the app. */
const EXPORT_DOCS_DIR = 'src/core/shield/export/';

/**
 * Widths that are not named breakpoints yet, counted per file. The list may only shrink: a removed rule must leave
 * it, and a new width needs a named breakpoint instead.
 */
const LEGACY_WIDTHS: Record<string, Record<string, number>> = {
  'src/styles/01-base-layout.css': { 'max-width: 400px': 1 },
  'src/styles/04-workbench-themes.css': { 'max-width: 1180px': 1 },
  // Also matches the printed charter: an A4 page is 718 px wide between its margins, so this one is no window class.
  'src/styles/07-multiboard-charter.css': { 'max-width: 720px': 1 },
  'src/styles/08-workspace-shell.css': {
    'max-width: 1080px': 1,
    'max-width: 1180px': 1,
    'max-width: 1220px': 1,
    'max-width: 1360px': 1,
    'max-width: 1420px': 1
  },
  'src/styles/11-shield.css': { 'max-width: 860px': 1, 'max-width: 1080px': 1 }
};
/** Ratchet ceiling for the allowlist above (19 rules on 2026-12-22, 10 since #92); lower it whenever a legacy width goes. */
const LEGACY_WIDTH_CEILING = 10;

const NAMED_SIZES = new Set([
  `max-width: ${COMPACT_MAX_PX}px`,
  `max-width: ${MEDIUM_MAX_PX}px`,
  `min-width: ${MEDIUM_MIN_PX}px`,
  `min-width: ${EXPANDED_MIN_PX}px`,
  `max-height: ${SHORT_MAX_HEIGHT_PX}px`
]);

/** Window size and media query APIs; mirrors the `viewport` token of [HEADLESS+] in scripts/boundary-rules.mjs. */
const VIEWPORT_API = /\b(?:innerWidth|innerHeight|outerWidth|outerHeight|matchMedia|visualViewport)\b/;
const VIEWPORT_SERVICE = 'src/ui/layout/viewport.ts';
/** A comparison against a viewport threshold literal (`<= 1023`, `> 1280`, …); 600 and 1024 are also plain numbers. */
const THRESHOLD_COMPARE = /[<>]=?\s*(?:599|96[01]|1023|1280)\b/;

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' || e.name === 'packs' ? [] : walk(full);
    return [full];
  });
}

const rel = (file: string): string => relative(ROOT, file).replace(/\\/g, '/');
const stripComments = (code: string): string =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const SOURCE_FILES = walk(SRC).map((f) => ({ rel: rel(f), code: readFileSync(f, 'utf-8') }));

/** App stylesheets: every `.css` under src/ plus CSS-in-TS (e.g. the doc editor), without the export documents. */
const STYLE_SOURCES = SOURCE_FILES.filter(
  (f) => (f.rel.endsWith('.css') || (f.rel.endsWith('.ts') && f.code.includes('@media'))) && !f.rel.startsWith(EXPORT_DOCS_DIR)
);

/** `{ file: { 'max-width: 1023px': n } }` for every width or height feature inside an `@media` prelude. */
function scanMediaSizes(): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const { rel: file, code } of STYLE_SOURCES) {
    const css = code.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, prelude] of css.matchAll(/@media([^{]*)\{/g)) {
      for (const [, kind, value, unit] of prelude.matchAll(/\(\s*((?:max|min)-(?:width|height))\s*:\s*([\d.]+)\s*([a-z%]*)\s*\)/g)) {
        const key = `${kind}: ${value}${unit}`;
        (out[file] ??= {})[key] = (out[file][key] ?? 0) + 1;
      }
    }
  }
  return out;
}

describe('#88 breakpoint contract', () => {
  it('builds the registered media queries from the named breakpoints', () => {
    expect([COMPACT_MAX_PX, MEDIUM_MIN_PX, MEDIUM_MAX_PX, EXPANDED_MIN_PX, SHORT_MAX_HEIGHT_PX], 'M-D1').toEqual([599, 600, 1023, 1024, 500]);
    expect(VIEWPORT_QUERIES.compact.media).toBe(`(max-width: ${COMPACT_MAX_PX}px)`);
    expect(VIEWPORT_QUERIES.compact.maxWidthPx).toBe(COMPACT_MAX_PX);
    expect(VIEWPORT_QUERIES.pinLegendCompact.media).toBe(`(max-width: ${PIN_LEGEND_COMPACT_MAX_PX}px)`);
    expect(VIEWPORT_QUERIES.pinLegendCompact.maxWidthPx).toBe(PIN_LEGEND_COMPACT_MAX_PX);
    expect(VIEWPORT_QUERIES.mobileShell.media).toBe(`(max-width: ${MEDIUM_MAX_PX}px)`);
    expect(VIEWPORT_QUERIES.mobileShell.maxWidthPx).toBe(MEDIUM_MAX_PX);
    // Scoped to the mobile shell: a low desktop window keeps the desktop layout.
    expect(VIEWPORT_QUERIES.short.media).toBe(`(max-width: ${MEDIUM_MAX_PX}px) and (max-height: ${SHORT_MAX_HEIGHT_PX}px)`);
    expect([VIEWPORT_QUERIES.short.maxWidthPx, VIEWPORT_QUERIES.short.maxHeightPx]).toEqual([MEDIUM_MAX_PX, SHORT_MAX_HEIGHT_PX]);
    expect(VIEWPORT_QUERIES.finePointer.media).toBe('(any-pointer: fine)');
  });

  it('finds the mobile-shell and the desktop breakpoint in the app styles (CSS and JS share one threshold)', () => {
    const all = Object.values(scanMediaSizes()).flatMap((m) => Object.keys(m));
    expect(all).toContain(`max-width: ${MEDIUM_MAX_PX}px`);
    expect(all).toContain(`min-width: ${EXPANDED_MIN_PX}px`);
    // The doc editor's CSS-in-TS is part of the scan, so its narrow rule follows the same breakpoint.
    expect(STYLE_SOURCES.map((f) => f.rel)).toContain('src/ui/doc-editor.ts');
  });

  it('allows any other @media size only from the shrinking legacy allowlist', () => {
    const legacy: Record<string, Record<string, number>> = {};
    for (const [file, widths] of Object.entries(scanMediaSizes())) {
      for (const [key, count] of Object.entries(widths)) {
        if (!NAMED_SIZES.has(key)) (legacy[file] ??= {})[key] = count;
      }
    }
    // A new width fails here (name it in breakpoints.ts); a removed one fails too (shrink LEGACY_WIDTHS).
    expect(legacy).toEqual(LEGACY_WIDTHS);
    const total = Object.values(LEGACY_WIDTHS).flatMap((m) => Object.values(m)).reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(LEGACY_WIDTH_CEILING);
  });

  it('reads the window size and media queries only in the viewport service', () => {
    const offenders = SOURCE_FILES
      .filter((f) => f.rel.endsWith('.ts') && f.rel !== VIEWPORT_SERVICE && VIEWPORT_API.test(stripComments(f.code)))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
    expect(VIEWPORT_API.test(stripComments(readFileSync(resolve(ROOT, VIEWPORT_SERVICE), 'utf-8')))).toBe(true);
  });

  it('compares against viewport thresholds only through breakpoints.ts, and isMobileViewport() is gone', () => {
    const scripts = SOURCE_FILES.filter((f) => f.rel.endsWith('.ts'));
    expect(scripts.filter((f) => THRESHOLD_COMPARE.test(stripComments(f.code))).map((f) => f.rel)).toEqual([]);
    expect(scripts.filter((f) => /\bisMobileViewport\b/.test(f.code)).map((f) => f.rel)).toEqual([]);
  });

  it('keeps every viewport decision out of the headless layers', () => {
    const headless = /^src\/(?:types|boards|catalog|store|services|core)\//;
    const offenders = SOURCE_FILES
      .filter((f) => headless.test(f.rel) && f.rel.endsWith('.ts'))
      .filter((f) => /ui\/layout\//.test(stripComments(f.code)) || VIEWPORT_API.test(stripComments(f.code)))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });
});
