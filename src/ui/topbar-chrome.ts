// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Topbar Header, Popover Chrome, Feature-Flag DOM Visibility & Compiler Provider Sync
import { getActiveBoard, isBoardCarrierActive, listBoards } from '../boards';
import { getSupportedProfiles, normalizeCodeProfile } from '../core/code-profiles';
import { state } from '../core/state';
import { t } from '../i18n/index';
import { HttpCompilerProvider, getCompilerProvider, registerCompilerProvider } from '../services';
import { settingsStore } from '../store';
import { $ } from './dom-utils';

export function closeProjectMenu(): void {
  const menu = $('#projectMenuPopover') as HTMLElement | null;
  const btn = $('#btnProjectMenu') as HTMLElement | null;
  if (menu) menu.classList.remove('open');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

/** Closes the ⋯ menu; the focus goes back to its button only if it was in there (#97). */
export function closeMobileMenu(): void {
  const menuBox = $('#topbarActions') as HTMLElement | null;
  const menuBtn = $('#btnMobileMenu') as HTMLElement | null;
  const hadFocus = !!menuBox?.classList.contains('open') && menuBox.contains(document.activeElement);
  menuBox?.classList.remove('open');
  menuBox?.removeAttribute('tabindex');
  menuBtn?.setAttribute('aria-expanded', 'false');
  if (hadFocus) menuBtn?.focus({ preventScroll: true });
}

/**
 * Opens the ⋯ menu, or closes it again. It stands before its button in the page, so the focus moves to the box itself (#97):
 * the next Tab or swipe reaches the first entry, and no keyboard pops up as it would on the project name.
 */
export function toggleMobileMenu(): void {
  const menuBox = $('#topbarActions') as HTMLElement | null;
  if (!menuBox || menuBox.classList.contains('open')) {
    closeMobileMenu();
    return;
  }
  menuBox.classList.add('open');
  ($('#btnMobileMenu') as HTMLElement | null)?.setAttribute('aria-expanded', 'true');
  menuBox.tabIndex = -1;
  menuBox.focus({ preventScroll: true });
}

export function closeHudOptions(): void {
  const pop = $('#hudOptionsPopover') as HTMLElement | null;
  const btn = $('#btnHudOptions') as HTMLElement | null;
  if (pop) pop.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

export function closeShortcutsHelp(): void {
  const pop = $('#shortcutsPopover') as HTMLElement | null;
  const btn = $('#btnShortcutsHelp') as HTMLElement | null;
  if (pop) pop.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

export function syncCarrierToggleUI(): void {
  const board = getActiveBoard();
  const btn = $('#btnCarrierToggle') as HTMLElement | null;
  if (!btn) return;
  const hasCarrier = !!board.carrier;
  btn.classList.toggle('hidden', !hasCarrier);
  if (!hasCarrier) return;
  const on = isBoardCarrierActive(board, state.carrierEnabled);
  btn.classList.toggle('is-active', on);
  btn.setAttribute('aria-pressed', String(on));
  btn.textContent = on ? `⊞ ${t('hud.carrierOn')}` : `⊞ ${t('hud.carrierOff')}`;
}

export function syncCodeProfileUI(): void {
  const board = getActiveBoard();
  const sel = $('#codeProfileSelect') as HTMLSelectElement | null;
  if (!sel) return;
  const profiles = getSupportedProfiles(board);
  state.codeProfile = normalizeCodeProfile(state.codeProfile, board);
  if (profiles.length <= 1 || !settingsStore.getFeature('codeProfiles')) {
    sel.classList.add('hidden');
    return;
  }
  sel.classList.remove('hidden');
  sel.innerHTML = profiles
    .map((p) => `<option value="${p.id}"${p.id === state.codeProfile ? ' selected' : ''}>${t(p.labelKey)}</option>`)
    .join('');
  sel.value = state.codeProfile;
}

export function syncBoardHeaderUI(): void {
  const board = getActiveBoard();
  const badgeEl = $('#brandBadge') as HTMLElement | null;
  const titleEl = $('#brandBoardTitle') as HTMLElement | null;
  const sel = $('#boardSelect') as HTMLSelectElement | null;
  if (badgeEl) badgeEl.textContent = board.badge;
  if (titleEl) titleEl.textContent = board.shortName;
  if (sel) {
    sel.innerHTML = listBoards()
      .map((b) => `<option value="${b.id}"${b.id === board.id ? ' selected' : ''}>${b.shortName}</option>`)
      .join('');
    sel.value = board.id;
  }
  syncCodeProfileUI();
  syncCarrierToggleUI();
}

let lastSyncedCompilerKey: string | null = null;

export function syncCompilerProviderFromSettings(): void {
  const activeSrv = settingsStore.getActiveCompilerServer();
  const nextKey = activeSrv ? `${activeSrv.id}|${activeSrv.url}|${activeSrv.authToken || ''}` : null;
  if (nextKey === lastSyncedCompilerKey) return;
  lastSyncedCompilerKey = nextKey;
  if (!activeSrv) {
    if (getCompilerProvider() instanceof HttpCompilerProvider) {
      registerCompilerProvider(null);
    }
    return;
  }
  try {
    registerCompilerProvider(new HttpCompilerProvider({ profile: activeSrv }));
  } catch (err) {
    console.warn('Invalid compiler server profile:', err);
    registerCompilerProvider(null);
  }
}

export function applyFeatureSettingsToDom(): void {
  const { preset, basePreset, features } = settingsStore.get();

  // Level badge inside Project menu: base level, with "*" once switches deviate from it (#66)
  const lvlBadge = $('#menuSettingsBadge') as HTMLElement | null;
  if (lvlBadge) {
    const key =
      basePreset === 'beginner'
        ? 'settings.badgeBeginner'
        : basePreset === 'intermediate'
          ? 'settings.badgeIntermediate'
          : 'settings.badgePro';
    const changes = settingsStore.getOverrides().length;
    lvlBadge.textContent = preset === 'custom' ? `${t(key)}*` : t(key);
    const baseName = t(basePreset === 'beginner' ? 'settings.presetBeginner' : basePreset === 'intermediate' ? 'settings.presetIntermediate' : 'settings.presetPro');
    const tip = changes === 0
      ? baseName
      : t(changes === 1 ? 'settings.basedOnOne' : 'settings.basedOnMany', { preset: baseName, count: changes });
    lvlBadge.title = tip;
  }

  // Advanced canvas wire/grid/breadboard HUD popover button
  const hudBtn = $('#btnHudOptions') as HTMLElement | null;
  if (hudBtn) {
    hudBtn.classList.toggle('hidden', !features.advancedWireTools);
    if (!features.advancedWireTools) closeHudOptions();
  }

  // Code Structure Blocks popup trigger & active chips bar
  const blocksBtn = $('#btnToggleBlocksDrawer') as HTMLElement | null;
  const blocksActive = $('#codeBlocksActive') as HTMLElement | null;
  const blockEditor = $('#codeBlockEditor') as HTMLElement | null;
  if (blocksBtn) blocksBtn.classList.toggle('hidden', !features.codeBlocks);
  if (!features.codeBlocks) {
    blocksActive?.classList.add('hidden');
    blockEditor?.classList.add('hidden');
  } else {
    blocksActive?.classList.remove('hidden');
  }

  // Library API Reference drawer
  const apiBtn = $('#btnToggleApiDrawer') as HTMLElement | null;
  const apiDrawer = $('#apiRefDrawer') as HTMLElement | null;
  const apiResizer = $('#apiCodeResizer') as HTMLElement | null;
  if (apiBtn) apiBtn.classList.toggle('hidden', !features.apiBrowser);
  if (!features.apiBrowser) {
    state.apiDrawerOpen = false;
    apiDrawer?.classList.add('hidden');
    apiResizer?.classList.add('hidden');
  }

  // Code-Tab Flash shortcut
  const codeFlashBtn = $('#btnCodeToDevice') as HTMLElement | null;
  if (codeFlashBtn) codeFlashBtn.classList.toggle('hidden', !features.deviceWorkspace);

  // Code Profile selector
  syncCodeProfileUI();
}
