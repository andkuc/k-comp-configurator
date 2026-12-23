// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #94 Screen wake lock: when it is wanted, its life cycle around hidden pages, slow answers and refusals, and the
// binding to the real session, page visibility and the window.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWakeLock, deviceSession, needsWakeLock, type DeviceSessionSnapshot, type WakeLockSentinelLike } from '../services';
import { bindDeviceWakeLock } from '../ui/wake-lock-binding';

/** Stands in for `navigator.wakeLock`: every request stays open until the test answers it. */
function fakeWakeLock() {
  const open: Array<{ grant(): FakeLock; refuse(): void }> = [];
  const locks: FakeLock[] = [];
  const request = vi.fn(() => new Promise<WakeLockSentinelLike>((resolve, reject) => {
    open.push({
      grant: () => {
        const lock = fakeLock();
        locks.push(lock);
        resolve(lock);
        return lock;
      },
      refuse: () => reject(new DOMException('battery saver', 'NotAllowedError'))
    });
  }));
  return { request, open, locks };
}
type FakeLock = WakeLockSentinelLike & { release: ReturnType<typeof vi.fn<() => Promise<void>>>; dropByBrowser(): void };
function fakeLock(): FakeLock {
  const listeners: Array<() => void> = [];
  const fire = (): void => listeners.splice(0).forEach((l) => l());
  return {
    release: vi.fn<() => Promise<void>>(async () => fire()),
    addEventListener: (_type, listener) => { listeners.push(listener); },
    dropByBrowser: fire
  };
}
const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('#94 when the screen has to stay on', () => {
  const snap = (over: Partial<DeviceSessionSnapshot>) => needsWakeLock({ flashActive: false, portState: 'idle', mode: 'web-serial', ...over } as DeviceSessionSnapshot);

  it('while flashing and while monitoring a real board, not for the Demo Stream or an idle page', () => {
    expect(snap({ flashActive: true })).toBe(true);
    expect(snap({ flashActive: true, mode: 'simulator' })).toBe(true);
    expect(snap({ portState: 'monitoring' })).toBe(true);
    expect(snap({ portState: 'monitoring', mode: 'simulator' })).toBe(false);
    expect(snap({})).toBe(false);
  });
});

describe('#94 wake lock life cycle', () => {
  function setup() {
    const api = fakeWakeLock();
    const page = { visible: true };
    const lock = createWakeLock({ isVisible: () => page.visible, request: api.request });
    const show = (visible: boolean): void => {
      page.visible = visible;
      lock.onVisibilityChange();
    };
    return { ...api, lock, show };
  }

  it('asks once, holds, and releases', async () => {
    const { lock, request, open } = setup();
    lock.setWanted(true);
    lock.setWanted(true);
    expect(request).toHaveBeenCalledTimes(1);
    const sentinel = open[0].grant();
    await settle();
    expect(lock.isHeld()).toBe(true);
    lock.setWanted(false);
    expect([lock.isHeld(), sentinel.release.mock.calls.length]).toEqual([false, 1]);
  });

  it('takes it again when the page is back after the browser dropped it', async () => {
    const { lock, show, request, open } = setup();
    lock.setWanted(true);
    const first = open[0].grant();
    await settle();
    first.dropByBrowser();
    show(false);
    expect([lock.isHeld(), request.mock.calls.length]).toEqual([false, 1]);
    show(true);
    open[1].grant();
    await settle();
    expect([lock.isHeld(), request.mock.calls.length]).toEqual([true, 2]);
  });

  it('never asks from a hidden page, but remembers that it is wanted', () => {
    const { lock, show, request } = setup();
    show(false);
    lock.setWanted(true);
    expect(request).not.toHaveBeenCalled();
    show(true);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('gives a lock back that arrives after the work is done', async () => {
    const { lock, open } = setup();
    lock.setWanted(true);
    lock.setWanted(false);
    const late = open[0].grant();
    await settle();
    expect([lock.isHeld(), late.release.mock.calls.length]).toEqual([false, 1]);
  });

  it('accepts a refusal without asking in a loop; the next occasion tries again', async () => {
    const { lock, show, request, open } = setup();
    lock.setWanted(true);
    open[0].refuse();
    await settle();
    lock.setWanted(true);
    expect([lock.isHeld(), request.mock.calls.length]).toEqual([false, 1]);
    show(true);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('does nothing in a browser without the API', async () => {
    expect('wakeLock' in navigator).toBe(false);
    const lock = createWakeLock({ isVisible: () => true });
    lock.setWanted(true);
    await settle();
    expect(lock.isHeld()).toBe(false);
  });
});

describe('#94 wake lock of the app', () => {
  const api = { current: fakeWakeLock() };
  let unbind = (): void => {};
  let visibility: DocumentVisibilityState = 'visible';

  function open(width: number, finePointer: boolean): void {
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('matchMedia', (media: string) => {
      const max = /max-width: (\d+)px/.exec(media);
      const matches = max ? width <= Number(max[1]) && !/max-height/.test(media) : finePointer;
      return { media, matches, addEventListener() {}, removeEventListener() {} };
    });
    unbind = bindDeviceWakeLock();
  }
  const flash = (run: () => Promise<void>): Promise<void> => deviceSession.runExternalFlash(run);

  beforeEach(async () => {
    await deviceSession.resetForTests();
    api.current = fakeWakeLock();
    visibility = 'visible';
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: api.current.request } });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  });
  afterEach(async () => {
    unbind();
    await deviceSession.resetForTests();
    delete (navigator as unknown as Record<string, unknown>).wakeLock;
    delete (document as unknown as Record<string, unknown>).visibilityState;
    vi.unstubAllGlobals();
  });

  it('holds the lock for exactly as long as an upload runs, over a trip to another app', async () => {
    open(390, false);
    let finish = (): void => {};
    const upload = flash(() => new Promise<void>((resolve) => { finish = resolve; }));
    await settle();
    expect(api.current.request).toHaveBeenCalledTimes(1);
    api.current.open[0].grant();
    await settle();
    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(api.current.request).toHaveBeenCalledTimes(2);
    const second = api.current.open[1].grant();
    await settle();
    expect(second.release).not.toHaveBeenCalled();
    finish();
    await upload;
    await settle();
    expect(second.release).toHaveBeenCalledTimes(1);
  });

  it('leaves the Demo Stream alone', async () => {
    open(390, false);
    await deviceSession.connectSimulator(() => ({ boardName: 'Board', boardShortName: 'Board', mcu: 'atmega328p', activeCompIds: [], onboardIds: [] }));
    expect(deviceSession.getSnapshot().portState).toBe('monitoring');
    expect(api.current.request).not.toHaveBeenCalled();
  });

  it('stays off on a desktop with a mouse, but works on a tablet of the same width', async () => {
    open(1280, true);
    await flash(async () => {});
    expect(api.current.request).not.toHaveBeenCalled();
    unbind();
    open(1280, false);
    await flash(async () => {});
    expect(api.current.request).toHaveBeenCalledTimes(1);
  });
});
