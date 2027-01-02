// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The language menu at the right of the topbar; on a phone its entries lie in the ⋯ menu
import { html } from '../core/html';
import { getAvailableLocales, getLocale, getLocaleDef, setLocaleAsync, t } from '../i18n/index';
import type { LocaleDefinition } from '../types';
import { setHtml } from './markup';

let outsideClickBound = false;

export function closeLanguageMenu(): void {
  const pop = document.querySelector<HTMLElement>('#langMenuPopover');
  const btn = document.querySelector<HTMLElement>('#btnLangMenu');
  if (pop) pop.classList.remove('open');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

/** Draws the menu into `container`, again after every change of the language. `onSelected` runs when somebody has picked another one. */
export function renderLanguageSwitcher(
  container: HTMLElement | null,
  onSelected: ((loc: LocaleDefinition) => void) | null = null
): void {
  if (!container) return;
  const locales = getAvailableLocales();
  const activeDef = getLocaleDef();

  container.innerHTML = '';
  container.className = 'lang-menu-wrap';
  container.removeAttribute('role');
  container.removeAttribute('aria-label');
  container.removeAttribute('title');

  const trigger = document.createElement('button');
  trigger.id = 'btnLangMenu';
  trigger.type = 'button';
  trigger.className = 'btn btn-ghost lang-menu-trigger';
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('title', `${t('topbar.langTitle')} (${activeDef.nativeName})`);
  trigger.setAttribute('aria-label', `${t('topbar.langTitle')}: ${activeDef.nativeName}`);
  setHtml(trigger, html`<span class="lang-globe" aria-hidden="true">🌐</span><span class="lang-code">${activeDef.label}</span><span class="caret" aria-hidden="true">▾</span>`);

  const popover = document.createElement('div');
  popover.id = 'langMenuPopover';
  popover.className = 'project-menu-popover lang-menu-popover';
  popover.setAttribute('role', 'menu');
  popover.setAttribute('aria-label', t('topbar.langTitle'));

  locales.forEach((loc) => {
    const isActive = loc.code === getLocale();
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'pm-item lang-item' + (isActive ? ' active' : '');
    item.dataset.lang = loc.code;
    item.setAttribute('role', 'menuitemradio');
    item.setAttribute('aria-checked', String(isActive));
    setHtml(item, html`<span class="lang-tag">${loc.label}</span><span class="lang-native">${loc.nativeName}</span><span class="lang-check" aria-hidden="true">${isActive ? '✓' : ''}</span>`);
    item.addEventListener('click', async (e: MouseEvent) => {
      e.stopPropagation();
      closeLanguageMenu();
      if (await setLocaleAsync(loc.code) && onSelected) onSelected(getLocaleDef(loc.code));
    });
    popover.appendChild(item);
  });

  trigger.addEventListener('click', (e: MouseEvent) => {
    e.stopPropagation();
    const projPop = document.querySelector<HTMLElement>('#projectMenuPopover');
    const projBtn = document.querySelector<HTMLElement>('#btnProjectMenu');
    if (projPop) projPop.classList.remove('open');
    if (projBtn) projBtn.setAttribute('aria-expanded', 'false');

    const isOpen = popover.classList.toggle('open');
    trigger.setAttribute('aria-expanded', String(isOpen));
  });

  container.appendChild(trigger);
  container.appendChild(popover);

  if (!outsideClickBound) {
    outsideClickBound = true;
    document.addEventListener('click', (e: MouseEvent) => {
      const wrap = document.querySelector<HTMLElement>('#langSwitchSlot');
      if (wrap && e.target instanceof Node && !wrap.contains(e.target)) {
        closeLanguageMenu();
      }
    });
  }
}
