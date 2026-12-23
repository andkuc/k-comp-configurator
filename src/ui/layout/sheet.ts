// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Sheet (#91, #92): the one modal panel of the mobile shell. No imports: texts and content come from the caller.
// Looks: `.sheet*` in 03-mobile.css (< 1024 px only), from the bottom on compact widths, from the right on medium ones.

export interface SheetOptions {
  title: string;
  /** Accessible name of the ✕ button. */
  closeLabel: string;
  /** Inner HTML of the scrolling body; the caller escapes its texts. */
  html: string;
  /** Gets the focus back on close; default: whatever had it before, else the region behind the sheet. */
  trigger?: HTMLElement | null;
  /** Selector inside the body to focus first; default: the first focusable element there. */
  initialFocus?: string;
  onClose?: () => void;
}

export interface SheetHandle {
  readonly body: HTMLElement;
  close(): void;
}

const FOCUSABLE = ['a[href]', 'button', 'input', 'select', 'textarea', '[tabindex]:not([tabindex="-1"])']
  .map((s) => `${s}:not([disabled])`)
  .join(', ');

let current: SheetHandle | null = null;

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.closest('.hidden, [hidden]'));
}

/**
 * The page behind the sheet: out of reach for Tab, swiping screen readers and find-in-page (#97). `aria-modal` alone does not
 * keep TalkBack out. Dialogs open above a sheet, and the toast still has to be read out. Returns the undo function.
 */
function shutPage(sheetRoot: HTMLElement): () => void {
  const shut = Array.from(document.body.children).filter(
    (el) => el !== sheetRoot && !el.matches('script, [inert], [role="dialog"], .toast-region')
  );
  shut.forEach((el) => el.setAttribute('inert', ''));
  return () => shut.forEach((el) => el.removeAttribute('inert'));
}

/** Nothing is left that had the focus (a finger on the canvas, a button that is gone): go on in the region behind the sheet. */
function focusRegion(): void {
  const region = document.querySelector<HTMLElement>('main:not(.hidden), [role="main"]:not(.hidden)');
  if (!region || region.hasAttribute('tabindex')) return;
  region.tabIndex = -1;
  region.addEventListener('blur', () => region.removeAttribute('tabindex'), { once: true });
  region.focus({ preventScroll: true });
}

/** Opens a sheet above everything else and moves the focus into it. An open sheet is closed first. */
export function openSheet(opts: SheetOptions): SheetHandle {
  current?.close();
  const returnTo = opts.trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);

  const root = document.createElement('div');
  root.className = 'sheet';
  root.innerHTML = `
    <div class="sheet-panel" role="dialog" aria-modal="true" aria-labelledby="sheetTitle" tabindex="-1">
      <div class="sheet-head">
        <h2 id="sheetTitle" class="sheet-title"></h2>
        <button type="button" class="sheet-close">✕</button>
      </div>
      <div class="sheet-body"></div>
    </div>`;
  const panel = root.querySelector<HTMLElement>('.sheet-panel')!;
  const body = root.querySelector<HTMLElement>('.sheet-body')!;
  const closeBtn = root.querySelector<HTMLElement>('.sheet-close')!;
  root.querySelector<HTMLElement>('.sheet-title')!.textContent = opts.title;
  closeBtn.setAttribute('aria-label', opts.closeLabel);
  body.innerHTML = opts.html;

  // Capture phase: Escape closes the sheet alone, before the global shortcuts dismiss everything else.
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      handle.close();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = focusables(panel);
    const first = items[0] ?? panel;
    const last = items[items.length - 1] ?? panel;
    const active = document.activeElement;
    const outside = active === panel || !panel.contains(active);
    if (outside || active === (e.shiftKey ? first : last)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  };

  const handle: SheetHandle = {
    body,
    close(): void {
      if (current !== handle) return;
      current = null;
      document.removeEventListener('keydown', onKeyDown, true);
      openPage();
      root.remove();
      if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
      opts.onClose?.();
      if (!current && (document.activeElement ?? document.body) === document.body) focusRegion();
    }
  };

  document.addEventListener('keydown', onKeyDown, true);
  // Keys pressed in the sheet are none of the canvas shortcuts' business (delete, rotate, undo).
  root.addEventListener('keydown', (e) => e.stopPropagation());
  // Backdrop tap; a drag that starts in the panel and ends outside is none.
  let pressedInside = false;
  // A long-press opens the sheet under the finger (#95): the click or context menu of that press lands here on release and
  // means nothing. Keys and scripts click without a pointer (`detail` 0).
  let pressed = false;
  root.addEventListener('pointerdown', (e) => {
    pressed = true;
    pressedInside = e.target !== root;
  }, true);
  root.addEventListener('click', (e) => {
    if (!pressed && e.detail !== 0) e.stopImmediatePropagation();
  }, true);
  root.addEventListener('contextmenu', (e) => {
    if (!pressed) e.preventDefault();
  });
  root.addEventListener('click', (e) => {
    if (e.target === root && !pressedInside) handle.close();
    pressedInside = false;
  });
  closeBtn.addEventListener('click', () => handle.close());

  document.body.appendChild(root);
  const openPage = shutPage(root);
  current = handle;
  const preferred = opts.initialFocus ? body.querySelector<HTMLElement>(opts.initialFocus) : null;
  (preferred ?? focusables(body)[0] ?? panel).focus({ preventScroll: true });
  return handle;
}

/** Closes the open sheet, if any (e.g. when the layout changes underneath it). */
export function closeSheet(): void {
  current?.close();
}
