// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What an action tells the user
import { getCompDef, getDisplayLabel, getModuleRefusal, type ModuleRefusal } from '../../core/hardware';
import { t } from '../../i18n/index';
import type { BoardProfile, CircuitPartInstance } from '../../types';
import { appBus, READING_MS, type ToastOptions } from '../bus';

export function notifyToast(msg: string, opts: ToastOptions | null = null): void {
  appBus.emit('ui:toast', { msg, opts });
}

/** Says why something did not work, and what to do. */
export const notifyProblem = (msg: string): void => notifyToast(msg, { duration: READING_MS });

const REFUSAL_KEYS: Readonly<Record<ModuleRefusal, string>> = {
  'unknown-component': 'toast.unknownModulesSkipped',
  'external-unsupported': 'toast.externalUnsupported',
  'slot-unsupported': 'toast.slotUnsupported'
};

/** Names the modules the board cannot have, in one sentence for each reason. */
export function describeRefusedModules(board: BoardProfile, compIds: ReadonlyArray<string>): string[] {
  return Object.entries(REFUSAL_KEYS).flatMap(([reason, key]) => {
    const names = new Set(compIds.filter((id) => getModuleRefusal(board, id) === reason).map((id) => getDisplayLabel(getCompDef(id)) || id));
    return names.size ? [t(key, { board: board.shortName, count: names.size, list: [...names].join(', ') })] : [];
  });
}

/** Names the parts of a circuit that nobody knows: `C1 (capacitor)`. */
export function describeUnknownParts(parts: ReadonlyArray<CircuitPartInstance>): string[] {
  const names = parts.map(({ refDes, partDefId }) => (refDes ? `${refDes} (${partDefId})` : partDefId));
  return names.length ? [t('toast.unknownPartsSkipped', { count: names.length, list: names.join(', ') })] : [];
}

/** Names the wires that have no pin to hang on, each by its part or module: `R1 (9)`. */
export function describeLostWires(wires: ReadonlyArray<{ readonly name: string; readonly pinId: string }>): string[] {
  const list = wires.map(({ name, pinId }) => `${name} (${pinId})`).join(', ');
  return wires.length ? [t('toast.lostWiresSkipped', { count: wires.length, list })] : [];
}

/** Points at a module or one of its board pins. */
export const flash = (instanceId: string, pinId?: string): void => {
  appBus.emit('target:flash', { instanceId, ...(pinId ? { pinId } : {}), panIfOffscreen: true });
};
