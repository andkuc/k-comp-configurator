// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free DRC Check for Board Material Webs Below MIN_WEB_UM (Presets, User Edge.Cuts Cutouts & Custom Outlines, #105)
import type { ShieldDocument } from '../../../types';
import type { EffectiveShieldOutline } from '../edge-cuts';
import { MIN_WEB_UM, buildShieldMaterialPaths, findThinMaterialWebsUm } from '../shield-material';
import type { ShieldDiagnosticIssue } from './types';

const MAX_WEB_ISSUES = 8;

const mm = (um: number): string => (um / 1000).toFixed(2);

/**
 * The material that gets milled, without fillets: in parametric mode the sharp outline & cutouts plus closed
 * user Edge.Cuts cutouts (fillets only round single corners and never thin a web along an edge, #100);
 * in custom mode the Edge.Cuts loops exactly as drawn.
 */
function milledMaterialPaths(doc: ShieldDocument, effective: EffectiveShieldOutline) {
  if (effective.mode === 'custom-edge-cuts') {
    return buildShieldMaterialPaths(effective.outline.polygon, effective.outline.cutouts.map((c) => c.polygon));
  }
  return buildShieldMaterialPaths(doc.outline.polygon, [
    ...doc.outline.cutouts.map((c) => c.polygon),
    ...effective.userCutoutPolygons
  ]);
}

/**
 * One `warning` per board material web narrower than `MIN_WEB_UM` (narrowest first). The auto-cutout path
 * already removes such webs, so this reports hand-made presets, user Edge.Cuts cutouts and custom outlines.
 */
export function checkMinimumMaterialWebs(doc: ShieldDocument, effective: EffectiveShieldOutline): ShieldDiagnosticIssue[] {
  const webs = findThinMaterialWebsUm(milledMaterialPaths(doc, effective), MIN_WEB_UM);
  return webs.slice(0, MAX_WEB_ISSUES).map((w, idx) => ({
    id: `drc_min_web_${idx}`,
    code: 'DRC_MIN_WEB',
    category: 'drc',
    severity: 'warning',
    title: `Board material web narrower than ${mm(MIN_WEB_UM)} mm`,
    explanation:
      `Near (${mm(w.centerUm.xUm)}, ${mm(w.centerUm.yUm)}) mm only about ${mm(w.widthUm)} mm of board material remains ` +
      `between two cutouts or between a cutout and the board edge. Webs below ${mm(MIN_WEB_UM)} mm cannot be milled ` +
      'reliably and break off easily: move or merge the cutouts, or widen the web.',
    xUm: w.centerUm.xUm,
    yUm: w.centerUm.yUm
  }));
}
