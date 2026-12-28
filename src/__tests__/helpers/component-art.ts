// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// An empty picture for every module, so that cards are drawn without loading anything
import { CATALOG } from '../../catalog';
import { SVG_NS } from '../../core/constants';
import { forgetComponentArt, setComponentArt } from '../../ui/component-art';

export function giveEveryModuleArt(): void {
  forgetComponentArt();
  for (const { svgFile } of CATALOG.components) setComponentArt(svgFile, document.createElementNS(SVG_NS, 'svg'));
}
