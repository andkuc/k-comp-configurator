// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #214 The list of functions (ƒx API) and the card with the functions of one module in its info dialog: what a click, a key and
// the search do. Buttons are found by what stands on them.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../i18n';
import { appBus } from '../store';
import { addComponent } from '../store/project';
import { bindApiBrowserEvents, closeApiDrawer, isApiDrawerOpen } from '../ui/api-browser';
import { formatApiDescription } from '../ui/api-description';
import type { FlashTargetOptions } from '../types';
import { byId, startApp, type } from './helpers/project-app';
import { pointer } from './helpers/mouse';
import { state } from './helpers/project-state';
import { nextTask, until } from './helpers/waiting';

const drawer = (): HTMLElement => byId<HTMLElement>('apiRefDrawer');
const searchField = (): HTMLInputElement => drawer().querySelector<HTMLInputElement>('#apiSearchInput')!;
const scopeButton = (): HTMLButtonElement => drawer().querySelector<HTMLButtonElement>('#btnApiScope')!;
const heads = (): HTMLElement[] => [...drawer().querySelectorAll<HTMLElement>('[data-api-toggle]')];
const head = (key: string): HTMLElement => drawer().querySelector<HTMLElement>(`[data-api-toggle="${key}"]`)!;
const keys = (): string[] => heads().map((h) => h.dataset.apiToggle!);
const openKeys = (): string[] => keys().filter((key) => head(key).nextElementSibling !== null);
/** The function rows, struct fields and macros that are to be seen. */
const copyButtons = (root: Element): HTMLButtonElement[] => [...root.querySelectorAll('button')].filter((b) => b.textContent!.trim() !== '');
const buttonFor = (root: Element, text: string): HTMLButtonElement => {
  const found = copyButtons(root).filter((b) => b.textContent!.replace(/\s+/g, ' ').includes(text));
  if (!found.length) throw new Error(`No button with "${text}"`);
  return found[0];
};
const shownToast = (): string => byId<HTMLElement>('statusToast').textContent ?? '';

let copied: string[] = [];
let flashed: FlashTargetOptions[] = [];
let hovered: Array<string | null> = [];

/** jsdom does not scroll. */
const scrolledTo: Element[] = [];

beforeAll(async () => {
  Element.prototype.scrollIntoView = function (this: Element) { scrolledTo.push(this); };
  await startApp();
  bindApiBrowserEvents();
});
beforeEach(async () => {
  closeApiDrawer();
  await startApp();
  copied = [];
  flashed = [];
  hovered = [];
  scrolledTo.length = 0;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { copied.push(text); } } });
  appBus.on('target:flash', (opts) => { flashed.push(opts); });
  appBus.on('hover:hw', ({ hwId }) => { hovered.push(hwId); });
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'clipboard');
});

/** Opens the list as a new user finds it: no search, nothing unfolded. */
async function openList(scope: 'design' | 'all'): Promise<void> {
  byId('btnToggleApiDrawer').click();
  await until(() => expect(scopeButton()).not.toBeNull());
  type(searchField(), '');
  if (scopeButton().classList.contains('is-all') !== (scope === 'all')) scopeButton().click();
  for (const key of openKeys()) head(key).click();
  flashed = [];
}

describe('the list of functions', () => {
  it('its button opens and closes it', async () => {
    const button = byId('btnToggleApiDrawer');
    const shown = () => [isApiDrawerOpen(), !drawer().classList.contains('hidden'), !byId('apiCodeResizer').classList.contains('hidden'), button.getAttribute('aria-expanded')];
    button.click();
    expect(shown()).toEqual([true, true, true, 'true']);
    button.click();
    expect(shown()).toEqual([false, false, false, 'false']);
  });

  it('opened without a pattern it takes the place of the empty list of patterns', () => {
    const empty = (): boolean => byId('codeBlocksActive').classList.contains('is-collapsed-empty');
    byId('btnToggleApiDrawer').click();
    expect(empty()).toBe(true);
    byId('btnToggleApiDrawer').click();
    expect(empty()).toBe(false);
  });

  it('the number on the button counts the libraries of the design, also while the list is closed', async () => {
    const badge = byId<HTMLElement>('apiCountBadge');
    const before = Number(badge.textContent);
    await addComponent('bmp280');
    await addComponent('bmp280');
    await addComponent('aht10');
    expect([Number(badge.textContent) - before, badge.classList.contains('hidden')]).toEqual([2, false]);
  });

  it('shows the libraries of the design, or all: first those of the board, then the modules, each from A to Z', async () => {
    await addComponent('bmp280');
    await openList('design');
    expect(keys()).toContain('bmp280');
    expect(keys()).not.toContain('aht10');
    expect(scopeButton().textContent!.trim()).toBe(t('api.scopeActive'));

    scopeButton().click();
    expect(scopeButton().textContent!.trim()).toBe(t('api.scopeAll'));
    expect(keys()).toEqual(expect.arrayContaining(['bmp280', 'aht10', 'onboard_oled', 'oled_grid']));
    const groups = [...drawer().querySelectorAll('.api-group')].map((g) => [...g.querySelectorAll('.api-comp-title')].map((title) => title.textContent!));
    expect(groups).toHaveLength(2);
    for (const titles of groups) expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true })));
    expect(keys().slice(0, groups[0].length).every((key) => key.startsWith('onboard_') || key === 'oled_grid')).toBe(true);
  });

  it('the search finds modules, functions, struct fields and macros, and the focus stays in its field', async () => {
    await openList('all');
    const find = (text: string): string[] => {
      type(searchField(), text);
      return keys();
    };
    expect(find('kcomp_bmi160.h')).toEqual(['bmi160']);
    expect(find('getBMI160Data')).toEqual(['bmi160']);
    head('bmi160').click();
    expect(copyButtons(head('bmi160').nextElementSibling!)).toHaveLength(1);
    expect(find('gyroZ')).toContain('bmi160');
    expect(find('BMI160_ADDR_ALT')).toEqual(['bmi160']);
    expect(find('deadzone')).toContain('bmi160');

    searchField().value = 'bmp280';
    searchField().setSelectionRange(3, 3);
    searchField().dispatchEvent(new Event('input'));
    expect([document.activeElement === searchField(), searchField().value, searchField().selectionStart]).toEqual([true, 'bmp280', 3]);

    expect(find('no such thing')).toEqual([]);
    expect(drawer().textContent).toContain(t('api.noMatches'));
  });

  it('only one entry is unfolded, and a second click folds it again', async () => {
    await openList('all');
    head('bmp280').click();
    expect(openKeys()).toEqual(['bmp280']);
    head('aht10').click();
    expect(openKeys()).toEqual(['aht10']);
    head('aht10').click();
    expect(openKeys()).toEqual([]);
  });

  it('unfolding shows on the canvas where the part is, folding does not', async () => {
    await addComponent('bmp280');
    await openList('all');
    for (const key of ['onboard_led', 'oled_grid', 'bmp280', 'aht10', 'aht10']) head(key).click();
    expect(flashed).toEqual([
      { onboardId: 'onboard_led' },
      { onboardId: 'onboard_oled' },
      { instanceId: state.active[0].instanceId, panIfOffscreen: true }
    ]);
  });

  it('a mouse over an entry lights up its part, a finger does not', async () => {
    await openList('all');
    pointer('pointerenter', head('bmp280'));
    pointer('pointerleave', head('bmp280'));
    head('bmp280').dispatchEvent(Object.assign(new MouseEvent('pointerenter'), { pointerType: 'touch' }));
    expect(hovered).toEqual(['bmp280', null]);
  });

  it('a click on a function copies its call, and the button says so for a moment', async () => {
    await openList('all');
    head('bmi160').click();
    const row = buttonFor(drawer(), 'getBMI160Data()');
    vi.useFakeTimers();
    row.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(copied).toEqual(['getBMI160Data();']);
    expect(shownToast()).toBe(t('api.toastCopied', { item: 'getBMI160Data()' }));
    expect([row.classList.contains('is-copied'), row.textContent!.includes('✓')]).toEqual([true, true]);
    await vi.advanceTimersByTimeAsync(1200);
    expect([row.classList.contains('is-copied'), row.textContent!.includes('📋')]).toEqual([false, true]);
  });

  it('after a search a click copies the function that stands there', async () => {
    await openList('all');
    type(searchField(), 'resetBMI160Yaw');
    head('bmi160').click();
    buttonFor(drawer(), 'resetBMI160Yaw').click();
    await nextTask();
    expect(copied).toEqual(['resetBMI160Yaw();']);
  });

  it('copies a struct field with its dot, a macro, and the include line without unfolding the entry', async () => {
    await openList('all');
    const include = (): HTMLButtonElement => buttonFor(head('bmi160'), '<kcomp_bmi160.h>');
    include().click();
    expect(openKeys()).toEqual([]);
    head('bmi160').click();
    include().click();
    expect(openKeys()).toEqual(['bmi160']);
    buttonFor(drawer(), '.accelX').click();
    buttonFor(drawer(), 'BMI160_ADDR_ALT').click();
    await nextTask();
    expect(copied).toEqual(['#include <kcomp_bmi160.h>', '#include <kcomp_bmi160.h>', '.accelX', 'BMI160_ADDR_ALT']);
    expect(shownToast()).toBe(t('api.toastCopied', { item: 'BMI160_ADDR_ALT' }));
  });

  it('a click on the PDF does not unfold the entry', async () => {
    await openList('all');
    const link = head('bmi160').querySelector('a')!;
    expect([link.target, link.href]).toEqual(['_blank', expect.stringContaining('.pdf')]);
    link.addEventListener('click', (e) => e.preventDefault()); // jsdom cannot open it
    link.click();
    expect(openKeys()).toEqual([]);
  });

  it('the bar below it sets the height, within what the code window leaves', async () => {
    await openList('design');
    const bar = byId<HTMLElement>('apiCodeResizer');
    const height = (): string => document.documentElement.style.getPropertyValue('--api-drawer-h');
    vi.spyOn(drawer(), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 300, 200));
    vi.spyOn(byId('tabCode'), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 50, 300, 650));
    pointer('pointermove', window, { x: 0, y: 900 });
    expect(height()).toBe('');

    pointer('pointerdown', bar, { x: 0, y: 300 });
    expect([bar.classList.contains('dragging'), document.body.classList.contains('resizing-api')]).toEqual([true, true]);
    const heights = [350, 0, 2000].map((y) => { pointer('pointermove', window, { x: 0, y }); return height(); });
    expect(heights).toEqual(['250px', '110px', '478px']);

    pointer('pointerup', window);
    pointer('pointermove', window, { x: 0, y: 350 });
    expect([height(), bar.classList.contains('dragging'), document.body.classList.contains('resizing-api')]).toEqual(['478px', false, false]);
    document.documentElement.style.removeProperty('--api-drawer-h');
    vi.restoreAllMocks();
  });
});

describe('the functions in the info dialog of a module', () => {
  const card = (): HTMLElement => document.querySelector<HTMLElement>('[data-info-api-card]')!;
  const cardHead = (): HTMLElement => card().querySelector<HTMLElement>('[role="button"]')!;
  const body = (): HTMLElement => cardHead().nextElementSibling as HTMLElement;
  const isOpen = (): unknown[] => [!body().classList.contains('hidden'), cardHead().getAttribute('aria-expanded'), card().classList.contains('is-open')];
  const OPEN = [true, 'true', true];
  const CLOSED = [false, 'false', false];
  const openInfo = async (compId: string): Promise<void> => {
    appBus.emit('modal:openComponentInfo', { compId });
    await until(() => expect(card()?.dataset.infoApiCard).toBe(compId));
  };
  const press = (target: Element, key: string): KeyboardEvent => {
    const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(ev);
    return ev;
  };

  it('a click, Enter and Space open and close them, other keys do not', async () => {
    await openInfo('bmi160');
    expect(isOpen()).toEqual(CLOSED);
    cardHead().click();
    expect(isOpen()).toEqual(OPEN);
    await until(() => expect(scrolledTo).toEqual([card()]));
    expect(press(cardHead(), 'Enter').defaultPrevented).toBe(true);
    expect(isOpen()).toEqual(CLOSED);
    expect(press(cardHead(), ' ').defaultPrevented).toBe(true);
    expect(isOpen()).toEqual(OPEN);
    expect(press(cardHead(), 'a').defaultPrevented).toBe(false);
    expect(isOpen()).toEqual(OPEN);
  });

  it('the include line is a button of its own there, for the mouse and the keys', async () => {
    await openInfo('bmi160');
    const include = buttonFor(cardHead(), '<kcomp_bmi160.h>');
    include.click();
    expect(press(include, 'Enter').defaultPrevented).toBe(false);
    await nextTask();
    expect([copied, isOpen()]).toEqual([['#include <kcomp_bmi160.h>'], CLOSED]);
  });

  it('copies functions, struct fields and macros like the list', async () => {
    await openInfo('bmi160');
    for (const text of ['getBMI160Data()', '.gyroZ', 'BMI160_ADDR_DEFAULT']) {
      const named = copyButtons(body()).filter((b) => b.textContent!.includes(text));
      named[named.length - 1].click();
    }
    await nextTask();
    expect(copied).toEqual(['getBMI160Data();', '.gyroZ', 'BMI160_ADDR_DEFAULT']);
    expect(shownToast()).toBe(t('api.toastCopied', { item: 'BMI160_ADDR_DEFAULT' }));
  });
});

describe('code in the description of a function', () => {
  /** What stands in the font of the code window, each with its color. */
  const marked = (text: string, sig = 'void f()', entry?: { fields?: string[]; macros?: string[] }): string[] => {
    const box = document.createElement('div');
    box.innerHTML = String(formatApiDescription(text, sig, entry));
    expect(box.textContent).toBe(text);
    return [...box.querySelectorAll('.api-inline-code')].map((el) => `${el.className.replace(/api-inline-code ?/, '') || 'code'} ${el.textContent}`);
  };

  it.each<[text: string, marked: string[]]>([
    ['Prints "Hi" and \'x\'.', ['tok-str "Hi"', "tok-str 'x'"]],
    ['Called by renderGrid(0) again.', ['code renderGrid(0)']],
    ['Only in kcomp_oled.h today.', ['tok-hdr kcomp_oled.h']],
    ['Address 0x3C on the bus.', ['tok-num 0x3C']],
    ['LED_MAX, PROGMEM and HIGH.', ['tok-const LED_MAX', 'tok-const PROGMEM', 'tok-const HIGH']],
    ['Wire SDA to A4, PWM on ~D3 or D13, switch S1-4.', ['tok-pin SDA', 'tok-pin A4', 'tok-pin ~D3', 'tok-pin D13', 'tok-pin S1-4']],
    ['Read .pitch, not 3.5 or file.txt.', ['tok-var .pitch']],
    ['An uint8_t, true or false.', ['tok-kw uint8_t', 'tok-kw true', 'tok-kw false']],
    ['Gives BMI160Data, or my_type_t.', ['tok-type BMI160Data', 'tok-type my_type_t']],
    ['From x0 to y2, rxPin and time_ms.', ['tok-var x0', 'tok-var y2', 'tok-var rxPin', 'tok-var time_ms']],
    ['', []],
    ['Plain words <b>only</b> & nothing else.', []]
  ])('%s', (text, expected) => {
    expect(marked(text)).toEqual(expected);
  });

  it('ON and OFF are words of a sentence, unless they stand for a level or a switch', () => {
    expect(marked('Turn it ON now.')).toEqual([]);
    expect(marked('The state (ON) or S1-4 OFF.')).toEqual(['tok-const ON', 'tok-pin S1-4', 'tok-const OFF']);
    expect(marked('Either ON/OFF.')).toEqual(['tok-const ON', 'tok-const OFF']);
  });

  it('names of the function and the library count, everyday words only where they are explained', () => {
    const sig = 'void move(int speed, float baud, int x = 0, char *buf[8], void)';
    expect(marked('Sets baud and buf.', sig)).toEqual(['tok-var baud', 'tok-var buf']);
    expect(marked('Full speed ahead.', sig)).toEqual([]);
    expect(marked('• speed: how fast • x, y: where', sig)).toEqual(['tok-var speed', 'tok-var x']);
    expect(marked('Drives with speed (in %) for x steps.', sig)).toEqual(['tok-var speed']);
    expect(marked('Both (fix, speed, rest).', sig)).toEqual(['tok-var speed']);
    expect(marked('The bpm of valid data, or Fast.', 'void f()', { fields: ['bpm', 'valid'], macros: ['Fast'] })).toEqual(['tok-var bpm', 'tok-const Fast']);
  });
});
