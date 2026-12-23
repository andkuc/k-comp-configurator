// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Bottom Nav & Viewer Banner (#91): both rendered from the active workspace's mobile spec, never from a workspace id
import { escapeHtml } from '../core/html';
import { getLocale, t } from '../i18n/index';
import { appBus, uiSessionStore } from '../store';
import { setMobileView, updateMobileNavIndicators } from '../ui/dom-utils';
import { getSizeClass } from '../ui/layout/viewport';
import { lacksRequirement } from './requirements';
import type { WorkspaceDescriptor, WorkspaceSection } from './types';

const isAvailable = (section: WorkspaceSection): boolean => !lacksRequirement(section.requires);
const missingHint = (labelKey: string): string => t('mobile.needsCapability', { name: t(labelKey) });

/** The remembered section, else the declared default, else the first one; a disabled section only if all are. */
export function getActiveSection(ws: WorkspaceDescriptor): string | null {
  const { sections, defaultSection } = ws.mobile;
  const session = uiSessionStore.get();
  const remembered = ws.id === 'hardware' ? session.mobileView : session.workspaceSections[ws.id];
  const usable = sections.filter(isAvailable);
  const hit = [remembered, defaultSection].find((id) => usable.some((s) => s.id === id));
  return hit ?? (usable[0] ?? sections[0])?.id ?? null;
}

/** Stores the section of a workspace. Hardware keeps `mobileView` as its only owner, written by `setMobileView()`. */
export function rememberSection(ws: WorkspaceDescriptor, sectionId: string): void {
  if (!ws.mobile.sections.some((s) => s.id === sectionId)) return;
  if (ws.id === 'hardware') {
    setMobileView(sectionId);
    return;
  }
  const { workspaceSections } = uiSessionStore.get();
  if (workspaceSections[ws.id] === sectionId) return;
  uiSessionStore.patch({ workspaceSections: { ...workspaceSections, [ws.id]: sectionId } });
}

/** A tap on a nav button. A disabled section only explains itself; returns whether the section was opened. */
export function chooseSection(ws: WorkspaceDescriptor, sectionId: string): boolean {
  const section = ws.mobile.sections.find((s) => s.id === sectionId);
  if (!section) return false;
  if (!isAvailable(section)) {
    appBus.emit('ui:toast', { msg: missingHint(section.labelKey), opts: null });
    return false;
  }
  rememberSection(ws, sectionId);
  return true;
}

function indicatorHtml(kind: WorkspaceSection['indicator']): string {
  if (kind === 'warning') {
    return `<span id="mnavWarnDot" class="mnav-warn-dot hidden" role="img" aria-label="${escapeHtml(t('mobile.hasWarnings'))}"></span>`;
  }
  if (kind === 'count') return '<span id="mnavCountBadge" class="mnav-badge hidden">0</span>';
  return '';
}

function sectionButtonHtml(section: WorkspaceSection): string {
  const disabled = isAvailable(section) ? '' : ` aria-disabled="true" title="${escapeHtml(missingHint(section.labelKey))}"`;
  return `
    <button type="button" class="mnav-btn" data-section="${escapeHtml(section.id)}"${disabled}>
      <svg class="mnav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${section.icon}</svg>
      <span>${escapeHtml(t(section.labelKey))}</span>
      ${indicatorHtml(section.indicator)}
    </button>`;
}

/** What each nav element shows now; also marks the elements that already have their click listener. */
const renderedFor = new WeakMap<HTMLElement, string>();

/** Fills `#mobileNav`. Rebuilds the buttons only when workspace, language or availability changed. */
export function renderMobileNav(ws: WorkspaceDescriptor, onSelect: (sectionId: string) => void): void {
  const nav = document.querySelector<HTMLElement>('#mobileNav');
  if (nav) {
    const { sections } = ws.mobile;
    const key = [ws.id, getLocale(), ...sections.map((s) => `${s.id}:${String(isAvailable(s))}`)].join('|');
    if (!renderedFor.has(nav)) {
      nav.addEventListener('click', (e) => {
        const id = (e.target as Element | null)?.closest<HTMLElement>('[data-section]')?.dataset.section;
        if (id) onSelect(id);
      });
    }
    if (renderedFor.get(nav) !== key) {
      renderedFor.set(nav, key);
      const hasChoice = sections.length > 1;
      nav.classList.toggle('hidden', !hasChoice);
      nav.innerHTML = hasChoice ? sections.map(sectionButtonHtml).join('') : '';
      updateMobileNavIndicators();
    }
  }
  markActiveSection(ws);
}

/** Mirrors the active section to `body[data-ws-section]` and `aria-current`. */
export function markActiveSection(ws: WorkspaceDescriptor): void {
  const active = getActiveSection(ws);
  if (active === null) document.body.removeAttribute('data-ws-section');
  else document.body.setAttribute('data-ws-section', active);
  document.querySelectorAll<HTMLElement>('#mobileNav [data-section]').forEach((btn) => {
    if (btn.dataset.section === active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
}

/** Workspaces whose banner was closed; forgotten with the page. */
const dismissedBanners = new Set<string>();

/** Below the desktop width: the `viewer` / `unsupported` hint of the size class and a missing requirement. A note, never a barrier. */
export function renderMobileBanner(ws: WorkspaceDescriptor): void {
  const slot = document.querySelector<HTMLElement>('#workspaceBanner');
  if (!slot) return;
  const { support, hintKey, requires } = ws.mobile;
  const size = getSizeClass();
  const texts = [
    size !== 'expanded' && support[size] !== 'full' && hintKey ? t(hintKey) : '',
    lacksRequirement(requires) ? missingHint(ws.labelKey) : ''
  ].filter(Boolean);
  const show = texts.length > 0 && size !== 'expanded' && !dismissedBanners.has(ws.id);
  slot.classList.toggle('hidden', !show);
  slot.innerHTML = show
    ? `<span class="mobile-banner-msg">${escapeHtml(texts.join(' '))}</span>
       <button type="button" class="mobile-banner-close" aria-label="${escapeHtml(t('modal.close'))}">✕</button>`
    : '';
  slot.querySelector<HTMLElement>('.mobile-banner-close')?.addEventListener('click', () => {
    dismissedBanners.add(ws.id);
    renderMobileBanner(ws);
  });
}

export function resetMobileBanners(): void {
  dismissedBanners.clear();
}
