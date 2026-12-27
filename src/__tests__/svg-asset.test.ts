// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// @vitest-environment node
// Vite embeds an SVG below 4 KB as a data: URL, in base64 when it holds <text>. Its bytes are UTF-8 (#196).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fetchSvgAssetText } from '../core/svg-asset';

const moduleSvg = (id: string): string =>
  readFileSync(resolve(process.cwd(), 'catalog/modules', id, 'module.svg'), 'utf8');

const asBase64Url = (svg: string): string =>
  `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;

describe('fetchSvgAssetText with an embedded SVG', () => {
  it.each([
    ['sg90-180', 'SG90 180°'],
    ['sg90-360', 'SG90 360°'],
    ['ds18b20', '4.7kΩ'],
  ])('shows the special signs on the card of %s', async (id, label) => {
    const svg = moduleSvg(id);
    expect(svg).toContain(label);

    const text = await fetchSvgAssetText(asBase64Url(svg));

    expect(text).toContain(`>${label}<`);
    expect(text).toBe(svg);
  });

  it('reads the URL-encoded form with the same result', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>180° 4.7kΩ</text></svg>';
    expect(await fetchSvgAssetText(`data:image/svg+xml,${encodeURIComponent(svg)}`)).toBe(svg);
    expect(await fetchSvgAssetText(asBase64Url(svg))).toBe(svg);
  });
});
