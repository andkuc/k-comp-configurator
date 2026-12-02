// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy Dynamic-Import Loader for the Pattern Guide Modal (Zero Startup Bundle Overhead)
import { state } from '../core/state';
import { $ } from './dom-utils';

let blockGuideModPromise: Promise<typeof import('./block-guide')> | null = null;
let blockGuideEventsBound = false;

export function loadBlockGuideMod(): Promise<typeof import('./block-guide')> {
  if (!blockGuideModPromise) {
    blockGuideModPromise = import('./block-guide').then((mod) => {
      if (!blockGuideEventsBound) {
        blockGuideEventsBound = true;
        mod.bindBlockGuideEvents();
      }
      return mod;
    });
  }
  return blockGuideModPromise;
}

export function openBlockInfoLazy(type: string): void {
  void loadBlockGuideMod().then((m) => m.openBlockInfo(type));
}

export function openBlocksOverviewLazy(): void {
  void loadBlockGuideMod().then((m) => m.openBlocksOverview());
}

export function closeBlockInfoModalSafe(): void {
  if (blockGuideModPromise) {
    void blockGuideModPromise.then((m) => m.closeBlockInfoModal());
  } else {
    ($('#blockInfoModal') as HTMLElement | null)?.classList.add('hidden');
    state.openBlockInfo = null;
  }
}

export function refreshOpenBlockInfoSafe(): void {
  if (blockGuideModPromise && state.openBlockInfo) {
    void blockGuideModPromise.then((m) => m.refreshOpenBlockInfo());
  }
}
