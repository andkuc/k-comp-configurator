// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The part of the Hardware canvas that is in view, in SVG units. `showView()` in ./layout changes it and puts it on the canvas.
import { BASE_VB } from '../../core/constants';
import type { ViewBoxRect } from '../../types';

let viewBox: Readonly<ViewBoxRect> = { ...BASE_VB };

export const getViewBox = (): Readonly<ViewBoxRect> => viewBox;

export function setViewBox(next: Readonly<ViewBoxRect>): void {
  viewBox = { ...next };
}
