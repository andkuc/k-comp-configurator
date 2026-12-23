// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Action Sheet (#95, concept §8.3): what a right-click, a double-click or a hover button does with the mouse, as a list
// for touch and pen. Built on the one sheet of the app; the caller brings translated texts.
import { escapeHtml } from '../../core/html';
import { openSheet } from '../layout/sheet';

export interface SheetAction {
  icon: string;
  label: string;
  danger?: boolean;
  run(): void;
}

export interface ActionSheetSpec {
  title: string;
  /** Extra line above the actions (HTML; the caller escapes its texts). */
  note?: string;
  actions: readonly SheetAction[];
}

export function openActionSheet(spec: ActionSheetSpec, closeLabel: string): void {
  const items = spec.actions.map((a, i) => `
    <button type="button" class="sheet-item${a.danger ? ' sheet-item-danger' : ''}" data-sheet-action="${i}">
      <span class="sheet-item-ico" aria-hidden="true">${a.icon}</span>
      <span class="sheet-item-text"><span class="sheet-item-lbl">${escapeHtml(a.label)}</span></span>
    </button>`);
  const sheet = openSheet({
    title: spec.title,
    closeLabel,
    html: (spec.note ? `<div class="sheet-note">${spec.note}</div>` : '') + items.join('')
  });
  sheet.body.addEventListener('click', (e) => {
    const idx = (e.target as Element | null)?.closest<HTMLElement>('[data-sheet-action]')?.dataset.sheetAction;
    if (idx === undefined) return;
    sheet.close(); // first: an action may open a dialog or re-render what is behind
    spec.actions[Number(idx)]?.run();
  });
}
