// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Extensible Internationalization (i18n) Registry
// Default language: English (en)
// To add a future language (e.g., sl, hr, fr, it):
//   1. Create src/i18n/<lang>.ts (and optional catalog/modules/<id>/guide.<lang>.md)
//   2. Register a lazy loader in localeCatalog below
import en from './en';
import { getActiveBoard, getBoardL10n, loadBoardL10n } from '../boards';
import { getModuleGuide, loadModuleGuides } from '../catalog';
import type { BoardOnboardInfoSpec, BoardOnboardPeripheral, DipSwitchSpec, LocaleDefinition } from '../types';

const STORAGE_KEY = 'kcomp_lang';
const FALLBACK_LOCALE = 'en';

export interface LocaleMeta {
  code: string;
  label: string;
  nativeName: string;
  dir?: 'ltr' | 'rtl';
  loader?: () => Promise<{ default: LocaleDefinition }>;
}

type LocaleChangeListener = (code: string, def: LocaleDefinition | LocaleMeta) => void;

const localeCatalog: LocaleMeta[] = [
  { code: 'en', label: 'EN', nativeName: 'English', dir: 'ltr' },
  { code: 'de', label: 'DE', nativeName: 'Deutsch', dir: 'ltr', loader: () => import('./de') },
  { code: 'sq', label: 'SQ', nativeName: 'Shqip',   dir: 'ltr', loader: () => import('./sq') }
];

const registry = new Map<string, LocaleDefinition>();
const pendingLoads = new Map<string, Promise<LocaleDefinition>>();
const listeners = new Set<LocaleChangeListener>();
let currentCode = FALLBACK_LOCALE;
let outsideClickBound = false;

export function registerLocale(localeDef: LocaleDefinition | null | undefined): void {
  if (!localeDef || !localeDef.code) return;
  const code = localeDef.code.toLowerCase();
  registry.set(code, localeDef);
  if (!localeCatalog.some((m) => m.code === code)) {
    localeCatalog.push({
      code,
      label: localeDef.label || code.toUpperCase(),
      nativeName: localeDef.nativeName || code,
      dir: localeDef.dir || 'ltr'
    });
  }
}

registerLocale(en);

export function isSupportedLocale(code: string): boolean {
  const norm = String(code || '').toLowerCase();
  return registry.has(norm) || localeCatalog.some((m) => m.code === norm);
}

export async function loadLocale(code: string): Promise<LocaleDefinition> {
  const norm = String(code || '').toLowerCase();
  const cached = registry.get(norm);
  if (cached) {
    await Promise.all([loadModuleGuides(norm), loadBoardL10n(norm)]);
    return cached;
  }
  const fallback = registry.get(FALLBACK_LOCALE) || en;
  const meta = localeCatalog.find((m) => m.code === norm);
  if (!meta || !meta.loader) {
    await Promise.all([loadModuleGuides(norm), loadBoardL10n(norm)]);
    return fallback;
  }

  const existing = pendingLoads.get(norm);
  if (existing) return existing;

  const promise = Promise.all([meta.loader(), loadModuleGuides(norm), loadBoardL10n(norm)]).then(([mod]) => {
    const def = (mod && mod.default ? mod.default : mod) as LocaleDefinition;
    registerLocale(def);
    pendingLoads.delete(norm);
    return def;
  }).catch((err: unknown) => {
    pendingLoads.delete(norm);
    console.warn(`Failed to lazy-load locale "${norm}":`, err);
    return fallback;
  });

  pendingLoads.set(norm, promise);
  return promise;
}

export function getAvailableLocales(): Array<LocaleDefinition | LocaleMeta> {
  return localeCatalog.map((m) => registry.get(m.code) || m);
}

export function getLocale(): string {
  return currentCode;
}

export function getLocaleDef(code: string = currentCode): LocaleDefinition {
  return registry.get(code) || registry.get(FALLBACK_LOCALE) || en;
}

export function detectInitialLocale(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = (params.get('lang') || '').toLowerCase();
    if (fromUrl && isSupportedLocale(fromUrl)) return fromUrl;
  } catch (_) {}

  try {
    const stored = (localStorage.getItem(STORAGE_KEY) || '').toLowerCase();
    if (stored && isSupportedLocale(stored)) return stored;
  } catch (_) {}

  return FALLBACK_LOCALE;
}

export function initI18n(): string {
  const target = detectInitialLocale();
  currentCode = registry.has(target) ? target : FALLBACK_LOCALE;
  syncDocumentLang();
  return currentCode;
}

export async function initI18nAsync(): Promise<string> {
  const target = detectInitialLocale();
  await loadLocale(target);
  currentCode = registry.has(target) ? target : FALLBACK_LOCALE;
  syncDocumentLang();
  return currentCode;
}

function syncDocumentLang(): void {
  const def = getLocaleDef();
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = def.code;
    document.documentElement.dir = def.dir || 'ltr';
  }
}

export function onLocaleChange(fn: LocaleChangeListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setLocale(code: string, notify = true): boolean {
  const norm = String(code || '').toLowerCase();
  if (!isSupportedLocale(norm)) return false;
  if (norm === currentCode && registry.has(norm)) return false;
  if (!registry.has(norm)) {
    void setLocaleAsync(norm, notify);
    return true;
  }
  currentCode = norm;
  try { localStorage.setItem(STORAGE_KEY, norm); } catch (_) {}
  syncDocumentLang();
  applyI18nToDom();
  if (notify) {
    for (const fn of listeners) fn(currentCode, getLocaleDef());
  }
  return true;
}

export async function setLocaleAsync(code: string, notify = true): Promise<boolean> {
  const norm = String(code || '').toLowerCase();
  if (!isSupportedLocale(norm)) return false;
  await loadLocale(norm);
  if (!registry.has(norm)) return false;
  if (norm === currentCode) return false;
  currentCode = norm;
  try { localStorage.setItem(STORAGE_KEY, norm); } catch (_) {}
  syncDocumentLang();
  applyI18nToDom();
  if (notify) {
    for (const fn of listeners) fn(currentCode, getLocaleDef());
  }
  return true;
}

function getFallbackLocaleDef(): LocaleDefinition {
  return registry.get(FALLBACK_LOCALE) || en;
}

function pickNonEmptyString(...values: unknown[]): string | null {
  for (const v of values) {
    if (typeof v === 'string' && v.trim().length > 0) return v;
  }
  return null;
}

function mergeDefinedRecord(
  target: Record<string, any>,
  source: Record<string, any> | null | undefined
): void {
  if (!source || typeof source !== 'object') return;
  for (const [k, v] of Object.entries(source)) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'string' && v.trim().length === 0) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    target[k] = v;
  }
}

export function t(key: string, params: Record<string, unknown> | null = null): string {
  const active = getLocaleDef(currentCode);
  const fallback = getFallbackLocaleDef();
  let raw = (active && active.strings && active.strings[key] !== undefined)
    ? active.strings[key]
    : (fallback && fallback.strings && fallback.strings[key] !== undefined ? fallback.strings[key] : key);

  if (params && typeof raw === 'string') {
    for (const [k, v] of Object.entries(params)) {
      raw = raw.replaceAll(`{${k}}`, String(v ?? ''));
    }
  }
  return raw;
}

export function tComp(def: Record<string, any> | null | undefined, field: string): string {
  if (!def) return '';
  const active = getLocaleDef(currentCode);
  const fallback = getFallbackLocaleDef();
  const guide = typeof def.id === 'string' ? (getModuleGuide(def.id, currentCode) as Record<string, any> | null) : null;
  return (
    pickNonEmptyString(
      def.i18n?.[currentCode]?.[field],
      active?.components?.[def.id]?.[field],
      guide?.[field],
      def.i18n?.[FALLBACK_LOCALE]?.[field],
      fallback?.components?.[def.id]?.[field],
      def[field]
    ) ?? ''
  );
}

export function tCompInfo(def: Record<string, any> | null | undefined): Record<string, any> {
  if (!def) return {};
  const active = getLocaleDef(currentCode);
  const fallback = getFallbackLocaleDef();
  const guide = typeof def.id === 'string' ? getModuleGuide(def.id, currentCode) : null;
  const merged: Record<string, any> = {
    ...(guide
      ? {
          whatItDoes: guide.summary,
          ...(guide.howToConnect ? { howToConnect: guide.howToConnect } : {}),
          ...(guide.ideas.length ? { ideas: [...guide.ideas] } : {}),
          ...(guide.hardwarePitfalls.length ? { tips: guide.hardwarePitfalls.map((p) => p.text) } : {})
        }
      : {}),
    ...(def.studentInfo || {})
  };
  mergeDefinedRecord(merged, fallback?.components?.[def.id]?.studentInfo);
  mergeDefinedRecord(merged, def.i18n?.[FALLBACK_LOCALE]?.studentInfo);
  mergeDefinedRecord(merged, active?.components?.[def.id]?.studentInfo);
  mergeDefinedRecord(merged, def.i18n?.[currentCode]?.studentInfo);
  return merged;
}

export function tDipName(dip: Pick<DipSwitchSpec, 'id' | 'name' | 'shortName'> | null | undefined, shortMode = false): string {
  if (!dip) return '';
  const board = getActiveBoard();
  const boardL10n = board ? getBoardL10n(board.id, currentCode) : null;
  const boardDip = boardL10n?.dipSwitches?.[String(dip.id)];
  if (shortMode) {
    return (
      pickNonEmptyString(
        boardDip?.shortName,
        boardDip?.name,
        dip.shortName
      ) ?? String(dip.name || '').split(' ')[0]
    );
  }
  return pickNonEmptyString(boardDip?.name, dip.name) ?? '';
}

export function tBlockedPin(bpId: string, longMode = false): string {
  const board = getActiveBoard();
  const pin = board?.pins?.[bpId];
  const boardL10n = board ? getBoardL10n(board.id, currentCode) : null;
  const locPin = boardL10n?.blockedPins?.[bpId];
  if (longMode) {
    return pickNonEmptyString(locPin?.reason, pin?.blockedReason, pin?.reason, locPin?.short, pin?.blockedShort) ?? bpId;
  }
  return pickNonEmptyString(locPin?.short, pin?.blockedShort, locPin?.reason, pin?.blockedReason, pin?.reason) ?? bpId;
}

export function tOnboard(ob: Record<string, any> | null | undefined, field: string): string {
  if (!ob) return '';
  const board = getActiveBoard();
  const boardL10n = board ? getBoardL10n(board.id, currentCode) : null;
  const locOb = boardL10n?.onboard?.[ob.id] as Record<string, any> | undefined;
  const direct = pickNonEmptyString(
    ob.i18n?.[currentCode]?.[field],
    locOb?.[field],
    ob.i18n?.[FALLBACK_LOCALE]?.[field],
    ob[field]
  );
  if (direct !== null) return direct;
  return (
    pickNonEmptyString(
      ob.i18n?.[currentCode]?.name,
      locOb?.name,
      ob.i18n?.[FALLBACK_LOCALE]?.name,
      ob.name
    ) ?? ''
  );
}

export function tOnboardInfo(ob: BoardOnboardPeripheral | null | undefined, boardId?: string): BoardOnboardInfoSpec {
  if (!ob) return {};
  const bid = boardId || getActiveBoard()?.id || '';
  const boardL10n = bid ? getBoardL10n(bid, currentCode) : null;
  const locInfo = boardL10n?.onboard?.[ob.id]?.info;
  const base = ob.info || {};
  return {
    summary: pickNonEmptyString(locInfo?.summary, base.summary) ?? undefined,
    electrical: pickNonEmptyString(locInfo?.electrical, base.electrical) ?? undefined,
    ideas: locInfo?.ideas?.length ? locInfo.ideas : base.ideas,
    tips: locInfo?.tips?.length ? locInfo.tips : base.tips,
    signalFlow: locInfo?.signalFlow || base.signalFlow
  };
}

export function tPreset(preset: Record<string, any> | null | undefined, field = 'name'): string {
  if (!preset) return '';
  const bid = typeof preset.boardId === 'string' && preset.boardId ? preset.boardId : getActiveBoard()?.id;
  const boardL10n = bid ? getBoardL10n(bid, currentCode) : null;
  const locPreset = boardL10n?.presets?.[preset.id] as Record<string, unknown> | undefined;
  return (
    pickNonEmptyString(
      preset.i18n?.[currentCode]?.[field],
      locPreset?.[field],
      preset.i18n?.[FALLBACK_LOCALE]?.[field],
      preset[field]
    ) ?? ''
  );
}

export function tCategory(rawName: string): string {
  const active = getLocaleDef(currentCode);
  if (active && active.categories && active.categories[rawName] !== undefined) {
    return active.categories[rawName];
  }
  const fallback = registry.get(FALLBACK_LOCALE) || en;
  if (fallback && fallback.categories && fallback.categories[rawName] !== undefined) {
    return fallback.categories[rawName];
  }
  return rawName;
}

export function applyI18nToDom(root: Document | Element = document): void {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    if (key) el.textContent = t(key);
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach((el) => {
    const key = el.dataset.i18nHtml;
    if (key) el.innerHTML = t(key);
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((el) => {
    const key = el.dataset.i18nTitle;
    if (key) el.setAttribute('title', t(key));
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-placeholder]').forEach((el) => {
    const key = el.dataset.i18nPlaceholder;
    if (key) el.setAttribute('placeholder', t(key));
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => {
    const key = el.dataset.i18nAria;
    if (key) el.setAttribute('aria-label', t(key));
  });
}

export function closeLanguageMenu(): void {
  const pop = document.querySelector<HTMLElement>('#langMenuPopover');
  const btn = document.querySelector<HTMLElement>('#btnLangMenu');
  if (pop) pop.classList.remove('open');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

// Top-right Language Dropdown Menu (matches Project popover on desktop; flattens cleanly on mobile)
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
  trigger.innerHTML = `<span class="lang-globe" aria-hidden="true">🌐</span><span class="lang-code">${activeDef.label}</span><span class="caret" aria-hidden="true">▾</span>`;

  const popover = document.createElement('div');
  popover.id = 'langMenuPopover';
  popover.className = 'project-menu-popover lang-menu-popover';
  popover.setAttribute('role', 'menu');
  popover.setAttribute('aria-label', t('topbar.langTitle'));

  locales.forEach((loc) => {
    const isActive = loc.code === currentCode;
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'pm-item lang-item' + (isActive ? ' active' : '');
    item.dataset.lang = loc.code;
    item.setAttribute('role', 'menuitemradio');
    item.setAttribute('aria-checked', String(isActive));
    item.innerHTML = `<span class="lang-tag">${loc.label}</span><span class="lang-native">${loc.nativeName}</span><span class="lang-check" aria-hidden="true">${isActive ? '✓' : ''}</span>`;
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
