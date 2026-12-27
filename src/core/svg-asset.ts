// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Loads the text of an SVG asset (URL, bundled path or data: URL); caching is up to the caller
import { resolveAssetUrl } from './constants';

/** atob() gives one character per byte; signs such as ° or Ω take two bytes in UTF-8. */
function decodeBase64Utf8(payload: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(payload), (char) => char.charCodeAt(0)));
}

function decodeSvgDataUrl(dataUrl: string): string | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const meta = dataUrl.slice(0, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  if (/;base64/i.test(meta)) {
    return typeof atob === 'function' ? decodeBase64Utf8(payload) : null;
  }
  try {
    return decodeURIComponent(payload);
  } catch {
    return payload;
  }
}

export async function fetchSvgAssetText(svgAsset: string): Promise<string> {
  if (/^data:image\/svg\+xml/i.test(svgAsset)) {
    const decoded = decodeSvgDataUrl(svgAsset);
    if (decoded !== null) return decoded;
  }
  const res = await fetch(resolveAssetUrl(svgAsset));
  if (!res.ok) throw new Error(`SVG load failed (${res.status})`);
  return res.text();
}
