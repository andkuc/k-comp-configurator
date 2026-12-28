// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The info dialog that modules and onboard parts share, and whose card is in it. Guides load while it is open, so whoever asked
// for them has to know whether the dialog still shows the same thing.
import { $ } from '../dom-utils';
import { closeDialog, openDialog } from '../layout/dialog';

let shownId: string | null = null;

/** Id of the module or the onboard part in the dialog, `null` while it is closed. */
export const getInfoDialogId = (): string | null => shownId;

export function openInfoDialog(id: string): void {
  shownId = id;
  openDialog($('#compInfoModal'), $('#infoModalBody'));
}

export function closeInfoDialog(): void {
  shownId = null;
  closeDialog($('#compInfoModal'));
}
