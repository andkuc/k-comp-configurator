// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Theme DOM Application, Panel Layout Preferences & Auto-Save Preference
import { isLightTheme, uiSessionStore, type UiSessionSnapshot } from '../store/ui-session';
import {
  detectMatchingUiScalePreset,
  normalizeFontScale,
  settingsStore
} from '../store/settings';
import { t } from '../i18n/index';
import { $ } from './dom-utils';
import { isPinLegendCompactViewport } from './layout/viewport';

const THEME_STORAGE_KEY = 'kcomp_theme';
export const LAYOUT_STORAGE_KEY = 'kcomp_layout_v2';
const AUTOSAVE_PREF_KEY = 'kcomp_autosave_enabled';

/** Start theme: `?theme=` (`light` / `white` / `dark`), else the stored choice, else dark. */
function detectInitialTheme(): 'dark' | 'light' {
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
function detectInitialAutoSaveEnabled(): boolean {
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

/** The page first, then the store: whoever draws on a change already finds the new colours. */
export function applyThemeToDom(theme: 'dark' | 'light' = uiSessionStore.get().theme): void {
  const light = theme === 'light';
  document.documentElement.setAttribute('data-theme', theme);
  const bg = $('#canvasBackdropRect') as SVGElement | null;
  const gridPath = $('#bgGridPath') as SVGElement | null;
  if (bg) bg.setAttribute('fill', light ? '#f8fafc' : '#0b1120');
  if (gridPath) gridPath.setAttribute('stroke', light ? '#e2e8f0' : '#1e293b');

  const btn = $('#btnThemeToggle') as HTMLElement | null;
  if (btn) {
    btn.textContent = light ? '☾' : '☀';
    const title = light ? t('topbar.themeToDark') : t('topbar.themeToLight');
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.setAttribute('aria-pressed', String(light));
  }
  uiSessionStore.patch({ theme });
}

export function initTheme(): void {
  applyThemeToDom(detectInitialTheme());
}

export function toggleTheme(): 'dark' | 'light' {
  const next = isLightTheme() ? 'dark' : 'light';
  try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch (_) {}
  applyThemeToDom(next);
  return next;
}

function applyPanelCollapseState(): void {
  const { sidebarCollapsed, inspectorCollapsed } = uiSessionStore.get();
  const ws = $('#workspace') as HTMLElement | null;
  if (ws) {
    ws.classList.toggle('sidebar-collapsed', sidebarCollapsed);
    ws.classList.toggle('inspector-collapsed', inspectorCollapsed);
  }
  const bL = $('#btnCollapseSidebar') as HTMLElement | null;
  if (bL) bL.textContent = sidebarCollapsed ? '▶' : '◀';
  const bR = $('#btnCollapseInspector') as HTMLElement | null;
  if (bR) bR.textContent = inspectorCollapsed ? '◀' : '▶';
}

/** Folds a side panel away or out again, and remembers it. */
export function setPanelCollapsed(panel: 'sidebarCollapsed' | 'inspectorCollapsed', collapsed: boolean): void {
  uiSessionStore.patch({ [panel]: collapsed });
  applyPanelCollapseState();
  saveLayoutPrefs();
}

/** Also after a change of language: the title of the button is a text. */
export function applyPinLegendState(): void {
  const { pinLegendCollapsed: collapsed } = uiSessionStore.get();
  const leg = $('#pinLegend') as HTMLElement | null;
  const btn = $('#btnPinLegendToggle') as HTMLElement | null;
  if (!leg) return;
  leg.classList.toggle('is-collapsed', collapsed);
  if (btn) {
    btn.setAttribute('aria-expanded', String(!collapsed));
    btn.title = collapsed ? t('legend.expandTitle') : t('legend.collapseTitle');
  }
}

export function togglePinLegend(): void {
  uiSessionStore.patch({ pinLegendCollapsed: !uiSessionStore.get().pinLegendCollapsed });
  applyPinLegendState();
  saveLayoutPrefs();
}

export function saveLayoutPrefs(): void {
  try {
    const { sidebarCollapsed, inspectorCollapsed, pinLegendCollapsed } = uiSessionStore.get();
    const cs = getComputedStyle(document.documentElement);
    const payload = {
      sw: parseInt(cs.getPropertyValue('--sidebar-w'), 10) || 244,
      iw: parseInt(cs.getPropertyValue('--inspector-w'), 10) || 340,
      ah: parseInt(cs.getPropertyValue('--api-drawer-h'), 10) || 260,
      sc: sidebarCollapsed,
      ic: inspectorCollapsed,
      pl: pinLegendCollapsed
    };
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(payload));
  } catch (_) {}
}

type CollapsedParts = Pick<UiSessionSnapshot, 'sidebarCollapsed' | 'inspectorCollapsed' | 'pinLegendCollapsed'>;

function showLayout(parts: Partial<CollapsedParts>): void {
  uiSessionStore.patch({ sidebarCollapsed: false, inspectorCollapsed: false, pinLegendCollapsed: isPinLegendCompactViewport(), ...parts });
  applyPanelCollapseState();
  applyPinLegendState();
}

/** Stored size of each panel: key in the storage, CSS variable and the range that still makes sense. */
const PANEL_SIZES = [
  { key: 'sw', cssVar: '--sidebar-w', min: 192, max: 520 },
  { key: 'iw', cssVar: '--inspector-w', min: 240, max: 720 },
  { key: 'ah', cssVar: '--api-drawer-h', min: 110, max: 600 }
] as const;

export function loadLayoutPrefs(): void {
  const parts: Partial<CollapsedParts> = {};
  try {
    const stored = JSON.parse(localStorage.getItem(LAYOUT_STORAGE_KEY) ?? 'null') as Record<string, unknown> | null;
    if (stored) {
      for (const { key, cssVar, min, max } of PANEL_SIZES) {
        const size = stored[key];
        if (typeof size === 'number' && size >= min && size <= max) document.documentElement.style.setProperty(cssVar, `${size}px`);
      }
      parts.sidebarCollapsed = Boolean(stored.sc);
      parts.inspectorCollapsed = Boolean(stored.ic);
      if (typeof stored.pl === 'boolean') parts.pinLegendCollapsed = stored.pl;
    }
  } catch (_) {}
  showLayout(parts);
}

/** Forgets stored panel widths/collapse states and restores the default layout (Settings › Project, #68). */
export function resetLayoutPrefs(): void {
  try { localStorage.removeItem(LAYOUT_STORAGE_KEY); } catch (_) {}
  for (const { cssVar } of PANEL_SIZES) document.documentElement.style.removeProperty(cssVar);
  showLayout({});
}

let autoSaveEnabled = false;

export const isAutoSaveEnabled = (): boolean => autoSaveEnabled;

/** At the start: the choice of the last visit, or what the link asks for. That is not stored. */
export function initAutoSave(): void {
  autoSaveEnabled = detectInitialAutoSaveEnabled();
}

export function setAutoSaveEnabled(enabled: boolean): void {
  autoSaveEnabled = enabled;
  try { localStorage.setItem(AUTOSAVE_PREF_KEY, enabled ? '1' : '0'); } catch (_) {}
}
