// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Hint Bar (#70–#72): floating, aria-live hint at the bottom of the canvas with a ✕ cancel button
// (✕ Done in repeat mode, where the hint also counts the parts placed so far). Touch adds ↻ (#95) and ✓ Place (#72); the
// text follows the input (mouse, touch, keyboard), so each one names its own gestures.
import { t } from '../../../i18n/index';
import type { GhostVisualState } from './ghost';
import type { PlacementInput } from './input';

export type PlacementHintTone = GhostVisualState;

let onCancel: (() => void) | null = null;
let onConfirm: (() => void) | null = null;
let onRotate: (() => void) | null = null;
let lastText = '';

function getBar(): HTMLElement | null {
  return document.getElementById('placementHint');
}

function bindButton(id: string, run: () => void): void {
  const btn = document.getElementById(id);
  if (!btn || btn.dataset.bound) return;
  btn.dataset.bound = '1';
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    run();
  });
}

/** Wires ✕ (`cancel`), ✓ (`confirm`) and ↻ (`rotate`) once. */
export function bindPlacementHint(cancel: () => void, confirm: () => void = () => {}, rotate: () => void = () => {}): void {
  onCancel = cancel;
  onConfirm = confirm;
  onRotate = rotate;
  bindButton('btnPlacementCancel', () => onCancel?.());
  bindButton('btnPlacementConfirm', () => onConfirm?.());
  bindButton('btnPlacementRotate', () => onRotate?.());
}

/** Repeat mode (discrete parts): how many parts of this session are placed. */
export interface PlacementHintRepeat {
  placed: number;
}

interface HintKeys {
  free: string;
  slot: string;
  overlap: string;
  repeat: string;
  repeatOverlap: string;
}

/** Hint texts per input (literal keys, so `i18n-tool unused` sees them). */
const HINT_KEYS: Readonly<Record<PlacementInput, HintKeys>> = {
  pointer: {
    free: 'placement.hint', slot: 'placement.hintSlot', overlap: 'placement.hintOverlap',
    repeat: 'placement.hintRepeat', repeatOverlap: 'placement.hintRepeatOverlap'
  },
  touch: {
    free: 'placement.hintTouch', slot: 'placement.hintTouchSlot', overlap: 'placement.hintTouchOverlap',
    repeat: 'placement.hintTouchRepeat', repeatOverlap: 'placement.hintTouchRepeatOverlap'
  },
  keyboard: {
    free: 'placement.hintKeys', slot: 'placement.hintKeysSlot', overlap: 'placement.hintKeysOverlap',
    repeat: 'placement.hintKeysRepeat', repeatOverlap: 'placement.hintKeysRepeatOverlap'
  }
};

export function getPlacementHintText(
  tone: PlacementHintTone,
  name: string,
  repeat: PlacementHintRepeat | null = null,
  input: PlacementInput = 'pointer'
): string {
  if (tone === 'blocked') return t('placement.hintBlocked', { name });
  const keys = HINT_KEYS[input];
  if (repeat) {
    const count = repeat.placed;
    return tone === 'overlap' ? t(keys.repeatOverlap, { name, count }) : t(keys.repeat, { name, count });
  }
  if (tone === 'slot') return t(keys.slot, { name });
  if (tone === 'overlap') return t(keys.overlap, { name });
  return t(keys.free, { name });
}

function setFace(btn: HTMLElement, face: string, title: string): void {
  btn.setAttribute('aria-label', title);
  btn.setAttribute('title', title);
  if (btn.textContent !== face) btn.textContent = face;
}

/** Shows the hint for `tone`; the live region only changes when the text does (no chatter on every move). */
export function showPlacementHint(
  tone: PlacementHintTone,
  name: string,
  repeat: PlacementHintRepeat | null = null,
  input: PlacementInput = 'pointer'
): void {
  const bar = getBar();
  if (!bar) return;
  const touch = input === 'touch';
  const text = getPlacementHintText(tone, name, repeat, input);
  bar.classList.remove('hidden');
  bar.dataset.tone = tone;
  bar.dataset.input = input;
  bar.classList.toggle('is-repeat', Boolean(repeat));
  bar.classList.toggle('is-touch', touch);
  const cancel = document.getElementById('btnPlacementCancel');
  if (cancel) {
    const title = repeat ? t('placement.doneTitle') : t('placement.cancel');
    const face = repeat ? `✕ ${t('placement.done')}` : touch ? `✕ ${t('placement.cancelShort')}` : '✕';
    setFace(cancel, face, title);
    cancel.classList.toggle('is-done', Boolean(repeat));
  }
  const confirm = document.getElementById('btnPlacementConfirm');
  if (confirm) {
    confirm.classList.toggle('hidden', !touch);
    setFace(confirm, `✓ ${t('placement.confirm')}`, t('placement.confirmTitle', { name }));
    (confirm as HTMLButtonElement).disabled = tone === 'blocked';
  }
  if (touch) {
    // Next to an open pane the zoom HUD wraps into two rows; the bar stays above both (#95)
    const hudHeight = document.querySelector<HTMLElement>('.zoom-hud')?.offsetHeight;
    if (hudHeight) bar.style.setProperty('--zoom-hud-h', `${hudHeight}px`);
  }
  const rotate = document.getElementById('btnPlacementRotate');
  if (rotate) {
    rotate.classList.toggle('hidden', !touch);
    setFace(rotate, '↻', t('placement.rotate'));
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
    bar.classList.remove('is-repeat', 'is-touch');
    delete bar.dataset.tone;
    delete bar.dataset.input;
  }
  for (const id of ['btnPlacementConfirm', 'btnPlacementRotate']) document.getElementById(id)?.classList.add('hidden');
  lastText = '';
}
