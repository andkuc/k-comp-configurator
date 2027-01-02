// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The functions, struct fields, macros and the header of a library as buttons that copy them: in the list of functions (ƒx API)
// and in the info dialog alike.
import { highlightCppSignature } from '../core/codegen';
import { html, type Html } from '../core/html';
import { t } from '../i18n/index';
import type { DriverLoopContract } from '../types';
import { buildPlainHeaderHtml } from './api-compat-badge';
import { formatApiDescription } from './api-description';
import type { ApiFunction, LibraryApi } from './api-entries';
import { copyOrSay } from './clipboard';
import { showToast } from './dom-utils';

/** `void setLed(bool on)` is called "setLed()" in the message. */
const shortName = ({ sig }: ApiFunction): string => `${sig.split('(')[0].trim().split(/\s+/).pop()}()`;

const functionRow = (fn: ApiFunction, api: LibraryApi): Html => html`
  <button type="button" class="api-fn-row" data-api-copy="${fn.call}" data-api-copy-name="${shortName(fn)}" title="${t('api.clickCopyHint')}">
    <div class="api-fn-top">
      <span class="api-phase api-phase-${fn.phase}">${t(`api.phase.${fn.phase}`)}</span>
      <code class="api-fn-sig">${highlightCppSignature(fn.sig)}</code>
      <span class="api-copy-tag" aria-hidden="true">📋</span>
    </div>
    <div class="api-fn-desc">${formatApiDescription(fn.desc, fn.sig, api)}</div>
  </button>`;

const fieldChip = (field: string): Html => html`
  <button type="button" class="api-macro-chip api-field-chip" data-api-copy=".${field}" title="${t('api.clickCopyMacro')}"><span class="tok-var">.${field}</span></button>`;

const macroChip = (macro: string): Html => html`
  <button type="button" class="api-macro-chip" data-api-copy="${macro}" title="${t('api.clickCopyMacro')}">${highlightCppSignature(macro)}</button>`;

/** All a library offers, for the unfolded part of a card. */
export const buildApiRowsHtml = (api: LibraryApi): Html => html`
  ${api.functions.map((fn) => functionRow(fn, api))}
  ${api.fields.length > 0 && html`
    <div class="api-macros-row">
      <span class="api-macros-lbl tok-kw">struct:</span>
      ${api.fields.map(fieldChip)}
    </div>`}
  ${api.macros.length > 0 && html`
    <div class="api-macros-row">
      <span class="api-macros-lbl tok-prep">#define:</span>
      ${api.macros.map(macroChip)}
    </div>`}`;

/** The header file as a button for its include line, or what the part needs instead of one. */
export const buildApiHeaderHtml = (compKey: string, header: string): Html | null => (header.endsWith('.h')
  ? html`<button type="button" class="api-hdr-chip" data-api-copy="#include &lt;${header}&gt;" title="${t('api.clickCopyInclude')}"><span class="tok-hdr">&lt;${header}&gt;</span></button>`
  : buildPlainHeaderHtml(compKey, header));

/** What the sketch has to call again and again, and how often. */
export function buildLoopBadgeHtml(loop: DriverLoopContract | null): Html | null {
  if (!loop?.required || !loop.updateFn || !loop.maxPeriodMs) return null;
  const label = t('info.loopCadenceBadge', { fn: loop.updateFn, ms: loop.maxPeriodMs });
  return html`<span class="api-compat-badge is-beta" title="${label}">⏱ ${label}</span>`;
}

async function copyWith(button: HTMLElement): Promise<void> {
  const { apiCopy = '', apiCopyName = apiCopy } = button.dataset;
  if (!await copyOrSay(apiCopy)) return;
  const tag = button.querySelector('.api-copy-tag');
  button.classList.add('is-copied');
  if (tag) tag.textContent = '✓';
  setTimeout(() => {
    button.classList.remove('is-copied');
    if (tag) tag.textContent = '📋';
  }, 1150);
  showToast(t('api.toastCopied', { item: apiCopyName }));
}

/** Makes the buttons in `container` copy what they stand for. */
export function bindApiCopyButtons(container: Element): void {
  container.querySelectorAll<HTMLElement>('[data-api-copy]').forEach((button) => {
    button.addEventListener('click', () => { void copyWith(button); });
  });
}
