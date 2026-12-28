// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// How the DIP switches have to be set, and which parts of the board are on, off or kept off by something on their pins
import { boardOf, getOnboardDipIds } from '../../boards';
import { t, tDipName } from '../../i18n/index';
import type { Design, DipSwitchSpec, DipSwitchState, OnboardState, PinClaim } from '../../types';
import { getCompDef } from './catalog-queries';

type PinClaims = Readonly<Record<string, PinClaim>>;

export function computeDipStates(design: Design, claims: PinClaims): DipSwitchState[] {
  const board = boardOf(design);
  const hasWirelessComp = design.active.some((i) => getCompDef(i.compId)?.onboardWirelessSlot);
  const obById = new Map(board.onboardPeripherals.map((o) => [o.id, o]));

  const stateOf = (dip: DipSwitchSpec): Pick<DipSwitchState, 'on' | 'forcedOff' | 'reason'> => {
    if (dip.lockedOn) return { on: true, reason: t('dip.autoResetLocked') };
    const isWirelessSlot = Boolean(dip.onboardId && obById.get(dip.onboardId)?.isWirelessSlot);
    if (isWirelessSlot && hasWirelessComp) return { on: true, reason: t('dip.wirelessActive') };
    const claim = claims[dip.pin];
    if (claim) return { on: false, forcedOff: true, reason: t('dip.external', { comp: claim.compName }) };
    const on = Boolean(dip.onboardId && design.onboard[dip.onboardId]);
    if (!on) return { on, reason: t('dip.off') };
    return { on, reason: isWirelessSlot ? t('dip.wirelessEnabled') : t('dip.active', { name: tDipName(board, dip) }) };
  };
  return (board.dipSwitches ?? []).map((dip) => ({ ...dip, ...stateOf(dip) }));
}

/** With DIP switches they decide, otherwise what the user switched on, unless a module needs one of the pins. */
export function computeOnboardStates(design: Design, dipStates: ReadonlyArray<DipSwitchState>, claims: PinClaims): Record<string, OnboardState> {
  return Object.fromEntries(boardOf(design).onboardPeripherals.map((ob): [string, OnboardState] => {
    const dipIds = getOnboardDipIds(ob);
    const dips = dipIds.flatMap((id) => dipStates.find((d) => d.id === id) ?? []);
    const forcedOff = dips.find((d) => d.forcedOff);
    const claim = (ob.pins ?? []).map(({ pinId }) => claims[pinId]).find(Boolean);
    const isBlocked = Boolean(forcedOff || (!dips.length && claim));
    return [ob.id, {
      isOn: !isBlocked && (dips.length ? dips.some((d) => d.on) : Boolean(design.onboard[ob.id])),
      isBlocked,
      blockReason: isBlocked ? forcedOff?.reason || claim?.compName || '' : '',
      dip: dips[0] ?? null
    }];
  }));
}
