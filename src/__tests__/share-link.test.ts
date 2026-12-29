// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #93: a #cfg= link that cannot be opened says why (MF-28); sharing through the share sheet, clipboard or prompt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeDocumentFromHashPayload, encodeBase64Url, encodeDocumentToHashPayload, ShareLinkError } from '../core/document';
import en from '../i18n/en';
import { appBus } from '../store';
import { serializeProjectDocument } from '../store/project';
import { showToast } from '../ui/dom-utils';
import { NOT_OPENED } from '../ui/open-outcome';
import { announceStartupProject, bindShareLabels, shareProjectLink } from '../ui/project-actions';
import { openShareLink } from '../ui/share-link';
import { resetArchEnv } from './helpers/test-env';
import { state } from './helpers/project-state';

const nav = navigator as unknown as Record<string, unknown>;
const define = (key: string, value: unknown): void => { Object.defineProperty(nav, key, { configurable: true, value }); };
const stubPointer = (fine: boolean): void => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: media.includes('pointer: fine') ? fine : false, media, addEventListener: () => {}, removeEventListener: () => {}
  }));
};
const reasonOf = async (payload: string): Promise<string> => {
  try {
    await decodeDocumentFromHashPayload(payload);
    return 'decoded';
  } catch (err) {
    return err instanceof ShareLinkError ? err.reason : `other error: ${String(err)}`;
  }
};

let toasts: string[] = [];
let off: () => void = () => {};

beforeEach(() => {
  resetArchEnv('esp32-s3-devkit');
  toasts = [];
  off = appBus.on('ui:toast', ({ msg }) => { toasts.push(msg); });
});
afterEach(() => {
  off();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const key of ['share', 'clipboard']) delete nav[key];
  window.history.replaceState(null, '', window.location.href.split('#')[0]);
});

describe('#93 share links that cannot be opened (MF-28)', () => {
  it('calls a link damaged wherever a messenger cut it, and for unknown or foreign content', async () => {
    const full = await encodeDocumentToHashPayload(serializeProjectDocument());
    expect(full.startsWith('z.')).toBe(true);
    expect(await reasonOf(full)).toBe('decoded');
    for (const keep of [full.length - 1, full.length - 5, Math.floor(full.length / 2), 12, 2]) {
      expect(await reasonOf(full.slice(0, keep)), `first ${keep} characters`).toBe('damaged');
    }
    const plain = `j.${encodeBase64Url(JSON.stringify(serializeProjectDocument()))}`;
    expect(await reasonOf(plain)).toBe('decoded');
    expect(await reasonOf(plain.slice(0, -9))).toBe('damaged');
    expect(await reasonOf('')).toBe('damaged');
    expect(await reasonOf('q.abc')).toBe('damaged');
  });

  it('blames the browser only when it cannot inflate: no stream class, or one without deflate-raw', async () => {
    const full = await encodeDocumentToHashPayload(serializeProjectDocument());
    vi.stubGlobal('DecompressionStream', undefined);
    expect(await reasonOf(full)).toBe('unsupported');
    vi.stubGlobal('DecompressionStream', class { constructor() { throw new TypeError('Unsupported format'); } });
    expect(await reasonOf(full)).toBe('unsupported');
    expect(await reasonOf(`j.${encodeBase64Url(JSON.stringify(serializeProjectDocument()))}`), 'uncompressed links need no stream').toBe('decoded');
  });

  it('reports the outcome of the link in the address bar and leaves the project alone on failure', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await openShareLink()).toEqual(NOT_OPENED);
    state.projectName = 'Shared one';
    const full = await encodeDocumentToHashPayload(serializeProjectDocument());
    state.projectName = 'Mine';
    window.history.replaceState(null, '', `#cfg=${full.slice(0, -7)}`);
    expect(await openShareLink()).toEqual({ ...NOT_OPENED, problem: en.strings['toast.shareLinkDamaged'] });
    window.history.replaceState(null, '', `#cfg=j.${encodeBase64Url('{"schema":"something-else/9"}')}`);
    expect((await openShareLink()).problem).toBe(`${en.strings['open.linkFailed']} ${en.strings['open.noProject']}`);
    expect(state.projectName).toBe('Mine');
    window.history.replaceState(null, '', `#cfg=${full}`);
    expect(await openShareLink()).toEqual({ loaded: true, notes: [] });
    expect(state.projectName).toBe('Shared one');
    expect(toasts, 'the message is up to announceStartupProject()').toEqual([]);
  });

  it('shows the reason in the toast, also when the auto-save was restored instead', () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="statusToast" class="hidden"></div>');
    const toast = document.getElementById('statusToast')!;
    const shown = (): string => (toast.classList.contains('hidden') ? '' : toast.textContent!);
    const damaged = en.strings['toast.shareLinkDamaged'];
    const restored = en.strings['toast.restoredAutoSave'];
    const button = en.strings['toast.newDesignBtn'];

    const loaded = { loaded: true, notes: [] };

    announceStartupProject(NOT_OPENED, NOT_OPENED);
    expect(shown()).toBe('');
    announceStartupProject(loaded, NOT_OPENED);
    expect(shown()).toBe(en.strings['toast.loadedShare']);
    announceStartupProject({ ...NOT_OPENED, problem: damaged }, NOT_OPENED);
    expect(shown()).toBe(damaged);
    announceStartupProject(NOT_OPENED, loaded);
    expect(shown()).toBe(`${restored}${button}`);
    announceStartupProject(NOT_OPENED, { ...NOT_OPENED, problem: 'draft is wrong' });
    expect(shown()).toBe('draft is wrong');
    announceStartupProject({ ...NOT_OPENED, problem: damaged }, loaded);
    expect(shown()).toBe(`${damaged}\n${restored}${button}`);

    state.projectName = 'Mine';
    toast.querySelector<HTMLButtonElement>('.toast-action-btn')!.click();
    expect(state.projectName).toBe('');
    showToast('');
  });
});

describe('#93 sharing a project link', () => {
  const abort = (): Promise<never> => Promise.reject(new DOMException('Share canceled', 'AbortError'));
  const sharedUrl = expect.stringMatching(/#cfg=[zj]\./) as unknown as string;

  it('with a mouse: copies as before, even though the browser has a share sheet', async () => {
    stubPointer(true);
    const share = vi.fn(async () => {});
    const writeText = vi.fn(async () => {});
    define('share', share);
    define('clipboard', { writeText });
    await shareProjectLink();
    expect(share).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledWith(sharedUrl);
    expect(toasts).toEqual([en.strings['toast.shareCopied']]);
  });

  it('touch only: opens the share sheet; closing it is no error and copies nothing', async () => {
    stubPointer(false);
    const share = vi.fn<(data: { url: string }) => Promise<void>>(async () => {});
    const writeText = vi.fn(async () => {});
    define('share', share);
    define('clipboard', { writeText });
    await shareProjectLink();
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: sharedUrl }));
    share.mockImplementation(abort);
    await shareProjectLink();
    expect(share).toHaveBeenCalledTimes(2);
    expect(writeText).not.toHaveBeenCalled();
    expect(toasts).toEqual([]);
  });

  it('falls back from the share sheet to the clipboard and from there to the prompt', async () => {
    stubPointer(false);
    const prompt = vi.fn();
    vi.stubGlobal('prompt', prompt);
    const writeText = vi.fn(async () => {});
    define('share', () => Promise.reject(new DOMException('no user gesture', 'NotAllowedError')));
    define('clipboard', { writeText });
    await shareProjectLink();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(toasts).toEqual([en.strings['toast.shareCopied']]);

    writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    await shareProjectLink();
    delete nav.share;
    delete nav.clipboard;
    await shareProjectLink();
    expect(prompt.mock.calls).toEqual([1, 2].map(() => [en.strings['toast.sharePrompt'], sharedUrl]));
    expect(toasts).toHaveLength(1);
  });

  it('names the buttons after what they do on this device', () => {
    const html = `
      <button id="btnShareLink"><span class="pm-label" data-i18n="menu.share"></span></button>
      <button id="btnPrintShareLink" data-i18n="charter.btnCopyLink" data-i18n-title="charter.btnCopyLinkTitle"></button>`;
    const labels = (fine: boolean): (string | null)[] => {
      document.body.innerHTML = html;
      stubPointer(fine);
      bindShareLabels();
      return ['#btnShareLink .pm-label', '#btnPrintShareLink'].map((sel) => document.querySelector(sel)!.textContent);
    };
    define('share', async () => {});
    expect(labels(true)).toEqual([en.strings['menu.share'], en.strings['charter.btnCopyLink']]);
    expect(labels(false)).toEqual([en.strings['menu.shareSheet'], en.strings['charter.btnShareLink']]);
    delete nav.share;
    expect(labels(false)).toEqual([en.strings['menu.share'], en.strings['charter.btnCopyLink']]);
  });
});
