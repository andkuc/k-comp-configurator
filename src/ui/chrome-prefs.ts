// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Theme DOM Application, Panel Layout Preferences & Auto-Save Preference
import { state } from '../core/state';
import { uiSessionStore } from '../store/ui-session';
import {
  detectMatchingUiScalePreset,
  normalizeFontScale,
  settingsStore
} from '../store/settings';
import { t } from '../i18n/index';
import { $ } from './dom-utils';
import { isPinLegendCompactViewport } from './layout/viewport';

export const THEME_STORAGE_KEY = 'kcomp_theme';
export const LAYOUT_STORAGE_KEY = 'kcomp_layout_v2';
export const AUTOSAVE_PREF_KEY = 'kcomp_autosave_enabled';

/** Start theme: `?theme=` (`light` / `white` / `dark`), else the stored choice, else dark. */
export function detectInitialTheme(): 'dark' | 'light' {
  try {
    const params = new URLSearchParams(window.location.search);
    const p = (params.get('theme') || '').toLowerCase();
    if (p === 'light' || p === 'white') return 'light';
    if (p === 'dark') return 'dark';
  } catch (_) {}
  try {
    const stored = (localStorage.getItem(THEME_STORAGE_KEY) || '').toLowerCase();
    if (stored === 'light' || stored === 'dark') return stored;
  } catch (_) {}
  return 'dark';
}

/** Start value of Auto-Save: `?autosave=` (`1` / `true` / `on`, `0` / `false` / `off`), else the stored choice, else off. */
export function detectInitialAutoSaveEnabled(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    const p = (params.get('autosave') || '').toLowerCase();
    if (p === '1' || p === 'true' || p === 'on') return true;
    if (p === '0' || p === 'false' || p === 'off') return false;
  } catch (_) {}
  try {
    const stored = localStorage.getItem(AUTOSAVE_PREF_KEY);
    if (stored === '1') return true;
    if (stored === '0') return false;
  } catch (_) {}
  return false;
}

export function applyUiScaleToDom(
  uiScale: number = settingsStore.getUiFontScale(),
  codeScale: number = settingsStore.getCodeFontScale()
): void {
  const normUi = normalizeFontScale(uiScale);
  const normCode = normalizeFontScale(codeScale);
  const root = document.documentElement;
  root.style.setProperty('--ui-font-scale', String(normUi));
  root.style.setProperty('--code-font-scale', String(normCode));
  root.setAttribute('data-ui-scale', detectMatchingUiScalePreset(normUi) ?? 'custom');
}

export function applyThemeToDom(theme: string = state.theme): void {
  state.theme = theme === 'light' ? 'light' : 'dark';
  uiSessionStore.patch({ theme: state.theme });
  document.documentElement.setAttribute('data-theme', state.theme);
  const bg = $('#canvasBackdropRect') as SVGElement | null;
  const gridPath = $('#bgGridPath') as SVGElement | null;
  if (bg) bg.setAttribute('fill', state.theme === 'light' ? '#f8fafc' : '#0b1120');
  if (gridPath) gridPath.setAttribute('stroke', state.theme === 'light' ? '#e2e8f0' : '#1e293b');

  const btn = $('#btnThemeToggle') as HTMLElement | null;
  if (btn) {
    btn.textContent = state.theme === 'light' ? '☾' : '☀';
    const title = state.theme === 'light' ? t('topbar.themeToDark') : t('topbar.themeToLight');
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.setAttribute('aria-pressed', String(state.theme === 'light'));
  }
}

export function initTheme(): void {
  applyThemeToDom(detectInitialTheme());
}

export function toggleTheme(): 'dark' | 'light' {
  const next: 'dark' | 'light' = state.theme === 'light' ? 'dark' : 'light';
  try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch (_) {}
  applyThemeToDom(next);
  return next;
}

export function applyPanelCollapseState(): void {
  uiSessionStore.patch({
    sidebarCollapsed: !!state.sidebarCollapsed,
    inspectorCollapsed: !!state.inspectorCollapsed
  });
  const ws = $('#workspace') as HTMLElement | null;
  if (ws) {
    ws.classList.toggle('sidebar-collapsed', !!state.sidebarCollapsed);
    ws.classList.toggle('inspector-collapsed', !!state.inspectorCollapsed);
  }
  const bL = $('#btnCollapseSidebar') as HTMLElement | null;
  if (bL) bL.textContent = state.sidebarCollapsed ? '▶' : '◀';
  const bR = $('#btnCollapseInspector') as HTMLElement | null;
  if (bR) bR.textContent = state.inspectorCollapsed ? '◀' : '▶';
}

export function applyPinLegendState(): void {
  const collapsed = !!state.pinLegendCollapsed;
  uiSessionStore.patch({ pinLegendCollapsed: collapsed });
  const leg = $('#pinLegend') as HTMLElement | null;
  const btn = $('#btnPinLegendToggle') as HTMLElement | null;
  if (!leg) return;
  leg.classList.toggle('is-collapsed', collapsed);
  if (btn) {
    btn.setAttribute('aria-expanded', String(!collapsed));
    btn.title = collapsed ? t('legend.expandTitle') : t('legend.collapseTitle');
  }
}

export function saveLayoutPrefs(): void {
  try {
    const cs = getComputedStyle(document.documentElement);
    const payload = {
      sw: parseInt(cs.getPropertyValue('--sidebar-w'), 10) || 244,
      iw: parseInt(cs.getPropertyValue('--inspector-w'), 10) || 340,
      ah: parseInt(cs.getPropertyValue('--api-drawer-h'), 10) || 260,
      sc: !!state.sidebarCollapsed,
      ic: !!state.inspectorCollapsed,
      pl: !!state.pinLegendCollapsed
    };
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(payload));
  } catch (_) {}
}

export function loadLayoutPrefs(): void {
  let hasLegendPref = false;
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) {
      state.pinLegendCollapsed = isPinLegendCompactViewport();
      applyPanelCollapseState();
      applyPinLegendState();
      return;
    }
    const p = JSON.parse(raw) as Record<string, unknown>;
    if (typeof p.sw === 'number' && Number.isFinite(p.sw) && p.sw >= 192 && p.sw <= 520) {
      document.documentElement.style.setProperty('--sidebar-w', `${p.sw}px`);
    }
    if (typeof p.iw === 'number' && Number.isFinite(p.iw) && p.iw >= 240 && p.iw <= 720) {
      document.documentElement.style.setProperty('--inspector-w', `${p.iw}px`);
    }
    if (typeof p.ah === 'number' && Number.isFinite(p.ah) && p.ah >= 110 && p.ah <= 600) {
      document.documentElement.style.setProperty('--api-drawer-h', `${p.ah}px`);
    }
    state.sidebarCollapsed = !!p.sc;
    state.inspectorCollapsed = !!p.ic;
    if (typeof p.pl === 'boolean') {
      state.pinLegendCollapsed = p.pl;
      hasLegendPref = true;
    }
  } catch (_) {}
  if (!hasLegendPref) state.pinLegendCollapsed = isPinLegendCompactViewport();
  applyPanelCollapseState();
  applyPinLegendState();
}

export function isAutoSaveEnabled(): boolean {
  return !!state.autoSaveEnabled;
}

/** Forgets stored panel widths/collapse states and restores the default layout (Settings › Project, #68). */
export function resetLayoutPrefs(): void {
  try { localStorage.removeItem(LAYOUT_STORAGE_KEY); } catch (_) {}
  const root = document.documentElement.style;
  for (const prop of ['--sidebar-w', '--inspector-w', '--api-drawer-h']) root.removeProperty(prop);
  state.sidebarCollapsed = false;
  state.inspectorCollapsed = false;
  state.pinLegendCollapsed = isPinLegendCompactViewport();
  applyPanelCollapseState();
  applyPinLegendState();
}

export function setAutoSaveEnabled(enabled: boolean): void {
  state.autoSaveEnabled = !!enabled;
  try { localStorage.setItem(AUTOSAVE_PREF_KEY, state.autoSaveEnabled ? '1' : '0'); } catch (_) {}
}
