// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #97 `title` tooltips by touch: holding a control explains it without triggering it, a tap is enough where nothing else happens.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GESTURE_DEFAULTS } from '../ui/input/gestures';
import { bindTitleTips } from '../ui/input/title-tips';

const HOLD = GESTURE_DEFAULTS.longPressMs;
const byId = (id: string): HTMLElement => document.getElementById(id)!;
const tip = (): HTMLElement => document.querySelector<HTMLElement>('.title-tip')!;
/** The text on the screen, or null. */
const shown = (): string | null => (tip().classList.contains('hidden') ? null : tip().textContent);

function fire(type: string, el: Element, { x = 10, y = 10, pointerType = 'touch', isPrimary = true, detail = 1 } = {}): MouseEvent {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, detail });
  Object.assign(ev, { pointerId: 1, pointerType, isPrimary });
  el.dispatchEvent(ev);
  return ev;
}
function tap(el: Element): void {
  fire('pointerdown', el);
  fire('pointerup', el);
  fire('click', el);
}

let unbind: () => void;
const clicked = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML =
    '<button id="btn" title="Undo"><span id="icon">u</span></button><button id="off" title="Locked: no board" disabled>x</button>' +
    '<span id="badge" title="Two warnings">2</span><div id="row" class="is-clickable" title="Opens">row</div>' +
    '<div title="Card"><input id="field"><button id="inner">plain</button></div><p id="plain">text</p><div tabindex="-1" id="box"><i id="mark" title="Mark">m</i></div>' +
    '<div tabindex="0" class="dialog-body"><i id="inDialog" title="In a dialog">d</i></div>';
  clicked.mockClear();
  document.body.addEventListener('click', clicked);
  unbind = bindTitleTips();
});
afterEach(() => {
  unbind();
  document.body.removeEventListener('click', clicked);
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('#97 title tooltips by touch', () => {
  it('holding a button shows its text; the release does not press it', () => {
    fire('pointerdown', byId('icon'));
    vi.advanceTimersByTime(HOLD - 1);
    expect(shown()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(shown()).toBe('Undo');
    expect(fire('contextmenu', byId('icon')).defaultPrevented).toBe(true);
    fire('pointerup', byId('icon'));
    fire('click', byId('icon'));
    expect(clicked).not.toHaveBeenCalled();
    expect(shown(), 'stays to be read').toBe('Undo');
    tap(byId('btn'));
    expect(clicked, 'the next tap works as always').toHaveBeenCalledTimes(1);
    expect(shown()).toBeNull();
  });

  it('a short tap presses a control and shows nothing', () => {
    for (const id of ['btn', 'row']) {
      tap(byId(id));
      expect(shown(), id).toBeNull();
    }
    expect(clicked).toHaveBeenCalledTimes(2);
  });

  it('a tap explains a badge and a locked button', () => {
    for (const [id, text] of [['badge', 'Two warnings'], ['off', 'Locked: no board'], ['mark', 'Mark'], ['inDialog', 'In a dialog']]) {
      tap(byId(id));
      expect(shown(), id).toBe(text);
    }
  });

  it('mouse, pen, a second finger and things without a title are left alone', () => {
    fire('pointerdown', byId('btn'), { pointerType: 'mouse' });
    fire('pointerdown', byId('btn'), { pointerType: 'pen' });
    fire('pointerdown', byId('btn'), { isPrimary: false });
    fire('pointerdown', byId('plain'));
    vi.advanceTimersByTime(HOLD);
    expect(shown()).toBeNull();
    expect(fire('contextmenu', byId('btn')).defaultPrevented).toBe(false);
  });

  it('a text field keeps its long press for the selection', () => {
    fire('pointerdown', byId('field'));
    vi.advanceTimersByTime(HOLD);
    expect(shown()).toBeNull();
  });

  it('moving on or scrolling is no hold', () => {
    fire('pointerdown', byId('btn'));
    fire('pointermove', byId('btn'), { x: 10 + GESTURE_DEFAULTS.longPressSlopPx + 1 });
    vi.advanceTimersByTime(HOLD);
    expect(shown()).toBeNull();
    fire('pointerdown', byId('btn'));
    fire('pointercancel', byId('btn'));
    vi.advanceTimersByTime(HOLD);
    expect(shown()).toBeNull();
  });

  it('does not swallow a key press after a hold whose click never came', () => {
    fire('pointerdown', byId('btn'));
    vi.advanceTimersByTime(HOLD);
    fire('click', byId('btn'), { detail: 0 });
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('goes away on scroll, key and resize, and is hidden from screen readers', () => {
    expect(tip().getAttribute('aria-hidden')).toBe('true');
    for (const leave of [
      () => document.dispatchEvent(new Event('scroll')),
      () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })),
      () => window.dispatchEvent(new Event('resize'))
    ]) {
      tap(byId('badge'));
      expect(shown()).not.toBeNull();
      leave();
      expect(shown()).toBeNull();
    }
  });

  it('shows the text as text, and removes itself when unbound', () => {
    byId('badge').title = '<b>5 V</b>';
    tap(byId('badge'));
    expect(shown()).toBe('<b>5 V</b>');
    unbind();
    expect(document.querySelector('.title-tip')).toBeNull();
  });
});
