// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #95 Reusable touch parts without a canvas: tap model, drag controller, action sheet
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { html } from '../core/html';
import { openActionSheet, type ActionSheetSpec } from '../ui/input/action-sheet';
import { createDragController, type DragHandlers } from '../ui/input/drags';
import { createGestureMachine } from '../ui/input/gestures';
import { createTouchModel, setTouchTarget, touchTargetsOf, type TouchTarget } from '../ui/input/touch-model';
import { closeSheet } from '../ui/layout/sheet';

const AT = { clientX: 5, clientY: 5 };
const SPEC: ActionSheetSpec = { title: 'Card', actions: [] };

describe('#95 touch model: first tap selects, second tap acts', () => {
  let log: string[];
  let shown: boolean;
  let selected: string | null;
  const model = () => createTouchModel({
    showInfo: (info) => { shown = true; log.push(`info ${info.html}`); },
    hideInfo: () => { shown = false; },
    isInfoShown: () => shown,
    openActions: (spec) => log.push(`actions ${spec.title}`),
    clearSelection: () => { selected = null; log.push('clear'); },
    fit: () => log.push('fit')
  });
  const card = (key: string, extra: Partial<TouchTarget> = {}): TouchTarget => ({
    key,
    isSelected: () => selected === key,
    select: () => { selected = key; log.push(`select ${key}`); },
    info: () => ({ html: html`${key}` }),
    actions: () => ({ ...SPEC, title: key }),
    ...extra
  });
  beforeEach(() => { log = []; shown = false; selected = null; });

  it('selects and informs first, opens the actions on the second tap, also a quick one', () => {
    const m = model();
    m.tap([card('a')], AT, 1);
    m.tap([card('a')], AT, 2); // a re-render hands in a new object with the same key
    expect(log).toEqual(['select a', 'info a', 'actions a']);
    expect(shown).toBe(false);
  });

  it('starts over on another element, and does not select what is already selected', () => {
    const m = model();
    m.tap([card('a')], AT, 1);
    m.tap([card('b')], AT, 1);
    m.tap([card('a')], AT, 1);
    expect(log).toEqual(['select a', 'info a', 'select b', 'info b', 'select a', 'info a']);
    log = [];
    m.tap([card('wire', { isSelected: () => true })], AT, 1);
    expect(log).toEqual(['info wire']);
  });

  it('a pan in between hides the info; the still selected element acts on the next tap, an info-only one informs again', () => {
    const m = model();
    m.tap([card('a')], AT, 1);
    m.dismiss();
    m.tap([card('a')], AT, 1);
    expect(log).toEqual(['select a', 'info a', 'actions a']);
    log = [];
    const pin: TouchTarget = { key: 'pin', info: () => ({ html: html`pin` }) };
    m.tap([pin], AT, 1);
    m.dismiss();
    m.tap([pin], AT, 1);
    expect(log).toEqual(['info pin', 'info pin']);
    m.tap([pin], AT, 1); // shown: the second tap closes it
    expect(shown).toBe(false);
    expect(log).toHaveLength(2);
  });

  it('a second tap activates what has an action of its own instead of a sheet', () => {
    const m = model();
    const zone: TouchTarget = { key: 'zone', info: () => ({ html: html`zone` }), activate: () => log.push('toggle') };
    m.tap([zone], AT, 1);
    m.tap([zone], AT, 1);
    m.tap([zone], AT, 1); // informs about the new state first
    expect(log).toEqual(['info zone', 'toggle', 'info zone']);
  });

  it('a bare tap clears the selection, a quick second one fits the view, also on something that only informs', () => {
    const m = model();
    m.tap([card('a')], AT, 1);
    m.tap([], AT, 1);
    m.tap([], AT, 2);
    m.tap([{ key: 'pin', info: () => ({ html: html`pin` }) }], AT, 1);
    m.tap([{ key: 'pin', info: () => ({ html: html`pin` }) }], AT, 2);
    expect(log).toEqual(['select a', 'info a', 'clear', 'fit', 'info pin', 'fit']);
  });

  it('switches act on the first tap; a button that is not ready leaves the tap to its card', () => {
    const m = model();
    let ready = false;
    const btn: TouchTarget = { key: 'x', direct: () => { if (ready) log.push('press'); return ready; } };
    m.tap([btn, card('a')], AT, 1);
    ready = true;
    m.tap([btn, card('a')], AT, 1);
    expect(log).toEqual(['select a', 'info a', 'press']);
    expect(shown).toBe(false);
  });

  it('a long-press selects and opens the actions at once, of the next element that has some', () => {
    const m = model();
    expect(m.longPress([{ key: 'pin' }])).toBe(false);
    expect(m.longPress([{ key: 'pin' }, card('a')])).toBe(true);
    expect(log).toEqual(['select a', 'actions a']);
  });

  it('collects the targets of an element and what is around it, up to the root', () => {
    document.body.innerHTML = '<div id="root"><div id="card"><b><i id="pin"></i></b></div></div>';
    const el = (id: string): HTMLElement => document.getElementById(id)!;
    setTouchTarget(el('root'), { key: 'root' });
    setTouchTarget(el('card'), { key: 'card' });
    setTouchTarget(el('pin'), { key: 'pin' });
    expect(touchTargetsOf(el('pin'), el('root')).map((x) => x.key)).toEqual(['pin', 'card']);
    expect(touchTargetsOf(el('root'), el('root'))).toEqual([]);
  });
});

describe('#95 drag controller', () => {
  const ev = (id: number, x: number, pointerType = 'touch'): PointerEvent =>
    ({ pointerId: id, pointerType, clientX: x, clientY: 0 }) as PointerEvent;
  const setup = (extra: Partial<DragHandlers> = {}) => {
    const g = createGestureMachine();
    const drags = createDragController(() => g);
    const log: string[] = [];
    const handlers: DragHandlers = {
      move: (e, inPlace) => log.push(`move ${e.clientX}${inPlace ? ' in place' : ''}`),
      drop: () => log.push('drop'),
      cancel: () => log.push('cancel'),
      ...extra
    };
    return { g, drags, log, handlers };
  };

  it('moves only past the threshold of the pointer type and drops on release', () => {
    for (const [type, threshold] of [['mouse', 4], ['touch', 8], ['pen', 8]] as const) {
      const { drags, log, handlers } = setup();
      expect(drags.begin(ev(1, 0, type), () => handlers)).toBe(true);
      expect(drags.move(ev(1, threshold, type))).toBe(true);
      expect(log, type).toEqual([]);
      drags.move(ev(1, threshold + 1, type));
      expect(drags.end(ev(1, threshold + 1, type))).toMatchObject({ dropped: true, press: { kind: 'drag' } });
      expect(log, type).toEqual([`move ${threshold + 1}`, 'drop']);
      expect(drags.active).toBe(false);
    }
  });

  it('a press in place releases, or cancels without a release handler', () => {
    const a = setup();
    a.drags.begin(ev(1, 0), () => a.handlers);
    expect(a.drags.end(ev(1, 0))).toMatchObject({ dropped: false, press: { kind: 'tap' } });
    expect(a.log).toEqual(['cancel']);
    const b = setup({ release: () => b.log.push('release') });
    b.drags.begin(ev(1, 0), () => b.handlers);
    b.drags.end(ev(1, 0));
    expect(b.log).toEqual(['release']);
  });

  it('an immediate drag commits only past the threshold: before it, the press is still a click', () => {
    const { drags, log, handlers } = setup({ immediate: true });
    drags.begin(ev(1, 0, 'mouse'), () => handlers);
    drags.move(ev(1, 4, 'mouse'));
    expect(drags.end(ev(1, 4, 'mouse'))).toMatchObject({ dropped: false, press: { kind: 'tap' } });
    expect(log).toEqual(['move 4 in place', 'cancel']);
    log.length = 0;
    drags.begin(ev(1, 0, 'mouse'), () => handlers);
    drags.move(ev(1, 5, 'mouse'));
    drags.move(ev(1, 2, 'mouse')); // back near the start: still a drag
    expect(drags.end(ev(1, 2, 'mouse'))).toMatchObject({ dropped: true });
    expect(log).toEqual(['move 5', 'move 2', 'drop']);
  });

  it('one drag at a time, none during a pinch, and only its own pointer counts', () => {
    const { g, drags, log, handlers } = setup({ immediate: true });
    const second = vi.fn(() => handlers);
    drags.begin(ev(1, 0, 'mouse'), () => handlers);
    expect(drags.begin(ev(2, 0), second)).toBe(false);
    expect(second).not.toHaveBeenCalled();
    expect(drags.move(ev(2, 50))).toBe(true);
    expect(drags.end(ev(2, 50))).toBeNull();
    expect(drags.cancel(ev(2, 50))).toBe(false);
    drags.move(ev(1, 1, 'mouse'));
    expect(log).toEqual(['move 1 in place']); // immediate: also below the threshold
    expect(drags.cancel(ev(1, 1, 'mouse'))).toBe(true);
    expect(log).toEqual(['move 1 in place', 'cancel']);
    expect(g.phase).toBe('idle');
    g.addContact(ev(3, 0));
    g.addContact(ev(4, 90));
    g.beginPinch();
    expect(drags.begin(ev(3, 0), second)).toBe(false);
    expect(createDragController(() => null).begin(ev(1, 0), second)).toBe(false);
    expect(second).not.toHaveBeenCalled();
  });

  it('losing the window drops what the mouse drags and restores what a finger drags', () => {
    for (const [type, last] of [['mouse', 'drop'], ['touch', 'cancel']] as const) {
      const { drags, log, handlers } = setup();
      drags.begin(ev(1, 0, type), () => handlers);
      drags.move(ev(1, 20, type));
      expect(drags.end(null)).toEqual({ dropped: type === 'mouse', press: null });
      expect(log, type).toEqual(['move 20', last]);
    }
  });
});

describe('#95 action sheet', () => {
  afterEach(() => {
    closeSheet();
    document.body.innerHTML = '';
  });

  it('lists the actions as text, runs the picked one after closing', () => {
    const run = vi.fn(() => expect(document.querySelector('.sheet')).toBeNull());
    openActionSheet({
      title: 'R1',
      note: html`<b>5 V</b>`,
      actions: [{ icon: '↻', label: 'Turn <90>', run }, { icon: '✕', label: 'Remove', danger: true, run: vi.fn() }]
    }, 'Close');
    const items = Array.from(document.querySelectorAll<HTMLElement>('.sheet-item'));
    expect(items.map((el) => el.querySelector('.sheet-item-lbl')!.textContent)).toEqual(['Turn <90>', 'Remove']);
    expect(items.map((el) => el.classList.contains('sheet-item-danger'))).toEqual([false, true]);
    expect(document.querySelector('.sheet-note b')?.textContent).toBe('5 V');
    items[0].click();
    expect(run).toHaveBeenCalledTimes(1);
  });
});
