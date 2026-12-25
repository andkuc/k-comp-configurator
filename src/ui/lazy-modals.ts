// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy Dynamic-Import Loader for the Pattern Guide, Lab Sheet and Project Charter Modals (Zero Startup Bundle Overhead)
import { state } from '../core/state';
import { $ } from './dom-utils';
import { closeDialog, holdTrigger } from './layout/dialog';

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
  const fromTrigger = holdTrigger();
  void loadBlockGuideMod().then((m) => fromTrigger(() => m.openBlockInfo(type)));
}

export function openBlocksOverviewLazy(): void {
  const fromTrigger = holdTrigger();
  void loadBlockGuideMod().then((m) => fromTrigger(() => m.openBlocksOverview()));
}

/** The lab sheet knows battery holders, and nobody else needs those before the circuit or the Shield is open (#165). */
export async function openLabSheetLazy(): Promise<void> {
  const fromTrigger = holdTrigger();
  const { openPrintStopSheet } = await import('./modals/labsheet');
  fromTrigger(openPrintStopSheet);
}

export async function openProjectCharterLazy(): Promise<void> {
  const fromTrigger = holdTrigger();
  const { openProjectCharter } = await import('./charter');
  fromTrigger(openProjectCharter);
}

export function closeBlockInfoModalSafe(): void {
  if (blockGuideModPromise) {
    void blockGuideModPromise.then((m) => m.closeBlockInfoModal());
  } else {
    closeDialog($('#blockInfoModal'));
    state.openBlockInfo = null;
  }
}

export function refreshOpenBlockInfoSafe(): void {
  if (blockGuideModPromise && state.openBlockInfo) {
    void blockGuideModPromise.then((m) => m.refreshOpenBlockInfo());
  }
}
