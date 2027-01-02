// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The list of functions (ƒx API) above the code window: all libraries of the design, or all there are, with a search. What they
// offer comes from api-entries.ts, the buttons that copy it from api-rows.ts.
import { boardOf } from '../boards';
import { isDriverPackL10nLoaded, loadDriverPackL10n } from '../catalog';
import { html, type Html } from '../core/html';
import { getLocale, t } from '../i18n/index';
import { projectStore } from '../store';
import { appBus } from '../store/bus';
import { state } from '../store/state';
import { buildDriverCompatBadgeHtml } from './api-compat-badge';
import { libraryPackOf, listApiEntries, searchApiEntries, type ApiEntry } from './api-entries';
import { bindApiCopyButtons, buildApiHeaderHtml, buildApiRowsHtml, buildLoopBadgeHtml } from './api-rows';
import { saveLayoutPrefs } from './chrome-prefs';
import { $, bindHwHover, closestTo } from './dom-utils';
import { capturePointer } from './input/pointer-capture';
import { setHtml } from './markup';

let isOpen = false;
let showsAll = false;
let search = '';
/** The one entry that is unfolded. */
let expandedKey: string | null = null;

export const isApiDrawerOpen = (): boolean => isOpen;

export function closeApiDrawer(): void {
  isOpen = false;
  $('#apiRefDrawer')?.classList.add('hidden');
  $('#apiCodeResizer')?.classList.add('hidden');
}

const buildPdfLinkHtml = ({ pdfLink }: ApiEntry): Html | null => pdfLink && html`
  <a class="api-pdf-link" href="${pdfLink.url}" target="_blank" rel="noopener" title="${t('info.docsOpenTitle', { file: pdfLink.filename })}" aria-label="${pdfLink.filename}">📄</a>`;

function buildEntryHtml(entry: ApiEntry): Html {
  const isExpanded = expandedKey === entry.key;
  return html`
    <div class="api-comp-card ${isExpanded && 'is-open'}">
      <div class="api-comp-head" data-api-toggle="${entry.key}">
        <span class="api-caret" aria-hidden="true">${isExpanded ? '▾' : '▸'}</span>
        <span class="api-comp-title">${entry.title}</span>
        ${buildApiHeaderHtml(entry.key, entry.header)}
        ${buildPdfLinkHtml(entry)}
        ${buildLoopBadgeHtml(entry.loopContract)}
        ${buildDriverCompatBadgeHtml(entry.key, entry.verified, boardOf(state))}
        <span class="api-fn-count">${entry.functions.length}</span>
      </div>
      ${isExpanded && html`<div class="api-comp-body">${buildApiRowsHtml(entry)}</div>`}
    </div>`;
}

const buildGroupHtml = (title: string, entries: ApiEntry[]): Html | null => (entries.length > 0 ? html`
  <div class="api-group">
    <div class="cb-pal-group-lbl">${title}</div>
    ${entries.map(buildEntryHtml)}
  </div>` : null);

function buildDrawerHtml(entries: ApiEntry[]): Html {
  const ofGroup = (group: ApiEntry['group']): ApiEntry[] => entries.filter((entry) => entry.group === group);
  return html`
    <div class="api-drawer-bar">
      <input id="apiSearchInput" class="api-search-input" type="search" value="${search}" placeholder="${t('api.searchPlaceholder')}" autocomplete="off" />
      <button type="button" id="btnApiScope" class="btn btn-ghost btn-sm api-scope-btn ${showsAll && 'is-all'}" title="${t('api.scopeTitle')}">
        ${t(showsAll ? 'api.scopeAll' : 'api.scopeActive')}
      </button>
    </div>
    <div class="api-drawer-hint">${t('api.drawerHint')}</div>
    <div class="api-list">
      ${buildGroupHtml(t('api.groupOnboard'), ofGroup('onboard'))}
      ${buildGroupHtml(t('api.groupExternal'), ofGroup('external'))}
      ${entries.length === 0 && html`<div class="api-empty">${t('api.noMatches')}</div>`}
    </div>`;
}

/** Lights up the part on the canvas. */
function flashPart(key: string): void {
  const onboardId = key === 'oled_grid' ? 'onboard_oled' : key;
  if (onboardId.startsWith('onboard_')) {
    appBus.emit('target:flash', { onboardId });
    return;
  }
  const inst = state.active.find((i) => i.compId === key);
  if (inst) appBus.emit('target:flash', { instanceId: inst.instanceId, panIfOffscreen: true });
}

function toggleEntry(key: string): void {
  expandedKey = expandedKey === key ? null : key;
  renderApiBrowserUI();
  if (expandedKey) flashPart(expandedKey);
}

function searchFor(field: HTMLInputElement): void {
  const caret = field.selectionStart;
  search = field.value;
  renderApiBrowserUI();
  const drawnAnew = $<HTMLInputElement>('#apiSearchInput');
  drawnAnew?.focus();
  drawnAnew?.setSelectionRange(caret, caret);
}

function bindDrawer(drawer: HTMLElement): void {
  const field = drawer.querySelector<HTMLInputElement>('#apiSearchInput');
  field?.addEventListener('input', () => searchFor(field));
  drawer.querySelector('#btnApiScope')?.addEventListener('click', () => {
    showsAll = !showsAll;
    renderApiBrowserUI();
  });
  drawer.querySelectorAll<HTMLElement>('[data-api-toggle]').forEach((head) => {
    const key = head.dataset.apiToggle ?? '';
    bindHwHover(head, key);
    // The header file and the PDF in the head do something of their own
    head.addEventListener('click', (e) => { if (!closestTo(e, 'button, a')) toggleEntry(key); });
  });
  bindApiCopyButtons(drawer);
}

/** The button of the list, and how many libraries the design has. */
function syncToggle(): void {
  const btn = $('#btnToggleApiDrawer');
  btn?.classList.toggle('is-open', isOpen);
  btn?.setAttribute('aria-expanded', String(isOpen));
  const badge = $('#apiCountBadge');
  if (!badge) return;
  const count = listApiEntries(state, projectStore.getDerived(), false).length;
  badge.textContent = String(count);
  badge.classList.toggle('hidden', count === 0);
}

export function renderApiBrowserUI(): void {
  const drawer = $('#apiRefDrawer');
  if (!drawer) return;
  syncToggle();
  drawer.classList.toggle('hidden', !isOpen);
  $('#apiCodeResizer')?.classList.toggle('hidden', !isOpen);
  if (!isOpen) return;

  const pack = libraryPackOf(state);
  if (pack && !isDriverPackL10nLoaded(pack.packId, getLocale())) {
    setHtml(drawer, html`<div class="api-empty" style="padding:14px;">${t('common.loading')}</div>`);
    void loadDriverPackL10n(pack.packId, getLocale()).then(() => { if (isOpen) renderApiBrowserUI(); });
    return;
  }
  const entries = searchApiEntries(listApiEntries(state, projectStore.getDerived(), showsAll), search);
  if (!entries.some((entry) => entry.key === expandedKey)) expandedKey = null;
  setHtml(drawer, buildDrawerHtml(entries));
  bindDrawer(drawer);
}

const MIN_DRAWER_PX = 110;
const MIN_CODE_PX = 100;

/** The bar between the list and the code window. */
function bindApiResizer(): void {
  const resizer = $('#apiCodeResizer');
  const drawer = $('#apiRefDrawer');
  const tabCode = $('#tabCode');
  if (!resizer || !drawer || !tabCode) return;

  /** Where the pointer and the drawer were when the drag began. */
  let resizing: { startY: number; startH: number } | null = null;

  resizer.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    resizing = { startY: e.clientY, startH: drawer.getBoundingClientRect().height };
    resizer.classList.add('dragging');
    document.body.classList.add('resizing-api');
    capturePointer(resizer, e.pointerId);
  });

  window.addEventListener('pointermove', (e) => {
    if (!resizing) return;
    const room = tabCode.getBoundingClientRect().bottom - drawer.getBoundingClientRect().top - MIN_CODE_PX - 22;
    const wanted = Math.min(Math.round(room), Math.round(resizing.startH + e.clientY - resizing.startY));
    document.documentElement.style.setProperty('--api-drawer-h', `${Math.max(MIN_DRAWER_PX, wanted)}px`);
  });

  const endResize = (): void => {
    if (!resizing) return;
    resizing = null;
    resizer.classList.remove('dragging');
    document.body.classList.remove('resizing-api');
    saveLayoutPrefs();
  };
  window.addEventListener('pointerup', endResize);
  window.addEventListener('pointercancel', endResize);
}

export function bindApiBrowserEvents(): void {
  bindApiResizer();
  $('#btnToggleApiDrawer')?.addEventListener('click', () => {
    isOpen = !isOpen;
    $('#codeBlocksActive')?.classList.toggle('is-collapsed-empty', isOpen && state.codeBlocks.length === 0);
    renderApiBrowserUI();
  });
}
