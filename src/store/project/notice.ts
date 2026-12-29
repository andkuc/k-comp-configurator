// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What an action tells the user
import { getCompDef, getDisplayLabel, getModuleRefusal, type ModuleRefusal } from '../../core/hardware';
import { t } from '../../i18n/index';
import type { BoardProfile } from '../../types';
import { appBus, type ToastOptions } from '../bus';

export function notifyToast(msg: string, opts: ToastOptions | null = null): void {
  appBus.emit('ui:toast', { msg, opts });
}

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

/** Points at a module or one of its board pins. */
export const flash = (instanceId: string, pinId?: string): void => {
  appBus.emit('target:flash', { instanceId, ...(pinId ? { pinId } : {}), panIfOffscreen: true });
};
