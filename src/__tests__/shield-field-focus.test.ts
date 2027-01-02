// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #135 Typing in the fields of the Shield view: every edit draws them again, and the focus has to go on in the field, or to the
// next control after Tab or a click. #136 The same redraw must not take a button away before it is released, nor its focus after a
// key. #137 The arrow keys in the grid fields, #139 in the fields of a graphic. #138 Enter and Space press the button that Tab went
// to. #144, #145 An emptied field shows its stored value again, #146 so does one with a value that is not taken. #140 The
// same as #136 for the bar above the canvas and the arrows beside it. #147 The arrows go on from what was typed. #278 A list stays
// where it was scrolled to. The real module in jsdom, with the events in the order Chrome sends them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardById } from '../boards';
import { SHIELD_GRID_STORAGE_KEY, type ShieldGridConfig } from '../core/shield';
import { settingsStore } from '../store';
import type { DerivedWorkspace } from '../types';
import { closeSheet } from '../ui/layout/sheet';
import type { WorkspaceModule } from '../workspaces/types';
import { createShieldWorkspaceModule } from '../workspaces/views/shield/index';
import { element, valueAt } from './helpers/css-cascade';
import { swapForGndPoints } from './helpers/shield-gnd-points';
import { pointer } from './helpers/shield-touch-env';
import { derive, state } from './helpers/project-state';
import { nextTask } from './helpers/waiting';

const X = '[data-opt-part-x]';
const Y = '[data-opt-part-y]';
const FLIP = '.shield-options-bar [data-part-act="flip"]';
const JUMPER = 'Jumper_Wire_RM10.16mm';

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
const project = (): DerivedWorkspace => ({ ...derive(), board: getBoardById('kcomp-v2')! });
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
const jumpers = (): Array<{ xUm: number; yUm: number }> => state.shield!.parts.filter((p) => p.footprintId === JUMPER).map(({ xUm, yUm }) => ({ xUm, yUm }));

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
 * the focus only if it is still in the page and no listener has given the focus away. A click is only pressed here: `release()`.
 */
function leaveTo(sel: string | null, how: 'Tab' | 'click' | 'right click'): void {
  const field = document.activeElement as HTMLElement;
  const next = sel ? q<HTMLElement>(sel) : null;
  if (how === 'Tab') key('Tab');
  else if (next) press(next, how === 'click' ? 0 : 2);
  const silence = (e: Event): void => e.stopImmediatePropagation();
  for (const t of ['blur', 'focusout']) window.addEventListener(t, silence, true);
  field.blur();
  for (const t of ['blur', 'focusout']) window.removeEventListener(t, silence, true);
  change(field);
  field.dispatchEvent(new FocusEvent('blur', { relatedTarget: next }));
  if (document.activeElement === document.body && next?.isConnected) next.focus();
}

function press(el: Element, button: 0 | 2): void {
  pointer(el, 'pointerdown', { x: 0, y: 0 }, 'mouse');
  el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button, buttons: button ? 2 : 1 }));
}
/** Lets the mouse button go. The browser makes a click of it only if the pressed control is still in the page. */
async function release(el: HTMLElement, over: HTMLElement = el): Promise<void> {
  const target = over.isConnected ? over : document.body;
  target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  if (target === el) el.click();
  await nextTask();
}
/** Typed, then one click on another control. */
async function typeAndClick(field: string, text: string, sel: string): Promise<void> {
  type(field, text);
  const el = q<HTMLElement>(sel);
  leaveTo(sel, 'click');
  await release(el);
}
/** Types a value, or stays with the one there is, and presses arrow keys: what the field shows after each of them. */
function arrows(sel: string, from: string | null, keys: string): string[] {
  if (from === null) q(sel).focus();
  else {
    type(sel, from);
    enter();
  }
  return [...keys].map((k) => {
    const field = document.activeElement as HTMLInputElement;
    expect(field === q(sel)).toBe(true);
    expect(key(k === '↑' ? 'ArrowUp' : 'ArrowDown').defaultPrevented).toBe(false);
    const before = field.value;
    if (k === '↑') field.stepUp();
    else field.stepDown();
    if (field.value !== before) change(field);
    return q(sel).value;
  });
}
/** jsdom takes every focus for one from the keyboard. */
function focusCameFrom(how: () => 'keyboard' | 'mouse'): void {
  const real = Element.prototype.matches;
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, sel: string) {
    return real.call(this, how() === 'keyboard' ? sel : sel.replace(', :focus-visible', ''));
  });
}

const PADS = [{ x: 300, y: 300 }, { x: 380, y: 300 }, { x: 460, y: 340 }];
const doc = () => state.shield!;
const preview = (): boolean => Boolean(document.querySelector('[data-astar-act]') ?? [...document.querySelectorAll('.shield-touch-bar strong')].find((e) => e.textContent!.startsWith('A*')));
/** Three pads of one net: two routes for A*. */
function openWithNets(width = 1440): void {
  open(width);
  for (const at of PADS) {
    if (width < 1024) click('[data-toggle-bom]');
    place(JUMPER, at);
  }
  key('Escape');
  swapForGndPoints(JUMPER);
  lateRedraw();
  if (width >= 1024) click('[data-shield-phase="route"]');
}
function tabTo(sel: string): void {
  key('Tab');
  q<HTMLElement>(sel).focus();
}
/** The browser presses the focused button, unless the board has taken the key. */
function pressKey(name: string): 'board' | 'button' | 'nobody' {
  const el = document.activeElement;
  if (key(name).defaultPrevented) return 'board';
  if (!(el instanceof HTMLButtonElement)) return 'nobody';
  el.click();
  return 'button';
}
/** Mouse or finger: the button gets the focus, and in jsdom keeps it when it is drawn again. */
function clickOn(sel: string): void {
  const el = q<HTMLElement>(sel);
  press(el, 0);
  el.focus();
  el.click();
}

const ARROW = '[data-nudge="1,0"]';
/** Place of the selected part, in the bar above the canvas. */
const at = (): string => q('.shield-touch-text span').textContent!;
/** On a wide screen the bar comes with the finger. It touches the canvas and does nothing there. */
function touchCanvas(): void {
  for (const t of ['pointerdown', 'pointercancel']) pointer(q('.shield-canvas'), t, { x: 8, y: 8 });
  lateRedraw();
}
function openWithPart(width: number, footprintId = JUMPER): void {
  open(width);
  if (width < 1024) click('[data-toggle-bom]');
  place(footprintId);
  key('Escape');
  touchCanvas();
}

beforeEach(() => {
  document.body.innerHTML = '';
  state.shield = null;
  state.circuit = null;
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
  state.circuit = null;
  setWidth(originalWidth);
  for (const prop of ['clientWidth', 'clientHeight']) delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>)[prop];
});

describe('#135 Enter goes on in the field', () => {
  it('X: the position is taken over, and Backspace edits the field instead of deleting the part', () => {
    open();
    place(JUMPER);
    const old = type(X, '1200');
    enter();
    expect(jumpers()[0].xUm, '1200 mil').toBe(30_480);
    expect([old.isConnected, document.activeElement === q(X), q(X).value]).toEqual([false, true, '1200']);
    lateRedraw();
    expect(document.activeElement).toBe(q(X));
    for (const name of ['Backspace', 'Delete']) expect(key(name).defaultPrevented, name).toBe(false);
    expect(jumpers()).toHaveLength(1);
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
    ['name', '[data-opt-meta-input]', 'JP9', tool('name')],
    ['value', '[data-opt-meta-input]', 'VCC', tool('value')]
  ];
  it.each(FIELDS)('%s', (_name, sel, value, prepare) => {
    open();
    place(JUMPER);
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
    place(JUMPER);
    click('[data-tool-mode="name"]');
    type('[data-opt-meta-input]', 'JP9');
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
    let keyboard = true;
    focusCameFrom(() => (keyboard ? 'keyboard' : 'mouse'));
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
    place(JUMPER);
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
    expect(jumpers()).toEqual([{ xUm: 30_480, yUm: 36_830 }]);
  });

  it('a click: the field without a selection, a button, and nothing that is gone', async () => {
    open();
    place(JUMPER);
    const select = vi.spyOn(HTMLInputElement.prototype, 'select');
    type(X, '1200');
    const pressed = q(Y);
    leaveTo(Y, 'click');
    expect(document.activeElement).toBe(q(Y));
    await release(pressed);
    expect([pressed.isConnected, document.activeElement === q(Y)], 'drawn after the click').toEqual([false, true]);
    type(X, '1210');
    const other = q(Y);
    leaveTo(Y, 'right click');
    expect([other.isConnected, document.activeElement === q(Y)], 'nothing to wait for').toEqual([false, true]);
    expect(select).not.toHaveBeenCalled();
    type(Y, '1450');
    leaveTo(FLIP, 'click');
    expect(document.activeElement).toBe(q(FLIP));
    type(X, '1300');
    leaveTo(null, 'click');
    expect(document.activeElement).toBe(document.body);
  });

  it.each(['Tab', 'click'] as const)('#143 with mm: X, %s, Y, and what is left untouched keeps its µm', async (how) => {
    localStorage.setItem(SHIELD_GRID_STORAGE_KEY, JSON.stringify({ unit: 'mm' }));
    open();
    localStorage.removeItem(SHIELD_GRID_STORAGE_KEY);
    place(JUMPER);
    const at = (xUm: number, yUm: number): void => {
      state.shield = { ...state.shield!, parts: state.shield!.parts.map((p) => (p.footprintId === JUMPER ? { ...p, xUm, yUm } : p)) };
      lateRedraw();
    };
    const go = async (from: string, text: string, to: string): Promise<void> => {
      if (how === 'click') await typeAndClick(from, text, to);
      else { type(from, text); leaveTo(to, 'Tab'); }
      expect(document.activeElement).toBe(q(to));
    };
    at(67_945, 50_165);
    await go(X, '30.5', Y);
    expect(jumpers(), 'Y was only entered').toEqual([{ xUm: 30_500, yUm: 50_165 }]);
    await go(Y, '35.5', X);
    expect(jumpers()).toEqual([{ xUm: 30_500, yUm: 35_500 }]);
    at(67_945, 50_165);
    await go(Y, '35.5', X);
    expect(jumpers(), 'X was only entered').toEqual([{ xUm: 67_945, yUm: 35_500 }]);
    lateRedraw();
    expect([jumpers(), q(X).value]).toEqual([[{ xUm: 67_945, yUm: 35_500 }], '67.94']);
  });

  it.each([['Tab', 1440], ['click', 1440], ['Tab', 900], ['click', 900]] as const)('#144 emptied, then %s at %i px: the stored value is back, the next control has the focus', async (how, width) => {
    open(width);
    if (width < 1024) click('[data-toggle-bom]');
    click(`${width < 1024 ? '.sheet ' : ''}[data-place-fp="${JUMPER}"]`);
    mouse({ x: 300, y: 300 });
    if (width < 1024) click('[data-shield-sheet="options"]');
    const at = width < 1024 ? '.sheet ' : '.shield-options-bar ';
    const before = JSON.stringify(state.shield);
    const go = async (from: string, text: string, to: string): Promise<void> => {
      if (how === 'click') await typeAndClick(at + from, text, at + to);
      else { type(at + from, text); leaveTo(at + to, 'Tab'); await nextTask(); }
      expect(document.activeElement, to).toBe(q(at + to));
    };
    for (const [from, to] of [[X, Y], [Y, X], ['[data-outline-w]', '[data-outline-h]'], ['[data-outline-h]', '[data-outline-w]']]) {
      const shown = q(at + from).value;
      await go(from, '', to);
      expect([q(at + from).value, JSON.stringify(state.shield) === before], from).toEqual([shown, true]);
    }
    await go('[data-outline-w]', '20', '[data-outline-h]');
    const smallest = [q(at + '[data-outline-w]').value, JSON.stringify(state.shield)];
    await go('[data-outline-w]', '20', '[data-outline-h]');
    expect([q(at + '[data-outline-w]').value, JSON.stringify(state.shield)], 'the same size again').toEqual(smallest);
    mod.history!.undo();
    expect(JSON.stringify(state.shield) === before, 'was one step').toBe(true);
  });

  it('#144 emptied, then a click on a button: one click is enough, and Enter leaves the focus in the field', async () => {
    open();
    place(JUMPER);
    const [at] = jumpers();
    const shown = q(X).value;
    await typeAndClick(X, '', FLIP);
    expect([q(FLIP).textContent, q(X).value, jumpers()]).toEqual(['⇅ Bot', shown, [at]]);
    type(Y, '');
    enter();
    expect([document.activeElement === q(Y), jumpers()]).toEqual([true, [at]]);
    for (const name of ['Backspace', 'Delete']) expect(key(name).defaultPrevented, name).toBe(false);
    expect(jumpers()).toEqual([at]);
  });

  it('in a sheet too, where the old field used to get the focus back', async () => {
    open(900);
    click('[data-toggle-bom]');
    click(`.sheet [data-place-fp="${JUMPER}"]`);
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
    place(JUMPER, { x: 300, y: 300 });
    place(JUMPER, { x: 420, y: 300 });
    mouse({ x: 300, y: 300 });
    const before = jumpers();
    const field = type(Y, '1500');
    field.addEventListener('blur', () => change(field), { once: true }); // as the browser does
    mouse({ x: 420, y: 300 });
    expect(jumpers()).toEqual([{ xUm: before[0].xUm, yUm: 38_100 }, before[1]]);
    expect(document.activeElement).toBe(document.body);
    key('Backspace');
    expect(jumpers(), 'the pressed one is selected').toEqual([{ xUm: before[0].xUm, yUm: 38_100 }]);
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
    place(JUMPER);
    type(X, '1200');
    enter();
    const field = type(X, '14');
    lateRedraw();
    key('Alt');
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }));
    expect([document.activeElement === field, field.isConnected, field.value]).toEqual([true, true, '14']);
    expect(jumpers()[0].xUm).toBe(30_480);
  });

  it('what looks different is drawn, and the buttons that stay show the new project', () => {
    open();
    const phase = q<HTMLElement>('[data-shield-phase="place"]');
    const nets = (): string => q<HTMLElement>('.shield-inspector').textContent!;
    const changed = project();
    mod.onProjectChange!({ ...changed, netlist: { ...changed.netlist, stats: { ...changed.netlist.stats, totalNets: 77 } } });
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
    place(JUMPER);
    lateRedraw();
    lateRedraw();
    click('.shield-inspector [data-part-act="rotate"]');
    expect(state.shield!.parts.find((p) => p.footprintId === JUMPER)!.rotationDeg).toBe(90);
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

describe('#136 the first click after typing counts', () => {
  const part = (): { xUm: number; side: string; rotationDeg: number } => {
    const { xUm, side, rotationDeg } = state.shield!.parts.find((p) => p.footprintId === JUMPER)!;
    return { xUm, side, rotationDeg };
  };
  const has = (sel: string) => (): boolean => document.querySelector(sel) !== null;
  const active = (sel: string) => (): boolean => /\b(active|btn-primary)\b/.test(q<HTMLElement>(sel).className);

  it('⇅: the value is taken over with the press, the part turned over with the release, and then the keys belong to the board', async () => {
    open();
    place(JUMPER);
    focusCameFrom(() => 'mouse');
    type(X, '1200');
    const button = q<HTMLElement>(FLIP);
    leaveTo(FLIP, 'click');
    expect(part()).toEqual({ xUm: 30_480, side: 'top', rotationDeg: 0 });
    expect(q<HTMLElement>('.shield-prop-coords').textContent, 'other regions do not wait').toContain('X: 1200.0');
    lateRedraw();
    expect(button.isConnected).toBe(true);
    const released = release(button);
    expect(button.isConnected, 'drawn with the click').toBe(false);
    await released;
    expect(part()).toEqual({ xUm: 30_480, side: 'bottom', rotationDeg: 0 });
    expect([button.isConnected, q<HTMLElement>(FLIP).textContent, document.activeElement === document.body]).toEqual([false, '⇅ Bot', true]);
    expect(mod.history!.canUndo()).toBe(true);
    mod.history!.undo();
    expect(part(), 'two steps').toEqual({ xUm: 30_480, side: 'top', rotationDeg: 0 });
  });

  const CONTROLS: ReadonlyArray<[name: string, sel: string, done: () => boolean]> = [
    ['↻ in the inspector', '.shield-inspector [data-part-act="rotate"]', () => part().rotationDeg === 90],
    ['the phase "Route"', '[data-shield-phase="route"]', () => !has(X)() && has('[data-astar-act], [data-toggle-pour]')()],
    ['a tool', '[data-shield-rail-slot] [data-tool-mode="ruler"]', has('[data-opt-ruler-mode]')],
    ['"Realistic"', '[data-canvas-style="preview"]', active('[data-canvas-style="preview"]')],
    ['the grid button', '[data-toggle-popover="grid"]', has('[data-shield-grid-dialog]')],
    ['the outline menu', '[data-toggle-outline-menu]', has('[data-outline-inspector]')],
    ['a new part', `.shield-palette [data-place-fp="${JUMPER}"]`, active(`.shield-palette [data-place-fp="${JUMPER}"]`)]
  ];
  it.each(CONTROLS)('%s', async (_name, sel, done) => {
    open();
    place(JUMPER);
    expect(done()).toBe(false);
    await typeAndClick(X, '1200', sel);
    expect([done(), part().xUm]).toEqual([true, 30_480]);
  });

  it('a list opens with it and stays open until something is chosen', async () => {
    open();
    place('Standoff');
    focusCameFrom(() => 'mouse');
    const THREAD = '[data-st-thread]';
    const list = q<HTMLSelectElement>(THREAD);
    await typeAndClick('[data-st-len-input]', '12', THREAD);
    lateRedraw();
    list.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 0 }));
    expect([list.isConnected, document.activeElement === list]).toEqual([true, true]);
    const standoff = () => state.shield!.parts.find((p) => p.footprintId.startsWith('Standoff') && !p.locked)!.standoff!;
    list.value = 'M4';
    change(list);
    expect([standoff().lengthMm, standoff().thread]).toEqual([12, 'M4']);
    expect([list.isConnected, q<HTMLSelectElement>(THREAD).value]).toEqual([false, 'M4']);
  });

  it('a list closed without a choice holds nothing up: Escape closes the menu, Tab goes on, a press on the board shows its part', async () => {
    const PRESET = '[data-shield-preset]';
    const WIDTH = '[data-outline-w]';
    const field = (): string => q(X).getAttribute('value')!;
    open();
    place(JUMPER, { x: 300, y: 300 });
    place(JUMPER, { x: 420, y: 300 });
    click('[data-toggle-outline-menu]');
    await typeAndClick(X, '1200', PRESET);
    key('Escape');
    expect(has('[data-outline-inspector]')()).toBe(false);

    const select = vi.spyOn(HTMLInputElement.prototype, 'select');
    await typeAndClick(X, '1210', PRESET);
    expect(field(), 'waits').toBe('1200');
    const next = q(WIDTH);
    key('Tab');
    q<HTMLElement>(PRESET).dispatchEvent(new FocusEvent('blur', { relatedTarget: next }));
    expect([field(), next.isConnected, document.activeElement === q(WIDTH)]).toEqual(['1210', false, true]);
    expect(select.mock.instances).toEqual([q(WIDTH)]);

    await typeAndClick(X, '1220', PRESET);
    pointer(q('.shield-canvas'), 'pointerdown', { x: 300, y: 300 }, 'mouse');
    expect(Number(field()), 'the other part').toBeCloseTo(jumpers()[0].xUm / 25.4, 0);
  });

  it('a checkbox', async () => {
    open();
    place('Standoff');
    const BOX = '[data-st-fasteners]';
    const before = q(BOX).checked;
    await typeAndClick('[data-st-len-input]', '12', BOX);
    expect([q(BOX).checked, q('[data-st-len-input]').value]).toEqual([!before, '12']);
  });

  it('without a click the panel is drawn when the button is let go, or when the mouse comes back without it', async () => {
    open();
    place(JUMPER);
    for (const [value, letGo] of [
      ['1200', (el: HTMLElement) => release(el, q<HTMLElement>('.shield-inspector'))],
      ['1210', async () => { document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 0 })); }]
    ] as const) {
      type(X, value);
      const button = q<HTMLElement>(FLIP);
      leaveTo(FLIP, 'click');
      document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1 }));
      expect([button.isConnected, q(X).getAttribute('value') === value]).toEqual([true, false]);
      await letGo(button);
      expect([button.isConnected, q(X).getAttribute('value'), part().side]).toEqual([false, value, 'top']);
    }
  });

  it('in a sheet', async () => {
    open(900);
    click('[data-toggle-bom]');
    click(`.sheet [data-place-fp="${JUMPER}"]`);
    mouse({ x: 300, y: 300 });
    click('[data-shield-sheet="options"]');
    await typeAndClick(`.sheet ${X}`, '1200', '.sheet [data-part-act="flip"]');
    expect(part()).toEqual({ xUm: 30_480, side: 'bottom', rotationDeg: 0 });
    expect(q<HTMLElement>('.sheet').contains(document.activeElement)).toBe(true);
  });

  it('leaving Shield during a press draws nothing afterwards', async () => {
    open();
    place(JUMPER);
    type(X, '1200');
    const button = q<HTMLElement>(FLIP);
    leaveTo(FLIP, 'click');
    mod.unmount();
    await release(button);
    expect(document.querySelector('.shield-ws-shell')).toBeNull();
    open();
  });
});

describe('#136 a button used with the keyboard keeps the focus', () => {
  function enterOn(sel: string): HTMLElement {
    const button = q<HTMLElement>(sel);
    button.focus();
    if (!key('Enter').defaultPrevented) button.click();
    return button;
  }

  it.each(['.shield-options-bar', '.shield-inspector'])('↻ in %s, twice, and not the other ↻', (region) => {
    open();
    place(JUMPER);
    const sel = `${region} [data-part-act="rotate"]`;
    for (const deg of [90, 180]) {
      const old = enterOn(sel);
      expect([old.isConnected, document.activeElement === q(sel)]).toEqual([false, true]);
      lateRedraw();
      expect(document.activeElement).toBe(q(sel));
      expect(state.shield!.parts.find((p) => p.footprintId === JUMPER)!.rotationDeg).toBe(deg);
    }
  });

  it.each(['[data-shield-phase="route"]', '[data-shield-rail-slot] [data-tool-mode="ruler"]', '[data-canvas-style="preview"]', '[data-toggle-popover="grid"]'])('%s', (sel) => {
    open();
    const old = enterOn(sel);
    expect([old.isConnected, document.activeElement === q(sel)]).toEqual([false, true]);
  });

  it('after a mouse click the next key belongs to the board', () => {
    open();
    place(JUMPER);
    focusCameFrom(() => 'mouse');
    q<HTMLElement>(FLIP).focus();
    click(FLIP);
    expect(document.activeElement).toBe(document.body);
  });

  it('in a sheet and in the bar above the canvas', () => {
    open(900);
    click('[data-toggle-bom]');
    click(`.sheet [data-place-fp="${JUMPER}"]`);
    mouse({ x: 300, y: 300 });
    click('[data-shield-sheet="options"]');
    enterOn('.sheet [data-part-act="rotate"]');
    expect(document.activeElement).toBe(q('.sheet [data-part-act="rotate"]'));
    // Without the fields for the size there are fewer controls before it
    click('.sheet [data-toggle-outline-menu]');
    enterOn('.sheet [data-outline-mode="custom-edge-cuts"]');
    expect(document.querySelector('.sheet [data-outline-w]')).toBeNull();
    expect(document.activeElement).toBe(q('.sheet [data-outline-mode="custom-edge-cuts"]'));
    closeSheet();
    const old = enterOn('[data-mobile-act="undo"]');
    expect([old.isConnected, document.activeElement === q('[data-mobile-act="undo"]')]).toEqual([false, true]);
  });
});

describe('#137 the arrow keys in the grid fields', () => {
  // The grid is kept in the browser
  beforeEach(() => localStorage.removeItem(SHIELD_GRID_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(SHIELD_GRID_STORAGE_KEY));

  const FIELDS = [['grid', '[data-grid-size-input]', 'sizeUm'], ['second grid', '[data-grid-alt-input]', 'altSizeUm']] as const;
  const PLACES = [['popover', 1440, '[data-toggle-popover="grid"]'], ['sheet', 900, '[data-shield-sheet="grid"]']] as const;
  const CASES = PLACES.flatMap(([where, width, button]) => FIELDS.map(([name, sel, stored]) => ({ where, width, button, name, sel, stored })));

  function openGrid(width: number, button: string, unit: 'mil' | 'mm'): void {
    open(width);
    click(button);
    click(`[data-grid-unit="${unit}"]`);
  }
  /** What the field shows after each key, and the last size in µm. */
  const sizes = (sel: string, stored: 'sizeUm' | 'altSizeUm', from: string, keys: string): Array<string | number> =>
    [...arrows(sel, from, keys), (JSON.parse(localStorage.getItem(SHIELD_GRID_STORAGE_KEY)!) as ShieldGridConfig)[stored]];

  it.each(CASES)('mil, $name in the $where: every key makes a step, and sizes stay whole µm', ({ width, button, sel, stored }) => {
    openGrid(width, button, 'mil');
    expect(sizes(sel, stored, '45', '↑↑↑')).toEqual(['46', '47', '48', 1219]);
    expect(sizes(sel, stored, '48', '↓↓↓')).toEqual(['47', '46', '45', 1143]);
    expect(sizes(sel, stored, '3', '↓↓↓↑')).toEqual(['2', '1', '1', '2', 51]);
    expect(sizes(sel, stored, '999', '↑↑')).toEqual(['1000', '1000', 25_400]);
  });

  it('mil: no size on the way from 1 to 60 stops the key', () => {
    openGrid(1440, '[data-toggle-popover="grid"]', 'mil');
    const expected = Array.from({ length: 59 }, (_, i) => String(i + 2));
    expect(sizes('[data-grid-size-input]', 'sizeUm', '1', '↑'.repeat(59))).toEqual([...expected, 1524]);
  });

  it.each(CASES)('mm, $name in the $where: the steps are multiples of 0.05', ({ width, button, sel, stored }) => {
    openGrid(width, button, 'mm');
    expect(sizes(sel, stored, '0.5', '↑↑')).toEqual(['0.55', '0.6', 600]);
    expect(sizes(sel, stored, '1.27', '↑↓↓')).toEqual(['1.3', '1.25', '1.2', 1200]);
    expect(sizes(sel, stored, '0.1', '↓↓')).toEqual(['0.05', '0.05', 50]);
    expect(sizes(sel, stored, '25.35', '↑↑')).toEqual(['25.4', '25.4', 25_400]);
  });

  it('typed values between the steps are still taken over', () => {
    openGrid(1440, '[data-toggle-popover="grid"]', 'mm');
    expect(sizes('[data-grid-size-input]', 'sizeUm', '0.025', '')).toEqual([25]);
    expect(q('[data-grid-size-input]').value).toBe('0.025');
    expect(sizes('[data-grid-size-input]', 'sizeUm', '0.025', '↑')).toEqual(['0.05', 50]);
    click('[data-grid-unit="mil"]');
    expect(sizes('[data-grid-size-input]', 'sizeUm', '12.5', '')).toEqual([318]);
    expect(q('[data-grid-size-input]').value).toBe('12.5');
  });
});

describe('#138 Enter and Space on a button', () => {
  const KEYS = ['Enter', ' '] as const;
  const ASTAR = '.shield-options-bar [data-act="astar"]';
  const LAYER = '.shield-options-bar [data-toggle-layer]';
  const REALISTIC = '[data-canvas-style="preview"]';
  /** Over the canvas; what it does draws nothing but the canvas, so it keeps the focus after a mouse click, too. */
  const ZOOM = '[data-act="zoom-in"]';

  function knee(): string {
    key('Alt'); // the options bar is drawn again
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }));
    return q<HTMLSelectElement>('[data-opt-knee-select]').value;
  }

  it.each(KEYS)('%j on "Discard" drops the preview', (name) => {
    openWithNets();
    clickOn(ASTAR);
    expect(preview()).toBe(true);
    tabTo('[data-astar-act="cancel"]');
    expect(pressKey(name)).toBe('button');
    expect([preview(), doc().traces.length, mod.history!.canUndo()]).toEqual([false, 0, false]);
  });

  it.each(KEYS)('%j on "Apply" takes the route, in one step', (name) => {
    openWithNets();
    clickOn(ASTAR);
    tabTo('[data-astar-act="accept"]');
    expect(pressKey(name)).toBe('button');
    expect([preview(), doc().traces.length > 0]).toEqual([false, true]);
    mod.history!.undo();
    expect([doc().traces.length, mod.history!.canUndo()]).toEqual([0, false]);
  });

  it('Enter without a focused button still takes the route, and after a click on a button that keeps the focus', () => {
    openWithNets();
    clickOn(ASTAR);
    (document.activeElement as HTMLElement).blur();
    expect([pressKey('Enter'), preview()]).toEqual(['board', false]);
    const first = doc().traces.length;
    expect(first).toBeGreaterThan(0);
    tabTo(REALISTIC);
    clickOn(ASTAR);
    clickOn(ZOOM);
    expect(document.activeElement).toBe(q(ZOOM));
    expect([pressKey('Enter'), preview(), doc().traces.length > first]).toEqual(['board', false, true]);
  });

  it('✨ with Enter: the next Enter takes the route, until Tab goes on; back on ✨ it proposes again', () => {
    openWithNets();
    tabTo(ASTAR);
    expect([pressKey('Enter'), preview(), document.activeElement === q(ASTAR)]).toEqual(['button', true, true]);
    expect([pressKey('Enter'), preview()]).toEqual(['board', false]);
    const first = doc().traces.length;
    expect(first).toBeGreaterThan(0);
    expect([pressKey('Enter'), preview()]).toEqual(['button', true]);
    tabTo('[data-shield-phase="route"]');
    tabTo(ASTAR);
    expect([pressKey('Enter'), preview(), doc().traces.length]).toEqual(['button', true, first]);
    expect([pressKey('Enter'), preview(), doc().traces.length > first]).toEqual(['board', false, true]);
  });

  it.each([['polygon', 3], ['wire', 2]] as const)('%s: Enter on a button leaves the drawing open, without one or after a click it finishes it', (tool, points) => {
    open();
    const draw = (): void => {
      tabTo(`[data-shield-rail-slot] [data-tool-mode="${tool}"]`);
      pressKey('Enter');
      for (const at of PADS.slice(0, points)) mouse(at);
      (document.activeElement as HTMLElement).blur(); // a press of the mouse on the canvas
    };
    const before = doc().graphics.length;
    draw();
    tabTo(REALISTIC);
    expect(pressKey('Enter')).toBe('button');
    expect([q(REALISTIC).classList.contains('active'), doc().graphics.length]).toEqual([true, before]);
    clickOn(ZOOM);
    expect([pressKey('Enter'), doc().graphics.length]).toEqual(['board', before + 1]);
    draw();
    expect([pressKey('Enter'), doc().graphics.length]).toEqual(['board', before + 2]);
    draw();
    tabTo(REALISTIC);
    q(REALISTIC).blur(); // the button that Tab went to is gone
    expect([pressKey('Enter'), doc().graphics.length]).toEqual(['board', before + 3]);
  });

  it('a finger does not take the focus from the tool: Enter still finishes its drawing', () => {
    open();
    const before = doc().graphics.length;
    const tool = '[data-shield-rail-slot] [data-tool-mode="wire"]';
    tabTo(tool);
    pressKey('Enter');
    for (const at of PADS.slice(0, 2)) for (const t of ['pointerdown', 'pointerup', 'pointerleave']) pointer(q('.shield-canvas'), t, at);
    expect(document.activeElement).toBe(q(tool));
    expect([pressKey('Enter'), doc().graphics.length]).toEqual(['board', before + 1]);
  });

  it('a track: Space on a button presses it, "/" there and Space anywhere else change the bend', () => {
    openWithNets();
    clickOn('[data-shield-rail-slot] [data-tool-mode="route"]');
    mouse(PADS[0]);
    pointer(q('.shield-canvas'), 'pointermove', { x: 340, y: 260 }, 'mouse');
    expect(q('[data-shield-cursor]').textContent).toContain('(F.Cu)');
    const bends = [knee()];
    tabTo(LAYER);
    for (const side of ['is-layer-bot', 'is-layer-top']) {
      expect([pressKey(' '), q(LAYER).classList.contains(side), knee()]).toEqual(['button', true, bends[0]]);
    }
    for (const step of [() => pressKey('/'), () => { clickOn(ZOOM); return pressKey(' '); }, () => { q(ZOOM).blur(); return pressKey(' '); }]) {
      expect(step()).toBe('board');
      bends.push(knee());
    }
    expect(new Set(bends).size).toBe(4);
  });

  it('the other keys on a button are for the board', () => {
    open();
    place(JUMPER);
    tabTo(REALISTIC);
    key('r');
    expect(doc().parts.find((p) => p.footprintId === JUMPER)!.rotationDeg).toBe(90);
    key('Backspace');
    expect(jumpers()).toEqual([]);
  });

  it('below the desktop width: the focus is on the button of the closed sheet, and Enter takes the route; ✕ in the bar drops it', () => {
    openWithNets(900);
    click('[data-shield-rail-slot] [data-tool-mode="route"]');
    const SHEET = '[data-shield-sheet="options"]';
    const propose = (by: 'keys' | 'mouse'): void => {
      if (by === 'keys') {
        tabTo(SHEET);
        pressKey('Enter');
        tabTo('.sheet [data-act="astar"]');
        pressKey('Enter');
      } else {
        clickOn(SHEET);
        clickOn('.sheet [data-act="astar"]');
      }
      expect([document.querySelector('.sheet'), preview(), document.activeElement === q(SHEET)]).toEqual([null, true, true]);
    };
    for (const name of KEYS) {
      propose('mouse');
      tabTo('[data-touch-act="discard"]');
      expect([pressKey(name), preview(), doc().traces.length]).toEqual(['button', false, 0]);
    }
    let tracks = 0;
    for (const by of ['keys', 'mouse'] as const) {
      propose(by);
      expect([pressKey('Enter'), preview(), document.querySelector('.sheet')]).toEqual(['board', false, null]);
      expect(doc().traces.length).toBeGreaterThan(tracks);
      tracks = doc().traces.length;
    }
  });
});

describe('#140 the bar above the canvas and the arrows', () => {
  const act = (id: string): string => `[data-touch-act="${id}"]`;
  const STEP = '[data-nudge-step]';
  const PLACES = [['below the desktop width', 900], ['after a touch on a wide screen', 1440]] as const;
  const CORNERS = [{ x: 200, y: 300 }, { x: 300, y: 380 }, { x: 420, y: 300 }, { x: 500, y: 420 }];

  const finger = (at: { x: number; y: number }): void => { for (const t of ['pointerdown', 'pointerup', 'pointerleave']) pointer(q('.shield-canvas'), t, at); };
  const bar = (): string => [...document.querySelectorAll<HTMLElement>('.shield-touch-bar [data-touch-act]')].map((b) => b.dataset.touchAct).join(' ');
  const bend = (): string => q(act('knee')).getAttribute('aria-label')!;
  const drawings = (): number => doc().graphics.length;
  /** Presses the key and tells which control has the focus then: always one that is in the page. */
  function pressed(name: string): string {
    expect(pressKey(name)).toBe('button');
    const el = document.activeElement as HTMLElement;
    expect(el.isConnected).toBe(true);
    return el === document.body ? 'nothing' : el.dataset.touchAct ?? el.getAttributeNames().find((n) => n.startsWith('data-')) ?? el.className;
  }
  function draw(width: number, tool: 'wire' | 'polygon', corners: number): void {
    open(width);
    click(`[data-shield-rail-slot] [data-tool-mode="${tool}"]`);
    for (const corner of CORNERS.slice(0, corners)) finger(corner);
  }

  describe.each(PLACES)('%s', (_name, width) => {
    it.each([[' ', ' '], ['Enter', 'Enter'], [' ', 'Enter']])('%j, then %j on ⤷ changes the bend twice, and the line stays open', (...keys) => {
      draw(width, 'wire', 2);
      const before = drawings();
      const bends = [bend()];
      tabTo(act('knee'));
      for (const name of keys) {
        expect(pressed(name)).toBe('knee');
        bends.push(bend());
      }
      expect([new Set(bends).size, bar(), drawings()]).toEqual([3, 'undo-point knee done', before]);
    });

    it('⌫ keeps the focus while there is a point, also when ✓ turns into ✕; afterwards no other button has it', () => {
      draw(width, 'wire', 2); // three points, one is the bend
      tabTo(act('undo-point'));
      const steps = [1, 2, 3].map(() => [pressed(' '), bar()]);
      expect(steps).toEqual([['undo-point', 'undo-point knee done'], ['undo-point', 'undo-point knee cancel'], ['nothing', 'knee cancel']]);
      const last = bend();
      pressKey(' ');
      expect(bend()).toBe(last);
    });

    it('an area: ⌫ with Enter', () => {
      draw(width, 'polygon', 4);
      const before = drawings();
      tabTo(act('undo-point'));
      expect([1, 2, 3].map(() => [pressed('Enter'), bar()])).toEqual([['undo-point', 'undo-point done'], ['undo-point', 'undo-point cancel'], ['undo-point', 'undo-point cancel']]);
      expect(drawings()).toBe(before);
    });

    it('✕ drops the line and has the focus for the tool, like Escape twice', () => {
      draw(width, 'wire', 1);
      tabTo(act('cancel'));
      expect([pressed(' '), bar()]).toEqual(['cancel', 'knee cancel']);
      pressKey(' ');
      expect(q('[data-shield-rail-slot] [data-tool-mode="select"]').classList.contains('active')).toBe(true);
    });

    it('✓ is gone after the line, and nothing else gets the focus', () => {
      draw(width, 'wire', 2);
      const before = drawings();
      tabTo(act('done'));
      expect([pressed(' '), bar(), drawings()]).toEqual(['nothing', 'knee cancel', before + 1]);
    });

    it('a track: ⤷ and ⊙', () => {
      openWithNets(width);
      click('[data-shield-rail-slot] [data-tool-mode="route"]');
      finger(PADS[0]);
      expect(bar()).toBe('undo-point knee via done');
      const bends = [bend()];
      tabTo(act('knee'));
      for (let i = 0; i < 2; i++) {
        expect(pressed(' ')).toBe('knee');
        bends.push(bend());
      }
      expect(new Set(bends).size).toBe(3);
      tabTo(act('via'));
      expect(at()).toContain('F.Cu');
      expect([pressed(' '), at().includes('B.Cu')]).toEqual(['via', true]);
      expect([pressed('Enter'), at().includes('F.Cu')]).toEqual(['via', true]);
    });

    it('✥ closes and opens the arrows, the step size goes round', () => {
      openWithPart(width);
      tabTo(act('pad'));
      expect([1, 2].map(() => [pressed(' '), Boolean(document.querySelector(STEP))])).toEqual([['pad', false], ['pad', true]]);
      tabTo(STEP);
      const sizes = [q(STEP).textContent];
      for (const name of [' ', 'Enter', ' ']) {
        expect(pressed(name)).toBe('data-nudge-step');
        sizes.push(q(STEP).textContent);
      }
      expect([new Set(sizes).size, sizes[3]]).toEqual([3, sizes[0]]);
    });

    it('a held arrow stays the same button while the bar is drawn again with each step', () => {
      vi.useFakeTimers();
      try {
        openWithPart(width);
        const [arrow, start] = [q(ARROW), jumpers()[0]];
        tabTo(act('more'));
        pointer(arrow, 'pointerdown', { x: 0, y: 0 });
        const seen = new Set([at()]);
        for (let i = 0; i < 10; i++) {
          vi.advanceTimersByTime(90);
          seen.add(at());
          expect([q(ARROW) === arrow, document.activeElement === q(act('more'))]).toEqual([true, true]);
        }
        expect(seen.size).toBeGreaterThan(4);
        pointer(arrow, 'pointerup', { x: 0, y: 0 });
        const end = jumpers()[0];
        expect(end.xUm).toBeGreaterThan(start.xUm);
        vi.advanceTimersByTime(1000);
        expect(jumpers()[0]).toEqual(end);
        mod.history!.undo();
        expect(jumpers()[0]).toEqual(start);
      } finally {
        vi.useRealTimers();
      }
    });

    it('after a click the next key belongs to the board', () => {
      openWithPart(width);
      focusCameFrom(() => 'mouse');
      q(act('pad')).focus();
      click(act('pad'));
      expect([document.activeElement, document.querySelector(STEP)]).toEqual([document.body, null]);
    });
  });

  it('✕ drops a proposed route, and ⤷ in its place does not get the focus', () => {
    openWithNets(900);
    click('[data-shield-rail-slot] [data-tool-mode="route"]');
    click('[data-shield-sheet="options"]');
    click('.sheet [data-act="astar"]');
    tabTo(act('discard'));
    expect([pressed('Enter'), preview(), bar()]).toEqual(['nothing', false, 'knee cancel']);
  });

  const EFFECTS: Array<[string, string, () => boolean]> = [
    ['✥', act('pad'), () => !document.querySelector(STEP)],
    ['⋯', act('more'), () => Boolean(document.querySelector('.sheet'))],
    ['✕', act('deselect'), () => !document.querySelector(X)],
    ['the step size', STEP, () => q(STEP).textContent !== '25 mil']
  ];
  it.each(EFFECTS)('typed X, then one press on %s: the value is taken over and the button does its work', async (_name, sel, done) => {
    openWithPart(1440);
    expect(done()).toBe(false);
    const button = q<HTMLElement>(sel);
    type(X, '1400');
    leaveTo(sel, 'click');
    expect([jumpers()[0].xUm, button.isConnected, done()]).toEqual([35_560, true, false]);
    await release(button);
    expect(done()).toBe(true);
    if (sel === act('pad')) expect(at()).toMatch(/^1400/); // what had to wait is drawn now
  });

  it('a press that ends beside the button draws the bar then', async () => {
    openWithPart(1440);
    const button = q<HTMLElement>(act('more'));
    type(X, '1400');
    leaveTo(act('more'), 'click');
    expect(at()).not.toMatch(/^1400/);
    await release(button, q('.shield-canvas'));
    expect([at().startsWith('1400'), button.isConnected, document.querySelector('.sheet')]).toEqual([true, false, null]);
  });

  it.each(['keyboard', 'mouse'] as const)('a sheet does not look for its control by the number either (%s)', async (how) => {
    openWithPart(900, 'MountingHole_M3');
    click(act('more'));
    [...document.querySelectorAll<HTMLElement>('.sheet button')].find((b) => b.textContent!.includes('action.properties'))!.click();
    focusCameFrom(() => how);
    const use = async (sel: string): Promise<void> => {
      tabTo(sel);
      expect(pressKey(' ')).toBe('button');
      await nextTask();
    };
    await use('.sheet [data-mech-equip-one]');
    // The button is gone. Its place has "Round" now: another Space would change the form.
    expect([document.querySelector('.sheet [data-mech-equip-one]'), document.activeElement]).toEqual([null, q('.sheet-panel')]);
    await use('.sheet [data-st-form="round"]');
    expect(document.activeElement).toBe(q('.sheet [data-st-form="round"]'));
  });
});

describe('#147 an arrow after typing goes on from the typed value', () => {
  beforeEach(() => localStorage.removeItem(SHIELD_GRID_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(SHIELD_GRID_STORAGE_KEY));

  const INSPECTOR = '.shield-prop-coords';
  const GRID = '[data-shield-popover-slot] [data-grid-size-input]';
  const STEP_UM = 635; // 25 mil
  const slot = (): HTMLElement => q('[data-shield-touch-slot]');
  /**
   * Types and leaves it at that. Measured in Chrome: the browser sends `change` when the field is left, or, if nobody leaves it, in
   * the middle of the write that removes it, before the new content is there.
   */
  function halfTyped(sel: string, text: string): HTMLInputElement {
    const field = type(sel, text);
    const { set } = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML')!;
    let open = true;
    const send = (): void => {
      if (open) change(field);
      open = false;
    };
    field.addEventListener('change', () => { open = false; }, true);
    field.addEventListener('blur', send, { once: true });
    vi.spyOn(Element.prototype, 'innerHTML', 'set').mockImplementation(function (this: Element, html: string) {
      if (open && this.contains(field) && document.activeElement === field) field.blur();
      set!.call(this, html);
    });
    return field;
  }
  const arrowPress = (sel: string, how: string): HTMLElement => {
    const arrow = q<HTMLElement>(sel);
    pointer(arrow, 'pointerdown', { x: 0, y: 0 }, how);
    return arrow;
  };
  /** The arrow has the pointer only as long as it is in the page; the click after it means nothing. */
  function letGo(arrow: HTMLElement, how: string, type = 'pointerup'): void {
    pointer(arrow.isConnected ? arrow : slot(), type, { x: 0, y: 0 }, how);
    if (type === 'pointerup' && arrow.isConnected) arrow.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  }
  /** Takes everything back until the part is where it was. */
  function undoSteps(start: { xUm: number; yUm: number }): number {
    let steps = 0;
    while (JSON.stringify(jumpers()[0]) !== JSON.stringify(start) && steps < 9) {
      mod.history!.undo();
      steps++;
    }
    return steps;
  }
  /** Field, inspector and bar show the same. */
  function shown(): { x: string; y: string } {
    const [x, y] = [q(X).value, q(Y).value];
    const both = `${Number(x).toFixed(1)} / ${Number(y).toFixed(1)}`;
    expect([at().replace(/ mil$/, ''), [...q(INSPECTOR).textContent!.matchAll(/([\d.]+) mil/g)].map((m) => m[1]).join(' / ')]).toEqual([both, both]);
    return { x, y };
  }

  describe.each(['mouse', 'touch', 'pen'])('%s', (how) => {
    it.each([['X, ▶', X, '1,0', { xUm: 38_100 + STEP_UM }], ['X, ▼', X, '0,1', { xUm: 38_100 }], ['Y, ▼', Y, '0,1', { yUm: 38_100 + STEP_UM }], ['Y, ◀', Y, '-1,0', { yUm: 38_100 }]])('%s: two undo steps, the typed value and the arrow', (_name, field, dir, typed) => {
      openWithPart(1440);
      const start = jumpers()[0];
      const [dx, dy] = dir.split(',').map(Number);
      halfTyped(field, '1500');
      const arrow = arrowPress(`[data-nudge="${dir}"]`, how);
      expect(jumpers()[0], 'stored before the step').toEqual({ ...start, ...(field === X ? { xUm: 38_100 } : { yUm: 38_100 }) });
      letGo(arrow, how);
      expect(jumpers()[0]).toEqual({ xUm: start.xUm + dx * STEP_UM, yUm: start.yUm + dy * STEP_UM, ...typed });
      expect(shown()[field === X ? 'x' : 'y']).toBe((Object.keys(typed)[0] === 'xUm' ? dx : dy) ? '1525' : '1500');
      lateRedraw();
      shown();
      expect(undoSteps(start)).toBe(2);
    });

    it('a held arrow runs on, also when the typed value is stored with the project meanwhile, and is one step', () => {
      vi.useFakeTimers();
      try {
        openWithPart(1440);
        const start = jumpers()[0];
        halfTyped(X, '1500');
        const arrow = arrowPress(ARROW, how);
        expect(at()).toMatch(/^1525/);
        vi.advanceTimersByTime(180);
        lateRedraw();
        vi.advanceTimersByTime(220 + 4 * 90 + 10);
        expect([at().split(' ')[0], q(ARROW) === arrow]).toEqual(['1650.0', true]);
        letGo(arrow, how);
        vi.advanceTimersByTime(1000);
        expect(shown().x).toBe('1650');
        expect(undoSteps(start)).toBe(2);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('the finger is taken away by the browser: the typed value stays, the step does not', () => {
    openWithPart(1440);
    const start = jumpers()[0];
    halfTyped(X, '1500');
    letGo(arrowPress(ARROW, 'touch'), 'touch', 'pointercancel');
    expect([jumpers()[0].xUm, shown().x, undoSteps(start)]).toEqual([38_100, '1500', 1]);
  });

  it('a click without a press, as from a screen reader', () => {
    openWithPart(1440);
    const start = jumpers()[0];
    halfTyped(X, '1500');
    click(ARROW);
    expect([jumpers()[0].xUm, shown().x, undoSteps(start)]).toEqual([38_100 + STEP_UM, '1525', 2]);
  });

  it.each(['', '-', '2650'])('%j is nothing new: one step from the stored value', (text) => {
    openWithPart(1440);
    type(X, '2650');
    enter();
    const start = jumpers()[0];
    halfTyped(X, text);
    letGo(arrowPress(ARROW, 'mouse'), 'mouse');
    expect([jumpers()[0].xUm, shown().x, undoSteps(start)]).toEqual([start.xUm + STEP_UM, '2675', 1]);
  });

  it('afterwards the next key belongs to the board, as after a press on it', () => {
    openWithPart(1440);
    halfTyped(X, '1500');
    letGo(arrowPress(ARROW, 'mouse'), 'mouse');
    expect(document.activeElement).toBe(document.body);
    key('Backspace');
    expect(jumpers()).toEqual([]);
  });

  it('the size of a graphic in the inspector', () => {
    open();
    click('[data-shield-rail-slot] [data-tool-mode="text"]');
    mouse({ x: 300, y: 300 });
    for (let i = 0; i < 2; i++) key('Escape'); // the text at the pointer, then the tool
    touchCanvas();
    const HEIGHT = '.shield-inspector [data-gfx-height]';
    const graphic = () => doc().graphics[0];
    const start = graphic();
    halfTyped(HEIGHT, '80');
    letGo(arrowPress(ARROW, 'mouse'), 'mouse');
    expect([q(HEIGHT).value, graphic()]).toEqual(['80', { ...start, heightUm: 2032, xUm: expect.any(Number) }]);
    expect(graphic().xUm).toBeGreaterThan(start.xUm);
    mod.history!.undo();
    expect(graphic()).toEqual({ ...start, heightUm: 2032 });
    mod.history!.undo();
    expect(graphic()).toEqual(start);
  });

  it('a new grid size counts for the first step already, and the arrows, drawn again with it, still end the press', () => {
    vi.useFakeTimers();
    try {
      openWithPart(1440);
      const captured = vi.fn();
      Object.assign(slot(), { setPointerCapture: captured });
      click('[data-toggle-popover="grid"]');
      const start = jumpers()[0];
      halfTyped(GRID, '100');
      const arrow = arrowPress(ARROW, 'touch');
      expect([arrow.isConnected, q('[data-nudge-step]').textContent, q(GRID).value, captured.mock.calls]).toEqual([false, '100 mil', '100', [[1]]]);
      expect(jumpers()[0], 'still held').toEqual(start);
      vi.advanceTimersByTime(400 + 90 + 10);
      letGo(arrow, 'touch');
      const end = jumpers()[0].xUm;
      expect([end % 2540, Math.ceil(start.xUm / 2540) * 2540 + (start.xUm % 2540 ? 2 : 3) * 2540]).toEqual([0, end]);
      vi.advanceTimersByTime(1000);
      expect(jumpers()[0].xUm).toBe(end);
      expect([shown().x, undoSteps(start)]).toEqual([String(end / 25.4), 1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a finger moves the view while the grid menu is open: the field shows what is stored', () => {
    openWithPart(1440);
    click('[data-toggle-popover="grid"]');
    const start = jumpers()[0];
    halfTyped(X, '1500');
    const cv = q('.shield-canvas');
    pointer(cv, 'pointerdown', { x: 20, y: 20 });
    for (const x of [40, 60, 80]) pointer(cv, 'pointermove', { x, y: 20 });
    pointer(cv, 'pointerup', { x: 80, y: 20 });
    expect([document.querySelector(GRID), jumpers()[0].xUm, shown().x, undoSteps(start)]).toEqual([null, 38_100, '1500', 1]);
  });

  it.each([['the options bar', X, '1500', () => jumpers()[0].xUm, 38_100], ['the grid menu', GRID, '100', () => q('[data-nudge-step]').textContent, '100 mil']] as const)(
    'drawn while somebody types in %s: the value is taken over and shown, the field keeps the focus and still listens', (_name, sel, text, stored, value) => {
      openWithPart(1440);
      click('[data-toggle-popover="grid"]');
      const field = halfTyped(sel, text);
      mod.onSectionChange!('board'); // draws everything
      const now = q(sel);
      expect([now === field, now === document.activeElement, now.value, stored()]).toEqual([false, true, text, value]);
      shown();
      const side = (): string => doc().parts.find((p) => p.footprintId === JUMPER)!.side;
      const before = side();
      click(FLIP);
      expect(side(), 'one listener, not two').not.toBe(before);
      type(sel, '50');
      enter();
      expect([q(sel).value, stored() === value]).toEqual(['50', false]);
    });
});

describe('#278 a list stays where it was scrolled to', () => {
  const scroll = (name: string): HTMLElement => q<HTMLElement>(`[data-scroll="${name}"]`);
  const openLayers = (): void => click('[data-toggle-popover="layers"]');

  it('the layers, after each tick and each button', () => {
    open();
    openLayers();
    for (const sel of ['[data-ov-toggle="pours"]', '[data-layer-vis]', '[data-silk-opt]', '[data-layer-preset="top"]']) {
      const list = scroll('layers');
      list.scrollTop = 90;
      click(sel);
      expect(scroll('layers') === list, `${sel} draws it anew`).toBe(false);
      expect(scroll('layers').scrollTop, sel).toBe(90);
    }
    openLayers();
    openLayers();
    expect(scroll('layers').scrollTop, 'closed and opened again').toBe(0);
  });

  it('the tools, upright and as a strip, the parts and the outline menu', () => {
    open();
    click('[data-toggle-outline-menu]');
    const lists = ['tools', 'parts', 'outline', 'zones'];
    const places = lists.map((_, i) => ({ scrollTop: 10 + i, scrollLeft: 20 + i }));
    lists.forEach((name, i) => Object.assign(scroll(name), places[i]));
    lateRedraw();
    expect(lists.map((name) => ({ scrollTop: scroll(name).scrollTop, scrollLeft: scroll(name).scrollLeft }))).toEqual(places);
  });

  it('the popover ends at the upper edge of the picture, and only what is in it scrolls; a sheet scrolls as a whole', () => {
    const anchor = 'html body div.shield-picture div.shield-popover-anchor';
    const body = 'div.shield-popover div.shield-pop-body';
    expect(valueAt(element(anchor), 'inset', 1024)).toBe('10px auto 10px 8px');
    expect(valueAt(element(`${anchor} ${body}`), 'overflow-y', 1024)).toBe('auto');
    expect(valueAt(element(`html body div.sheet-panel div.shield-sheet ${body}`), 'overflow-y', 390)).toBe('visible');
  });
});

describe('#139 the arrow keys in the fields of a graphic', () => {
  beforeEach(() => localStorage.removeItem(SHIELD_GRID_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(SHIELD_GRID_STORAGE_KEY));

  const H = '[data-gfx-height]';
  const STROKE = '[data-gfx-stroke]';
  const PLACES = [['inspector', 1440], ['sheet', 900]] as const;
  const graphic = () => state.shield!.graphics[0];
  const button = (label: string): HTMLElement => [...document.querySelectorAll<HTMLElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent)!.includes(label))!;

  /** Draws a graphic, which is selected then. Its card is in the inspector, below the desktop width in the sheet "Properties": returns where. */
  function openGraphic(unit: 'mil' | 'mm', kind: 'text' | 'wire' = 'text', width = 1440): '.shield-inspector ' | '.sheet ' {
    localStorage.setItem(SHIELD_GRID_STORAGE_KEY, JSON.stringify({ unit }));
    open(width);
    click(`[data-shield-rail-slot] [data-tool-mode="${kind}"]`);
    mouse({ x: 300, y: 300 });
    if (kind === 'wire') {
      mouse({ x: 400, y: 300 });
      key('Enter');
    }
    for (let i = 0; i < 2; i++) key('Escape'); // the text at the pointer, then the tool
    if (width >= 1024) return '.shield-inspector ';
    button('shield.touchActions').click();
    button('action.properties').click();
    return '.sheet ';
  }

  it.each(PLACES)('mil, in the %s: the steps are multiples of 5 and of 1', (_name, width) => {
    const at = openGraphic('mil', 'text', width);
    expect([arrows(at + H, '70', '↑↑'), graphic().heightUm]).toEqual([['75', '80'], 2032]);
    expect([arrows(at + H, '70', '↓↓'), graphic().heightUm]).toEqual([['65', '60'], 1524]);
    expect([arrows(at + STROKE, '11', '↑↑↓↓↓'), graphic().strokeWidthUm]).toEqual([['12', '13', '12', '11', '10'], 254]);
  });

  it.each(PLACES)('mm, in the %s: the steps are multiples of 0.1 and of 0.05', (_name, width) => {
    const at = openGraphic('mm', 'text', width);
    expect([arrows(at + H, '1.5', '↑↑↓↓↓'), graphic().heightUm]).toEqual([['1.6', '1.7', '1.6', '1.5', '1.4'], 1400]);
    expect([arrows(at + STROKE, '0.2', '↑↑↓↓↓'), graphic().strokeWidthUm]).toEqual([['0.25', '0.3', '0.25', '0.2', '0.15'], 150]);
  });

  it('from the sizes a new text has, the first key goes to the next multiple', () => {
    openGraphic('mil');
    expect([q(H).value, q(STROKE).value]).toEqual(['55.1', '7.9']);
    expect([arrows(H, null, '↑'), arrows(STROKE, null, '↑')]).toEqual([['60'], ['8']]);
    expect([arrows(H, '55.1', '↓'), arrows(STROKE, '7.9', '↓')]).toEqual([['55'], ['7']]);
  });

  it('mil: no stroke width on the way stops the key', () => {
    openGraphic('mil');
    // 5 mil are 127 µm, so the rounding to whole µm repeats after five steps
    expect(arrows(STROKE, '4', '↑'.repeat(16))).toEqual(Array.from({ length: 16 }, (_, i) => String(i + 5)));
    expect(arrows(STROKE, '20', '↓'.repeat(16))).toEqual(Array.from({ length: 16 }, (_, i) => String(19 - i)));
  });

  it.each([
    ['mil', H, '30', ['25', '20', '20'], 508, '25'],
    ['mil', STROKE, '6', ['5', '4', '4'], 102, '5'],
    ['mm', H, '0.6', ['0.5', '0.4', '0.4'], 400, '0.5'],
    ['mm', STROKE, '0.2', ['0.15', '0.1', '0.1'], 100, '0.15']
  ] as const)('%s, %s: the key stops at the lower limit and goes back up from there', (unit, sel, from, down, um, up) => {
    openGraphic(unit);
    expect(arrows(sel, from, '↓↓↓')).toEqual(down);
    expect(sel === H ? graphic().heightUm : graphic().strokeWidthUm).toBe(um);
    expect(arrows(sel, null, '↑')).toEqual([up]);
  });

  it('mil: the upper limit is 200 mm there too, no longer 200 mil', () => {
    openGraphic('mil');
    expect([arrows(H, '195', '↑↑'), arrows(STROKE, '199', '↑↑')]).toEqual([['200', '205'], ['200', '201']]);
    expect([arrows(H, '300', '↓'), arrows(STROKE, '250', '↓')], 'both went to 200').toEqual([['295'], ['249']]);
    expect([arrows(H, '7865', '↑↑↓'), arrows(STROKE, '7869', '↑↑↓')]).toEqual([['7870', '7870', '7865'], ['7870', '7870', '7869']]);
  });

  it('mm: the upper limit is a multiple of the step', () => {
    openGraphic('mm');
    expect([arrows(H, '199.9', '↑↑↓'), arrows(STROKE, '199.95', '↑↑↓')]).toEqual([['200', '200', '199.9'], ['200', '200', '199.95']]);
  });

  it.each([
    ['mil', H, '16', 406, '20', '16'],
    ['mil', H, '72.5', 1842, '75', '70'],
    ['mil', STROKE, '3.5', 89, '4', '3.5'],
    ['mil', STROKE, '7.4', 188, '8', '7'],
    ['mm', H, '1.43', 1430, '1.5', '1.4'],
    ['mm', STROKE, '0.08', 80, '0.1', '0.08'],
    ['mm', STROKE, '0.23', 230, '0.25', '0.2']
  ] as const)('%s, %s: %s can be typed, and no key moves it the wrong way', (unit, sel, text, um, up, down) => {
    openGraphic(unit);
    arrows(sel, text, '');
    expect([q(sel).value, sel === H ? graphic().heightUm : graphic().strokeWidthUm]).toEqual([text, um]);
    expect(arrows(sel, null, '↑')).toEqual([up]);
    expect(arrows(sel, text, '↓')).toEqual([down]);
  });

  it('less than 400 and 80 µm is raised to that, as before', () => {
    openGraphic('mil');
    arrows(H, '1', '');
    arrows(STROKE, '1', '');
    expect([graphic().heightUm, graphic().strokeWidthUm]).toEqual([400, 80]);
    expect([arrows(H, null, '↓'), arrows(H, null, '↑'), arrows(STROKE, null, '↓'), arrows(STROKE, null, '↑')]).toEqual([['15.7'], ['20'], ['3.1'], ['4']]);
  });

  it.each(PLACES)('a line, in the %s: its width makes the same steps, a height it has not', (_name, width) => {
    const at = openGraphic('mil', 'wire', width);
    expect([graphic().kind, document.querySelector(H)]).toEqual(['wire', null]);
    expect([arrows(at + STROKE, '11', '↑↑↓'), graphic().strokeWidthUm]).toEqual([['12', '13', '12'], 305]);
    expect(arrows(at + STROKE, '5', '↓↓')).toEqual(['4', '4']);
  });
});

describe('every number field: what is no input brings the stored value back', () => {
  const PLACES = [['desktop', 1440], ['sheet', 900]] as const;
  const buttonOf = (label: string): HTMLElement =>
    [...document.querySelectorAll<HTMLElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent)!.includes(label))!;
  const mobile = (): boolean => window.innerWidth < 1024;
  /** Opens the sheet that has the panel below the desktop width, and returns where the fields are. */
  const options = (): string => {
    if (!mobile()) return '.shield-options-bar ';
    click('[data-shield-sheet="options"]');
    return '.sheet ';
  };
  const grid = (): string => {
    click(mobile() ? '[data-shield-sheet="grid"]' : '[data-toggle-popover="grid"]');
    return mobile() ? '.sheet ' : '[data-shield-grid-dialog] ';
  };
  const properties = (): string => {
    if (!mobile()) return '.shield-inspector ';
    buttonOf('shield.touchActions').click();
    buttonOf('action.properties').click();
    return '.sheet ';
  };
  const tool = (id: string) => (): string => {
    closeSheet();
    click(`[data-shield-rail-slot] [data-tool-mode="${id}"]`);
    return options();
  };
  const outlineMenu = (): string => {
    const at = options();
    click(`${at}[data-toggle-outline-menu]`);
    return at;
  };
  const copperArea = (): string => {
    const at = tool('polygon')();
    const layer = q<HTMLSelectElement>(`${at}[data-draw-layer]`);
    layer.value = 'B.Cu';
    change(layer);
    return at;
  };
  const text = (): string => {
    click('[data-shield-rail-slot] [data-tool-mode="text"]');
    mouse({ x: 300, y: 300 });
    for (let i = 0; i < 2; i++) key('Escape'); // the text at the pointer, then the tool
    return properties();
  };
  const placed = (footprintId: string) => (): string => {
    if (mobile()) click('[data-toggle-bom]');
    place(footprintId);
    key('Escape');
    return properties();
  };
  /** `zero`: what is stored after `value` and then a typed 0. `steps`: of the preparation. `again`: draws the field anew from what is stored. */
  interface Field { name: string; sel: string; value: string; zero: string; steps: number; prepare: () => string; again?: () => string }
  const again = (id: string) => (): string => { tool('select')(); return id === 'polygon' ? copperArea() : tool(id)(); };
  const FIELDS: ReadonlyArray<Field> = [
    { name: 'corner radius', sel: '[data-outline-radius]', value: '3.5', zero: '0.0', steps: 0, prepare: outlineMenu },
    { name: 'track width', sel: '[data-opt-route-width-num]', value: '21', zero: '21', steps: 0, prepare: tool('route'), again: again('route') },
    { name: 'via drill', sel: '[data-opt-via-drill]', value: '21', zero: '21', steps: 0, prepare: tool('via'), again: again('via') },
    { name: 'via diameter', sel: '[data-opt-via-diam]', value: '41', zero: '41', steps: 0, prepare: tool('via'), again: again('via') },
    { name: 'line width', sel: '[data-draw-width]', value: '11', zero: '11', steps: 0, prepare: tool('wire'), again: again('wire') },
    { name: 'text height', sel: '[data-draw-text-h]', value: '71', zero: '71', steps: 0, prepare: tool('text'), again: again('text') },
    { name: 'text stroke width', sel: '[data-draw-text-sw]', value: '11', zero: '11', steps: 0, prepare: tool('text'), again: again('text') },
    { name: 'symbol size', sel: '[data-draw-svg-size]', value: '320', zero: '320', steps: 0, prepare: tool('svg'), again: again('svg') },
    { name: 'clearance of a copper area', sel: '[data-draw-zone-clr]', value: '21', zero: '21', steps: 0, prepare: copperArea, again: again('polygon') },
    { name: 'rank of a copper area', sel: '[data-draw-zone-rank]', value: '5', zero: '0', steps: 0, prepare: copperArea, again: again('polygon') },
    { name: 'grid', sel: '[data-grid-size-input]', value: '45', zero: '45', steps: 0, prepare: grid },
    { name: 'second grid', sel: '[data-grid-alt-input]', value: '15', zero: '15', steps: 0, prepare: grid },
    { name: 'height of a graphic', sel: '[data-gfx-height]', value: '71', zero: '71', steps: 1, prepare: text },
    { name: 'stroke width of a graphic', sel: '[data-gfx-stroke]', value: '11', zero: '11', steps: 1, prepare: text },
    { name: 'length of a standoff', sel: '[data-st-len-input]', value: '12', zero: '3', steps: 1, prepare: placed('Standoff') },
    { name: 'diameter of a hole', sel: '[data-mech-hole-diam]', value: '4.1', zero: '1.0', steps: 1, prepare: placed('MountingHole_M3') }
  ];
  const CASES = FIELDS.flatMap((field) => PLACES.map(([where, width]) => ({ ...field, where, width })));
  const stored = (): string => JSON.stringify([state.shield, localStorage.getItem(SHIELD_GRID_STORAGE_KEY)]);
  /** Undoes everything: how many steps there were. */
  function steps(): number {
    let n = 0;
    for (; mod.history!.canUndo(); n++) mod.history!.undo();
    return n;
  }
  /** Another field or list of the same panel. */
  function neighbour(at: string, sel: string): string {
    const other = [...document.querySelectorAll<HTMLElement>(`${at}select, ${at}input:not([type="checkbox"]):not([type="file"])`)].find((el) => !el.matches(sel))!;
    return `${at}[${other.getAttributeNames().find((n) => n.startsWith('data-'))}]`;
  }
  afterEach(() => { localStorage.removeItem(SHIELD_GRID_STORAGE_KEY); });

  it.each(CASES)('#145 $name, $where: Enter, Tab and a click bring the value back', async ({ sel, steps: before, width, prepare }) => {
    open(width);
    const at = prepare();
    const shown = q(at + sel).value;
    const project = stored();
    const next = neighbour(at, sel);
    expect(Number(shown), 'or the check below says nothing').toBeGreaterThanOrEqual(sel === '[data-draw-zone-rank]' ? 0 : 0.1);
    for (const how of ['Enter', 'Tab', 'click', 'Enter'] as const) {
      if (how === 'click') await typeAndClick(at + sel, '', next);
      else {
        type(at + sel, '');
        if (how === 'Enter') enter();
        else leaveTo(next, 'Tab');
      }
      expect([q(at + sel).value, stored() === project], how).toEqual([shown, true]);
      expect(document.activeElement === q(how === 'Enter' ? at + sel : next), `${how}: focus`).toBe(true);
    }
    lateRedraw();
    expect([q(at + sel).value, stored() === project]).toEqual([shown, true]);
    expect(steps()).toBe(before);
  });

  it.each(CASES)('#145 $name, $where: after another value it is that one, a typed 0 is read as before', ({ sel, value, zero, width, prepare, again }) => {
    open(width);
    let at = prepare();
    const first = q(at + sel).value;
    const put = (v: string): string => { type(at + sel, v); enter(); return q(at + sel).value; };
    const shown = put(value);
    expect([Number(shown), shown === first]).toEqual([Number(value), false]);
    const project = stored();
    expect([put(''), stored() === project]).toEqual([shown, true]);
    if (again) {
      at = again();
      expect(q(at + sel).value, 'what is stored').toBe(shown);
    }
    expect([put('0'), put('')]).toEqual([zero, zero]);
    if (again) at = again();
    expect(q(at + sel).value).toBe(zero);
  });

  it.each(CASES.filter((c) => c.zero === c.value))('#146 $name, $where: 0 and less is not taken', async ({ sel, value, steps: before, width, prepare }) => {
    open(width);
    const at = prepare();
    const shown = q(at + sel).value;
    const project = stored();
    const next = neighbour(at, sel);
    for (const how of ['Enter', 'Tab', 'click'] as const) {
      for (const text of ['0', '-5', '-0.1']) {
        if (how === 'click') await typeAndClick(at + sel, text, next);
        else {
          type(at + sel, text);
          if (how === 'Enter') enter();
          else leaveTo(next, 'Tab');
        }
        expect([q(at + sel).value, stored() === project], `${text}, ${how}`).toEqual([shown, true]);
        expect(document.activeElement === q(how === 'Enter' ? at + sel : next), `${text}, ${how}: focus`).toBe(true);
      }
    }
    type(at + sel, value);
    enter();
    expect(q(at + sel).value, 'the next number counts').toBe(value);
    type(at + sel, '0.5'); // less than the arrow keys reach, but more than 0
    enter();
    expect([value, '0']).not.toContain(q(at + sel).value);
    expect(steps(), 'a graphic: drawn, and the two numbers').toBe(before * 3);
  });

  it.each(PLACES)('#146 the text of a graphic, %s: emptied or only blanks', async (_where, width) => {
    open(width);
    const at = text();
    const sel = `${at}[data-gfx-text]`;
    const shown = q(sel).value;
    const project = stored();
    const next = `${at}[data-gfx-height]`;
    expect(shown).not.toBe('');
    for (const typed of ['', '   ']) {
      type(sel, typed);
      enter();
      expect([q(sel).value, document.activeElement === q(sel), stored() === project]).toEqual([shown, true, true]);
      type(sel, typed);
      leaveTo(next, 'Tab');
      expect([q(sel).value, document.activeElement === q(next)]).toEqual([shown, true]);
      await typeAndClick(sel, typed, next);
      expect([q(sel).value, document.activeElement === q(next), stored() === project]).toEqual([shown, true, true]);
    }
    type(sel, ` ${shown} `);
    enter();
    expect([q(sel).value, stored() === project], 'the same text').toEqual([shown, true]);
    type(sel, 'ABC');
    enter();
    expect([q(sel).value, state.shield!.graphics[0].text]).toEqual(['ABC', 'ABC']);
    expect(steps(), 'drawn, and ABC').toBe(2);
  });

  it.each(PLACES)('#146 the name of a part, %s: emptied it is the old one, the value may be empty', (_where, width) => {
    open(width);
    placed(JUMPER)();
    const at = tool('name')();
    const sel = `${at}[data-opt-meta-input]`;
    const name = q(sel).value;
    const part = () => state.shield!.parts.find((p) => p.footprintId === JUMPER)!;
    for (const typed of ['', '   ', ` ${name} `]) {
      type(sel, typed);
      enter();
      expect([q(sel).value, part().refDes, document.activeElement === q(sel)]).toEqual([name, name, true]);
      type(sel, typed);
      click(`${at}[data-opt-meta-apply]`);
      if (mobile()) options(); // the button closes the sheet
      expect([q(sel).value, part().refDes]).toEqual([name, name]);
    }
    type(sel, 'JP9');
    enter();
    expect([q(sel).value, part().refDes]).toEqual(['JP9', 'JP9']);
    tool('value')();
    type(sel, '');
    enter();
    expect([q(sel).value, part().valueLabel]).toEqual(['', '']);
    expect(steps(), 'placed, name, value').toBe(3);
  });

  const LIMITS = [['length of a standoff', '100', '40', '0', '3'], ['diameter of a hole', '100', '15.0', '0', '1.0'], ['height of a graphic', '1', '15.7', '2', '15.7'], ['stroke width of a graphic', '1', '3.1', '2', '3.1']] as const;
  const TWICE = LIMITS.flatMap(([name, a, first, b, second]) => PLACES.map(([where, width]) => ({ ...FIELDS.find((f) => f.name === name)!, where, width, a, first, b, second })));
  it.each(TWICE)('#146 $name, $where: the same result again is no step', ({ sel, width, prepare, a, first, b, second, value }) => {
    open(width);
    const at = prepare();
    const put = (v: string): string => { type(at + sel, v); enter(); return q(at + sel).value; };
    expect(put(a)).toBe(first);
    let project = stored();
    for (let i = 0; i < 3; i++) expect([put(a), stored() === project]).toEqual([first, true]);
    expect(put(b)).toBe(second);
    project = stored();
    for (let i = 0; i < 3; i++) expect([put(b), stored() === project]).toEqual([second, true]);
    expect(Number(put(value))).toBe(Number(value));
    expect(steps(), 'made, a, b if it is another one, value').toBe(first === second ? 3 : 4);
  });

  it('#146 a graphic goes to another layer also when it stays mirrored', () => {
    open();
    text();
    const layers = ['B.SilkS', 'B.Cu', 'F.Cu', 'F.SilkS'];
    for (const layer of layers) {
      const list = q<HTMLSelectElement>('[data-gfx-layer]');
      list.value = layer;
      expect(list.value, 'is in the list').toBe(layer);
      change(list);
      const { layer: now, mirror } = state.shield!.graphics[0];
      expect([now, mirror]).toEqual([layer, layer.startsWith('B.')]);
    }
    expect(steps()).toBe(1 + layers.length);
  });

  it('#146 the buttons of a standoff: what is already on is no step, everything else is one', () => {
    open();
    placed('Standoff')();
    const params = () => state.shield!.parts.at(-1)!;
    const before = stored();
    const NOW = ['[data-st-len-preset="11"]', '[data-st-form].btn-primary', '[data-st-gender].btn-primary', '[data-st-side].btn-primary'];
    for (const sel of [...NOW, ...NOW]) {
      click(sel);
      expect(stored() === before, sel).toBe(true);
    }
    const seen = [stored()];
    const CHANGES = ['[data-st-len-preset="20"]', '[data-st-gender="mf"]', '[data-st-flip-stud]', '[data-st-flip-stud]', '[data-st-form="round"]', '[data-st-side]:not(.btn-primary)', '[data-st-side]:not(.btn-primary)'];
    for (const sel of CHANGES) {
      click(sel);
      expect(stored() === seen.at(-1), sel).toBe(false);
      seen.push(stored());
    }
    for (const [sel, value] of [['[data-st-mat]', 'steel'], ['[data-st-thread]', 'M4']] as const) {
      q<HTMLSelectElement>(sel).value = value;
      change(q(sel));
      seen.push(stored());
    }
    click('[data-st-fasteners]');
    change(q('[data-st-fasteners]'));
    expect([params().standoff!.material, params().standoff!.thread, params().standoff!.lengthMm]).toEqual(['steel', 'M4', 20]);
    expect(steps(), 'placed, and one for each change').toBe(1 + CHANGES.length + 3);
  });
});
