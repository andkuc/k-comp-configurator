// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// "Save Project Locally": browser save dialog where available, plain download fallback, silent cancel
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_SCHEMA_ID } from '../core/format/project-format';
import { appBus } from '../store';
import en from '../i18n/en';
import { saveProjectFile } from '../ui/project-actions';
import { resetArchEnv } from './helpers/test-env';

type PickerWindow = Window & { showSaveFilePicker?: unknown };

/** jsdom's Blob has no text(), so read it the classic way. */
const readBlob = (blob: Blob): Promise<string> => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => res(String(fr.result));
  fr.onerror = () => rej(fr.error);
  fr.readAsText(blob);
});

describe('Save Project Locally (save dialog with download fallback)', () => {
  let toasts: string[] = [];
  let actions: Array<(() => void) | undefined> = [];
  let unsub: () => void = () => {};
  let downloads: string[] = [];

  beforeEach(() => {
    resetArchEnv('esp32-s3-devkit');
    toasts = [];
    actions = [];
    downloads = [];
    unsub = appBus.on('ui:toast', ({ msg, opts }) => {
      toasts.push(msg);
      actions.push(opts?.onAction);
    });
    URL.createObjectURL = vi.fn(() => 'blob:kcomp-test');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
  });

  afterEach(() => {
    unsub();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (window as PickerWindow).showSaveFilePicker;
  });

  it('opens the save dialog with the suggested .kcomp.json name and writes the project document', async () => {
    const written: Blob[] = [];
    const picker = vi.fn(async () => ({
      name: 'mein-projekt.kcomp.json',
      createWritable: async () => ({
        write: async (data: Blob) => { written.push(data); },
        close: async () => {}
      })
    }));
    (window as PickerWindow).showSaveFilePicker = picker;

    await saveProjectFile();

    expect(picker).toHaveBeenCalledTimes(1);
    const opts = (picker.mock.calls[0] as unknown as [{ suggestedName: string; types: Array<{ accept: Record<string, string[]> }> }])[0];
    expect(opts.suggestedName).toMatch(/\.kcomp\.json$/);
    expect(opts.types[0].accept).toEqual({ 'application/json': ['.json'] });
    expect(written).toHaveLength(1);
    expect(JSON.parse(await readBlob(written[0]))).toHaveProperty('schema', PROJECT_SCHEMA_ID);
    expect(downloads).toEqual([]);
    expect(toasts).toEqual(['Saved mein-projekt.kcomp.json']);
  });

  it('saves nothing and shows no toast when the user cancels the dialog', async () => {
    (window as PickerWindow).showSaveFilePicker = vi.fn(async () => {
      throw new DOMException('The user aborted a request.', 'AbortError');
    });

    await saveProjectFile();

    expect(downloads).toEqual([]);
    expect(toasts).toEqual([]);
  });

  it('offers the download after a cancelled dialog on a device without mouse or pen (#93, MF-27)', async () => {
    vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener: () => {}, removeEventListener: () => {} }));
    (window as PickerWindow).showSaveFilePicker = vi.fn(async () => {
      throw new DOMException('The user aborted a request.', 'AbortError');
    });

    await saveProjectFile();

    expect(downloads).toEqual([]);
    expect(toasts).toEqual([en.strings['toast.saveCancelled']]);
    actions[0]!();
    expect(downloads).toHaveLength(1);
    expect(downloads[0]).toMatch(/\.kcomp\.json$/);
    expect(toasts[1]).toBe(`Saved ${downloads[0]}`);
  });

  it('falls back to a download when the dialog is blocked (e.g. sandboxed frame)', async () => {
    (window as PickerWindow).showSaveFilePicker = vi.fn(async () => {
      throw new DOMException('Cross origin sub frames are not allowed.', 'SecurityError');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await saveProjectFile();

    expect(downloads).toHaveLength(1);
    expect(downloads[0]).toMatch(/\.kcomp\.json$/);
    expect(toasts).toEqual([`Saved ${downloads[0]}`]);
  });

  it('downloads directly in browsers without a save dialog (Firefox, Safari)', async () => {
    await saveProjectFile();

    expect(downloads).toHaveLength(1);
    expect(downloads[0]).toMatch(/\.kcomp\.json$/);
    expect(toasts).toEqual([`Saved ${downloads[0]}`]);
  });
});
