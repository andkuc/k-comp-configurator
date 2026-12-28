// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What an action tells the user
import { appBus, type ToastOptions } from '../bus';

export function notifyToast(msg: string, opts: ToastOptions | null = null): void {
  appBus.emit('ui:toast', { msg, opts });
}

/** Points at a module or one of its board pins. */
export const flash = (instanceId: string, pinId?: string): void => {
  appBus.emit('target:flash', { instanceId, ...(pinId ? { pinId } : {}), panIfOffscreen: true });
};
