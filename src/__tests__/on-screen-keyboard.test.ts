// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #97 On-screen keyboard (MF-22) and safe areas (MF-21), with a mocked `visualViewport`: the nav makes room, sheets, dialogs
// and the toast rise, and the Shield command line floats over the canvas. Real keyboards are checked on a device (concept §11).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindKeyboardLayout, isTextField } from '../ui/layout/keyboard';
import { getKeyboardHeight, getVisibleArea, isKeyboardOpen } from '../ui/layout/viewport';
import { type CliKeyboardController, createCliKeyboard } from '../workspaces/views/shield/cli-keyboard';
import { cascade, declarations, element, readStyle, valueAt } from './helpers/css-cascade';
import { type FakeVisualViewport, WINDOW_H, installVisualViewport } from './helpers/visual-viewport';

let vv: FakeVisualViewport;
const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

beforeEach(() => { vv = installVisualViewport(); });
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('#97 is the keyboard open?', () => {
  it('tells a keyboard from browser bars, page zoom and engines without visualViewport', () => {
    expect([isKeyboardOpen(), getKeyboardHeight()]).toEqual([false, 0]);
    vv.height = WINDOW_H - 50;
    expect([isKeyboardOpen(), getKeyboardHeight()]).toEqual([false, 0]);
    vv.height = 500;
    expect([isKeyboardOpen(), getKeyboardHeight()]).toEqual([true, 300]);
    Object.assign(vv, { height: 400, scale: 2 }); // zoomed to 200 %, no keyboard
    expect(isKeyboardOpen()).toBe(false);
    vi.stubGlobal('visualViewport', undefined);
    expect([isKeyboardOpen(), getKeyboardHeight()]).toEqual([false, 0]);
  });

  it('reports the part of the page that is on the screen', () => {
    Object.assign(vv, { height: 500, offsetTop: 40 });
    expect(getVisibleArea()).toMatchObject({ top: 40, bottom: 540 });
    vi.stubGlobal('visualViewport', undefined);
    expect(getVisibleArea()).toMatchObject({ top: 0, bottom: WINDOW_H });
  });

  it('knows which fields bring up a keyboard', () => {
    document.body.innerHTML =
      '<input id="t"><input type="number"><textarea></textarea><div contenteditable="true"></div>' +
      '<input type="checkbox"><input type="range"><input type="file"><button></button><select></select><div contenteditable="false"></div>';
    expect(Array.from(document.body.children).map(isTextField)).toEqual([true, true, true, true, false, false, false, false, false, false]);
    expect(isTextField(null)).toBe(false);
  });
});

describe('#97 page layout with the keyboard', () => {
  let unbind: () => void;
  const isOpen = (): boolean => document.body.classList.contains('is-keyboard-open');
  const height = (): string => document.documentElement.style.getPropertyValue('--keyboard-h');

  beforeEach(() => {
    document.body.innerHTML = '<input id="field"><button id="btn">x</button><div class="sheet"><input id="inSheet"></div>';
    unbind = bindKeyboardLayout();
  });
  afterEach(() => unbind());

  it('needs both a focused text field and a keyboard: a hardware keyboard keeps the nav', () => {
    byId('field').focus();
    expect(isOpen()).toBe(false);
    vv.change({ height: 500 });
    expect([isOpen(), height()]).toEqual([true, '300px']);
    vv.change({ height: 460 }); // the suggestion bar of the keyboard
    expect(height()).toBe('340px');
  });

  it('goes back when the keyboard closes and the field keeps the focus (Android "back")', () => {
    byId('field').focus();
    vv.change({ height: 500 });
    vv.change({ height: WINDOW_H });
    expect(document.activeElement).toBe(byId('field'));
    expect([isOpen(), height()]).toEqual([false, '']);
  });

  it('does not move a button away while it is tapped: it stays until the keyboard is gone', () => {
    byId('field').focus();
    vv.change({ height: 500 });
    byId('btn').focus();
    vv.change({ offsetTop: 10 });
    expect(isOpen()).toBe(true);
    vv.change({ height: WINDOW_H, offsetTop: 0 });
    expect(isOpen()).toBe(false);
  });

  it('does nothing for a small visible area without a text field, and notices the field that comes later', () => {
    byId('btn').focus();
    vv.change({ height: 500 });
    expect(isOpen()).toBe(false);
    byId('field').focus();
    expect(isOpen()).toBe(true);
  });

  it('scrolls the field of a sheet back into view, but leaves the page itself to the browser', () => {
    const seen: string[] = [];
    for (const id of ['field', 'inSheet']) byId(id).scrollIntoView = () => { seen.push(id); };
    byId('field').focus();
    vv.change({ height: 500 });
    byId('inSheet').focus();
    expect(seen).toEqual(['inSheet']);
  });

  it('leaves nothing behind when it is unbound', () => {
    byId('field').focus();
    vv.change({ height: 500 });
    unbind();
    expect([isOpen(), height(), vv.listeners]).toEqual([false, '', 0]);
  });
});

describe('#97 styles for keyboard and safe areas', () => {
  const nav = element('html body.is-keyboard-open nav.mobile-nav');

  it('hides the nav above the keyboard, but not the rail of the short mode', () => {
    for (const w of [360, 844, 1023]) expect(valueAt(nav, 'display', w), String(w)).toBe('none');
    expect(valueAt(element('html body nav.mobile-nav'), 'display', 390)).toBe('grid');
    expect(valueAt(nav, 'display', 844, { height: 390 })).toBe('grid');
  });

  it('lifts sheet, dialog and toast by the height of the keyboard', () => {
    expect(valueAt(element('html body div.sheet'), 'padding-bottom', 390)).toBe('var(--keyboard-h, 0px)');
    expect(valueAt(element('html body div.sheet div.sheet-panel'), 'max-height', 390)).toContain('- var(--keyboard-h, 0px)');
    expect(valueAt(element('html body div.modal'), 'border-width', 390)).toContain('max(var(--safe-bottom), var(--keyboard-h, 0px))');
    // Sizes in vw / dvh know nothing of safe areas and keyboard, so every dialog is capped by the room inside its frame.
    for (const card of ['settings-modal-card', 'print-modal-card']) {
      const el = element(`html body div.modal div.modal-card.${card}`);
      for (const [w, height] of [[390, 844], [844, 390]]) {
        expect([valueAt(el, 'max-width', w, { height }), valueAt(el, 'max-height', w, { height })], `${card} ${w}`).toEqual(['100%', 'min(90dvh, 100%)']);
      }
    }
    const toast = element('html body div.toast-region div.status-toast');
    for (const height of [844, 390]) expect(valueAt(toast, 'bottom', 844, { height })).toContain('max(var(--safe-bottom), var(--keyboard-h, 0px))');
  });

  it('reads the safe areas once and frames the whole page with them, so nothing has to add them again', () => {
    const root = Object.assign({}, ...cascade().filter((r) => r.selector === ':root').map(declarations)) as Record<string, string>;
    for (const side of ['top', 'right', 'bottom', 'left']) expect(root[`--safe-${side}`]).toBe(`env(safe-area-inset-${side}, 0px)`);
    for (const [w, height] of [[390, 844], [844, 390], [1180, 820]]) {
      expect(valueAt(element('html body'), 'border-width', w, { height })).toBe('var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left)');
    }
    const elsewhere = [...new Set(cascade().map((r) => r.file))].filter((f) => f !== '01-base-layout.css' && readStyle(f).includes('env(safe-area'));
    expect(elsewhere).toEqual([]);
  });
});

describe('#97 Shield command line above the keyboard', () => {
  let slot: HTMLElement;
  let cli: CliKeyboardController;
  const WRAP_TOP = 120;
  const SLOT = { top: 700, bottom: 740 };

  beforeEach(() => {
    document.body.innerHTML = '<div id="wrap"><div id="slot"><input id="cli"><button id="chip">pad</button></div></div><input id="other">';
    slot = byId('slot');
    byId('wrap').getBoundingClientRect = () => ({ top: WRAP_TOP }) as DOMRect;
    slot.getBoundingClientRect = () => SLOT as DOMRect;
    cli = createCliKeyboard(() => slot);
    cli.bind();
  });
  afterEach(() => cli.unmount());

  it('floats right above the keyboard and drops back when it closes, without taking height from the canvas', () => {
    byId('cli').focus();
    expect(slot.style.transform).toBe('');
    vv.change({ height: 500 });
    expect(slot.style.transform).toBe('translateY(-240px)');
    expect(slot.classList.contains('is-lifted')).toBe(true);
    expect(slot.style.marginBottom).toBe('');
    vv.change({ height: WINDOW_H });
    expect([slot.style.transform, slot.classList.contains('is-lifted')]).toEqual(['', false]);
  });

  it('never leaves the canvas area at the top and ignores fields elsewhere', () => {
    byId('other').focus();
    vv.change({ height: 500 });
    expect(slot.style.transform).toBe('');
    byId('cli').focus();
    vv.change({ height: 60 });
    expect(slot.style.transform).toBe(`translateY(-${SLOT.top - WRAP_TOP}px)`);
  });

  it('keeps the keyboard open for its own buttons only while lifted', () => {
    const down = (id: string): boolean => {
      const e = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      byId(id).dispatchEvent(e);
      return e.defaultPrevented;
    };
    byId('cli').focus();
    expect(down('chip')).toBe(false);
    vv.change({ height: 500 });
    expect([down('chip'), down('cli'), down('other')]).toEqual([true, false, false]);
  });

  it('stops listening when the workspace closes; binding twice does not listen twice', () => {
    cli.bind();
    expect(vv.listeners).toBe(2);
    cli.unmount();
    expect(vv.listeners).toBe(0);
    byId('cli').focus();
    vv.change({ height: 500 });
    expect(slot.style.transform).toBe('');
  });
});
