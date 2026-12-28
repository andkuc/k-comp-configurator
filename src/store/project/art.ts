// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Asks the UI for the pictures of a design: this folder knows no DOM and works without anybody who answers.
import { getCompDef } from '../../core/hardware';
import { appBus } from '../bus';

/**
 * `true` at once when all is there already, so that nobody waits for nothing. `false`: the board has no picture, the design
 * cannot be shown. A module without a picture is only drawn as an empty card.
 */
export function loadArt(boardId: string, compIds: ReadonlyArray<string>): boolean | Promise<boolean> {
  const svgFiles = compIds.flatMap((id) => getCompDef(id)?.svgFile ?? []);
  return appBus.invoke('design:loadArt', { boardId, svgFiles }) ?? true;
}
