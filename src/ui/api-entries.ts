// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the libraries of a design offer, for the list of functions (ƒx API) and the info dialog: functions, struct fields and macros
// of each part, from the driver pack of its code profile or from the module itself.
import { boardOf, getActiveOnboardVariant } from '../boards';
import {
  CATALOG, KCOMP_AVR_V2_PACK, getDriverById, getDriverForComponent, getDriverPackForProfile, getLocalizedDriverEntry, getPortableApi,
  resolveDriverPdfLink
} from '../catalog';
import { buildPatternContext } from '../core/code-blocks';
import { normalizeCodeProfile } from '../core/code-profiles';
import { getCompDef, getDisplayLabel } from '../core/hardware';
import { getLocale, t, tOnboard } from '../i18n/index';
import type {
  ApiPhase, ComponentDef, DerivedWorkspace, Design, DriverApiFunction, DriverApiPhase, DriverLoopContract, DriverPackCore, DriverSpec
} from '../types';

/** What decides which library a part has. */
export type LibrarySetup = Pick<Design, 'boardId' | 'codeProfile' | 'onboardVariants'>;

export interface ApiFunction {
  readonly sig: string;
  /** The call to copy. */
  readonly call: string;
  readonly phase: ApiPhase;
  readonly desc: string;
}

/** All texts are in the language of the app. */
export interface LibraryApi {
  /** A header file, or what the part needs instead of one, such as "Standard ADC". */
  readonly header: string;
  readonly verified: boolean;
  readonly functions: ReadonlyArray<ApiFunction>;
  readonly fields: ReadonlyArray<string>;
  readonly macros: ReadonlyArray<string>;
  readonly loopContract: DriverLoopContract | null;
  readonly pdfLink: { readonly url: string; readonly filename: string } | null;
}

/** A part with its library. `key` is the ID of the part. */
export interface ApiEntry extends LibraryApi {
  readonly key: string;
  readonly group: 'onboard' | 'external';
  readonly title: string;
  readonly sub: string;
}

const UI_PHASES: Readonly<Record<DriverApiPhase, ApiPhase>> = {
  init: 'setup', callback: 'setup', update: 'service', read: 'input', config: 'config', act: 'output'
};

/** The pack the code profile writes its sketches with. */
export function packOfProfile({ boardId, codeProfile }: Pick<Design, 'boardId' | 'codeProfile'>): DriverPackCore | null {
  const board = boardOf({ boardId });
  return getDriverPackForProfile(normalizeCodeProfile(codeProfile, board), board.mcu, board.defaultDriverPackId);
}

/** The pack whose functions are shown. The scaffold writes its own code, it shows the functions of the K-Comp pack. */
export function libraryPackOf(setup: Pick<Design, 'boardId' | 'codeProfile'>): DriverPackCore | null {
  const isScaffold = normalizeCodeProfile(setup.codeProfile, boardOf(setup)) === 'generic-scaffold';
  return packOfProfile(setup) ?? (isScaffold ? KCOMP_AVR_V2_PACK : null);
}

function findDriver(setup: LibrarySetup, compKey: string, pack: DriverPackCore): DriverSpec | null {
  const board = boardOf(setup);
  const ob = board.onboardPeripherals.find((o) => o.id === compKey);
  const wanted = ob && (getActiveOnboardVariant(ob, setup.onboardVariants)?.driverId || ob.driverId);
  return (wanted ? getDriverById(wanted, pack.packId) : null)
    ?? getDriverForComponent(compKey, normalizeCodeProfile(setup.codeProfile, board), board.mcu, board.defaultDriverPackId)
    ?? pack.drivers.find((d) => d.componentIds.includes(compKey))
    ?? null;
}

/** `float altitude;` is the field `altitude`. */
const structFields = (driver: DriverSpec): string[] => (driver.api?.types ?? [])
  .flatMap((type) => (type.kind === 'struct' ? type.fields ?? [] : []))
  .flatMap((field) => /([a-zA-Z_][a-zA-Z0-9_]*)\s*;?\s*$/.exec(field.trim())?.[1] ?? []);

function packApi(setup: LibrarySetup, compKey: string): LibraryApi | null {
  const pack = libraryPackOf(setup);
  const driver = pack && findDriver(setup, compKey, pack);
  if (!driver) return null;
  const locale = getLocale();
  const docs = getLocalizedDriverEntry(pack.packId, driver.driverId, locale)?.apiDocs;
  const { mcu } = boardOf(setup);
  const compat = driver.compatByMcu[mcu.id];

  const describe = (fn: DriverApiFunction): ApiFunction => ({
    sig: fn.sig.replace(/;\s*$/, ''),
    call: fn.call.endsWith(';') || pack.language === 'python' ? fn.call : `${fn.call};`,
    phase: UI_PHASES[fn.phase],
    desc: [docs?.[fn.name]?.desc, docs?.[fn.name]?.returns].filter(Boolean).join(' • ')
  });
  return {
    header: driver.entrypoint,
    verified: compat ? compat === 'verified' : driver.targets.includes(mcu.id),
    functions: (driver.api?.functions ?? []).map(describe),
    fields: structFields(driver),
    macros: driver.api?.macros ?? [],
    loopContract: driver.loopContract,
    pdfLink: resolveDriverPdfLink(pack, driver, locale)
  };
}

/** A module without a driver in the pack says itself what it needs. */
function moduleApi(compKey: string): LibraryApi | null {
  const api = getPortableApi(compKey);
  return api && {
    header: api.header,
    verified: api.verified !== false,
    functions: api.functions.map(({ sig, call, phase = 'output', desc }) => ({ sig, call, phase, desc: desc[getLocale()] || desc.en })),
    fields: api.fields ?? [],
    macros: api.macros ?? [],
    loopContract: null,
    pdfLink: null
  };
}

export const findLibraryApi = (setup: LibrarySetup, compKey: string): LibraryApi | null => packApi(setup, compKey) ?? moduleApi(compKey);

type Part = Pick<ApiEntry, 'key' | 'title' | 'sub'>;

function listOnboardParts(design: Design, derived: DerivedWorkspace, showsAll: boolean): Part[] {
  const board = boardOf(design);
  const { activeOnboardIds } = buildPatternContext(design, derived);
  const grid: Part = { key: 'oled_grid', title: t('cb.kcomp_oled_grid.name'), sub: 'OLED 0.96"' };
  return board.onboardPeripherals.filter((ob) => showsAll || activeOnboardIds.has(ob.id)).flatMap((ob) => [
    { key: ob.id, title: tOnboard(board, ob, 'name'), sub: ob.pinInfo ?? '' },
    ...(ob.id === 'onboard_oled' ? [grid] : [])
  ]);
}

function listModules(design: Design, showsAll: boolean): Part[] {
  const used = new Set(design.active.map((inst) => getCompDef(inst.compId)).filter((def): def is ComponentDef => Boolean(def)));
  return [...(showsAll ? CATALOG.components : used)].map((def) => ({ key: def.id, title: getDisplayLabel(def), sub: def.name }));
}

/** The libraries of what the design uses, or of all there is: first those of the board, then the modules, each from A to Z. */
export function listApiEntries(design: Design, derived: DerivedWorkspace, showsAll: boolean): ApiEntry[] {
  const locale = getLocale();
  const withLibrary = (group: ApiEntry['group'], parts: Part[]): ApiEntry[] => parts.flatMap((part) => {
    const api = findLibraryApi(design, part.key);
    return api ? [{ ...part, group, ...api }] : [];
  }).sort((a, b) => a.title.localeCompare(b.title, locale, { sensitivity: 'base', numeric: true }));
  return [
    ...withLibrary('onboard', listOnboardParts(design, derived, showsAll)),
    ...withLibrary('external', listModules(design, showsAll))
  ];
}

/** What a search finds: all of a part whose name or header fits, otherwise its functions, fields and macros that do. */
export function searchApiEntries(entries: ReadonlyArray<ApiEntry>, search: string): ApiEntry[] {
  const wanted = search.trim().toLowerCase();
  const fits = (text: string): boolean => text.toLowerCase().includes(wanted);
  return entries.flatMap((entry) => {
    if (fits(`${entry.title} ${entry.sub} ${entry.header}`)) return [entry];
    const found: ApiEntry = {
      ...entry,
      functions: entry.functions.filter((fn) => fits(`${fn.sig} ${fn.call} ${fn.desc}`)),
      fields: entry.fields.filter(fits),
      macros: entry.macros.filter(fits)
    };
    return found.functions.length || found.fields.length || found.macros.length ? [found] : [];
  });
}
