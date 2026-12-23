// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// On-Screen Keyboard (#97, concept §8.3): the keyboard covers the page without resizing it. While it is open for a text
// field, `body.is-keyboard-open` hides the bottom nav and `--keyboard-h` lifts sheets, dialogs and the toast (03-mobile.css).
import { getKeyboardHeight, isKeyboardOpen, onVisualViewportChange } from './viewport';

/** Inputs that take no text open no keyboard. */
const NO_TEXT = ['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit']
  .map((type) => `[type="${type}"]`)
  .join(', ');
const TEXT_FIELD = `input:not(${NO_TEXT}), textarea, [contenteditable]:not([contenteditable="false"])`;

export function isTextField(el: Element | null | undefined): boolean {
  return !!el?.matches(TEXT_FIELD);
}

/**
 * Follows the keyboard (once, from main.ts, before anything that measures the page below the nav). Returns the unsubscribe
 * function. Focus alone hides nothing: with a hardware keyboard, or after Android's back button, the nav stays usable.
 */
export function bindKeyboardLayout(): () => void {
  const root = document.documentElement;
  let open = false;

  const refresh = (): void => {
    // Once open it stays open until the keyboard is gone: a tap that takes the focus away must not move its own target.
    open = isKeyboardOpen() && (open || isTextField(document.activeElement));
    document.body.classList.toggle('is-keyboard-open', open);
    if (!open) {
      root.style.removeProperty('--keyboard-h');
      return;
    }
    root.style.setProperty('--keyboard-h', `${getKeyboardHeight()}px`);
    // Sheets and dialogs got lower, their field may have scrolled out of view.
    if (document.activeElement?.closest('.sheet, .modal, [role="dialog"]')) document.activeElement.scrollIntoView({ block: 'nearest' });
  };
  // The keyboard may already be open when the focus arrives from somewhere that is no text field.
  const onFocusIn = (e: FocusEvent): void => {
    if (isTextField(e.target as Element | null)) refresh();
  };

  document.addEventListener('focusin', onFocusIn);
  const off = onVisualViewportChange(refresh);
  return () => {
    document.removeEventListener('focusin', onFocusIn);
    off();
    open = false;
    document.body.classList.remove('is-keyboard-open');
    root.style.removeProperty('--keyboard-h');
  };
}
