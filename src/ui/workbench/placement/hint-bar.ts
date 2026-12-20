// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Hint Bar (#70): floating, aria-live hint at the bottom of the canvas with a ✕ cancel button.
import { t } from '../../../i18n/index';
import type { GhostVisualState } from './ghost';

export type PlacementHintTone = GhostVisualState;

let onCancel: (() => void) | null = null;
let lastText = '';

function getBar(): HTMLElement | null {
  return document.getElementById('placementHint');
}

/** Wires the ✕ button once; `cancel` is called on click. */
export function bindPlacementHint(cancel: () => void): void {
  onCancel = cancel;
  const btn = document.getElementById('btnPlacementCancel');
  if (btn && !btn.dataset.bound) {
    btn.dataset.bound = '1';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onCancel?.();
    });
  }
}

export function getPlacementHintText(tone: PlacementHintTone, name: string): string {
  if (tone === 'blocked') return t('placement.hintBlocked', { name });
  if (tone === 'slot') return t('placement.hintSlot', { name });
  if (tone === 'overlap') return t('placement.hintOverlap', { name });
  return t('placement.hint', { name });
}

/** Shows the hint for `tone`; the live region only changes when the text does (no chatter on every move). */
export function showPlacementHint(tone: PlacementHintTone, name: string): void {
  const bar = getBar();
  if (!bar) return;
  const text = getPlacementHintText(tone, name);
  bar.classList.remove('hidden');
  bar.dataset.tone = tone;
  const btn = document.getElementById('btnPlacementCancel');
  if (btn) {
    btn.setAttribute('aria-label', t('placement.cancel'));
    btn.setAttribute('title', t('placement.cancel'));
  }
  if (text === lastText) return;
  lastText = text;
  const label = bar.querySelector('.placement-hint-text');
  if (label) label.textContent = text;
}

export function hidePlacementHint(): void {
  const bar = getBar();
  if (bar) {
    bar.classList.add('hidden');
    delete bar.dataset.tone;
  }
  lastText = '';
}
