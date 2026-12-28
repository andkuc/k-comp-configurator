// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What strip, parts list, board and info dialog say about a part of the board
import { t, tOnboard } from '../i18n/index';
import type { BoardOnboardPeripheral, BoardProfile, OnboardState } from '../types';

/** Why the part stays off. */
export function onboardBlockedText(board: BoardProfile, ob: BoardOnboardPeripheral, { blockReason }: OnboardState): string {
  return ob.isWirelessSlot ? t('onboard.wirelessBlocked') : t('onboard.disabledReason', { name: tOnboard(board, ob, 'name'), reason: blockReason });
}

/** Tooltip of its switch: what a click does, or why it does nothing. */
export function onboardSwitchTitle(board: BoardProfile, ob: BoardOnboardPeripheral, state: OnboardState): string {
  if (state.isBlocked) return onboardBlockedText(board, ob, state);
  if (ob.isWirelessSlot) return t('onboard.wirelessTitle');
  return t('onboard.toggleTitle', {
    name: tOnboard(board, ob, 'name'),
    pinInfo: ob.pinInfo || '',
    action: t(state.isOn ? 'onboard.actionDisable' : 'onboard.actionEnable')
  });
}
