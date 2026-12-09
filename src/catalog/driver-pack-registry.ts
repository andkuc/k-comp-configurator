// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Pluggable Driver-Pack Registry (kcomp-driver-pack/3, Lazy Locale Loader, Zero DOM)
import type {
  BoardMcuSpec,
  CodeProfileId,
  DriverCompat,
  DriverPackCore,
  DriverPackL10n,
  DriverSpec,
  LocalizedDriverEntry,
  LocalizedPhysicsGuide,
  McuArchitecture
} from '../types';
export type DriverPackL10nLoader = () => Promise<DriverPackL10n>;

interface RegisteredPack {
  readonly core: DriverPackCore;
  readonly byDriverId: ReadonlyMap<string, DriverSpec>;
  readonly byComponentId: ReadonlyMap<string, DriverSpec>;
  readonly l10nLoaders: Readonly<Record<string, DriverPackL10nLoader>>;
}

type RawPackCoreMod = { default: DriverPackCore } | DriverPackCore;
type RawPackL10nMod = { default: DriverPackL10n } | DriverPackL10n;

const discoveredPackCores = import.meta.glob('./packs/*/pack-core.json', { eager: true }) as Record<
  string,
  RawPackCoreMod
>;
const discoveredPackL10ns = import.meta.glob('./packs/*/pack-l10n.*.json') as Record<
  string,
  () => Promise<RawPackL10nMod>
>;

interface DiscoveredBuiltinPack {
  readonly core: DriverPackCore;
  readonly l10nLoaders: Readonly<Record<string, DriverPackL10nLoader>>;
}

const BUILTIN_PACKS: DiscoveredBuiltinPack[] = (() => {
  const l10nByFolder = new Map<string, Record<string, DriverPackL10nLoader>>();
  for (const [path, loader] of Object.entries(discoveredPackL10ns)) {
    const m = path.match(/^\.\/packs\/([^/]+)\/pack-l10n\.([a-z0-9-]+)\.json$/i);
    if (!m) continue;
    const folder = m[1];
    const loc = m[2].toLowerCase();
    const map = l10nByFolder.get(folder) || {};
    map[loc] = () => loader().then((mod) => ((mod as { default?: DriverPackL10n })?.default ?? mod) as DriverPackL10n);
    l10nByFolder.set(folder, map);
  }

  const out: DiscoveredBuiltinPack[] = [];
  for (const [path, mod] of Object.entries(discoveredPackCores)) {
    const m = path.match(/^\.\/packs\/([^/]+)\/pack-core\.json$/i);
    if (!m) continue;
    const folder = m[1];
    const core = ((mod as { default?: DriverPackCore })?.default ?? mod) as DriverPackCore;
    if (!core?.packId) continue;
    out.push({ core, l10nLoaders: l10nByFolder.get(folder) || {} });
  }
  out.sort((a, b) => a.core.packId.localeCompare(b.core.packId));
  return out;
})();

export const KCOMP_AVR_V2_PACK: DriverPackCore =
  BUILTIN_PACKS.find((p) => p.core.packId === 'kcomp-avr-v2')?.core ?? BUILTIN_PACKS[0].core;

const packsById = new Map<string, RegisteredPack>();
const l10nCache = new Map<string, DriverPackL10n>();
const l10nInflight = new Map<string, Promise<DriverPackL10n | null>>();
const l10nFailed = new Set<string>();

function l10nCacheKey(packId: string, locale: string): string {
  return `${packId}:${locale}`;
}

function buildRegisteredPack(
  core: DriverPackCore,
  l10nLoaders: Readonly<Record<string, DriverPackL10nLoader>> = {}
): RegisteredPack {
  const byDriverId = new Map<string, DriverSpec>();
  const byComponentId = new Map<string, DriverSpec>();
  for (const drv of core.drivers) {
    byDriverId.set(drv.driverId, drv);
    for (const cid of drv.componentIds) {
      if (!byComponentId.has(cid)) {
        byComponentId.set(cid, drv);
      }
    }
  }
  return { core, byDriverId, byComponentId, l10nLoaders };
}

export function registerDriverPack(
  core: DriverPackCore,
  l10nLoaders: Readonly<Record<string, DriverPackL10nLoader>> = {},
  preloadedL10n?: ReadonlyArray<DriverPackL10n>
): void {
  packsById.set(core.packId, buildRegisteredPack(core, l10nLoaders));
  if (preloadedL10n) {
    for (const bundle of preloadedL10n) {
      if (bundle.packId === core.packId) {
        l10nCache.set(l10nCacheKey(core.packId, bundle.locale), bundle);
      }
    }
  }
}

export function unregisterDriverPack(packId: string): void {
  packsById.delete(packId);
  for (const key of Array.from(l10nCache.keys())) {
    if (key.startsWith(`${packId}:`)) l10nCache.delete(key);
  }
  for (const key of Array.from(l10nInflight.keys())) {
    if (key.startsWith(`${packId}:`)) l10nInflight.delete(key);
  }
  for (const key of Array.from(l10nFailed.keys())) {
    if (key.startsWith(`${packId}:`)) l10nFailed.delete(key);
  }
}

export function resetDriverPackRegistry(): void {
  packsById.clear();
  l10nCache.clear();
  l10nInflight.clear();
  l10nFailed.clear();
  for (const bp of BUILTIN_PACKS) {
    registerDriverPack(bp.core, bp.l10nLoaders);
  }
}

// Register canonical student reference pack on module load
resetDriverPackRegistry();

export function listDriverPacks(): ReadonlyArray<DriverPackCore> {
  return Array.from(packsById.values(), (p) => p.core);
}

export function getDriverPackById(packId: string): DriverPackCore | null {
  return packsById.get(packId)?.core ?? null;
}

export function normalizeMcuId(mcu?: McuArchitecture | BoardMcuSpec | null): string | undefined {
  if (!mcu) return undefined;
  return typeof mcu === 'string' ? mcu : mcu.id;
}

function packMatchesProfile(packProfileId: string, profileId: CodeProfileId): boolean {
  if (packProfileId === profileId) return true;
  // Pre-1.0 canonical board-driver-cpp profile matches existing AVR packs whose pack-core still declares kcomp-avr
  if (profileId === 'board-driver-cpp' && packProfileId === 'kcomp-avr') return true;
  return false;
}

/**
 * Resolves the registered DriverPack matching the active CodeProfileId (and optional MCU / board defaultDriverPackId).
 * Also binds `kcomp-portable` to the canonical K-Comp pack when no separate portable pack is registered.
 */
export function getDriverPackForProfile(
  profileId: CodeProfileId,
  mcu?: McuArchitecture | BoardMcuSpec,
  preferredPackId?: string | null
): DriverPackCore | null {
  const mcuId = normalizeMcuId(mcu);

  if (preferredPackId && profileId === 'board-driver-cpp') {
    const preferred = packsById.get(preferredPackId);
    if (preferred && (!mcuId || preferred.core.supportedMcus.includes(mcuId))) {
      return preferred.core;
    }
  }

  const candidates: RegisteredPack[] = [];
  for (const reg of packsById.values()) {
    if (packMatchesProfile(reg.core.codeProfileId, profileId)) {
      candidates.push(reg);
    }
  }
  if (!candidates.length && profileId === 'kcomp-portable') {
    const kcomp = packsById.get(KCOMP_AVR_V2_PACK.packId);
    if (kcomp) candidates.push(kcomp);
  }
  if (!candidates.length) return null;
  if (mcuId) {
    const exact = candidates.find((c) => c.core.supportedMcus.includes(mcuId));
    if (exact) return exact.core;
  }
  return candidates[0].core;
}

export function getDriverForComponent(
  componentId: string,
  profileId: CodeProfileId,
  mcu?: McuArchitecture | BoardMcuSpec,
  preferredPackId?: string | null
): DriverSpec | null {
  const pack = getDriverPackForProfile(profileId, mcu, preferredPackId);
  if (!pack) return null;
  return packsById.get(pack.packId)?.byComponentId.get(componentId) ?? null;
}

export function getDriverById(
  driverId: string,
  packId: string
): DriverSpec | null {
  return packsById.get(packId)?.byDriverId.get(driverId) ?? null;
}

export function getDriverCompatFromPack(
  componentId: string,
  profileId: CodeProfileId,
  mcu: McuArchitecture | BoardMcuSpec,
  preferredPackId?: string | null
): DriverCompat | null {
  const mcuId = normalizeMcuId(mcu);
  if (!mcuId) return null;
  const drv = getDriverForComponent(componentId, profileId, mcuId, preferredPackId);
  if (!drv) return null;
  const explicit = drv.compatByMcu[mcuId];
  if (explicit) return explicit;
  return drv.targets.includes(mcuId) ? 'verified' : 'unsupported';
}

function loadSingleLocaleBundle(
  reg: RegisteredPack,
  packId: string,
  locale: string
): Promise<DriverPackL10n | null> {
  const key = l10nCacheKey(packId, locale);
  const cached = l10nCache.get(key);
  if (cached) return Promise.resolve(cached);

  const inflight = l10nInflight.get(key);
  if (inflight) return inflight;

  const loader = reg.l10nLoaders[locale];
  if (!loader) return Promise.resolve(null);

  const promise = loader()
    .then((bundle) => {
      l10nFailed.delete(key);
      l10nCache.set(key, bundle);
      return bundle;
    })
    .catch(() => {
      l10nFailed.add(key);
      return null;
    })
    .finally(() => {
      l10nInflight.delete(key);
    });

  l10nInflight.set(key, promise);
  return promise;
}

export function isDriverPackL10nLoaded(packId: string, locale: string): boolean {
  const reg = packsById.get(packId);
  if (!reg) return true;
  const targetKey = l10nCacheKey(packId, locale);
  const enKey = l10nCacheKey(packId, 'en');
  const targetReady = !reg.l10nLoaders[locale] || l10nCache.has(targetKey) || l10nFailed.has(targetKey);
  const enReady = !reg.l10nLoaders.en || l10nCache.has(enKey) || l10nFailed.has(enKey);
  return targetReady && enReady;
}

export function getCachedDriverPackL10n(
  packId: string,
  locale: string
): DriverPackL10n | null {
  return (
    l10nCache.get(l10nCacheKey(packId, locale)) ??
    l10nCache.get(l10nCacheKey(packId, 'en')) ??
    null
  );
}

export async function loadDriverPackL10n(
  packId: string,
  locale: string
): Promise<DriverPackL10n | null> {
  const reg = packsById.get(packId);
  if (!reg) return null;

  const hasTargetLoader = Boolean(reg.l10nLoaders[locale]);
  const hasEnLoader = Boolean(reg.l10nLoaders.en);

  if (!hasTargetLoader && !hasEnLoader) {
    return getCachedDriverPackL10n(packId, locale);
  }

  if (locale === 'en' || !hasTargetLoader) {
    const enBundle = hasEnLoader ? await loadSingleLocaleBundle(reg, packId, 'en') : null;
    return enBundle ?? getCachedDriverPackL10n(packId, locale);
  }

  const [locBundle, enBundle] = await Promise.all([
    loadSingleLocaleBundle(reg, packId, locale),
    hasEnLoader ? loadSingleLocaleBundle(reg, packId, 'en') : Promise.resolve(null)
  ]);

  return locBundle ?? enBundle ?? getCachedDriverPackL10n(packId, locale);
}

export function getLocalizedDriverEntry(
  packId: string,
  driverId: string,
  locale: string
): LocalizedDriverEntry | null {
  const locEntry = l10nCache.get(l10nCacheKey(packId, locale))?.drivers?.[driverId] ?? null;
  const enEntry = locale !== 'en'
    ? (l10nCache.get(l10nCacheKey(packId, 'en'))?.drivers?.[driverId] ?? null)
    : null;

  if (!locEntry) return enEntry;
  if (!enEntry) return locEntry;

  return {
    ...enEntry,
    ...locEntry,
    title: locEntry.title || enEntry.title,
    summary: locEntry.summary || enEntry.summary,
    intro: locEntry.intro ?? enEntry.intro,
    cardinalityNote: locEntry.cardinalityNote ?? enEntry.cardinalityNote,
    loopHint: locEntry.loopHint ?? enEntry.loopHint,
    apiDocs: { ...enEntry.apiDocs, ...locEntry.apiDocs },
    pitfalls: locEntry.pitfalls ?? enEntry.pitfalls,
    sections: locEntry.sections ?? enEntry.sections,
    exampleTitle: locEntry.exampleTitle ?? enEntry.exampleTitle,
    exampleNote: locEntry.exampleNote ?? enEntry.exampleNote,
    guideHtml: locEntry.guideHtml || enEntry.guideHtml,
    labTasksHtml: locEntry.labTasksHtml || enEntry.labTasksHtml
  };
}

/**
 * Layer-1 Hardware Physics guide lookup: tries the preferred pack first, then any loaded pack
 * (defaulting to the canonical student reference pack) in the target locale before falling back to EN.
 */
export function getCachedPhysicsGuide(
  componentId: string,
  locale: string,
  preferredPackId?: string
): LocalizedPhysicsGuide | null {
  const lookupInLocale = (targetLocale: string): LocalizedPhysicsGuide | null => {
    if (preferredPackId) {
      const pref = l10nCache.get(l10nCacheKey(preferredPackId, targetLocale))?.physics?.[componentId];
      if (pref) return pref;
    }
    const canonical = l10nCache.get(l10nCacheKey(KCOMP_AVR_V2_PACK.packId, targetLocale))?.physics?.[componentId];
    if (canonical) return canonical;
    for (const packId of packsById.keys()) {
      const hit = l10nCache.get(l10nCacheKey(packId, targetLocale))?.physics?.[componentId];
      if (hit) return hit;
    }
    return null;
  };

  return lookupInLocale(locale) ?? (locale !== 'en' ? lookupInLocale('en') : null);
}

export function resolveDriverPdfLink(
  pack: DriverPackCore,
  driver: DriverSpec,
  locale: string
): { url: string; filename: string } | null {
  const rawPath = driver.docRef?.pdfPath;
  if (!rawPath) return null;
  const resolvedLocale = pack.locales.includes(locale) ? locale : 'en';
  const resolvedPath = rawPath.replaceAll('{locale}', resolvedLocale);
  const filename = resolvedPath.split('/').pop() || `${driver.docRef?.slug || driver.driverId}.pdf`;
  const repoBase = pack.sourceRepo.replace(/\/+$/, '');
  const ref = pack.sourceRef || 'main';
  const encodedPath = resolvedPath.split('/').map(encodeURIComponent).join('/');
  return {
    url: `${repoBase}/blob/${encodeURIComponent(ref)}/${encodedPath}`,
    filename
  };
}
