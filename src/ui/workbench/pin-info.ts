// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Board Pin Info: label and who uses the pin, for the hover tooltip and the info pinned by a tap (#95)
import { findPowerInput, minInputVoltage, resolveBoardNet } from '../../core/board-nets';
import { html, joinHtml, type Html } from '../../core/html';
import { getNetMeta } from '../../core/net-meta';
import { getLocale, t, tBlockedPin } from '../../i18n/index';
import { projectStore } from '../../store';
import type { BoardPowerInput } from '../../types';
import type { TouchInfo } from '../input/touch-model';
import { tHtml } from '../markup';
import { getPendingLink } from './canvas-selection';
import { bindCanvasInfo } from './info-tip';

/** What a source at this input has to deliver, and the switch that puts it on the rail. */
function supplyInputInfo(input: BoardPowerInput): Html {
  const min = minInputVoltage(input).toLocaleString(getLocale(), { minimumFractionDigits: 1 });
  const lines = [t('tip.supplyInput', { min, rail: input.feeds })];
  for (const stage of input.stages) {
    if (stage.kind === 'selector') lines.push(t('tip.supplySwitch', { ref: stage.ref, pos: stage.position }));
  }
  return joinHtml(lines, html`<br>`);
}

function boardPinInfo(pinId: string): TouchInfo | null {
  const { board, pinOccupancy } = projectStore.getDerived();
  const meta = board.pins[pinId];
  if (!meta) return null;
  const { claim: ext, onboard: ob, parts } = pinOccupancy[pinId];
  // A 5 V pin can also take a supply, but its first purpose is to feed modules, so it keeps the info of a rail.
  const input = resolveBoardNet(board, pinId).nominalVoltageV === undefined ? findPowerInput(board, pinId) : undefined;
  const partsInfo = parts.length ? t('tip.pinParts', { parts: parts.join(', ') }) : '';
  // A bus stays open for modules with pull-ups on it, every other pin is taken by its circuit parts (#197).
  let status: Html | string = partsInfo && !meta.shared ? '' : t('tip.pinFree');
  if (meta.blocked) {
    status = t('tip.pinReserved', { reason: tBlockedPin(board, pinId, true) });
  } else if (ext) {
    status = t('tip.pinWired', { comp: ext.compName, pin: ext.compPinId });
  } else if (ob) {
    const hint = ob.dip ? t('tip.hintDip', { dip: ob.dip }) : t('tip.hintChip');
    status = tHtml('tip.pinOnboard', { name: ob.name, hint });
  } else if (input) {
    status = supplyInputInfo(input);
  } else if (meta.caps.includes('DC_IN_GND')) {
    status = getNetMeta(board, pinId).label;
  }
  return { html: html`<strong>${meta.label}</strong><br>${joinHtml([status, partsInfo].filter(Boolean), html`<br>`)}` };
}

/** Info of board pin `pinId` on its hit area; a tap also ends a circuit wire that waits for its second pin. */
export function bindBoardPinInfo(hit: Element, pinId: string): void {
  bindCanvasInfo(hit, () => boardPinInfo(pinId), {
    key: `pin:${pinId}`,
    pin: true,
    link: () => getPendingLink()?.toBoardPin(pinId)
  });
}
