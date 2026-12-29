// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Mouse and keyboard as the browser gets them from a person: a click of a script skips the pointer events, and a double click
// or a drag shows its faults only with real ones.
import { setTimeout as sleep } from 'node:timers/promises';
import { spotOn } from '../browser/spot.mjs';

/** The app ignores the click that follows a drag for this long (`CLICK_GUARD_MS`, compared in browser-flows.test.mjs). */
export const CLICK_GUARD_MS = 100;
const DRAG_STEPS = 8;

const MODIFIERS = { alt: 1, ctrl: 2, shift: 8 };
const modifiersOf = (held) => Object.entries(MODIFIERS).reduce((sum, [name, bit]) => sum + (held[name] ? bit : 0), 0);

const KEYS = {
  ArrowDown: 40, ArrowUp: 38, Backspace: 8, Delete: 46, Enter: 13, Escape: 27, Tab: 9
};
function keyInfo(key) {
  if (KEYS[key]) return { key, code: key, windowsVirtualKeyCode: KEYS[key] };
  if (/^[a-z]$/.test(key)) return { key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) };
  throw new Error(`unknown key ${key}`);
}

export class User {
  /** `untilIdle` runs after everything the user does, so the next step meets a finished page. */
  constructor(page, untilIdle) {
    this.page = page;
    this.untilIdle = untilIdle;
  }

  /** A selector becomes the spot where the element is on top, `{ x, y }` stays what it is. */
  spot(target, opts) {
    return typeof target === 'string' ? spotOn(this.page, target, opts) : target;
  }

  mouse(type, { x, y }, { held = {}, down = false, clickCount = 1 } = {}) {
    const moves = type === 'mouseMoved';
    return this.page.send('Input.dispatchMouseEvent', {
      type, x, y, modifiers: modifiersOf(held), pointerType: 'mouse',
      button: moves && !down ? 'none' : 'left', buttons: down ? 1 : 0, clickCount: moves ? 0 : clickCount
    });
  }

  async hover(target) {
    await this.mouse('mouseMoved', await this.spot(target));
    await this.untilIdle();
  }

  async click(target, held = {}) {
    const at = await this.spot(target);
    await this.mouse('mouseMoved', at, { held });
    await this.mouse('mousePressed', at, { held, down: true });
    await this.mouse('mouseReleased', at, { held });
    await this.untilIdle();
  }

  async doubleClick(target) {
    const at = await this.spot(target);
    await this.mouse('mouseMoved', at);
    for (const clickCount of [1, 2]) {
      await this.mouse('mousePressed', at, { down: true, clickCount });
      await this.mouse('mouseReleased', at, { clickCount });
    }
    await this.untilIdle();
  }

  /** Presses the button at `from` and pulls to `to`; the button stays down until `drop()`. */
  async pull(from, to, held = {}) {
    await this.mouse('mouseMoved', from, { held });
    await this.mouse('mousePressed', from, { held, down: true });
    this.pulling = { from, held };
    await this.pullOn(to);
  }

  /** Goes on to another point while the button is down. */
  async pullOn(to) {
    const { from, held } = this.pulling;
    for (let i = 1; i <= DRAG_STEPS; i++) {
      const at = { x: from.x + ((to.x - from.x) * i) / DRAG_STEPS, y: from.y + ((to.y - from.y) * i) / DRAG_STEPS };
      await this.mouse('mouseMoved', at, { held, down: true });
    }
    this.pulling = { from: to, held };
    await this.untilIdle();
  }

  async drop() {
    const { from: at, held } = this.pulling;
    this.pulling = null;
    await this.mouse('mouseReleased', at, { held });
    await sleep(CLICK_GUARD_MS);
    await this.untilIdle();
  }

  /** Lets go and clicks somewhere else before the app had time for anything. */
  async dropAndClickAtOnce(target) {
    const { from: at, held } = this.pulling;
    this.pulling = null;
    await this.mouse('mouseReleased', at, { held });
    await this.click(target);
  }

  async drag(from, to, held = {}) {
    await this.pull(from, to, held);
    await this.drop();
  }

  async press(key, held = {}) {
    const info = { ...keyInfo(key), modifiers: modifiersOf(held) };
    const types = /^[a-z]$/.test(key) && !held.ctrl && !held.alt;
    await this.page.send('Input.dispatchKeyEvent', { type: types ? 'keyDown' : 'rawKeyDown', ...info, ...(types ? { text: key } : {}) });
    await this.page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...info });
    await this.untilIdle();
  }

  async type(text) {
    for (const char of text) {
      await this.page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: char, text: char, unmodifiedText: char });
      await this.page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: char });
    }
    await this.untilIdle();
  }
}
