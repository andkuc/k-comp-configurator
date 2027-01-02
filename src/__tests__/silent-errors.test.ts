// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #213: what used to go wrong without a word. A draft the browser does not keep, a draft that a drawing error prevented, a copy button
// that said "copied", a part of the app that stayed locked after it did not load once, and a language that did not load.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLocale, initI18nAsync, setLocaleAsync, t } from '../i18n';
import { aiStore } from '../extensions/ai-assistant/ai-store';
import { createAiDrawer } from '../extensions/ai-assistant/drawer-view';
import { appBus } from '../store';
import { addComponent, changeProject, setProjectName } from '../store/project';
import { bindApiBrowserEvents } from '../ui/api-browser';
import { isAutoSaveEnabled } from '../ui/chrome-prefs';
import { switchAutoSave } from '../ui/draft';
import { loadOnce } from '../ui/load-once';
import { activateWorkspace } from '../workspaces';
import { byId, DRAFT_MS, readDraft, startApp } from './helpers/project-app';
import { nextTask, until } from './helpers/waiting';

/** An answer with code in it, without a server. */
vi.mock('../extensions/ai-assistant/http-client', () => ({
  streamAiChatCompletion: async () => ({ ok: true, content: '```cpp\nbmp280.read();\n```' })
}));

/** Albanian only loads with a connection. */
const connection = vi.hoisted(() => ({ isThere: true }));
vi.mock('../i18n/sq', async (original) => {
  if (!connection.isThere) throw new TypeError('Failed to fetch');
  return original();
});

const shownToast = (): string => {
  const toast = byId<HTMLElement>('statusToast');
  return toast.classList.contains('hidden') ? '' : toast.textContent ?? '';
};
/** Takes the message away, as time does. */
const forgetToast = (): void => byId<HTMLElement>('statusToast').classList.add('hidden');

beforeEach(async () => {
  await startApp();
  forgetToast();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'clipboard');
  aiStore.reset();
});

describe('a draft the browser does not keep', () => {
  const lost = (): string => `${t('toast.draftNotStored')}${t('menu.save')}`;
  const fillStorage = () => vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
  const renameAndWait = (name: string): void => {
    setProjectName(name);
    vi.advanceTimersByTime(DRAFT_MS);
  };

  it('is told once, and again when it happens after a draft that was stored', () => {
    vi.useFakeTimers();
    renameAndWait('Station');
    expect([shownToast(), readDraft()]).toEqual(['', expect.objectContaining({ name: 'Station' })]);

    const full = fillStorage();
    renameAndWait('Station 2');
    expect(shownToast()).toBe(lost());
    forgetToast();
    renameAndWait('Station 3');
    expect([shownToast(), readDraft()]).toEqual(['', expect.objectContaining({ name: 'Station' })]);

    full.mockRestore();
    renameAndWait('Station 4');
    expect([shownToast(), readDraft()]).toEqual(['', expect.objectContaining({ name: 'Station 4' })]);
    fillStorage();
    renameAndWait('Station 5');
    expect(shownToast()).toBe(lost());
  });

  it('the message saves the project as a file', async () => {
    vi.useFakeTimers();
    const files: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { files.push(this.download); });
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => {};
    fillStorage();
    renameAndWait('Station');
    document.querySelector<HTMLButtonElement>('#statusToast .toast-action-btn')!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(files).toEqual(['station.kcomp.json']);
  });

  it.each(['', 'Station'])('switching Auto-Save on does not promise what it cannot keep, project "%s"', (name) => {
    vi.useFakeTimers();
    switchAutoSave(false);
    expect(shownToast()).toBe(t('toast.autoSaveDisabled'));
    if (name) setProjectName(name);
    const full = fillStorage();
    switchAutoSave(true);
    expect([isAutoSaveEnabled(), shownToast()]).toEqual([true, lost()]);

    full.mockRestore();
    switchAutoSave(false);
    switchAutoSave(true);
    expect([isAutoSaveEnabled(), shownToast()]).toEqual([true, t('toast.autoSaveEnabled')]);
  });
});

describe('a view that cannot be drawn', () => {
  it('costs neither the draft nor the other views, and the error goes on', () => {
    const heard: string[] = [];
    appBus.on('workspace:updated', () => { heard.push('first'); throw new Error('no picture'); });
    appBus.on('workspace:updated', () => { heard.push('second'); });
    vi.useFakeTimers();
    expect(() => changeProject((p) => { p.onboard.onboard_oled = true; })).toThrow('no picture');
    expect(heard).toEqual(['first', 'second']);
    vi.advanceTimersByTime(DRAFT_MS);
    expect(readDraft()).toMatchObject({ nodes: [{ onboard: { onboard_oled: true } }] });
  });

  it('a second error stands in the console', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const second = new Error('second');
    appBus.on('tooltip:hide', () => { throw new Error('first'); });
    appBus.on('tooltip:hide', () => { throw second; });
    expect(() => appBus.emit('tooltip:hide')).toThrow('first');
    expect(log).toHaveBeenCalledWith(expect.stringContaining('tooltip:hide'), second);
  });
});

describe('a copy button', () => {
  beforeAll(bindApiBrowserEvents);
  interface CopyButton { readonly name: string; readonly board?: string; readonly failed?: string; open(): unknown; readonly button: string }
  const openInfo = async (): Promise<void> => {
    appBus.emit('modal:openComponentInfo', { compId: 'bmp280' });
    await until(() => expect(document.querySelector('#btnInfoCopyLib')).not.toBeNull());
  };
  const openApi = async (): Promise<void> => {
    const drawer = byId<HTMLElement>('apiRefDrawer');
    await addComponent('bmp280');
    if (drawer.classList.contains('hidden')) byId('btnToggleApiDrawer').click();
    await until(() => expect(drawer.querySelector('[data-api-toggle]')).not.toBeNull());
    if (!drawer.querySelector('.api-fn-row')) drawer.querySelector<HTMLElement>('[data-api-toggle]')!.click();
  };
  const openChat = async (): Promise<void> => {
    aiStore.addProfile({ baseUrl: 'http://localhost:11434', model: 'any' });
    createAiDrawer().open();
    byId<HTMLTextAreaElement>('aiPromptInput').value = 'How do I read the sensor?';
    byId('aiChatForm').dispatchEvent(new Event('submit', { cancelable: true }));
    await until(() => expect(document.querySelector('[data-ai-copy]')).not.toBeNull());
  };
  const BUTTONS: ReadonlyArray<CopyButton> = [
    { name: 'of the sketch', open: () => undefined, button: '#btnCopyCode' },
    { name: 'of a function in the list of functions', open: openApi, button: '#apiRefDrawer .api-fn-row' },
    { name: 'of an include line there', open: openApi, button: '#apiRefDrawer .api-hdr-chip' },
    { name: 'of the include lines of a module', open: openInfo, button: '#btnInfoCopyLib' },
    { name: 'of the example of a module', open: openInfo, button: '#btnInfoCopyExample' },
    { name: 'of the command for a programmer', board: 'tinyarcbuddy', open: () => activateWorkspace('device'), button: '#btnDevExtProgCopyCli' },
    { name: 'of an answer of the AI', open: openChat, button: '[data-ai-copy]' },
    { name: 'of the self-test', open: () => activateWorkspace('device'), button: '#btnDevSelfTestCopy', failed: 'dev.selfTestCopyFail' }
  ];
  const giveClipboard = (writeText: unknown): void => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } }); };
  const WITHOUT: ReadonlyArray<readonly [string, () => void]> = [
    ['there is no clipboard', () => {}],
    ['the browser refuses', () => giveClipboard(async () => { throw new DOMException('no', 'NotAllowedError'); })]
  ];

  for (const { name, board, open, button, failed = 'api.toastCopyFail' } of BUTTONS) {
    it(`${name} says when it did not copy, and only then`, async () => {
      if (board) await startApp(board);
      await open();
      const el = document.querySelector<HTMLElement>(button)!;
      const label = el.textContent;
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      for (const [, prepare] of WITHOUT) {
        prepare();
        forgetToast();
        el.click();
        await until(() => expect(shownToast()).toBe(t(failed)));
        expect([el.textContent, el.className.includes('is-copied')]).toEqual([label, false]);
      }
      const copied: string[] = [];
      giveClipboard(async (text: string) => { copied.push(text); });
      forgetToast();
      el.click();
      await nextTask();
      expect(copied).toHaveLength(1);
      expect(copied[0]).not.toBe('');
      expect(shownToast()).not.toBe(t(failed));
    });
  }
});

describe('a part of the app that did not load', () => {
  it('is tried again with the next click, and loads once', async () => {
    const attempts = [Promise.reject(new Error('offline')), Promise.resolve('the guide')];
    const load = vi.fn(() => attempts.shift()!);
    const guide = loadOnce(load);
    expect(guide.pending()).toBeNull();
    const twoClicks = [guide.load(), guide.load()];
    for (const click of twoClicks) await expect(click).rejects.toThrow('offline');
    expect(guide.pending()).toBeNull();
    expect(await Promise.all([guide.load(), guide.load()])).toEqual(['the guide', 'the guide']);
    expect(await guide.pending()).toBe('the guide');
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('a language that did not load', () => {
  afterEach(() => setLocaleAsync('en'));

  it('is an error for whoever asked for it, the other one stays, and the next click tries again', async () => {
    const atStart = (): Promise<string> => {
      localStorage.setItem('kcomp_lang', 'sq');
      return initI18nAsync();
    };
    connection.isThere = false;
    await expect(setLocaleAsync('sq')).rejects.toThrow();
    expect([getLocale(), localStorage.getItem('kcomp_lang')]).toEqual(['en', null]);
    await expect(atStart()).rejects.toThrow();
    expect([getLocale(), document.documentElement.lang, localStorage.getItem('kcomp_lang')]).toEqual(['en', 'en', 'sq']);

    connection.isThere = true;
    expect([await atStart(), document.documentElement.lang]).toEqual(['sq', 'sq']);
    await setLocaleAsync('en');
    expect([await setLocaleAsync('sq'), t('ws.hardware')]).toEqual([true, 'Hardueri']);
  });
});
