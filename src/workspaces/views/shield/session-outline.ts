// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shield Outline Resize, Keep-Out Cutout & Fit / Compact Actions for ShieldSessionStore
import type { BoardProfile, IntUm, ShieldDocument, ShieldOutlineRectUm } from '../../../types';
import {
  computeCompactOutlineRectUm,
  computeFullBoardOutlineRectUm,
  getEditableBaseRectUm,
  rebuildShieldOutlineFromRect,
  type ShieldCommand
} from '../../../core/shield';

export interface ShieldOutlineHost {
  doc: ShieldDocument | null;
  board: BoardProfile | null;
  execute(cmd: ShieldCommand): void;
}

export function applyCustomOutlineAction(
  host: ShieldOutlineHost,
  nextRect: ShieldOutlineRectUm,
  opts?: {
    readonly ignoredCutoutZoneIds?: ReadonlyArray<string>;
    readonly autoCutoutKeepOuts?: boolean;
    readonly cornerRadiusUm?: IntUm;
    readonly label?: string;
    readonly prevDocOverride?: ShieldDocument;
  }
): void {
  if (!host.doc || !host.board) return;
  const prevDoc = opts?.prevDocOverride || host.doc;
  const nextDoc = rebuildShieldOutlineFromRect(prevDoc, host.board, nextRect, opts);
  host.execute({
    label: opts?.label || 'Resize Shield Outline',
    apply: () => nextDoc,
    undo: () => prevDoc
  });
}

export function toggleCutoutZoneAction(host: ShieldOutlineHost, zoneId: string): void {
  if (!host.doc || !host.board) return;
  const curIgnored = new Set(host.doc.outline.ignoredCutoutZoneIds || []);
  if (curIgnored.has(zoneId)) curIgnored.delete(zoneId);
  else curIgnored.add(zoneId);
  applyCustomOutlineAction(host, getEditableBaseRectUm(host.doc.outline), {
    ignoredCutoutZoneIds: Array.from(curIgnored),
    autoCutoutKeepOuts: true,
    label: `Toggle Keep-Out Cutout (${zoneId})`
  });
}

export function toggleAutoCutoutAction(host: ShieldOutlineHost, enabled: boolean): void {
  if (!host.doc || !host.board) return;
  applyCustomOutlineAction(host, getEditableBaseRectUm(host.doc.outline), {
    autoCutoutKeepOuts: enabled,
    label: enabled ? 'Enable Auto Keep-Out Cutouts' : 'Disable Auto Keep-Out Cutouts'
  });
}

export function fitOutlineToBaseboardAction(host: ShieldOutlineHost): void {
  if (!host.doc || !host.board) return;
  applyCustomOutlineAction(host, computeFullBoardOutlineRectUm(host.doc, host.board), {
    label: 'Fit Shield to Baseboard'
  });
}

export function compactOutlineToPartsAction(host: ShieldOutlineHost): void {
  if (!host.doc || !host.board) return;
  applyCustomOutlineAction(host, computeCompactOutlineRectUm(host.doc, host.board), {
    label: 'Compact Shield to Parts'
  });
}
