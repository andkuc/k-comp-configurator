// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Colors of the stylesheets and their WCAG contrast for tests (#123, #149, #151): variables of both themes, transparent
// layers and `color-mix(in srgb, …)`.
import { cascade, declarations, selectors } from './css-cascade';

export type Theme = 'dark' | 'light';
export type Rgba = [number, number, number, number];
export const LIGHT = 'html[data-theme="light"]';

const PLAIN = cascade().filter((r) => r.media.length === 0 && r.container.length === 0);
/** Declarations of all rules outside of `@media` and `@container` with exactly this selector, later ones win. */
export const styleOf = (selector: string): Record<string, string> =>
  Object.assign({}, ...PLAIN.filter((r) => selectors(r).includes(selector)).map(declarations));
/** The variables of both themes. */
export const THEMES: Record<Theme, Record<string, string>> = { dark: styleOf(':root'), light: { ...styleOf(':root'), ...styleOf(LIGHT) } };

const mix = (value: string, theme: Theme): Rgba | null => {
  const [, a, share, b] = /^color-mix\(in srgb, (.+?) (\d+)%, (.+)\)$/.exec(value) ?? [];
  if (!a) return null;
  const p = Number(share) / 100;
  const from = rgba(a, theme);
  if (b === 'transparent') return [from[0], from[1], from[2], from[3] * p];
  const to = rgba(b, theme);
  return from.map((v, i) => v * p + to[i] * (1 - p)) as Rgba;
};
export const rgba = (value: string, theme: Theme): Rgba => {
  const mixed = mix(value.trim(), theme);
  if (mixed) return mixed;
  const v = value.replace(/var\((--[\w-]+)\)/, (_, name: string) => THEMES[theme][name] ?? `missing ${name}`).trim();
  if (v.includes('var(')) return rgba(v, theme);
  if (v === 'transparent' || v === 'none') return [0, 0, 0, 0];
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v)?.[1];
  if (hex) return [...(hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)!).map((h) => parseInt(h, 16)), 1] as Rgba;
  const parts = /^rgba\(([^)]+)\)$/.exec(v)?.[1].split(',').map(Number);
  if (parts?.length !== 4 || parts.some(Number.isNaN)) throw new Error(`no color: ${value} in ${theme}`);
  return parts as Rgba;
};
export const over = (top: Rgba, below: Rgba): Rgba => [0, 1, 2, 3].map((i) => (i < 3 ? top[i] * top[3] + below[i] * (1 - top[3]) : 1)) as Rgba;
const luminance = (c: Rgba): number =>
  c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
/** WCAG contrast of two opaque colors. */
export const contrast = (a: Rgba, b: Rgba): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
