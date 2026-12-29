// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #91 Bottom sheet primitive: dialog semantics, focus trap, Escape, backdrop and focus return
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { html } from '../core/html';
import { closeSheet, openSheet, type SheetHandle } from '../ui/layout/sheet';
import { cascade, declarations, selectors } from './helpers/css-cascade';

const trigger = (): HTMLElement => document.getElementById('trigger')!;
const root = (): HTMLElement | null => document.querySelector<HTMLElement>('.sheet');
const panel = (): HTMLElement => document.querySelector<HTMLElement>('.sheet-panel')!;
const closeBtn = (): HTMLElement => document.querySelector<HTMLElement>('.sheet-close')!;
const focusedId = (): string => document.activeElement?.id ?? '';

function press(key: string, init: KeyboardEventInit = {}, target: Element = document.activeElement ?? document.body): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(ev);
  return ev;
}

function open(extra: Partial<Parameters<typeof openSheet>[0]> = {}): SheetHandle {
  return openSheet({
    title: 'Pick <one>',
    closeLabel: 'Close',
    html: html`<button id="a">A</button><button id="gone" class="hidden">-</button><button id="off" disabled>-</button><button id="b" aria-current="page">B</button>`,
    trigger: trigger(),
    ...extra
  });
}

describe('#91 bottom sheet', () => {
  beforeEach(() => {
    document.body.innerHTML = '<button id="trigger">open</button><input id="behind">';
    trigger().focus();
  });
  afterEach(() => {
    closeSheet();
    document.body.innerHTML = '';
  });

  it('is a labelled modal dialog; title and close label are set as text, not as markup', () => {
    open();
    expect(panel().getAttribute('role')).toBe('dialog');
    expect(panel().getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(panel().getAttribute('aria-labelledby')!)?.textContent).toBe('Pick <one>');
    expect(closeBtn().getAttribute('aria-label')).toBe('Close');
  });

  it('focuses the first entry, or the one the caller asks for', () => {
    open();
    expect(focusedId()).toBe('a');
    open({ initialFocus: '[aria-current]' });
    expect(focusedId()).toBe('b');
    open({ html: html`<p>Nothing to press</p>` });
    expect(document.activeElement).toBe(panel());
  });

  it('keeps Tab and Shift+Tab inside and skips hidden and disabled entries', () => {
    open();
    document.getElementById('b')!.focus();
    expect(press('Tab').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(closeBtn());
    expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    expect(focusedId()).toBe('b');
    // In the middle the browser moves the focus itself.
    document.getElementById('a')!.focus();
    expect(press('Tab').defaultPrevented).toBe(false);
    // Focus that got out (or sits on the panel) comes back in.
    document.getElementById('behind')!.focus();
    press('Tab');
    expect(document.activeElement).toBe(closeBtn());
    panel().focus();
    press('Tab', { shiftKey: true });
    expect(focusedId()).toBe('b');
  });

  it('closes on Escape alone: page shortcuts neither see that key nor any other pressed in the sheet', () => {
    const shortcuts = vi.fn();
    document.addEventListener('keydown', shortcuts);
    window.addEventListener('keydown', shortcuts);
    try {
      open();
      press('Delete');
      expect(root()).not.toBeNull();
      const esc = press('Escape');
      expect(esc.defaultPrevented).toBe(true);
      expect(root()).toBeNull();
      expect(shortcuts).not.toHaveBeenCalled();
      press('Escape');
      expect(shortcuts).toHaveBeenCalledTimes(2);
    } finally {
      document.removeEventListener('keydown', shortcuts);
      window.removeEventListener('keydown', shortcuts);
    }
  });

  it('only Ctrl+S (or Cmd+S) gets out of the sheet to the page (#134)', () => {
    const seen: string[] = [];
    const listen = (e: KeyboardEvent): void => { seen.push(e.key); };
    document.addEventListener('keydown', listen);
    try {
      open();
      press('s');
      for (const key of ['z', 'y', 'k']) press(key, { ctrlKey: true });
      expect(seen).toEqual([]);
      press('s', { ctrlKey: true });
      press('s', { metaKey: true });
      expect(seen).toEqual(['s', 's']);
    } finally {
      document.removeEventListener('keydown', listen);
    }
  });

  it('closes on the backdrop and on ✕, not on a tap inside or a drag that ends outside', () => {
    open();
    document.querySelector<HTMLElement>('.sheet-title')!.click();
    expect(root()).not.toBeNull();
    panel().dispatchEvent(new Event('pointerdown', { bubbles: true }));
    root()!.click();
    expect(root()).not.toBeNull();
    root()!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    root()!.click();
    expect(root()).toBeNull();
    open();
    closeBtn().click();
    expect(root()).toBeNull();
  });

  it('ignores the click and the context menu of the press that opened it (#95), not keys and not later taps', () => {
    const fromPointer = (type: string): Event => new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1 });
    const picked = vi.fn();
    const sheet = open();
    sheet.body.addEventListener('click', picked);
    document.getElementById('a')!.dispatchEvent(fromPointer('click'));
    root()!.dispatchEvent(fromPointer('click'));
    expect(root()).not.toBeNull();
    expect(picked).not.toHaveBeenCalled();
    const menu = fromPointer('contextmenu');
    root()!.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    document.getElementById('a')!.click(); // Enter on the focused entry: no pointer behind it
    expect(picked).toHaveBeenCalledTimes(1);
    document.getElementById('b')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    document.getElementById('b')!.dispatchEvent(fromPointer('click'));
    expect(picked).toHaveBeenCalledTimes(2);
  });

  it('returns the focus to the trigger on every way out and reports the close once', () => {
    for (const leave of [() => press('Escape'), () => root()!.click(), () => closeBtn().click(), () => closeSheet()]) {
      const onClose = vi.fn();
      const sheet = open({ onClose });
      expect(document.activeElement).not.toBe(trigger());
      leave();
      expect(document.activeElement).toBe(trigger());
      sheet.close();
      expect(onClose).toHaveBeenCalledTimes(1);
    }
    // Without a trigger the previously focused element gets it back; a removed trigger is no error.
    document.getElementById('behind')!.focus();
    open({ trigger: null }).close();
    expect(focusedId()).toBe('behind');
    open();
    trigger().remove();
    expect(() => closeSheet()).not.toThrow();
  });

  it('shows one sheet at a time', () => {
    const first = vi.fn();
    open({ onClose: first });
    open();
    expect(document.querySelectorAll('.sheet')).toHaveLength(1);
    expect(first).toHaveBeenCalledTimes(1);
  });

  it('shuts the page behind it, except toast, dialogs and what was shut before (#97)', () => {
    document.body.innerHTML =
      '<button id="trigger">open</button><nav id="nav"></nav><main id="main"></main><div id="banner" role="status"></div><div id="off" inert></div>' +
      '<div id="toast" class="toast-region" role="status"></div><div id="dialog" role="dialog"></div><script></script>';
    const shut = (): string[] => Array.from(document.querySelectorAll('[inert]')).map((el) => el.id);
    open();
    expect(shut()).toEqual(['trigger', 'nav', 'main', 'banner', 'off']);
    expect(root()!.closest('[inert]')).toBeNull();
    open(); // replaces the first one
    expect(shut()).toEqual(['trigger', 'nav', 'main', 'banner', 'off']);
    closeSheet();
    expect(shut()).toEqual(['off']);
    expect(document.activeElement).toBe(trigger());
  });

  it('never leaves the focus nowhere: without a trigger it goes to the visible main region (#97)', () => {
    document.body.innerHTML = '<main id="main" class="hidden"></main><section id="stage" role="main"></section><input id="behind">';
    const stage = document.getElementById('stage')!;
    open({ trigger: null });
    closeSheet();
    expect(document.activeElement).toBe(stage);
    expect(stage.tabIndex).toBe(-1);
    document.getElementById('behind')!.focus();
    expect(stage.hasAttribute('tabindex'), 'only for the moment').toBe(false);
    // What the caller focuses itself stays, and so does a sheet that follows.
    (document.activeElement as HTMLElement).blur();
    open({ trigger: null, onClose: () => document.getElementById('behind')!.focus() });
    closeSheet();
    expect(focusedId()).toBe('behind');
    (document.activeElement as HTMLElement).blur();
    open({ trigger: null, onClose: () => { open({ trigger: null, title: 'Second' }); } });
    closeSheet();
    expect(root()).not.toBeNull();
    expect(focusedId()).toBe('a');
  });

  it('is capped by 100dvh minus the safe areas, scrolls inside and lies above the shell but below the dialogs', () => {
    const rule = (selector: string, media = ''): Record<string, string> =>
      declarations(cascade().find((r) => r.file === '03-mobile.css' && r.selector === selector && r.media.join() === media)!);
    const cap = rule('.sheet-panel')['max-height'];
    expect(cap).toMatch(/^calc\(100dvh - \d+px/);
    expect(cap).toContain('- var(--safe-top) - var(--safe-bottom)');
    expect(rule('.sheet-body')['overflow-y']).toBe('auto');
    expect(rule('.sheet-body')['overscroll-behavior']).toBe('contain');
    const z = Number(rule('.sheet')['z-index']);
    for (const below of ['.topbar', '.mobile-nav', '.topbar-actions']) expect(z, below).toBeGreaterThan(Number(rule(below, '@media (max-width: 1023px)')['z-index']));
    const dialog = cascade().find((r) => r.file === '01-base-layout.css' && r.selector === '.modal' && 'z-index' in declarations(r))!;
    expect(z).toBeLessThan(Number(declarations(dialog)['z-index']));
    // #95: a touch screen of 1024 px and more opens the action sheet, so nothing of it is tied to the mobile shell.
    const shellOnly = cascade().filter((r) => selectors(r).some((sel) => /^\.sheet\b/.test(sel) && !/ /.test(sel)) && /max-width/.test(r.media.join()));
    expect(shellOnly.map((r) => `${r.file} ${r.selector}`)).toEqual([]);
    expect(rule('.sheet', '@media (min-width: 600px)')['flex-direction']).toBe('row');
  });
});
