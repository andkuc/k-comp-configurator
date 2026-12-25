// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Battery Holder Presets (catalog/holders/<id>.json). Not part of the catalog barrel: only the lazy circuit and Shield chunks need them
import type { CellSize, HolderPreset } from '../types';
import { validateHolderPreset } from './holder-validator';

const files = import.meta.glob('../../catalog/holders/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

function loadPresets(): ReadonlyArray<HolderPreset> {
  return Object.values(files)
    .filter((raw): raw is HolderPreset => validateHolderPreset(raw).length === 0)
    .sort((a, b) => a.cells - b.cells || `${a.maker} ${a.model}`.localeCompare(`${b.maker} ${b.model}`));
}

export const HOLDER_PRESETS: ReadonlyArray<HolderPreset> = loadPresets();

/** Presets for exactly this pack. */
export function holderPresetsFor(cell: CellSize, cells: number): ReadonlyArray<HolderPreset> {
  return HOLDER_PRESETS.filter((p) => p.cell === cell && p.cells === cells);
}
