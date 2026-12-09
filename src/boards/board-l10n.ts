// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Per-Board Lazy Localization Registry (src/boards/<id>/l10n.<lang>.json, Automatic EN Fallback)
import type { BoardL10nBundle } from '../types';

type L10nLoader = () => Promise<{ default: BoardL10nBundle } | BoardL10nBundle>;

const rawBoardL10nModules = import.meta.glob('./*/l10n.*.json') as Record<string, L10nLoader>;

const loadersByLocale = new Map<string, Array<{ boardId: string; loader: L10nLoader }>>();
for (const [path, loader] of Object.entries(rawBoardL10nModules)) {
  const m = path.match(/^\.\/([^/]+)\/l10n\.([a-z0-9-]+)\.json$/i);
  if (!m) continue;
  const boardId = m[1];
  const locale = m[2].toLowerCase();
  const list = loadersByLocale.get(locale) || [];
  list.push({ boardId, loader });
  loadersByLocale.set(locale, list);
}

const cache = new Map<string, BoardL10nBundle>();
const loadedLocales = new Set<string>(['en']);
const inflight = new Map<string, Promise<void>>();

function cacheKey(boardId: string, locale: string): string {
  return `${boardId}:${locale.toLowerCase()}`;
}

export function isBoardL10nLoaded(locale: string): boolean {
  const norm = String(locale || 'en').toLowerCase();
  return norm === 'en' || loadedLocales.has(norm) || !loadersByLocale.has(norm);
}

export async function loadBoardL10n(locale: string): Promise<void> {
  const norm = String(locale || 'en').toLowerCase();
  if (isBoardL10nLoaded(norm)) return;
  const existing = inflight.get(norm);
  if (existing) return existing;

  const entries = loadersByLocale.get(norm) || [];
  const promise = Promise.all(
    entries.map(async ({ boardId, loader }) => {
      try {
        const mod = await loader();
        const bundle = ((mod as { default?: BoardL10nBundle })?.default ?? mod) as BoardL10nBundle;
        if (bundle && typeof bundle === 'object') {
          cache.set(cacheKey(bundle.boardId || boardId, norm), bundle);
        }
      } catch (err) {
        console.warn(`Failed to load board l10n "${boardId}/${norm}":`, err);
      }
    })
  )
    .then(() => {
      loadedLocales.add(norm);
    })
    .finally(() => {
      inflight.delete(norm);
    });

  inflight.set(norm, promise);
  return promise;
}

export function getBoardL10n(boardId: string, locale: string): BoardL10nBundle | null {
  const norm = String(locale || 'en').toLowerCase();
  if (norm === 'en') return null;
  return cache.get(cacheKey(boardId, norm)) ?? null;
}

export function registerBoardL10n(bundle: BoardL10nBundle): void {
  if (!bundle?.boardId || !bundle?.locale) return;
  cache.set(cacheKey(bundle.boardId, bundle.locale), bundle);
}
