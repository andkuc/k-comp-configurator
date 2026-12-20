// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Hint Bar (#70/#71): floating, aria-live hint at the bottom of the canvas with a ✕ cancel button
// (✕ Done in repeat mode, where the hint also counts the parts placed so far).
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

/** Repeat mode (discrete parts): how many parts of this session are placed. */
export interface PlacementHintRepeat {
  placed: number;
}

export function getPlacementHintText(tone: PlacementHintTone, name: string, repeat: PlacementHintRepeat | null = null): string {
  if (tone === 'blocked') return t('placement.hintBlocked', { name });
  if (repeat) {
    const count = repeat.placed;
    return tone === 'overlap' ? t('placement.hintRepeatOverlap', { name, count }) : t('placement.hintRepeat', { name, count });
  }
  if (tone === 'slot') return t('placement.hintSlot', { name });
  if (tone === 'overlap') return t('placement.hintOverlap', { name });
  return t('placement.hint', { name });
}

/** Shows the hint for `tone`; the live region only changes when the text does (no chatter on every move). */
export function showPlacementHint(tone: PlacementHintTone, name: string, repeat: PlacementHintRepeat | null = null): void {
  const bar = getBar();
  if (!bar) return;
  const text = getPlacementHintText(tone, name, repeat);
  bar.classList.remove('hidden');
  bar.dataset.tone = tone;
  bar.classList.toggle('is-repeat', Boolean(repeat));
  const btn = document.getElementById('btnPlacementCancel');
  if (btn) {
    const title = repeat ? t('placement.doneTitle') : t('placement.cancel');
    btn.setAttribute('aria-label', title);
    btn.setAttribute('title', title);
    const face = repeat ? `✕ ${t('placement.done')}` : '✕';
    if (btn.textContent !== face) btn.textContent = face;
    btn.classList.toggle('is-done', Boolean(repeat));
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
    bar.classList.remove('is-repeat');
    delete bar.dataset.tone;
  }
  lastText = '';
}
