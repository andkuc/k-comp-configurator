// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Board Pin Info: label and who uses the pin, for the hover tooltip and the info pinned by a tap (#95)
import { getActiveBoard } from '../../boards';
import { getExternalPinClaims, getOnboardPinUsage } from '../../core/hardware';
import { escapeHtml } from '../../core/html';
import { t, tBlockedPin } from '../../i18n/index';
import type { TouchInfo } from '../input/touch-model';
import { getPendingLink } from './canvas-selection';
import { bindCanvasInfo } from './info-tip';

function boardPinInfo(pinId: string): TouchInfo | null {
  const meta = getActiveBoard().pins[pinId];
  if (!meta) return null;
  const ext = getExternalPinClaims()[pinId];
  const ob = getOnboardPinUsage()[pinId];
  let status = t('tip.pinFree');
  if (meta.blocked) {
    status = t('tip.pinReserved', { reason: escapeHtml(tBlockedPin(pinId, true)) });
  } else if (ext) {
    status = t('tip.pinWired', { comp: escapeHtml(ext.compName), pin: escapeHtml(ext.compPinId) });
  } else if (ob) {
    const hint = ob.dip ? t('tip.hintDip', { dip: ob.dip }) : t('tip.hintChip');
    status = t('tip.pinOnboard', { name: escapeHtml(ob.name), hint });
  }
  return { html: `<strong>${escapeHtml(meta.label)}</strong><br>${status}` };
}

/** Info of board pin `pinId` on its hit area; a tap also ends a circuit wire that waits for its second pin. */
export function bindBoardPinInfo(hit: Element, pinId: string): void {
  bindCanvasInfo(hit, () => boardPinInfo(pinId), {
    key: `pin:${pinId}`,
    pin: true,
    link: () => getPendingLink()?.toBoardPin(pinId)
  });
}
