// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Pre-Flight Hint for Automatic Silkscreen Labels Omitted for Space (#79)
import type { BoardProfile, PlacedShieldPart, ShieldDocument } from '../../../types';
import { getAutoSilkscreenLayout, type AutoSilkscreenOmission } from '../auto-silkscreen';
import type { ShieldDiagnosticIssue } from './types';

/** "pin labels VCC, GND and value 10k" */
function describeOmitted(list: ReadonlyArray<AutoSilkscreenOmission>): string {
  const pins = list.filter((o) => o.kind === 'pin').map((o) => o.text);
  const parts: string[] = pins.length > 0 ? [`pin label${pins.length > 1 ? 's' : ''} ${pins.join(', ')}`] : [];
  for (const o of list) {
    if (o.kind === 'refdes') parts.push(`name ${o.text}`);
    else if (o.kind === 'value') parts.push(`value ${o.text}`);
  }
  return parts.join(' and ');
}

function omissionIssue(part: PlacedShieldPart, list: ReadonlyArray<AutoSilkscreenOmission>): ShieldDiagnosticIssue {
  const n = list.length;
  const ref = part.refDes;
  const howTo = part.role === 'base-header' ? `Move the parts next to ${ref} away` : `Move ${ref} or its neighbours`;
  return {
    id: `silk_omit_${part.id}`,
    code: 'SILK_LABELS_OMITTED',
    category: 'silkscreen',
    severity: 'info',
    title: `Silkscreen: ${n} label${n > 1 ? 's' : ''} omitted on ${ref}`,
    explanation:
      `No free spot for the ${describeOmitted(list)} next to ${ref} without touching pads, other labels or the board edge. ` +
      `${howTo} to print ${n > 1 ? 'them' : 'it'}; all other labels are printed as shown.`,
    xUm: part.xUm,
    yUm: part.yUm,
    partId: part.id
  };
}

/**
 * One `info` card per part whose automatic silkscreen labels found no free spot (document order).
 * Kinds switched off in `silkscreenOptions` are not reported; the export status is unaffected.
 */
export function checkAutoSilkscreenOmissions(doc: ShieldDocument, board: BoardProfile): ShieldDiagnosticIssue[] {
  const byPart = new Map<string, AutoSilkscreenOmission[]>();
  for (const o of getAutoSilkscreenLayout(doc, board).omitted) {
    const list = byPart.get(o.partId);
    if (list) list.push(o);
    else byPart.set(o.partId, [o]);
  }
  const issues: ShieldDiagnosticIssue[] = [];
  for (const part of doc.parts) {
    const list = byPart.get(part.id);
    if (list) issues.push(omissionIssue(part, list));
  }
  return issues;
}
