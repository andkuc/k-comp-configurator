// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #135 Typing in the fields of the Shield view: every edit draws them again, and the focus has to go on in the field, or to the
// next control after Tab or a click. The real module in jsdom, with the events in the order Chrome sends them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardById } from '../boards';
import { state } from '../core/state';
import { deriveWorkspace, settingsStore } from '../store';
import type { DerivedWorkspace } from '../store/bus';
import { closeSheet } from '../ui/layout/sheet';
import type { WorkspaceModule } from '../workspaces/types';
import { createShieldWorkspaceModule } from '../workspaces/views/shield/index';
import { pointer } from './helpers/shield-touch-env';

const X = '[data-opt-part-x]';
const Y = '[data-opt-part-y]';
const FLIP = '.shield-options-bar [data-part-act="flip"]';
const TEST_POINT = 'TestPoint_1mm';

const originalWidth = window.innerWidth;
const setWidth = (value: number): void => { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value }); };
const q = <T extends HTMLElement = HTMLInputElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const click = (sel: string): void => q<HTMLElement>(sel).click();

let mod: WorkspaceModule;
function open(width = 1440): void {
  setWidth(width);
  const host = document.createElement('div');
  document.body.appendChild(host);
  mod = createShieldWorkspaceModule();
  mod.mount(host, {
    getDerived: project, getActiveNodeId: () => 'main', switchWorkspace: async (id) => id, openHardwareCodeTab: () => {}, setSection: () => {},
    t: (key) => key
  });
  mod.onViewportChange!({ size: width < 1024 ? 'medium' : 'expanded' });
  // Letters choose a tool instead of going into the command line
  document.querySelector<HTMLElement>('[data-shield-cli-autotype].active')?.click();
}
const project = (): DerivedWorkspace => ({ ...deriveWorkspace(), board: getBoardById('kcomp-v2')! });
/** What the shell does 180 ms after an edit. */
const lateRedraw = (): void => mod.onProjectChange!(project());

function key(name: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  (document.activeElement ?? document.body).dispatchEvent(ev);
  return ev;
}
const mouse = (at: { x: number; y: number }): void => {
  for (const type of ['pointermove', 'pointerdown', 'pointerup']) pointer(q('.shield-canvas'), type, at, 'mouse');
};
function place(footprintId: string, at = { x: 300, y: 300 }): void {
  click(`[data-place-fp^="${footprintId}"]`);
  mouse(at);
}
const testPoints = (): Array<{ xUm: number; yUm: number }> => state.shield!.parts.filter((p) => p.footprintId === TEST_POINT).map(({ xUm, yUm }) => ({ xUm, yUm }));

const change = (el: Element): void => { el.dispatchEvent(new Event('change', { bubbles: true })); };
function type(sel: string, text: string): HTMLInputElement {
  const field = q(sel);
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return field;
}
/** The browser sends `change` while the field still has the focus. */
function enter(): void {
  const field = document.activeElement!;
  if (!key('Enter').defaultPrevented) change(field);
}
/**
 * Leaves a field with a new text. Measured in Chrome: nothing has the focus any more, then come `change` and `blur`, and `next` gets
 * the focus only if it is still in the page and no listener has given the focus away.
 */
function leaveTo(sel: string | null, how: 'Tab' | 'click'): void {
  const field = document.activeElement as HTMLElement;
  const next = sel ? q<HTMLElement>(sel) : null;
  if (how === 'Tab') key('Tab');
  else if (next) pointer(next, 'pointerdown', { x: 0, y: 0 }, 'mouse');
  const silence = (e: Event): void => e.stopImmediatePropagation();
  for (const t of ['blur', 'focusout']) window.addEventListener(t, silence, true);
  field.blur();
  for (const t of ['blur', 'focusout']) window.removeEventListener(t, silence, true);
  change(field);
  field.dispatchEvent(new FocusEvent('blur', { relatedTarget: next }));
  if (document.activeElement === document.body && next?.isConnected) next.focus();
}

beforeEach(() => {
  document.body.innerHTML = '';
  state.shield = null;
  settingsStore.applyPreset('professional', false);
  for (const [prop, value] of [['clientWidth', 800], ['clientHeight', 600]] as const) {
    Object.defineProperty(HTMLCanvasElement.prototype, prop, { configurable: true, get: () => value });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  closeSheet();
  mod.unmount();
  settingsStore.applyPreset('beginner', false);
  state.shield = null;
  setWidth(originalWidth);
  for (const prop of ['clientWidth', 'clientHeight']) delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>)[prop];
});

describe('#135 Enter goes on in the field', () => {
  it('X: the position is taken over, and Backspace edits the field instead of deleting the part', () => {
    open();
    place(TEST_POINT);
    const old = type(X, '1200');
    enter();
    expect(testPoints()[0].xUm, '1200 mil').toBe(30_480);
    expect([old.isConnected, document.activeElement === q(X), q(X).value]).toEqual([false, true, '1200']);
    lateRedraw();
    expect(document.activeElement).toBe(q(X));
    for (const name of ['Backspace', 'Delete']) expect(key(name).defaultPrevented, name).toBe(false);
    expect(testPoints()).toHaveLength(1);
  });

  const tool = (id: string) => (): void => click(`[data-tool-mode="${id}"]`);
  const graphic = (): void => { tool('text')(); mouse({ x: 300, y: 300 }); key('Escape'); };
  const FIELDS: ReadonlyArray<[name: string, sel: string, value: string, prepare?: () => void]> = [
    ['Y', Y, '1450'],
    ['outline width', '[data-outline-w]', '72'],
    ['outline height', '[data-outline-h]', '58'],
    ['corner radius', '[data-outline-radius]', '2', () => click('[data-toggle-outline-menu]')],
    ['track width', '[data-opt-route-width-num]', '21', tool('route')],
    ['via drill', '[data-opt-via-drill]', '21', tool('via')],
    ['via diameter', '[data-opt-via-diam]', '41', tool('via')],
    ['line width', '[data-draw-width]', '11', tool('wire')],
    ['text height', '[data-draw-text-h]', '71', tool('text')],
    ['symbol size', '[data-draw-svg-size]', '320', tool('svg')],
    ['grid', '[data-grid-size-input]', '45', () => click('[data-toggle-popover="grid"]')],
    ['text of a graphic', '[data-gfx-text]', 'ABC', graphic],
    ['height of a graphic', '[data-gfx-height]', '71', graphic],
    ['length of a standoff', '[data-st-len-input]', '12', () => place('Standoff', { x: 200, y: 200 })],
    ['diameter of a hole', '[data-mech-hole-diam]', '4.1', () => place('MountingHole_M3', { x: 200, y: 200 })],
    ['name', '[data-opt-meta-input]', 'TP9', tool('name')],
    ['value', '[data-opt-meta-input]', 'VCC', tool('value')]
  ];
  it.each(FIELDS)('%s', (_name, sel, value, prepare) => {
    open();
    place(TEST_POINT);
    prepare?.();
    const old = type(sel, value);
    enter();
    expect([old.isConnected, document.activeElement === q(sel)]).toEqual([false, true]);
    const before = JSON.stringify(state.shield);
    lateRedraw();
    key('Backspace');
    expect([document.activeElement === q(sel), JSON.stringify(state.shield) === before]).toEqual([true, true]);
  });

  it('a text field has its caret at the end and is scrolled into view, its panel starts at the top again', () => {
    open();
    place(TEST_POINT);
    click('[data-tool-mode="name"]');
    type('[data-opt-meta-input]', 'TP9');
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll; // not in jsdom
    enter();
    delete (Element.prototype as Partial<Element>).scrollIntoView;
    const field = q('[data-opt-meta-input]');
    expect([field.selectionStart, field.selectionEnd]).toEqual([3, 3]);
    expect(scroll.mock.instances).toEqual([field]);
  });

  it('a list or checkbox keeps the focus only when it is used with the keyboard', () => {
    open();
    place('Standoff');
    const real = Element.prototype.matches;
    let keyboard = true;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, sel: string) {
      return real.call(this, keyboard ? sel : sel.replace(', :focus-visible', ''));
    });
    for (const sel of ['[data-st-fasteners]', '[data-st-mat]']) {
      for (keyboard of [true, false]) {
        q<HTMLElement>(sel).focus();
        change(q(sel));
        expect(document.activeElement === q(sel), `${sel}, keyboard: ${keyboard}`).toBe(keyboard);
      }
    }
  });
});

describe('#135 Tab or a click goes on to the next control', () => {
  it('X, Tab, Y: Y has the focus with all of its text selected, Shift+Tab goes back', () => {
    open();
    place(TEST_POINT);
    const select = vi.spyOn(HTMLInputElement.prototype, 'select');
    type(X, '1200');
    leaveTo(Y, 'Tab');
    expect(document.activeElement).toBe(q(Y));
    expect(select.mock.instances).toEqual([q(Y)]);
    lateRedraw();
    expect(document.activeElement, 'still the selected one').toBe(select.mock.instances[0]);
    type(Y, '1450');
    leaveTo(X, 'Tab');
    expect(document.activeElement).toBe(q(X));
    expect(testPoints()).toEqual([{ xUm: 30_480, yUm: 36_830 }]);
  });

  it('a click: the field without a selection, a button, and nothing that is gone', () => {
    open();
    place(TEST_POINT);
    const select = vi.spyOn(HTMLInputElement.prototype, 'select');
    type(X, '1200');
    leaveTo(Y, 'click');
    expect(document.activeElement).toBe(q(Y));
    expect(select).not.toHaveBeenCalled();
    type(Y, '1450');
    leaveTo(FLIP, 'click');
    expect(document.activeElement).toBe(q(FLIP));
    type(X, '1300');
    leaveTo(null, 'click');
    expect(document.activeElement).toBe(document.body);
  });

  it('in a sheet too, where the old field used to get the focus back', async () => {
    open(900);
    click('[data-toggle-bom]');
    click(`.sheet [data-place-fp="${TEST_POINT}"]`);
    mouse({ x: 300, y: 300 });
    click('[data-shield-sheet="options"]');
    type(`.sheet ${X}`, '1200');
    enter();
    expect(document.activeElement).toBe(q(`.sheet ${X}`));
    type(`.sheet ${X}`, '1300');
    leaveTo(`.sheet ${Y}`, 'Tab');
    await Promise.resolve(); // the sheet looks after a lost focus itself
    expect(document.activeElement).toBe(q(`.sheet ${Y}`));
    const field = type(`.sheet ${Y}`, '14');
    lateRedraw();
    expect([document.activeElement === field, field.isConnected, field.value]).toEqual([true, true, '14']);
  });
});

describe('#135 a press on the canvas leaves the field', () => {
  it('what was typed goes to its own part, not to the one that is pressed', () => {
    open();
    place(TEST_POINT, { x: 300, y: 300 });
    place(TEST_POINT, { x: 420, y: 300 });
    mouse({ x: 300, y: 300 });
    const before = testPoints();
    const field = type(Y, '1500');
    field.addEventListener('blur', () => change(field), { once: true }); // as the browser does
    mouse({ x: 420, y: 300 });
    expect(testPoints()).toEqual([{ xUm: before[0].xUm, yUm: 38_100 }, before[1]]);
    expect(document.activeElement).toBe(document.body);
    key('Backspace');
    expect(testPoints(), 'the pressed one is selected').toEqual([{ xUm: before[0].xUm, yUm: 38_100 }]);
  });

  it('the command line keeps what is typed and the focus until the browser moves it', () => {
    open();
    const line = type('[data-shield-cli-input]', 'grid mm');
    pointer(q('.shield-canvas'), 'pointerdown', { x: 5, y: 5 }, 'mouse');
    expect([document.activeElement === line, line.value]).toEqual([true, 'grid mm']);
  });
});

describe('#135 a redraw nobody typed for leaves the field alone', () => {
  it('the late one after an edit, and Alt for the second grid', () => {
    open();
    place(TEST_POINT);
    type(X, '1200');
    enter();
    const field = type(X, '14');
    lateRedraw();
    key('Alt');
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }));
    expect([document.activeElement === field, field.isConnected, field.value]).toEqual([true, true, '14']);
    expect(testPoints()[0].xUm).toBe(30_480);
  });

  it('what looks different is drawn, and the buttons that stay show the new project', () => {
    open();
    const phase = q<HTMLElement>('[data-shield-phase="place"]');
    const nets = (): string => q<HTMLElement>('.shield-inspector').textContent!;
    const changed = project();
    changed.netlist = { ...changed.netlist, stats: { ...changed.netlist.stats, totalNets: 77 } };
    mod.onProjectChange!(changed);
    expect([phase.isConnected, nets().includes('77 Nets')]).toEqual([true, true]);
    phase.click();
    expect(nets()).toContain('77 Nets');
    // The panel with the field is another one now: the focus goes along
    place('Standoff');
    const LENGTH = '[data-st-len-input]';
    const old = q(LENGTH);
    old.focus();
    lateRedraw();
    expect([nets().includes('77 Nets'), old.isConnected, document.activeElement === q(LENGTH)]).toEqual([false, false, true]);
  });

  it('listeners stay single: one press on a button turns the part once', () => {
    open();
    place(TEST_POINT);
    lateRedraw();
    lateRedraw();
    click('.shield-inspector [data-part-act="rotate"]');
    expect(state.shield!.parts.find((p) => p.footprintId === TEST_POINT)!.rotationDeg).toBe(90);
  });

  it('after leaving Shield nothing listens any more', () => {
    open();
    mod.unmount();
    const field = document.createElement('input');
    Object.assign(field, { type: 'text', id: 'other' });
    document.body.append(field);
    field.focus();
    field.addEventListener('change', () => field.replaceWith(field.cloneNode()));
    change(field);
    expect([field.isConnected, document.activeElement === document.body]).toEqual([false, true]);
    open();
  });
});
