// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Workspace Button & Sheet (#91): the topbar switcher of the compact layout, where the tablist has no room
import { html, type Html } from '../core/html';
import { t } from '../i18n/index';
import { openSheet } from '../ui/layout/sheet';
import { setHtml } from '../ui/markup';
import type { WorkspaceDescriptor } from './types';

const boundButtons = new WeakSet<HTMLElement>();

/** Shows the active workspace on `#btnWorkspaceMenu`; hidden while there is nothing to switch to. */
export function renderWorkspaceButton(visible: WorkspaceDescriptor[], active: WorkspaceDescriptor, onOpen: () => void): void {
  const btn = document.querySelector<HTMLElement>('#btnWorkspaceMenu');
  if (!btn) return;
  if (!boundButtons.has(btn)) {
    boundButtons.add(btn);
    btn.addEventListener('click', onOpen);
  }
  btn.classList.toggle('hidden', visible.length <= 1);
  btn.setAttribute('aria-label', `${t('mobile.workspaces')}: ${t(active.labelKey)}`);
  setHtml(btn, html`
    <span aria-hidden="true">${active.icon}</span>
    <span class="mobile-ws-lbl">${t(active.labelKey)}</span>
    <span class="mobile-ws-caret" aria-hidden="true">▾</span>`);
}

function entryHtml(ws: WorkspaceDescriptor, activeId: string): Html {
  return html`
    <button type="button" class="sheet-item" data-mws-id="${ws.id}"${ws.id === activeId ? html` aria-current="page"` : ''}>
      <span class="sheet-item-ico" aria-hidden="true">${ws.icon}</span>
      <span class="sheet-item-text">
        <span class="sheet-item-lbl">${t(ws.labelKey)}</span>
        <span class="sheet-item-sub">${t(ws.titleKey, { ver: ws.targetVersion })}</span>
      </span>
      ${ws.isLive?.() ? html`<span class="ws-live-dot" aria-hidden="true"></span>` : ''}
    </button>`;
}

/** Lists the given workspaces; a pick closes the sheet first, so the focus is back on the button. */
export function openWorkspaceSheet(workspaces: WorkspaceDescriptor[], activeId: string, onPick: (id: string) => void): void {
  const trigger = document.querySelector<HTMLElement>('#btnWorkspaceMenu');
  const sheet = openSheet({
    title: t('mobile.workspaces'),
    closeLabel: t('modal.close'),
    html: html`${workspaces.map((w) => entryHtml(w, activeId))}`,
    trigger,
    initialFocus: '[aria-current]',
    onClose: () => trigger?.setAttribute('aria-expanded', 'false')
  });
  trigger?.setAttribute('aria-expanded', 'true');
  sheet.body.addEventListener('click', (e) => {
    const id = (e.target as Element | null)?.closest<HTMLElement>('[data-mws-id]')?.dataset.mwsId;
    if (!id) return;
    sheet.close();
    if (id !== activeId) onPick(id);
  });
}
