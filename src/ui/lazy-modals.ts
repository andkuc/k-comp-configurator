// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy Dynamic-Import Loader for the Pattern Guide, Lab Sheet and Project Charter Modals (Zero Startup Bundle Overhead)
import { $ } from './dom-utils';
import { holdTrigger } from './layout/dialog';
import { loadOnce } from './load-once';

const blockGuide = loadOnce(async () => {
  const mod = await import('./block-guide');
  mod.bindBlockGuideEvents();
  return mod;
});

export function openBlockInfoLazy(type: string): void {
  const fromTrigger = holdTrigger();
  void blockGuide.load().then((m) => fromTrigger(() => m.openBlockInfo(type)));
}

export function openBlocksOverviewLazy(): void {
  const fromTrigger = holdTrigger();
  void blockGuide.load().then((m) => fromTrigger(() => m.openBlocksOverview()));
}

/** Lab sheet and charter share a dialog; this one was opened last. */
let openShownSheet = openLabSheetLazy;

/** The lab sheet knows battery holders, and nobody else needs those before the circuit or the Shield is open (#165). */
export async function openLabSheetLazy(): Promise<void> {
  openShownSheet = openLabSheetLazy;
  const fromTrigger = holdTrigger();
  const { openPrintStopSheet } = await import('./modals/labsheet');
  fromTrigger(openPrintStopSheet);
}

export async function openProjectCharterLazy(): Promise<void> {
  openShownSheet = openProjectCharterLazy;
  const fromTrigger = holdTrigger();
  const { openProjectCharter } = await import('./charter');
  fromTrigger(openProjectCharter);
}

/** Draws the open lab sheet or charter again, e.g. in another language. */
export function refreshPrintSheet(): void {
  if (!$('#printModal')?.classList.contains('hidden')) void openShownSheet();
}

export function closeBlockInfoModalSafe(): void {
  void blockGuide.pending()?.then((m) => m.closeBlockInfoModal());
}

export function refreshOpenBlockInfoSafe(): void {
  void blockGuide.pending()?.then((m) => m.refreshOpenBlockInfo());
}
