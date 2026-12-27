// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Board Pin Info: label and who uses the pin, for the hover tooltip and the info pinned by a tap (#95)
import { getActiveBoard } from '../../boards';
import { findPowerInput, minInputVoltage, resolveBoardNet } from '../../core/board-nets';
import { getPinOccupancy } from '../../core/hardware';
import { escapeHtml } from '../../core/html';
import { getNetMeta } from '../../core/net-meta';
import { getLocale, t, tBlockedPin } from '../../i18n/index';
import type { BoardPowerInput } from '../../types';
import type { TouchInfo } from '../input/touch-model';
import { getPendingLink } from './canvas-selection';
import { bindCanvasInfo } from './info-tip';

/** What a source at this input has to deliver, and the switch that puts it on the rail. */
function supplyInputInfo(input: BoardPowerInput): string {
  const min = minInputVoltage(input).toLocaleString(getLocale(), { minimumFractionDigits: 1 });
  const lines = [t('tip.supplyInput', { min, rail: escapeHtml(input.feeds) })];
  for (const stage of input.stages) {
    if (stage.kind === 'selector') lines.push(t('tip.supplySwitch', { ref: escapeHtml(stage.ref), pos: escapeHtml(stage.position) }));
  }
  return lines.join('<br>');
}

function boardPinInfo(pinId: string): TouchInfo | null {
  const board = getActiveBoard();
  const meta = board.pins[pinId];
  if (!meta) return null;
  const { claim: ext, onboard: ob, parts } = getPinOccupancy()(pinId);
  // A 5 V pin can also take a supply, but its first purpose is to feed modules, so it keeps the info of a rail.
  const input = resolveBoardNet(board, pinId).nominalVoltageV === undefined ? findPowerInput(board, pinId) : undefined;
  const partsInfo = parts.length ? t('tip.pinParts', { parts: escapeHtml(parts.join(', ')) }) : '';
  // A bus stays open for modules with pull-ups on it, every other pin is taken by its circuit parts (#197).
  let status = partsInfo && !meta.shared ? '' : t('tip.pinFree');
  if (meta.blocked) {
    status = t('tip.pinReserved', { reason: escapeHtml(tBlockedPin(pinId, true)) });
  } else if (ext) {
    status = t('tip.pinWired', { comp: escapeHtml(ext.compName), pin: escapeHtml(ext.compPinId) });
  } else if (ob) {
    const hint = ob.dip ? t('tip.hintDip', { dip: ob.dip }) : t('tip.hintChip');
    status = t('tip.pinOnboard', { name: escapeHtml(ob.name), hint });
  } else if (input) {
    status = supplyInputInfo(input);
  } else if (meta.caps.includes('DC_IN_GND')) {
    status = escapeHtml(getNetMeta(pinId).label);
  }
  return { html: `<strong>${escapeHtml(meta.label)}</strong><br>${[status, partsInfo].filter(Boolean).join('<br>')}` };
}

/** Info of board pin `pinId` on its hit area; a tap also ends a circuit wire that waits for its second pin. */
export function bindBoardPinInfo(hit: Element, pinId: string): void {
  bindCanvasInfo(hit, () => boardPinInfo(pinId), {
    key: `pin:${pinId}`,
    pin: true,
    link: () => getPendingLink()?.toBoardPin(pinId)
  });
}
