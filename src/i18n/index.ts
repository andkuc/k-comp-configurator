// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Extensible Internationalization (i18n) Registry
// Default language: English (en)
// To add a future language (e.g., sl, hr, fr, it):
//   1. Create src/i18n/<lang>.ts (and optional catalog/modules/<id>/guide.<lang>.md)
//   2. Register a lazy loader in localeCatalog below
import en from './en';
import { getBoardL10n, loadBoardL10n } from '../boards';
import { getModuleGuide, loadModuleGuides } from '../catalog';
import { readStored, readUrlParam, writeStored } from '../platform/browser';
import type { BoardOnboardInfoSpec, BoardOnboardPeripheral, BoardProfile, ComponentDef, DipSwitchSpec, LocaleDefinition, PresetDef } from '../types';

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

/** Fails when the language does not load. The next call tries again. */
export async function loadLocale(code: string): Promise<LocaleDefinition> {
  const norm = String(code || '').toLowerCase();
  const cached = registry.get(norm);
  if (cached) {
    await Promise.all([loadModuleGuides(norm), loadBoardL10n(norm)]);
    return cached;
  }
  const meta = localeCatalog.find((m) => m.code === norm);
  if (!meta || !meta.loader) {
    await Promise.all([loadModuleGuides(norm), loadBoardL10n(norm)]);
    return getFallbackLocaleDef();
  }

  const existing = pendingLoads.get(norm);
  if (existing) return existing;

  const promise = Promise.all([meta.loader(), loadModuleGuides(norm), loadBoardL10n(norm)]).then(([mod]) => {
    const def = (mod && mod.default ? mod.default : mod) as LocaleDefinition;
    registerLocale(def);
    return def;
  }).finally(() => { pendingLoads.delete(norm); });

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
  const wanted = [readUrlParam('lang'), (readStored(STORAGE_KEY) ?? '').toLowerCase()];
  return wanted.find((code) => code && isSupportedLocale(code)) ?? FALLBACK_LOCALE;
}

export function initI18n(): string {
  const target = detectInitialLocale();
  currentCode = registry.has(target) ? target : FALLBACK_LOCALE;
  syncDocumentLang();
  return currentCode;
}

/** The language of the last visit. Fails when it does not load: the app is in English then, and the next start tries again. */
export async function initI18nAsync(): Promise<string> {
  initI18n();
  await loadLocale(detectInitialLocale());
  return initI18n();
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
  writeStored(STORAGE_KEY, norm);
  syncDocumentLang();
  if (notify) {
    for (const fn of listeners) fn(currentCode, getLocaleDef());
  }
  return true;
}

/** `false`: nothing to change. Fails when the language does not load, and the old one stays. */
export async function setLocaleAsync(code: string, notify = true): Promise<boolean> {
  const norm = String(code || '').toLowerCase();
  if (!isSupportedLocale(norm)) return false;
  await loadLocale(norm);
  if (!registry.has(norm)) return false;
  if (norm === currentCode) return false;
  currentCode = norm;
  writeStored(STORAGE_KEY, norm);
  syncDocumentLang();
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

export function t(key: string, params: Record<string, unknown> | null = null): string {
  const active = getLocaleDef(currentCode);
  const fallback = getFallbackLocaleDef();
  const raw = (active && active.strings && active.strings[key] !== undefined)
    ? active.strings[key]
    : (fallback && fallback.strings && fallback.strings[key] !== undefined ? fallback.strings[key] : key);

  if (!params || typeof raw !== 'string') return raw;
  // In one go: a value that contains `{name}` itself stays as it is
  return raw.replace(/\{(\w+)\}/g, (placeholder, name: string) => (name in params ? String(params[name] ?? '') : placeholder));
}

export type ModuleTextField = 'friendlyName' | 'subtitle' | 'maxReason' | 'shortWarn' | 'protoNote';

/** A short text about a module out of its guide. What the guide in this language leaves out is in English. */
export function tComp(def: Pick<ComponentDef, 'id' | ModuleTextField> | null | undefined, field: ModuleTextField): string {
  return def ? pickNonEmptyString(getModuleGuide(def.id, currentCode)?.[field], def[field]) ?? '' : '';
}

export function tDipName(board: BoardProfile, dip: Pick<DipSwitchSpec, 'id' | 'name' | 'shortName'> | null | undefined, shortMode = false): string {
  if (!dip) return '';
  const boardDip = getBoardL10n(board.id, currentCode)?.dipSwitches?.[String(dip.id)];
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

export function tBlockedPin(board: BoardProfile, bpId: string, longMode = false): string {
  const pin = board.pins[bpId];
  const locPin = getBoardL10n(board.id, currentCode)?.blockedPins?.[bpId];
  if (longMode) {
    return pickNonEmptyString(locPin?.reason, pin?.blockedReason, pin?.reason, locPin?.short, pin?.blockedShort) ?? bpId;
  }
  return pickNonEmptyString(locPin?.short, pin?.blockedShort, locPin?.reason, pin?.blockedReason, pin?.reason) ?? bpId;
}

/** The name of a part of the board. Without a short one it is the long one. */
export function tOnboard(board: BoardProfile, ob: Pick<BoardOnboardPeripheral, 'id' | 'name' | 'shortName'>, field: 'name' | 'shortName'): string {
  const local = getBoardL10n(board.id, currentCode)?.onboard?.[ob.id];
  return pickNonEmptyString(local?.[field], ob[field], local?.name) ?? ob.name;
}

export function tOnboardInfo(board: BoardProfile, ob: BoardOnboardPeripheral): BoardOnboardInfoSpec {
  const locInfo = getBoardL10n(board.id, currentCode)?.onboard?.[ob.id]?.info;
  const base = ob.info || {};
  return {
    summary: pickNonEmptyString(locInfo?.summary, base.summary) ?? undefined,
    electrical: pickNonEmptyString(locInfo?.electrical, base.electrical) ?? undefined,
    ideas: locInfo?.ideas?.length ? locInfo.ideas : base.ideas,
    tips: locInfo?.tips?.length ? locInfo.tips : base.tips,
    signalFlow: locInfo?.signalFlow || base.signalFlow
  };
}

export function tPreset(preset: PresetDef, field: 'name' | 'description' = 'name'): string {
  const locPreset = getBoardL10n(preset.boardId, currentCode)?.presets?.[preset.id];
  return pickNonEmptyString(locPreset?.[field], preset[field]) ?? '';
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
