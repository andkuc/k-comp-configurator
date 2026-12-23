// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #94 Send bar above the on-screen keyboard (MF-22), with a mocked `visualViewport`: jsdom has none, and desktop browsers
// never shrink theirs for a keyboard. The behaviour of a real keyboard is checked on a device (concept §11).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deviceSession } from '../services';
import { getCoveredHeightBelow, onVisualViewportChange } from '../ui/layout/viewport';
import { initWorkspaceShell, resetWorkspaceShell, setActiveWorkspace } from '../workspaces';
import { createSendBarKeyboard } from '../workspaces/views/device/device-send-keyboard';
import { element, valueAt } from './helpers/css-cascade';
import { resetArchEnv } from './helpers/test-env';

const WINDOW_H = 800;
class FakeVisualViewport extends EventTarget {
  offsetTop = 0;
  height = WINDOW_H;
  scale = 1;
  listeners = 0;
  override addEventListener(...args: Parameters<EventTarget['addEventListener']>): void {
    this.listeners++;
    super.addEventListener(...args);
  }
  override removeEventListener(...args: Parameters<EventTarget['removeEventListener']>): void {
    this.listeners--;
    super.removeEventListener(...args);
  }
  change(next: Partial<Pick<FakeVisualViewport, 'offsetTop' | 'height' | 'scale'>>): void {
    Object.assign(this, next);
    this.dispatchEvent(new Event('resize'));
  }
}
let vv: FakeVisualViewport;

beforeEach(() => {
  vv = new FakeVisualViewport();
  vi.stubGlobal('visualViewport', vv);
  vi.stubGlobal('innerHeight', WINDOW_H);
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('#94 covered height', () => {
  it('counts from the lower edge of the visible area, also when the browser has panned the page', () => {
    vv.height = 500;
    expect([getCoveredHeightBelow(780), getCoveredHeightBelow(500), getCoveredHeightBelow(300)]).toEqual([280, 0, 0]);
    vv.offsetTop = 100;
    expect(getCoveredHeightBelow(780)).toBe(180);
  });

  it('is 0 without a keyboard: browser bars, page zoom, and engines without visualViewport', () => {
    vv.height = WINDOW_H - 50;
    expect(getCoveredHeightBelow(WINDOW_H)).toBe(0);
    Object.assign(vv, { height: 400, scale: 2 });
    expect(getCoveredHeightBelow(WINDOW_H)).toBe(0);
    vi.stubGlobal('visualViewport', undefined);
    expect(getCoveredHeightBelow(WINDOW_H)).toBe(0);
    expect(() => onVisualViewportChange(() => {})()).not.toThrow();
  });
});

describe('#94 send bar', () => {
  const NAV_H = 60;
  let form: HTMLFormElement;
  let input: HTMLInputElement;
  let scroller: HTMLElement;
  /** How far the log above the bar can still shrink; the rest of a margin makes the page longer. */
  let logRoom: number;
  const onLifted = vi.fn();
  let bar: ReturnType<typeof createSendBarKeyboard>;
  const lift = (): number => parseFloat(form.style.marginBottom || '0');

  beforeEach(() => {
    document.body.innerHTML = `<main><form><input type="text"><button type="submit">Send</button></form></main><input id="other">`;
    scroller = document.querySelector('main')!;
    form = document.querySelector('form')!;
    input = form.querySelector('input')!;
    logRoom = Infinity;
    form.getBoundingClientRect = () => ({ bottom: WINDOW_H - NAV_H - Math.min(lift(), logRoom) - scroller.scrollTop }) as DOMRect;
    onLifted.mockClear();
    bar = createSendBarKeyboard({ getScroller: () => scroller, onLifted });
    bar.bind(form);
  });

  it('sits right above the keyboard while it is open and drops back when it closes', () => {
    input.focus();
    expect(lift()).toBe(0);
    vv.change({ height: 500 });
    expect(form.getBoundingClientRect().bottom).toBe(500);
    vv.change({ height: 460 });
    expect(form.getBoundingClientRect().bottom, 'the suggestion row opened').toBe(460);
    expect(onLifted).toHaveBeenCalledTimes(2);
    vv.change({ height: WINDOW_H });
    expect(lift()).toBe(0);
    expect(onLifted, 'the log scrolls to its newest line after every change').toHaveBeenCalledTimes(3);
  });

  it('scrolls the page for what a small log cannot give', () => {
    logRoom = 100;
    input.focus();
    vv.change({ height: 500 });
    expect(form.getBoundingClientRect().bottom).toBe(500);
    expect(scroller.scrollTop).toBe(140);
    onLifted.mockClear();
    vv.change({ height: 500 });
    expect([lift(), scroller.scrollTop], 'the same keyboard again changes nothing').toEqual([240, 140]);
    expect(onLifted, 'but the log lost its scroll position while it was measured').toHaveBeenCalledTimes(1);
  });

  it('starts from the top of the page, so an already scrolled page gives the same place', () => {
    logRoom = 100;
    scroller.scrollTop = 90;
    input.focus();
    vv.change({ height: 500 });
    expect([lift(), form.getBoundingClientRect().bottom]).toEqual([240, 500]);
  });

  it('ignores the keyboard of another input, and keeps its place until the keyboard has closed', () => {
    document.getElementById('other')!.focus();
    vv.change({ height: 500 });
    expect(lift()).toBe(0);
    input.focus();
    expect(lift(), 'the keyboard is already open').toBe(240);
    input.blur();
    expect(lift(), 'not under the finger that taps Send').toBe(240);
    vv.change({ height: WINDOW_H });
    expect(lift()).toBe(0);
  });

  it('keeps the keyboard open when Send is tapped, and leaves the button alone otherwise', () => {
    const press = (): boolean => form.querySelector('button')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(press(), 'no keyboard: the default stays').toBe(true);
    input.focus();
    vv.change({ height: 500 });
    expect(press()).toBe(false);
  });

  it('lets go of the window on a new bar and on unmount', () => {
    input.focus();
    vv.change({ height: 500 });
    bar.bind(form);
    expect(vv.listeners).toBe(2);
    bar.unmount();
    expect([vv.listeners, lift()]).toEqual([0, 0]);
  });
});

describe('#94 send bar in the Device workspace', () => {
  afterEach(async () => {
    await deviceSession.resetForTests();
    resetWorkspaceShell();
  });

  it('is lifted by the page itself, offers a Send key, does not correct commands, and unbinds on leaving', async () => {
    resetArchEnv('kcomp-v2');
    initWorkspaceShell();
    setActiveWorkspace('device');
    const form = document.querySelector<HTMLFormElement>('#devSendForm')!;
    const input = form.querySelector<HTMLInputElement>('#devSendInput')!;
    expect(['enterkeyhint', 'autocapitalize', 'autocorrect', 'spellcheck'].map((a) => input.getAttribute(a))).toEqual(['send', 'off', 'off', 'false']);
    form.getBoundingClientRect = () => ({ bottom: 740 - parseFloat(form.style.marginBottom || '0') }) as DOMRect;
    input.disabled = false;
    input.focus();
    vv.change({ height: 500 });
    expect(form.style.marginBottom).toBe('240px');
    const card = form.closest('.dev-monitor-card')!;
    expect(card.classList.contains('is-typing')).toBe(true);
    expect(card.querySelector('.dev-telemetry-strip')).not.toBeNull();
    const strip = (cls: string): string | null => valueAt(element(`div.dev-monitor-card${cls} div.dev-telemetry-strip`), 'display', 390);
    expect([strip('.is-typing') === 'none', strip('') === 'none'], 'nothing above the bar changes its height while typing').toEqual([true, false]);
    setActiveWorkspace('hardware');
    expect(vv.listeners).toBe(0);
  });
});
