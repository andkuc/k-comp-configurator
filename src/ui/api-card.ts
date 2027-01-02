// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The functions of one part in its info dialog: a card to unfold, with the same buttons as the list of functions (ƒx API)
import { html, type Html } from '../core/html';
import { t } from '../i18n/index';
import { buildDriverStateBadgeHtml } from './api-compat-badge';
import { findLibraryApi, packOfProfile, type LibrarySetup } from './api-entries';
import { buildApiHeaderHtml, buildApiRowsHtml, bindApiCopyButtons, buildLoopBadgeHtml } from './api-rows';
import { closestTo } from './dom-utils';

export function buildApiCardHtml(setup: LibrarySetup, compKey: string): Html | null {
  const api = findLibraryApi(setup, compKey);
  if (!api) {
    const pack = packOfProfile(setup);
    return pack && html`<div class="info-api-hint">${t('info.driverPackFallback', { pack: pack.packId })}</div>`;
  }
  const extras = api.fields.length + api.macros.length;
  return html`
    <div class="api-comp-card info-api-card" data-info-api-card="${compKey}">
      <div class="api-comp-head info-api-head" role="button" tabindex="0" aria-expanded="false">
        <span class="api-caret" aria-hidden="true">▸</span>
        <span class="api-comp-title">${t('info.apiExpandLabel')}</span>
        ${buildApiHeaderHtml(compKey, api.header)}
        ${buildLoopBadgeHtml(api.loopContract)}
        ${buildDriverStateBadgeHtml(compKey, api.verified)}
        <span class="api-fn-count">${api.functions.length} ƒx${extras > 0 && ` · ${extras} #`}</span>
      </div>
      <div class="api-comp-body info-api-body hidden">
        <div class="info-api-hint">${t('api.drawerHint')}</div>
        ${buildApiRowsHtml(api)}
      </div>
    </div>`;
}

/** Makes the card in the dialog work, if there is one. */
export function bindApiCard(dialogBody: Element): void {
  const card = dialogBody.querySelector('[data-info-api-card]');
  const head = card?.querySelector<HTMLElement>('.info-api-head');
  const body = card?.querySelector('.info-api-body');
  const caret = card?.querySelector('.api-caret');
  if (!card || !head || !body || !caret) return;

  const toggle = (): void => {
    const isClosed = body.classList.toggle('hidden');
    card.classList.toggle('is-open', !isClosed);
    head.setAttribute('aria-expanded', String(!isClosed));
    caret.textContent = isClosed ? '▸' : '▾';
    if (!isClosed) setTimeout(() => { card.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 30);
  };
  // The header file in the head is a button of its own
  head.addEventListener('click', (e) => { if (!closestTo(e, 'button')) toggle(); });
  head.addEventListener('keydown', (e) => {
    if (closestTo(e, 'button') || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    toggle();
  });
  bindApiCopyButtons(card);
}
