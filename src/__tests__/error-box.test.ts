// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #213: the box for everything nobody expected. One box however many errors there are, and it only promises what is true.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocaleAsync, t } from '../i18n';
import { addComponent, setProjectName } from '../store/project';
import { setAutoSaveEnabled } from '../ui/chrome-prefs';
import { tellFailedStart, watchForErrors } from '../ui/error-box';
import { closeDialog, openDialog } from '../ui/layout/dialog';
import { byId, readDraft, startApp } from './helpers/project-app';
import { nextTask, until } from './helpers/waiting';

const box = (): HTMLElement => byId<HTMLElement>('errorBox');
const isOpen = (): boolean => !box().classList.contains('hidden');
const title = (): string | null => document.getElementById('errorBoxTitle')?.textContent ?? null;
const text = (): string => box().querySelector('p')!.textContent!;
const report = (): string => box().querySelector('pre')!.textContent!;
const buttons = (): string[] => [...box().querySelectorAll('button')].map((b) => b.id);

const fail = (error: unknown, init: ErrorEventInit = {}): void => { window.dispatchEvent(new ErrorEvent('error', { error, ...init })); };
const reject = (reason: unknown): void => { window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason })); };
/** What the loader of Vite does before the import rejects. */
const partIsMissing = (): Error => {
  const payload = new TypeError('Failed to fetch dynamically imported module: /assets/block-guide-1.js');
  window.dispatchEvent(Object.assign(new Event('vite:preloadError'), { payload }));
  return payload;
};

let stop = (): void => {};
beforeEach(async () => {
  await startApp();
  stop = watchForErrors();
});
afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

describe('when it opens', () => {
  it('for an error and for a rejected promise nobody took care of', () => {
    expect([isOpen(), box().children.length]).toEqual([false, 0]);
    fail(new TypeError('a is undefined'));
    expect([isOpen(), title()]).toEqual([true, t('error.title')]);
    expect(report()).toContain('TypeError: a is undefined');
    byId('btnErrorClose').click();
    expect([isOpen(), box().children.length]).toEqual([false, 0]);
    reject('a text');
    expect([isOpen(), title()]).toEqual([true, t('error.title')]);
    expect(report()).toContain('\na text');
  });

  it('not for what is no fault', () => {
    reject(new DOMException('cancelled', 'AbortError'));
    fail(null, { message: 'ResizeObserver loop completed with undelivered notifications.' });
    fail(new Error('x'), { filename: 'chrome-extension://abc/a.js' });
    expect(isOpen()).toBe(false);
  });

  it('once for many: the report counts them, and a fault that was closed stays away', () => {
    const fault = new Error('in a timer');
    for (let i = 0; i < 3; i++) fail(fault);
    fail(new Error('another one'));
    expect(report()).toContain('Error: in a timer (3 times)');
    expect(report()).toContain('Error: another one');
    byId('btnErrorClose').click();
    fail(fault);
    expect(isOpen()).toBe(false);
  });

  it('many different ones: the report holds the first and the last of them, and each stays away once it was closed', () => {
    const faults = [...'abcdefgh'].map((name) => new Error(`fault ${name}`));
    faults.forEach((fault) => fail(fault));
    expect(report().match(/^Error: .+/gm)).toEqual(['a', 'e', 'f', 'g', 'h'].map((name) => `Error: fault ${name}`));
    byId('btnErrorClose').click();
    faults.forEach((fault) => fail(fault));
    expect(isOpen()).toBe(false);
    fail(new Error('a new one'));
    expect(isOpen()).toBe(true);
    expect(report()).toContain('Error: a new one');
  });

  it('with another number in its text it is the same fault', () => {
    for (const mm of [0, -1.5, 30]) fail(new Error(`no room at ${mm} mm`));
    expect(report().match(/^Error: .+/gm)).toEqual(['Error: no room at 30 mm (3 times)']);
  });

  it('for a part that did not load each time, because somebody has clicked for it; not where the app has an answer', () => {
    partIsMissing(); // the 3D view says it itself
    expect(isOpen()).toBe(false);
    for (let i = 0; i < 2; i++) {
      reject(partIsMissing());
      expect([isOpen(), title()]).toEqual([true, t('error.partTitle')]);
      expect(text()).toContain(t('error.partBody'));
      byId('btnErrorClose').click();
    }
  });

  it('above a dialog, and it can be used there', () => {
    const dialog = byId<HTMLElement>('settingsModal');
    openDialog(dialog);
    fail(new Error('in the dialog'));
    expect(box().closest('[inert]')).toBeNull();
    closeDialog(dialog);
  });
});

describe('what it says about the project', () => {
  it('nothing while there is none', () => {
    fail(new Error('x'));
    expect(text()).toBe(t('error.body'));
    expect(buttons()).toEqual(['btnErrorClose', 'btnErrorCopy']);
  });

  it('safe only when the draft is written, also the change of this moment', async () => {
    await addComponent('bmp280');
    expect(readDraft()).toBeNull(); // due in a moment
    fail(new Error('x'));
    expect(text()).toBe(`${t('error.body')} ${t('error.draftSafe')}`);
    expect(readDraft()).not.toBeNull();
    expect(buttons()).toContain('btnErrorSave');
  });

  it.each([
    ['Auto-Save is off', () => setAutoSaveEnabled(false)],
    ['the storage is full', () => { vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); }); }]
  ])('to save it first when %s', async (_why, prepare) => {
    prepare();
    await addComponent('bmp280');
    fail(new Error('x'));
    vi.restoreAllMocks();
    expect(text()).toBe(`${t('error.body')} ${t('error.saveFirst')}`);
    expect(buttons()).toContain('btnErrorSave');
  });

  it('nothing of it in the report', async () => {
    setProjectName('Secret Station');
    await addComponent('bmp280');
    fail(new Error('x'));
    expect(report()).toMatch(/^K-Comp Configurator .+\nTime: .+\nBrowser: .+\nWindow: \d+ x \d+, language en\nBoard: kcomp-v2, workspace hardware\n\nError: x\n/);
    expect(report()).not.toMatch(/secret|bmp280/i);
  });
});

describe('its buttons', () => {
  it('save the project as a file, or say that this failed, too', async () => {
    const files: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { files.push(this.download); });
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => {};
    setProjectName('Station');
    fail(new Error('x'));
    byId('btnErrorSave').click();
    await nextTask();
    expect(files).toEqual(['station.kcomp.json']);

    URL.createObjectURL = () => { throw new Error('no blob'); };
    byId('btnErrorSave').click();
    await until(() => expect(byId('statusToast').textContent).toBe(t('error.saveFailed')));
    expect(report()).toContain('Error: no blob');
    vi.restoreAllMocks();
  });

  it('copy the report, or open it to copy it by hand', async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x: string) => { copied.push(x); } } });
    fail(new Error('x'));
    byId('btnErrorCopy').click();
    await nextTask();
    expect(copied).toEqual([expect.stringContaining('Error: x')]);
    expect(byId<HTMLDetailsElement>('errorDetails').open).toBe(false);
    Reflect.deleteProperty(navigator, 'clipboard');
    byId('btnErrorCopy').click();
    await until(() => expect(byId<HTMLDetailsElement>('errorDetails').open).toBe(true));
    expect(byId('statusToast').textContent).toBe(t('api.toastCopyFail'));
  });
});

describe('a start that failed', () => {
  it('has words of its own, and a way around the draft when there is one', () => {
    tellFailedStart(new Error('SVG load failed (404)'));
    expect([title(), text()]).toEqual([t('error.startTitle'), t('error.startBody')]);
    expect(buttons()).toEqual(['btnErrorClose', 'btnErrorCopy']);
    expect(report()).toContain('SVG load failed (404)');
    fail(new Error('a button without a function'));
    expect(title()).toBe(t('error.startTitle'));
  });

  it('the draft of the last visit is still there, and nothing of a half open project gets into it', () => {
    localStorage.setItem('kcomp_autosave_v1', '{"name":"last visit"}');
    setProjectName('half open');
    tellFailedStart(new Error('cannot draw it'));
    expect(text()).toBe(`${t('error.startBody')} ${t('error.draftSafe')}`);
    expect(buttons()).toEqual(['btnErrorClose', 'btnErrorSave', 'btnErrorNoDraft', 'btnErrorCopy']);
    expect(readDraft()).toEqual({ name: 'last visit' });
  });
});

it('follows the language', async () => {
  fail(new Error('x'));
  await setLocaleAsync('de');
  expect(title()).toBe('Da ist etwas schiefgelaufen');
  await setLocaleAsync('en');
});
