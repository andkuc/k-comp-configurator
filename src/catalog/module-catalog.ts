// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Modular Hardware Catalog Loader (catalog/modules/<id>/module.json + module.svg?url + guide.en.md)
import type { CatalogData, ComponentDef, LibraryApiEntry, ModuleJsonSpec, PresetDef } from '../types';
import rawPresets from '../../catalog/presets.json';
import { getExactModuleGuide } from './module-guides';

const moduleJsonGlob = import.meta.glob('../../catalog/modules/*/module.json', {
  eager: true,
  import: 'default'
}) as Record<string, ModuleJsonSpec>;

const moduleSvgGlob = import.meta.glob('../../catalog/modules/*/module.svg', {
  eager: true,
  query: '?url',
  import: 'default'
}) as Record<string, string>;

const MODULE_PATH_RE = /\/catalog\/modules\/([^/]+)\/module\.(?:json|svg)$/;

const CATEGORY_ORDER: ReadonlyArray<string> = [
  'I2C Sensors',
  'I2C Actuators & Input',
  'UART Modules',
  'PWM & Motion',
  'Analog Sensors',
  'Digital & 1-Wire'
];

function extractModuleId(path: string): string | null {
  const m = MODULE_PATH_RE.exec(path.replaceAll('\\', '/'));
  return m ? m[1] : null;
}

function buildCatalog(): {
  catalog: CatalogData;
  portableApis: ReadonlyMap<string, LibraryApiEntry>;
  svgUrlsById: ReadonlyMap<string, string>;
} {
  const svgUrlsById = new Map<string, string>();
  for (const [path, url] of Object.entries(moduleSvgGlob)) {
    const id = extractModuleId(path);
    if (id) svgUrlsById.set(id, url);
  }

  const portableApis = new Map<string, LibraryApiEntry>();
  const components: ComponentDef[] = [];

  for (const [path, rawSpec] of Object.entries(moduleJsonGlob)) {
    const folderId = extractModuleId(path);
    if (!folderId || !rawSpec) continue;
    const id = rawSpec.id || folderId;
    const enGuide = getExactModuleGuide(id, 'en');
    const svgUrl = svgUrlsById.get(id) || `catalog/modules/${id}/module.svg`;

    if (rawSpec.portableApi) {
      portableApis.set(id, rawSpec.portableApi);
    }

    components.push({
      ...rawSpec,
      id,
      svgFile: svgUrl,
      ...(enGuide?.friendlyName ? { friendlyName: enGuide.friendlyName } : {}),
      ...(enGuide?.subtitle ? { subtitle: enGuide.subtitle } : {}),
      ...(enGuide?.maxReason ? { maxReason: enGuide.maxReason } : {}),
      ...(enGuide?.shortWarn ? { shortWarn: enGuide.shortWarn } : {}),
      ...(enGuide?.protoNote ? { protoNote: enGuide.protoNote } : {})
    });
  }

  components.sort((a, b) => {
    const ia = CATEGORY_ORDER.indexOf(a.category);
    const ib = CATEGORY_ORDER.indexOf(b.category);
    const ra = ia === -1 ? CATEGORY_ORDER.length : ia;
    const rb = ib === -1 ? CATEGORY_ORDER.length : ib;
    if (ra !== rb) return ra - rb;
    return a.id.localeCompare(b.id);
  });

  const presets = (Array.isArray(rawPresets) ? rawPresets : []) as unknown as PresetDef[];
  return {
    catalog: {
      version: '1.0.0',
      components,
      presets
    },
    portableApis,
    svgUrlsById
  };
}

const built = buildCatalog();

export const CATALOG: CatalogData = built.catalog;

export function getPortableApi(compId: string): LibraryApiEntry | null {
  return built.portableApis.get(compId) ?? null;
}

export function listPortableApis(): Readonly<Record<string, LibraryApiEntry>> {
  return Object.fromEntries(built.portableApis.entries());
}

export function getModuleSvgUrl(compId: string): string | null {
  return built.svgUrlsById.get(compId) ?? null;
}
