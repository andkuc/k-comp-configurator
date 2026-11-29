// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless K-Comp v2 Library Manifest Contract (Filters Example Containers & Exposes Canonical Headers/APIs)
import rawManifest from './kcomp-manifest.json';

export interface KCompManifestExample {
  readonly name: string;
  readonly path: string;
}

export interface KCompManifestModule {
  readonly id: string;
  readonly library: string;
  readonly header: string;
  readonly display_name: string;
  readonly domain_code: string;
  readonly domain: string;
  readonly title: string;
  readonly version: string;
  readonly category: string;
  readonly sentence: string;
  readonly targets: ReadonlyArray<string>;
  readonly bus: string;
  readonly timers: string;
  readonly sram_bytes: string;
  readonly depends: ReadonlyArray<string>;
  readonly functions: ReadonlyArray<string>;
  readonly examples: ReadonlyArray<KCompManifestExample>;
}

export interface KCompManifest {
  readonly schema_version: string;
  readonly ecosystem: string;
  readonly license: string;
  readonly repository: string;
  readonly module_count: number;
  readonly modules: ReadonlyArray<KCompManifestModule>;
}

export const KCOMP_MANIFEST: KCompManifest = rawManifest as unknown as KCompManifest;

/** Returns true for example-only collection containers (`ex_*` / `domain_code === "99"`). */
export function isExampleCollectionModule(mod: Pick<KCompManifestModule, 'id' | 'domain_code'>): boolean {
  return mod.id.startsWith('ex_') || mod.domain_code === '99';
}

/** Canonical hardware driver libraries (excludes `ex_*` example-only containers). */
export const KCOMP_DRIVER_MODULES: ReadonlyArray<KCompManifestModule> =
  KCOMP_MANIFEST.modules.filter((m) => !isExampleCollectionModule(m));

/** Separate example collection containers (`00_Tests` .. `08_Demos`). */
export const KCOMP_EXAMPLE_COLLECTIONS: ReadonlyArray<KCompManifestModule> =
  KCOMP_MANIFEST.modules.filter((m) => isExampleCollectionModule(m));

/** Set of all valid lowercase v2 `kcomp_*.h` driver headers. */
export const KCOMP_VALID_HEADERS: ReadonlySet<string> = new Set(
  KCOMP_DRIVER_MODULES.map((m) => m.header)
);

const BY_HEADER = new Map<string, KCompManifestModule>(
  KCOMP_DRIVER_MODULES.map((m) => [m.header, m])
);

const BY_ID = new Map<string, KCompManifestModule>(
  KCOMP_DRIVER_MODULES.map((m) => [m.id, m])
);

export function getManifestModuleByHeader(header: string): KCompManifestModule | undefined {
  return BY_HEADER.get(header);
}

export function getManifestModuleById(id: string): KCompManifestModule | undefined {
  return BY_ID.get(id);
}
