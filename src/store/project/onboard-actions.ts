// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Parts of the board and their DIP switches
import { boardOf, getOnboardDipIds } from '../../boards';
import { autoConnectPendingPins, getCompDef } from '../../core/hardware';
import { project } from '../project-state';
import { t, tDipName, tOnboard } from '../../i18n/index';
import type { BoardOnboardPeripheral } from '../../types';
import { getDerived } from '../derived';
import { changeProject } from './change';
import { notifyToast } from './notice';

/** Switches a part of the board. Its pins may be what an open module pin was waiting for. */
function switchOnboard(onboardId: string): void {
  const { result: connected } = changeProject((p) => {
    p.onboard[onboardId] = !p.onboard[onboardId];
    return p.onboard[onboardId] ? [] : autoConnectPendingPins(p);
  });
  if (connected.length) notifyToast(t('toast.autoConnected', { list: connected.join(', ') }));
}

/** The wireless slot is free for its switch as long as no module sits in it and nothing else uses its pins. */
function isSlotFree(slot: BoardOnboardPeripheral): boolean {
  if (project.active.some((i) => getCompDef(i.compId)?.onboardWirelessSlot)) {
    notifyToast(t('toast.dipWirelessLocked'));
    return false;
  }
  const claims = getDerived().pinClaims;
  const taken = slot.pins?.find((p) => claims[p.pinId]);
  if (taken) notifyToast(t('toast.dipWirelessExternal', { who: claims[taken.pinId].compName }));
  return !taken;
}

export function toggleDipSwitch(dipNum: number): void {
  const board = boardOf(project);
  const dip = (board.dipSwitches || []).find((d) => d.id === dipNum);
  if (!dip) return;
  if (dip.lockedOn) {
    notifyToast(t('toast.dipAutoResetLocked'));
    return;
  }
  const ob = dip.onboardId ? board.onboardPeripherals.find((o) => o.id === dip.onboardId) : null;
  if (ob?.isWirelessSlot) {
    if (isSlotFree(ob)) switchOnboard(ob.id);
    return;
  }
  const claim = getDerived().pinClaims[dip.pin];
  if (claim) {
    notifyToast(t('toast.dipPinExternal', { pin: dip.pin, who: claim.compName, name: tDipName(board, dip) }));
    return;
  }
  if (dip.onboardId && project.onboard[dip.onboardId] !== undefined) switchOnboard(dip.onboardId);
}

export function toggleOnboardComponent(obId: string): void {
  const board = boardOf(project);
  const ob = board.onboardPeripherals.find((o) => o.id === obId);
  if (!ob) return;
  const [dipId] = getOnboardDipIds(ob);
  if (dipId !== undefined && board.capabilities.hasDipSwitches) {
    toggleDipSwitch(dipId);
    return;
  }
  const claims = project.onboard[obId] ? {} : getDerived().pinClaims;
  const taken = ob.pins?.find((p) => claims[p.pinId]);
  if (taken) {
    notifyToast(t('toast.dipPinExternal', { pin: taken.pinId, who: claims[taken.pinId].compName, name: tOnboard(board, ob, 'name') }));
    return;
  }
  switchOnboard(obId);
}
