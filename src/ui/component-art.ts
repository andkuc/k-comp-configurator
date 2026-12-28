// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The pictures of the modules, each loaded once. Cards on the canvas and the ghost while placing draw copies of them.
import { fetchSvgAssetText } from '../core/svg-asset';

const pictures = new Map<string, SVGElement>();

/** `undefined`: not loaded (yet). A module without a picture is still a module, its card just stays empty. */
export const getComponentArt = (svgFile: string): SVGElement | undefined => pictures.get(svgFile);

export function setComponentArt(svgFile: string, picture: SVGElement): void {
  pictures.set(svgFile, picture);
}

export async function loadComponentArt(svgFile: string): Promise<void> {
  if (pictures.has(svgFile)) return;
  const doc = new DOMParser().parseFromString(await fetchSvgAssetText(svgFile), 'image/svg+xml');
  const picture = doc.querySelector('svg');
  if (!picture) throw new Error(`${svgFile} holds no picture`);
  pictures.set(svgFile, picture);
}

/** For tests: every picture is fetched again. */
export const forgetComponentArt = (): void => pictures.clear();
