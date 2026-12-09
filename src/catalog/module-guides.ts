// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless EN-First Module Guide Registry (Eager EN, Lazy Per-Locale Vite Glob Loader, Live Editor Overrides)
import type { LocalizedPhysicsGuide, ModuleGuideDoc } from '../types';
import {
  mergeModuleGuideWithEnFallback,
  moduleGuideToPhysicsGuide,
  parseModuleGuideMarkdown
} from './module-guide-parser';

const rawEnGlob = import.meta.glob('../../catalog/modules/*/guide.en.md', {
  eager: true,
  query: '?raw',
  import: 'default'
}) as Record<string, string>;

const lazyNonEnGlob = import.meta.glob(
  ['../../catalog/modules/*/guide.*.md', '!../../catalog/modules/*/guide.en.md'],
  {
    query: '?raw',
    import: 'default'
  }
) as Record<string, () => Promise<string>>;

const PATH_RE = /\/catalog\/modules\/([^/]+)\/guide\.([a-z]{2}(?:-[A-Z]{2})?)\.md$/;

function parseGlobKey(path: string): { moduleId: string; locale: string } | null {
  const norm = path.replaceAll('\\', '/');
  const m = PATH_RE.exec(norm);
  return m ? { moduleId: m[1], locale: m[2].toLowerCase() } : null;
}

const parsedCache = new Map<string, Map<string, ModuleGuideDoc>>();
const rawCache = new Map<string, Map<string, string>>();
const overrideParsed = new Map<string, Map<string, ModuleGuideDoc>>();
const overrideRaw = new Map<string, Map<string, string>>();
const loadedLocales = new Set<string>(['en']);
const inflightLocales = new Map<string, Promise<void>>();
const loadersByLocale = new Map<string, Array<{ moduleId: string; load: () => Promise<string> }>>();

function ensureLocaleMap<T>(store: Map<string, Map<string, T>>, locale: string): Map<string, T> {
  let m = store.get(locale);
  if (!m) {
    m = new Map<string, T>();
    store.set(locale, m);
  }
  return m;
}

// Hydrate canonical English guides synchronously on module load
{
  const enParsed = ensureLocaleMap(parsedCache, 'en');
  const enRaw = ensureLocaleMap(rawCache, 'en');
  for (const [path, content] of Object.entries(rawEnGlob)) {
    const meta = parseGlobKey(path);
    if (!meta) continue;
    enRaw.set(meta.moduleId, content);
    enParsed.set(meta.moduleId, parseModuleGuideMarkdown(content, meta.moduleId, 'en'));
  }
}

// Index lazy non-EN loaders by locale
for (const [path, loader] of Object.entries(lazyNonEnGlob)) {
  const meta = parseGlobKey(path);
  if (!meta) continue;
  let list = loadersByLocale.get(meta.locale);
  if (!list) {
    list = [];
    loadersByLocale.set(meta.locale, list);
  }
  list.push({ moduleId: meta.moduleId, load: loader });
}

export function listAvailableGuideLocales(): string[] {
  return Array.from(new Set(['en', ...loadersByLocale.keys()])).sort();
}

export function isModuleGuidesLoaded(locale: string): boolean {
  const norm = String(locale || 'en').toLowerCase();
  if (norm === 'en' || loadedLocales.has(norm)) return true;
  return !loadersByLocale.has(norm);
}

export async function loadModuleGuides(locale: string): Promise<void> {
  const norm = String(locale || 'en').toLowerCase();
  if (isModuleGuidesLoaded(norm)) return;

  const existing = inflightLocales.get(norm);
  if (existing) return existing;

  const entries = loadersByLocale.get(norm) || [];
  const promise = Promise.all(
    entries.map(async ({ moduleId, load }) => {
      try {
        const raw = await load();
        ensureLocaleMap(rawCache, norm).set(moduleId, raw);
        ensureLocaleMap(parsedCache, norm).set(moduleId, parseModuleGuideMarkdown(raw, moduleId, norm));
      } catch (_) {
        // Partial failure gracefully falls back to canonical English guide
      }
    })
  )
    .then(() => {
      loadedLocales.add(norm);
    })
    .finally(() => {
      inflightLocales.delete(norm);
    });

  inflightLocales.set(norm, promise);
  return promise;
}

export function getExactModuleGuide(moduleId: string, locale: string): ModuleGuideDoc | null {
  const norm = String(locale || 'en').toLowerCase();
  return overrideParsed.get(norm)?.get(moduleId) ?? parsedCache.get(norm)?.get(moduleId) ?? null;
}

export function getModuleGuide(moduleId: string, locale = 'en'): ModuleGuideDoc | null {
  const norm = String(locale || 'en').toLowerCase();
  const enDoc = getExactModuleGuide(moduleId, 'en');
  if (norm === 'en') return enDoc;
  const locDoc = getExactModuleGuide(moduleId, norm);
  return mergeModuleGuideWithEnFallback(locDoc, enDoc);
}

export function getModulePhysicsGuide(moduleId: string, locale = 'en'): LocalizedPhysicsGuide | null {
  const doc = getModuleGuide(moduleId, locale);
  return doc ? moduleGuideToPhysicsGuide(doc) : null;
}

export function getRawModuleGuideMarkdown(moduleId: string, locale = 'en'): string | null {
  const norm = String(locale || 'en').toLowerCase();
  return overrideRaw.get(norm)?.get(moduleId) ?? rawCache.get(norm)?.get(moduleId) ?? null;
}

export function setRuntimeModuleGuideOverride(moduleId: string, locale: string, rawMarkdown: string): ModuleGuideDoc {
  const norm = String(locale || 'en').toLowerCase();
  const parsed = parseModuleGuideMarkdown(rawMarkdown, moduleId, norm);
  ensureLocaleMap(overrideRaw, norm).set(moduleId, rawMarkdown);
  ensureLocaleMap(overrideParsed, norm).set(moduleId, parsed);
  return parsed;
}

export function clearRuntimeModuleGuideOverrides(): void {
  overrideRaw.clear();
  overrideParsed.clear();
}
