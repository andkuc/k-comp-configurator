// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Narrow Topbar (#91): below 560 px the workspace button needs the room of the project name, which moves into the ⋯ menu
import { matchesViewport, onViewportChange } from './viewport';

/** The one `#projectNameInput` moves (value, listeners and id stay with it); `.is-narrow` hides the brand badge. */
function applyNarrowTopbar(narrow: boolean): void {
  const topbar = document.querySelector<HTMLElement>('.topbar');
  const brand = topbar?.querySelector<HTMLElement>('.brand');
  const slot = document.querySelector<HTMLElement>('#topbarNameSlot');
  const input = document.querySelector<HTMLElement>('#projectNameInput');
  if (!topbar || !brand || !slot || !input) return;
  topbar.classList.toggle('is-narrow', narrow);
  const home = narrow ? slot : brand;
  if (input.parentElement !== home) home.append(input);
}

/** Applies the current width and follows it (once, from main.ts). Returns the unsubscribe function. */
export function bindCompactTopbar(): () => void {
  applyNarrowTopbar(matchesViewport('topbarNarrow'));
  return onViewportChange('topbarNarrow', applyNarrowTopbar);
}
