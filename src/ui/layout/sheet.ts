// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Sheet (#91, #92): the one modal panel of the mobile shell. Texts and content come from the caller, focus and page from
// dialog.ts (#131).
// Looks: `.sheet*` in 03-mobile.css (< 1024 px only), from the bottom on compact widths, from the right on medium ones.
import { html, type Html } from '../../core/html';
import { setHtml } from '../markup';
import { enterLayer, focusPageIfLost, focusables, leaveLayer } from './dialog';

export interface SheetOptions {
  title: string;
  /** Accessible name of the ✕ button. */
  closeLabel: string;
  /** Content of the scrolling body; without it the caller fills `body` itself. */
  html?: Html;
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

let current: SheetHandle | null = null;

/** Opens a sheet above everything else and moves the focus into it. An open sheet is closed first. */
export function openSheet(opts: SheetOptions): SheetHandle {
  current?.close();

  const root = document.createElement('div');
  root.className = 'sheet';
  setHtml(root, html`
    <div class="sheet-panel" role="dialog" aria-modal="true" aria-labelledby="sheetTitle" tabindex="-1">
      <div class="sheet-head">
        <h2 id="sheetTitle" class="sheet-title"></h2>
        <button type="button" class="sheet-close">✕</button>
      </div>
      <div class="sheet-body"></div>
    </div>`);
  const body = root.querySelector<HTMLElement>('.sheet-body')!;
  const closeBtn = root.querySelector<HTMLElement>('.sheet-close')!;
  root.querySelector<HTMLElement>('.sheet-title')!.textContent = opts.title;
  closeBtn.setAttribute('aria-label', opts.closeLabel);
  if (opts.html) setHtml(body, opts.html);

  const handle: SheetHandle = {
    body,
    close(): void {
      if (current !== handle) return;
      current = null;
      root.remove();
      leaveLayer(root);
      opts.onClose?.();
      focusPageIfLost();
    }
  };

  // Keys pressed in the sheet are none of the canvas shortcuts' business (delete, rotate, undo); only Ctrl+S saves from here (#134).
  root.addEventListener('keydown', (e) => {
    if (!((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's')) e.stopPropagation();
  });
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
  current = handle;
  const preferred = opts.initialFocus ? body.querySelector<HTMLElement>(opts.initialFocus) : null;
  enterLayer(root, {
    start: preferred ?? focusables(body)[0] ?? root.querySelector<HTMLElement>('.sheet-panel'),
    trigger: opts.trigger,
    onEscape: () => handle.close() // the sheet alone, before the global shortcuts dismiss everything else
  });
  return handle;
}

/** Closes the open sheet, if any (e.g. when the layout changes underneath it). */
export function closeSheet(): void {
  current?.close();
}
