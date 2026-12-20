// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Declarative Multi-Board Package Registry (Auto-Discovered via Vite Glob, Zero Hardcoded Board Lists)
import type { BoardOnboardModeVariant, BoardOnboardPeripheral, BoardProfile, PresetDef } from '../types';

export { validateBoardJson, isValidBoardProfile, type BoardValidationResult } from './board-validator';
export { getBoardL10n, isBoardL10nLoaded, loadBoardL10n, registerBoardL10n } from './board-l10n';

type RawBoardJson = Omit<BoardProfile, 'svgAsset' | 'svg3dAsset'> & { svgFile?: string };

const rawBoardModules = import.meta.glob('./*/board.json', { eager: true }) as Record<
  string,
  { default: RawBoardJson } | RawBoardJson
>;

const rawBoardSvgUrls = import.meta.glob('./*/board.svg', {
  eager: true,
  query: '?url',
  import: 'default'
}) as Record<string, string>;

const rawBoard3dSvgUrls = import.meta.glob('./*/board-3d.svg', {
  eager: true,
  query: '?url',
  import: 'default'
}) as Record<string, string>;

const rawPresetModules = import.meta.glob('./*/presets.json', { eager: true }) as Record<
  string,
  { default: PresetDef[] } | PresetDef[]
>;

const rawBootloaderHexLoaders = import.meta.glob('./*/bootloader.hex', {
  query: '?raw',
  import: 'default'
}) as Record<string, () => Promise<string>>;

const PREFERRED_BOARD_ORDER = ['kcomp-v2', 'esp32-s3-devkit'];

function extractFolderId(globPath: string): string {
  const m = globPath.match(/^\.\/([^/]+)\//);
  return m ? m[1] : '';
}

const svgByFolder = new Map<string, string>();
for (const [path, url] of Object.entries(rawBoardSvgUrls)) {
  const folder = extractFolderId(path);
  if (folder) svgByFolder.set(folder, url);
}

const svg3dByFolder = new Map<string, string>();
for (const [path, url] of Object.entries(rawBoard3dSvgUrls)) {
  const folder = extractFolderId(path);
  if (folder) svg3dByFolder.set(folder, url);
}

const bootloaderHexByFolder = new Map<string, () => Promise<string>>();
for (const [path, loader] of Object.entries(rawBootloaderHexLoaders)) {
  const folder = extractFolderId(path);
  if (folder) bootloaderHexByFolder.set(folder, loader);
}

/** Lazy-loads a board's bundled bootloader Intel HEX image (0 KB overhead until Burn Bootloader is invoked). */
export async function loadBoardBootloaderHex(boardId: string): Promise<string | null> {
  const loader = bootloaderHexByFolder.get(boardId);
  if (!loader) return null;
  const raw = await loader();
  return typeof raw === 'string' && raw.trim().length > 0 ? raw : null;
}

const presetsByBoardId = new Map<string, PresetDef[]>();
for (const [path, mod] of Object.entries(rawPresetModules)) {
  const folder = extractFolderId(path);
  const rawList = ((mod as { default?: PresetDef[] })?.default ?? mod) as PresetDef[];
  if (!folder || !Array.isArray(rawList)) continue;
  presetsByBoardId.set(
    folder,
    rawList.map((p) => ({ ...p, boardId: p.boardId || folder }))
  );
}

const discoveredBoards: BoardProfile[] = [];
for (const [path, mod] of Object.entries(rawBoardModules)) {
  const folder = extractFolderId(path);
  const raw = ((mod as { default?: RawBoardJson })?.default ?? mod) as RawBoardJson;
  if (!raw || !raw.id) continue;
  const svgAsset = svgByFolder.get(folder) || raw.svgFile || `src/boards/${folder}/board.svg`;
  const svg3dAsset = svg3dByFolder.get(folder);
  discoveredBoards.push({
    ...raw,
    svgAsset,
    ...(svg3dAsset ? { svg3dAsset } : {})
  });
}

discoveredBoards.sort((a, b) => {
  const ia = PREFERRED_BOARD_ORDER.indexOf(a.id);
  const ib = PREFERRED_BOARD_ORDER.indexOf(b.id);
  if (ia !== -1 && ib !== -1) return ia - ib;
  if (ia !== -1) return -1;
  if (ib !== -1) return 1;
  return a.id.localeCompare(b.id);
});

export const BOARDS: Record<string, BoardProfile> = {};
for (const board of discoveredBoards) {
  BOARDS[board.id] = board;
}

export const DEFAULT_BOARD_ID = BOARDS['kcomp-v2'] ? 'kcomp-v2' : (discoveredBoards[0]?.id || 'kcomp-v2');
export const KCOMP_V2_BOARD: BoardProfile = BOARDS['kcomp-v2'];
export const ESP32_S3_DEVKIT_BOARD: BoardProfile = BOARDS['esp32-s3-devkit'];

let activeBoardId = DEFAULT_BOARD_ID;
let activeCarrierEnabled = Boolean(BOARDS[DEFAULT_BOARD_ID]?.carrier?.defaultEnabled);

export function getBoardById(boardId: string | null | undefined): BoardProfile | null {
  if (!boardId) return null;
  return BOARDS[boardId] || null;
}

export function getActiveBoard(): BoardProfile {
  return BOARDS[activeBoardId] || BOARDS[DEFAULT_BOARD_ID] || discoveredBoards[0];
}

export function setActiveBoard(boardId: string): BoardProfile {
  activeBoardId = BOARDS[boardId] ? boardId : DEFAULT_BOARD_ID;
  const board = getActiveBoard();
  activeCarrierEnabled = Boolean(board.carrier?.defaultEnabled);
  return board;
}

export function setActiveCarrierEnabled(enabled: boolean): void {
  const board = getActiveBoard();
  activeCarrierEnabled = Boolean(board.carrier && enabled);
}

export function listBoards(): BoardProfile[] {
  return Object.values(BOARDS);
}

export function registerBoardProfile(board: BoardProfile, presets?: PresetDef[]): void {
  if (!board?.id) return;
  BOARDS[board.id] = board;
  if (!discoveredBoards.some((b) => b.id === board.id)) {
    discoveredBoards.push(board);
  }
  if (presets) {
    presetsByBoardId.set(
      board.id,
      presets.map((p) => ({ ...p, boardId: p.boardId || board.id }))
    );
  }
}

export function unregisterBoardProfile(boardId: string): void {
  if (!BOARDS[boardId]) return;
  delete BOARDS[boardId];
  const idx = discoveredBoards.findIndex((b) => b.id === boardId);
  if (idx !== -1) discoveredBoards.splice(idx, 1);
  presetsByBoardId.delete(boardId);
  if (activeBoardId === boardId) {
    activeBoardId = DEFAULT_BOARD_ID;
  }
}

export function getBoardPresets(boardId: string = getActiveBoard().id): PresetDef[] {
  return presetsByBoardId.get(boardId) || [];
}

export function listAllPresets(): PresetDef[] {
  const all: PresetDef[] = [];
  for (const board of discoveredBoards) {
    const list = presetsByBoardId.get(board.id);
    if (list) all.push(...list);
  }
  return all;
}

export function boardSupportsExternalModules(board: BoardProfile = getActiveBoard()): boolean {
  return board.capabilities.supportsExternalModules !== false;
}

export function getActiveOnboardVariant(
  ob: BoardOnboardPeripheral,
  variants: Readonly<Record<string, string>> | null | undefined
): BoardOnboardModeVariant | null {
  if (!ob.modeVariants || ob.modeVariants.length === 0) return null;
  const requested = variants?.[ob.id];
  if (requested) {
    const match = ob.modeVariants.find((v) => v.id === requested);
    if (match) return match;
  }
  return ob.modeVariants[0];
}

export function getNextOnboardVariantId(
  ob: BoardOnboardPeripheral,
  variants: Readonly<Record<string, string>> | null | undefined
): string | null {
  if (!ob.modeVariants || ob.modeVariants.length < 2) return null;
  const cur = getActiveOnboardVariant(ob, variants);
  const idx = cur ? ob.modeVariants.findIndex((v) => v.id === cur.id) : 0;
  return ob.modeVariants[(idx + 1) % ob.modeVariants.length].id;
}

export function getOnboardDipIds(ob: BoardOnboardPeripheral): number[] {
  if (Array.isArray(ob.dipIds) && ob.dipIds.length > 0) return ob.dipIds;
  if (typeof ob.dip === 'number') return [ob.dip];
  return [];
}

export function isBoardCarrierActive(board: BoardProfile = getActiveBoard(), carrierOverride?: boolean): boolean {
  if (!board.carrier) return false;
  if (typeof carrierOverride === 'boolean') return carrierOverride;
  return activeCarrierEnabled;
}

export function getBoardGeometry(board: BoardProfile = getActiveBoard(), carrierOverride?: boolean) {
  const useCarrier = isBoardCarrierActive(board, carrierOverride);
  if (useCarrier && board.carrier) {
    const { tx, ty, scale } = board.carrier.canvasPlacement;
    const b = board.carrier.localBounds;
    const left = tx + b.minX * scale;
    const right = tx + b.maxX * scale;
    const top = ty + b.minY * scale;
    const bottom = ty + b.maxY * scale;
    return {
      tx,
      ty,
      scale,
      left,
      top,
      width: right - left,
      height: bottom - top,
      right,
      bottom,
      carrierActive: true
    };
  }
  const { tx, ty, scale } = board.canvasPlacement;
  const w = board.viewBox.width * scale;
  const h = board.viewBox.height * scale;
  return {
    tx,
    ty,
    scale,
    left: tx,
    top: ty,
    width: w,
    height: h,
    right: tx + w,
    bottom: ty + h,
    carrierActive: false
  };
}

export function detectInitialCarrier(board: BoardProfile): boolean {
  if (!board.carrier) return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const c = (params.get('carrier') || '').toLowerCase().trim();
    if (c === 'standalone' || c === 'none' || c === '0' || c === 'off') return false;
    if (c === 'breadboard' || c === '1' || c === 'on') return true;
  } catch (_) {}
  return Boolean(board.carrier.defaultEnabled);
}

export function detectInitialBoardId(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const p = (params.get('board') || '').toLowerCase().trim();
    if (p) {
      if (BOARDS[p]) return p;
      const byAlias = discoveredBoards.find((b) =>
        (b.aliases || []).some((a) => a.toLowerCase() === p)
      );
      if (byAlias) return byAlias.id;
    }
  } catch (_) {}
  return DEFAULT_BOARD_ID;
}
