// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #88 / #92 Viewport service: size classes, answers and change events from a mocked matchMedia, the innerWidth fallback without it
// (jsdom), and the single-panel policy that turns the core's domain events into mobile view reactions.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addComponent, getCompDef, getDisplayLabel } from '../core/hardware';
import { loadPreset } from '../core/persistence';
import { state } from '../core/state';
import { t } from '../i18n';
import { appBus } from '../store/bus';
import { uiSessionStore } from '../store/ui-session';
import { setMobileView } from '../ui/dom-utils';
import { COMPACT_MAX_PX, MEDIUM_MAX_PX, PIN_LEGEND_COMPACT_MAX_PX, type SizeClass } from '../ui/layout/breakpoints';
import { bindMobileViewPolicy, handleInstanceAdded } from '../ui/layout/mobile-view';
import {
  getSizeClass,
  getViewportWidth,
  hasFinePointer,
  hasTouchPointer,
  isMobileShell,
  isPinLegendCompactViewport,
  matchesViewport,
  onLayoutChange,
  onSizeClassChange,
  onViewportChange,
  usesTouchSizes
} from '../ui/layout/viewport';
import { resetArchEnv } from './helpers/test-env';

type ChangeListener = (e: MediaQueryListEvent) => void;

/** A matchMedia stand-in that evaluates max-width / max-height and `(any-pointer: fine)` against a settable screen. */
function installMatchMedia(initial: { width: number; height?: number; finePointer: boolean; coarse?: 'main' | 'extra' }) {
  const screen = { height: 768, coarse: undefined as 'main' | 'extra' | undefined, ...initial };
  const queries: string[] = [];
  const lists: Array<{ media: string; listeners: Set<ChangeListener>; last: boolean }> = [];
  const evaluate = (media: string): boolean => {
    const max = /^\(max-width: (\d+)px\)(?: and \(max-height: (\d+)px\))?$/.exec(media);
    if (max) return screen.width <= Number(max[1]) && screen.height <= Number(max[2] ?? Infinity);
    if (media === '(any-pointer: fine)') return screen.finePointer;
    if (media === '(pointer: coarse)') return screen.coarse === 'main';
    if (media === '(any-pointer: coarse)') return screen.coarse !== undefined;
    throw new Error(`unexpected media query ${media}`);
  };
  vi.stubGlobal('matchMedia', (media: string) => {
    queries.push(media);
    const entry = { media, listeners: new Set<ChangeListener>(), last: evaluate(media) };
    lists.push(entry);
    return {
      media,
      get matches() { return evaluate(media); },
      addEventListener: (_type: 'change', fn: ChangeListener) => entry.listeners.add(fn),
      removeEventListener: (_type: 'change', fn: ChangeListener) => entry.listeners.delete(fn)
    } as unknown as MediaQueryList;
  });
  return {
    queries,
    listenerCount: () => lists.reduce((n, l) => n + l.listeners.size, 0),
    /** Changes the screen and fires `change` on every list whose answer flipped, like a browser. */
    set(next: Partial<typeof screen>): void {
      Object.assign(screen, next);
      for (const l of lists) {
        const now = evaluate(l.media);
        if (now === l.last) continue;
        l.last = now;
        for (const fn of Array.from(l.listeners)) fn({ matches: now, media: l.media } as MediaQueryListEvent);
      }
    }
  };
}

function setInnerWidth(px: number): void {
  vi.stubGlobal('innerWidth', px);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('#88 viewport service with matchMedia', () => {
  it('answers from the media queries, not from window.innerWidth', () => {
    setInnerWidth(1440);
    const mm = installMatchMedia({ width: 390, finePointer: false });
    expect(getSizeClass()).toBe('compact');
    expect(isMobileShell()).toBe(true);
    expect(isPinLegendCompactViewport()).toBe(true);
    expect(hasFinePointer()).toBe(false);
    expect(mm.queries).toEqual([`(max-width: ${COMPACT_MAX_PX}px)`, `(max-width: ${MEDIUM_MAX_PX}px)`, `(max-width: ${PIN_LEGEND_COMPACT_MAX_PX}px)`, '(any-pointer: fine)']);
  });

  it('splits the size classes at 599 / 600 and 1023 / 1024 px, read live on every call', () => {
    const mm = installMatchMedia({ width: 360, finePointer: true });
    const at = (width: number): [SizeClass, boolean] => { mm.set({ width }); return [getSizeClass(), isMobileShell()]; };
    expect([360, 599].map(at)).toEqual([['compact', true], ['compact', true]]);
    expect([600, 960, 1023].map(at)).toEqual([['medium', true], ['medium', true], ['medium', true]]);
    expect([1024, 1440].map(at)).toEqual([['expanded', false], ['expanded', false]]);
  });

  it('calls a window short up to 500 px of height, but never a desktop-wide one', () => {
    const mm = installMatchMedia({ width: 844, height: 390, finePointer: false });
    const shortAt = (width: number, height: number): boolean => { mm.set({ width, height }); return matchesViewport('short'); };
    expect([shortAt(844, 390), shortAt(844, 500), shortAt(1023, 500)]).toEqual([true, true, true]);
    expect([shortAt(844, 501), shortAt(390, 844), shortAt(1024, 390)]).toEqual([false, false, false]);
  });

  it('keeps the pin legend threshold at 1280 px (inclusive)', () => {
    const mm = installMatchMedia({ width: 1024, finePointer: true });
    expect(isPinLegendCompactViewport()).toBe(true);
    mm.set({ width: 1280 });
    expect(isPinLegendCompactViewport()).toBe(true);
    mm.set({ width: 1281 });
    expect(isPinLegendCompactViewport()).toBe(false);
    expect(hasFinePointer()).toBe(true);
  });

  it('reports a change only when the answer flips, and unsubscribes cleanly', () => {
    const mm = installMatchMedia({ width: 1024, finePointer: true });
    const seen: boolean[] = [];
    const off = onViewportChange('mobileShell', (m) => seen.push(m));
    mm.set({ width: 900 });
    mm.set({ width: 800 });
    mm.set({ width: 1100 });
    expect(seen).toEqual([true, false]);
    expect(mm.listenerCount()).toBe(1);
    off();
    expect(mm.listenerCount()).toBe(0);
    mm.set({ width: 700 });
    expect(seen).toEqual([true, false]);
  });

  it('reports each size class once, also when a rotation or a resize skips medium', () => {
    const mm = installMatchMedia({ width: 390, finePointer: true });
    const seen: SizeClass[] = [];
    const before: SizeClass[] = [];
    const off = onSizeClassChange((size, previous) => { seen.push(size); before.push(previous); });
    mm.set({ width: 844 });
    mm.set({ width: 900 });
    mm.set({ width: 390 });
    mm.set({ width: 1280 });
    mm.set({ width: 700 });
    expect(seen).toEqual(['medium', 'compact', 'expanded', 'medium']);
    expect(before).toEqual(['compact', 'medium', 'compact', 'expanded']);
    off();
    expect(mm.listenerCount()).toBe(0);
  });

  it('reports a new layout for a turned device or a new size class, once each, but not for a lower window (#97)', () => {
    const mm = installMatchMedia({ width: 390, height: 844, finePointer: false });
    const turn = (width: number, height: number): void => {
      setInnerWidth(width);
      vi.stubGlobal('innerHeight', height);
      mm.set({ width, height });
      window.dispatchEvent(new Event('resize'));
    };
    turn(390, 844);
    const seen = vi.fn();
    const off = onLayoutChange(seen);
    turn(844, 390); // phone: new size class and new orientation
    expect(seen).toHaveBeenCalledTimes(1);
    turn(820, 390);
    expect(seen, 'same class, same orientation').toHaveBeenCalledTimes(1);
    turn(820, 1000);
    expect(seen, 'only the height changed').toHaveBeenCalledTimes(1);
    turn(1000, 820); // tablet: turned within one size class
    expect(seen).toHaveBeenCalledTimes(2);
    off();
    turn(390, 844);
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it('follows a pointer change separately from the width', () => {
    const mm = installMatchMedia({ width: 1024, finePointer: true });
    const pointer: boolean[] = [];
    const width: boolean[] = [];
    onViewportChange('finePointer', (m) => pointer.push(m));
    onViewportChange('compact', (m) => width.push(m));
    mm.set({ finePointer: false });
    expect(pointer).toEqual([false]);
    expect(width).toEqual([]);
  });
});

describe('#95 touch sizes and touch help', () => {
  it('sizes for a finger below 1024 px, above it only where touch is the main input; help wherever touch is possible', () => {
    const ask = (width: number, coarse?: 'main' | 'extra'): boolean[] => {
      installMatchMedia({ width, finePointer: coarse !== 'main', coarse });
      return [usesTouchSizes(), hasTouchPointer()];
    };
    expect(ask(390)).toEqual([true, false]);
    expect(ask(1440)).toEqual([false, false]); // desktop with a mouse: as before
    expect(ask(1440, 'extra')).toEqual([false, true]); // laptop with a touch screen
    expect(ask(1180, 'main')).toEqual([true, true]); // tablet in landscape
  });
});

describe('#88 viewport service without matchMedia (jsdom fallback)', () => {
  beforeEach(() => vi.stubGlobal('matchMedia', undefined));

  it('compares window.innerWidth with the same thresholds and assumes a fine pointer', () => {
    const sizes = [599, 600, 1023, 1024].map((px) => { setInnerWidth(px); return getSizeClass(); });
    expect(sizes).toEqual(['compact', 'medium', 'medium', 'expanded']);
    expect(isPinLegendCompactViewport()).toBe(true);
    setInnerWidth(1281);
    expect(isPinLegendCompactViewport()).toBe(false);
    expect(hasFinePointer()).toBe(true);
    expect([usesTouchSizes(), hasTouchPointer()]).toEqual([false, false]);
    expect(getViewportWidth()).toBe(1281);
    setInnerWidth(844);
    vi.stubGlobal('innerHeight', 390);
    expect(matchesViewport('short')).toBe(true);
    vi.stubGlobal('innerHeight', 501);
    expect(matchesViewport('short')).toBe(false);
  });

  it('turns resize events into change events that fire only when the threshold is crossed', () => {
    setInnerWidth(1200);
    const seen: boolean[] = [];
    const off = onViewportChange('mobileShell', (m) => seen.push(m));
    const resizeTo = (px: number): void => {
      setInnerWidth(px);
      window.dispatchEvent(new Event('resize'));
    };
    resizeTo(1100);
    resizeTo(1023);
    resizeTo(700);
    resizeTo(1024);
    expect(seen).toEqual([true, false]);
    off();
    resizeTo(500);
    expect(seen).toEqual([true, false]);
  });
});

describe('#88 single-panel policy for core domain events', () => {
  let events: Array<{ name: string; payload: unknown }> = [];
  let unbind: () => void = () => {};

  beforeEach(() => {
    resetArchEnv('esp32-s3-devkit');
    uiSessionStore.reset();
    vi.stubGlobal('matchMedia', undefined);
    events = [];
    const emit = appBus.emit.bind(appBus);
    vi.spyOn(appBus, 'emit').mockImplementation(((name: string, payload?: unknown) => {
      events.push({ name, payload });
      (emit as (n: string, p?: unknown) => void)(name, payload);
    }) as never);
  });

  afterEach(() => unbind());

  const toasts = (): string[] =>
    events.filter((e) => e.name === 'ui:toast').map((e) => (e.payload as { msg: string }).msg);
  const names = (): string[] => events.map((e) => e.name);

  it('core: an added module is reported as a domain event, with no viewport or mobile-view decision', async () => {
    setInnerWidth(390);
    uiSessionStore.patch({ mobileView: 'parts' });
    await addComponent('bmp280', { skipUndo: true });
    const added = events.find((e) => e.name === 'hardware:instanceAdded');
    expect(added?.payload).toEqual({ instanceId: state.active[0].instanceId, compId: 'bmp280', notice: null });
    expect(names().indexOf('hardware:instanceAdded')).toBeLessThan(names().indexOf('workspace:recompute'));
    // Without the UI policy nothing mobile happens: no fit flag, no "added" toast.
    expect(uiSessionStore.get().needsMobileFit).toBe(false);
    expect(toasts()).toEqual([]);
  });

  it('compact, another panel showing: flags the fit, says where the module went, and the next board view fits', async () => {
    unbind = bindMobileViewPolicy();
    setInnerWidth(390);
    setMobileView('parts');
    await addComponent('bmp280', { skipUndo: true });
    expect(uiSessionStore.get().needsMobileFit).toBe(true);
    expect(toasts()).toEqual([t('toast.addedMobile', { name: getDisplayLabel(getCompDef('bmp280')!) })]);

    events = [];
    setMobileView('board');
    expect(uiSessionStore.get().mobileView).toBe('board');
    expect(document.body.dataset.mobileView).toBe('board');
    expect(uiSessionStore.get().needsMobileFit).toBe(false);
    expect(names()).toContain('viewport:resetFit');
    expect(names()).not.toContain('viewport:applyViewBox');
  });

  it('keeps the core toast alone when it already explained the add, and still flags the fit', () => {
    setInnerWidth(390);
    uiSessionStore.patch({ mobileView: 'wiring' });
    handleInstanceAdded({ instanceId: 'inst_1', compId: 'bmp280', notice: 'pins-unassigned' });
    handleInstanceAdded({ instanceId: 'inst_2', compId: 'bmp280', notice: 'i2c-expanded' });
    expect(uiSessionStore.get().needsMobileFit).toBe(true);
    expect(toasts()).toEqual([]);
  });

  it('does nothing on the board panel or on a desktop viewport', () => {
    setInnerWidth(390);
    uiSessionStore.patch({ mobileView: 'board' });
    handleInstanceAdded({ instanceId: 'inst_1', compId: 'bmp280', notice: null });
    setInnerWidth(1440);
    uiSessionStore.patch({ mobileView: 'parts' });
    handleInstanceAdded({ instanceId: 'inst_2', compId: 'bmp280', notice: null });
    expect(uiSessionStore.get().needsMobileFit).toBe(false);
    expect(toasts()).toEqual([]);
  });

  it('preset on a compact viewport: clears the pending fit and shows the board before the view fit', async () => {
    unbind = bindMobileViewPolicy();
    setInnerWidth(390);
    setMobileView('code');
    uiSessionStore.patch({ needsMobileFit: true });
    events = [];
    await loadPreset('esp32_iot_starter');
    expect(names()).not.toContain('ui:setMobileView');
    const order = names().filter((n) => ['preset:loaded', 'viewport:applyViewBox', 'viewport:resetFit'].includes(n));
    expect(order).toEqual(['preset:loaded', 'viewport:applyViewBox', 'viewport:resetFit']);
    expect(uiSessionStore.get()).toMatchObject({ mobileView: 'board', needsMobileFit: false });
    expect(document.body.dataset.mobileView).toBe('board');
  });

  it('preset on a desktop viewport: clears the pending fit and leaves the mobile view alone', async () => {
    unbind = bindMobileViewPolicy();
    setInnerWidth(1440);
    uiSessionStore.patch({ mobileView: 'parts', needsMobileFit: true });
    await loadPreset('esp32_iot_starter');
    expect(events.find((e) => e.name === 'preset:loaded')?.payload).toEqual({ presetId: 'esp32_iot_starter' });
    expect(uiSessionStore.get()).toMatchObject({ mobileView: 'parts', needsMobileFit: false });
    expect(names()).not.toContain('viewport:applyViewBox');
  });
});
