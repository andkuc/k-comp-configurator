// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pictures of boards and modules: loaded before a design needs them, so that the project itself never waits (`design:loadArt`)
import { getBoardById } from '../boards';
import { fetchSvgAssetText } from '../core/svg-asset';
import type { AppCommandMap } from '../store/bus';
import type { BoardProfile } from '../types';
import { getComponentArt, loadComponentArt } from './component-art';
import { mountBoardSvg } from './workbench';

/** Board id to the text of its picture. */
const boardSvgs = new Map<string, string>();

export async function loadBoardArt(boardId: string): Promise<void> {
  const board = getBoardById(boardId);
  if (board && !boardSvgs.has(boardId)) boardSvgs.set(boardId, await fetchSvgAssetText(board.svgAsset));
}

/** For tests: every picture is fetched again. */
export const forgetBoardArt = (): void => boardSvgs.clear();

/** Puts the picture of the board on the canvas. */
export function mountBoardArt({ id }: BoardProfile): void {
  const svg = boardSvgs.get(id);
  if (svg === undefined) throw new Error(`The picture of ${id} was not loaded`);
  mountBoardSvg(svg);
}

/** Answers `design:loadArt`. A module without a picture is still a module: the canvas shows its card without one. */
export function loadDesignArt({ boardId, svgFiles }: AppCommandMap['design:loadArt']['req']): boolean | Promise<boolean> {
  const missing = svgFiles.filter((file) => !getComponentArt(file));
  if (boardSvgs.has(boardId) && missing.length === 0) return true;
  const warn = (what: string) => (err: unknown): false => {
    console.warn(`No picture for ${what}:`, err);
    return false;
  };
  const board = loadBoardArt(boardId).then(() => true, warn(boardId));
  return Promise.all([board, ...missing.map((file) => loadComponentArt(file).catch(warn(file)))]).then(() => board);
}
