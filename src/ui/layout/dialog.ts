// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Opening and closing a dialog (#131), and what it shares with the sheet: the page behind it is `inert`, the focus moves in,
// Tab stays in, and closing gives the focus back. No imports. Escape and backdrop of the dialogs stay with their callers.

export interface LayerOptions {
  /** Gets the focus first: a control or the scrolling body; default: the box itself. */
  start?: HTMLElement | null;
  /** Gets the focus back; default: whatever had it before. */
  trigger?: HTMLElement | null;
  /** Escape closes this layer alone; without it the key goes on to the global shortcuts, which close every dialog. */
  onEscape?: () => void;
}

interface Layer {
  readonly root: HTMLElement;
  readonly start: HTMLElement | null;
  readonly onEscape?: () => void;
  /** Who gets the focus back, best first. */
  readonly returnTo: HTMLElement[];
  /** The control in here that had the focus last. */
  last: HTMLElement | null;
}

const FOCUSABLE = ['a[href]', 'button', 'input', 'select', 'textarea', 'summary', '[tabindex]']
  .map((s) => `${s}:not([disabled]):not([tabindex="-1"])`)
  .join(', ');

/** Bottom to top. Two at once are rare: a sheet or dialog is open and a screen reader presses the action of a toast. */
const layers: Layer[] = [];
/** What the layers took out of reach, without what was `inert` before. */
const shut = new Set<Element>();
let held: HTMLElement | null = null;

function isReachable(el: HTMLElement): boolean {
  if (!el.isConnected || el.closest('.hidden, [hidden], [inert]') || el.matches(':disabled')) return false;
  return el.checkVisibility?.({ visibilityProperty: true }) ?? true;
}

export function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isReachable);
}

function focusOn(el: HTMLElement | null): boolean {
  if (!el || !isReachable(el)) return false;
  el.focus({ preventScroll: true });
  return document.activeElement === el;
}

/** For a box that is no control: it can take the focus for as long as it has it. */
function focusBox(box: HTMLElement | null): void {
  if (!box || focusOn(box) || box.hasAttribute('tabindex')) return;
  box.tabIndex = -1;
  box.addEventListener('blur', () => box.removeAttribute('tabindex'), { once: true });
  box.focus({ preventScroll: true });
}

function focusedElement(): HTMLElement | null {
  const el = document.activeElement;
  return el instanceof HTMLElement && el !== document.body ? el : null;
}

/** Also true on something that was just hidden: the browser takes the focus away from it only when it draws the next frame. */
function isFocusLost(): boolean {
  const el = focusedElement();
  return !el || !isReachable(el);
}

/** Page and dialogs redraw themselves: the same control again, found by its id or its data attributes. */
function sameControl(el: HTMLElement, within: ParentNode): HTMLElement | null {
  if (isReachable(el)) return el;
  const names = el.id ? ['id'] : el.getAttributeNames().filter((n) => n.startsWith('data-'));
  if (!names.length) return null;
  return Array.from(within.querySelectorAll<HTMLElement>(el.localName))
    .find((c) => names.every((n) => c.getAttribute(n) === el.getAttribute(n)) && isReachable(c)) ?? null;
}

/** An entry of a menu that has closed since: the button that opens the menu, or the menu around it. */
function menuButton(el: HTMLElement): HTMLElement | null {
  for (let box = el.parentElement; box; box = box.parentElement) {
    const btn = box.id ? document.querySelector<HTMLElement>(`[aria-controls="${box.id}"]`) : null;
    if (btn && isReachable(btn)) return btn;
  }
  return null;
}

/**
 * The focus for a control that was drawn again, on the new one in `within`. In a text field typing goes on at its end; with
 * `'all'` it replaces the text, as after Tab (#135).
 */
export function refocus(el: HTMLElement, caret: 'end' | 'all' = 'end', within: ParentNode = document): void {
  const now = sameControl(el, within);
  if (!now || !focusOn(now) || now === el) return;
  now.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); // its panel starts at the top again
  if (!(now instanceof HTMLInputElement) || !now.matches('[type="text"], [type="number"]')) return;
  if (caret === 'all') {
    now.select();
    return;
  }
  // A new field has its caret at the start. Only a new value moves it to the end; `setSelectionRange()` throws on numbers.
  const { value } = now;
  now.value = '';
  now.value = value;
}

/** For a step that takes the focus away or draws the control again: the same control has it afterwards, and typing goes on (#134). */
export function keepFocus(step: () => void): void {
  const el = focusedElement();
  step();
  if (el && document.activeElement !== el) refocus(el);
}

function focusStart({ root, start }: Layer): void {
  if (start && focusOn(sameControl(start, root))) return;
  focusBox(root.querySelector<HTMLElement>('.modal-card') ?? root);
}

/** Where the user was in this layer, else its start. */
function focusInside(layer: Layer): void {
  if (!layer.last || !focusOn(sameControl(layer.last, layer.root))) focusStart(layer);
}

/** The top layer; one whose element is gone from the page (workspace switched, view redrawn) counts as closed. */
function topLayer(): Layer | undefined {
  const count = layers.length;
  while (layers.length && !layers[layers.length - 1].root.isConnected) layers.pop();
  if (layers.length !== count) syncPage();
  return layers[layers.length - 1];
}

/** A dialog or sheet covers the page: shortcuts must not change what lies behind it (#133). */
export function isLayerOpen(): boolean {
  return Boolean(topLayer());
}

/** Redrawn content takes the focused control with it: on to the same control, or back to the start of the dialog. */
const redrawn = new MutationObserver(() => {
  const layer = topLayer();
  if (!layer?.last || !isFocusLost() || isReachable(layer.last)) return;
  focusInside(layer);
});

function onFocusIn(e: FocusEvent): void {
  const layer = topLayer();
  if (layer && e.target instanceof HTMLElement && layer.root.contains(e.target)) layer.last = e.target;
}

/** Tapped next to a field or put the keyboard away: that focus is not brought back, or the keyboard would pop up again. */
function onFocusOut(e: FocusEvent): void {
  const layer = topLayer();
  if (!layer || e.relatedTarget) return;
  queueMicrotask(() => {
    if (layer.last === e.target && layer.last && isReachable(layer.last) && !focusedElement()) layer.last = null;
  });
}

/** Capture phase: before the page's own shortcuts. */
function onKeyDown(e: KeyboardEvent): void {
  const layer = topLayer();
  if (!layer) return;
  if (e.key === 'Escape' && layer.onEscape) {
    e.preventDefault();
    e.stopPropagation();
    layer.onEscape();
    return;
  }
  if (e.key !== 'Tab') return;
  const items = focusables(layer.root);
  const [from, to] = e.shiftKey ? [items[0], items[items.length - 1]] : [items[items.length - 1], items[0]];
  const now = focusedElement();
  // Not on a control in here: outside, or on the box around them all
  const loose = !now || !layer.root.contains(now) || (now !== items[0] && now.contains(items[0] ?? null));
  if (to && !loose && now !== from) return;
  e.preventDefault();
  if (to) to.focus();
  else focusStart(layer);
}

/**
 * The page behind the top layer: out of reach for Tab, swiping screen readers and find-in-page (#97). `aria-modal` alone does
 * not keep TalkBack out. Closed dialogs stay as they are, and the toast still has to be read out.
 */
function syncPage(): void {
  shut.forEach((el) => el.removeAttribute('inert'));
  shut.clear();
  redrawn.disconnect();
  const top = topLayer();
  if (!top) {
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('focusin', onFocusIn);
    document.removeEventListener('focusout', onFocusOut);
    return;
  }
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusout', onFocusOut);
  redrawn.observe(top.root, { childList: true, subtree: true });
  for (let el: HTMLElement = top.root; el !== document.body && el.parentElement; el = el.parentElement) {
    for (const other of el.parentElement.children) {
      if (other === el || other.matches('script, [inert], .toast-region')) continue;
      if (other.matches('[role="dialog"]') && !layers.some((l) => l.root === other)) continue;
      other.setAttribute('inert', '');
      shut.add(other);
    }
  }
}

/** Puts `root` (already in the page and visible) on top and moves the focus into it. */
export function enterLayer(root: HTMLElement, opts: LayerOptions = {}): void {
  const trigger = opts.trigger ?? held ?? focusedElement();
  const layer: Layer = { root, start: opts.start ?? null, onEscape: opts.onEscape, returnTo: trigger ? [trigger] : [], last: null };
  topLayer(); // drops what is gone
  layers.push(layer);
  syncPage();
  focusStart(layer);
}

/** Frees the page again and gives the focus back; `focusPageIfLost()` is for when nobody is left to take it. */
export function leaveLayer(root: HTMLElement): void {
  const at = layers.findIndex((l) => l.root === root);
  if (at < 0) return;
  const [layer] = layers.splice(at, 1);
  syncPage();
  // Closed from below another one (Escape closes them all, one by one): that one gives the focus back later.
  if (layers[at]) {
    layers[at].returnTo.push(...layer.returnTo);
    return;
  }
  for (const el of layer.returnTo) {
    if (focusOn(sameControl(el, document)) || focusOn(menuButton(el))) return;
  }
  const below = topLayer();
  if (below) focusInside(below);
}

/** Nothing is left that had the focus (a finger on the canvas, a button that is gone): go on in the region behind. */
export function focusPageIfLost(): void {
  if (!topLayer() && isFocusLost()) focusBox(document.querySelector<HTMLElement>('main:not(.hidden), [role="main"]:not(.hidden)'));
}

/**
 * Shows a dialog of the page and moves the focus into it. Calling it again for an open one (its content was drawn again) only
 * makes sure the focus is inside; its trigger stays the first one.
 */
export function openDialog(root: HTMLElement | null, start?: HTMLElement | null): void {
  if (!root) return;
  root.classList.remove('hidden');
  const top = topLayer();
  const open = layers.find((l) => l.root === root);
  if (!open) {
    enterLayer(root, { start });
  } else {
    if (open !== top) {
      layers.push(...layers.splice(layers.indexOf(open), 1));
      syncPage();
    }
    if (isFocusLost() || !root.contains(focusedElement())) focusInside(open);
  }
  // Dialogs lie on one level (100, the one in the Device workspace on 1200): a second one has to get above the first.
  root.style.zIndex = layers.length > 1 ? String(1200 + layers.length) : '';
}

/** Hides a dialog and gives the focus back. Does nothing to the focus if it was not open. */
export function closeDialog(root: HTMLElement | null): void {
  if (!root) return;
  root.classList.add('hidden');
  root.style.zIndex = '';
  if (!layers.some((l) => l.root === root)) return;
  leaveLayer(root);
  focusPageIfLost();
}

/**
 * For a dialog that has to load first: remembers who has the focus now. Until the code is there, the menu around that entry
 * has closed and the browser has dropped the focus.
 */
export function holdTrigger(): (open: () => void) => void {
  const trigger = focusedElement();
  return (open) => {
    held = trigger;
    try {
      open();
    } finally {
      held = null;
    }
  };
}
