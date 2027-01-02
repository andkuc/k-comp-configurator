// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #93: capability service (injected navigator), platform hint for wording only, and the copy chosen from it
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOARDS, validateBoardJson } from '../boards';
import de from '../i18n/de';
import en from '../i18n/en';
import sq from '../i18n/sq';
import {
  deviceSession,
  getNavigatorHid,
  getNavigatorSerial,
  getNavigatorUsb,
  getPlatformHint,
  hasCapability,
  isWebHidAvailable,
  isWebSerialAvailable,
  isWebUsbAvailable,
  probeCapability,
  registerCapabilityProbe,
  type CapabilityEnv
} from '../services';
import { CAPABILITY_IDS, type CapabilityId } from '../types';
import { registerWebGlProbe } from '../ui/webgl-probe';
import { initWorkspaceShell, resetWorkspaceShell, setActiveWorkspace } from '../workspaces';
import { lacksRequirement } from '../workspaces/requirements';
import { getExperimentalFlashNote, getMissingCapabilityCopy } from '../workspaces/views/device/capability-copy';
import { resetArchEnv } from './helpers/test-env';
import { until } from './helpers/waiting';

const fn = (): void => {};
class Stream { constructor(readonly format: string) {} }
class StreamWithoutRaw { constructor(format: string) { if (format === 'deflate-raw') throw new TypeError('Unsupported format'); } }

const FULL: { navigator: Record<string, unknown>; globals: Record<string, unknown> } = {
  navigator: {
    serial: { requestPort: fn, getPorts: fn },
    usb: { getDevices: fn, requestDevice: fn },
    hid: { getDevices: fn, requestDevice: fn },
    share: fn,
    wakeLock: { request: fn },
    clipboard: { writeText: fn }
  },
  globals: {
    SerialPort: class { setSignals(): void {} },
    showSaveFilePicker: fn,
    CompressionStream: Stream,
    DecompressionStream: Stream,
    WebAssembly: { instantiate: fn },
    Worker: class {}
  }
};
const HEADLESS_IDS = CAPABILITY_IDS.filter((id): id is Exclude<CapabilityId, 'webgl2'> => id !== 'webgl2');

const UA = {
  iphone: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1', maxTouchPoints: 5 },
  iphoneChrome: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/150.0 Mobile/15E148 Safari/604.1', maxTouchPoints: 5 },
  ipad: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Safari/605.1.15', maxTouchPoints: 5 },
  mac: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Safari/605.1.15', maxTouchPoints: 0 },
  androidChrome: { userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36', userAgentData: { platform: 'Android' }, maxTouchPoints: 5 },
  androidFirefox: { userAgent: 'Mozilla/5.0 (Android 15; Mobile; rv:148.0) Gecko/148.0 Firefox/148.0', maxTouchPoints: 5 },
  windows: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36', userAgentData: { platform: 'Windows' }, maxTouchPoints: 10 }
};

describe('#93 capability service', () => {
  afterEach(() => registerCapabilityProbe('webgl2', null));

  it('answers every headless capability with yes in a complete browser and with no in an empty one', () => {
    for (const id of HEADLESS_IDS) {
      expect(probeCapability(id, FULL), `${id} present`).toBe(true);
      expect(probeCapability(id, { navigator: {}, globals: {} }), `${id} absent`).toBe(false);
      expect(probeCapability(id, {}), `${id} without a navigator`).toBe(false);
    }
  });

  it('depends on nothing but its own API: taking one away changes one answer', () => {
    const owner: Record<(typeof HEADLESS_IDS)[number], ['navigator' | 'globals', string]> = {
      serial: ['navigator', 'serial'],
      serialSignals: ['globals', 'SerialPort'],
      usb: ['navigator', 'usb'],
      hid: ['navigator', 'hid'],
      saveFilePicker: ['globals', 'showSaveFilePicker'],
      compression: ['globals', 'CompressionStream'],
      decompression: ['globals', 'DecompressionStream'],
      wasm: ['globals', 'WebAssembly'],
      worker: ['globals', 'Worker'],
      share: ['navigator', 'share'],
      wakeLock: ['navigator', 'wakeLock'],
      clipboardWrite: ['navigator', 'clipboard']
    };
    for (const id of HEADLESS_IDS) {
      const [side, key] = owner[id];
      const env: CapabilityEnv = { ...FULL, [side]: { ...FULL[side], [key]: undefined } };
      expect(HEADLESS_IDS.filter((other) => !hasCapability(other, env)), id).toEqual([id]);
    }
  });

  it('counts a compression stream without deflate-raw as missing', () => {
    const env = { navigator: {}, globals: { CompressionStream: StreamWithoutRaw, DecompressionStream: StreamWithoutRaw } };
    expect(probeCapability('compression', env)).toBe(false);
    expect(probeCapability('decompression', env)).toBe(false);
  });

  it('does not know the answer when a browser API throws: not offered, but no section is disabled either', () => {
    const navigator = { get usb(): unknown { throw new Error('blocked by policy'); } };
    expect(probeCapability('usb', { navigator, globals: {} })).toBeUndefined();
    expect(hasCapability('usb', { navigator, globals: {} })).toBe(false);
  });

  it('asks the registered WebGL2 probe on demand, keeps a yes and asks again after a no', () => {
    expect(probeCapability('webgl2')).toBeUndefined();
    const probe = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    registerCapabilityProbe('webgl2', probe);
    expect(probe).not.toHaveBeenCalled();
    expect([1, 2, 3].map(() => probeCapability('webgl2'))).toEqual([false, true, true]);
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it('probes WebGL2 with a canvas from the UI layer and gives the context back', () => {
    registerWebGlProbe();
    expect(lacksRequirement(['webgl2']), 'jsdom has no WebGL').toBe(true);
    const loseContext = vi.fn();
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({ getExtension: () => ({ loseContext }) } as never);
    try {
      expect(lacksRequirement(['webgl2'])).toBe(false);
      expect(getContext).toHaveBeenCalledWith('webgl2');
      expect(loseContext).toHaveBeenCalledTimes(1);
    } finally {
      getContext.mockRestore();
    }
  });
});

describe('#93 platform hint: wording only', () => {
  it('recognises iPhone, iPad (which claims to be a Mac) and Android, everything else is "other"', () => {
    const hints = Object.fromEntries(Object.entries(UA).map(([name, navigator]) => [name, getPlatformHint({ navigator })]));
    expect(hints).toEqual({
      iphone: 'ios', iphoneChrome: 'ios', ipad: 'ios', mac: 'other', androidChrome: 'android', androidFirefox: 'android', windows: 'other'
    });
    expect(getPlatformHint({})).toBe('other');
  });

  it('gates nothing by user agent: the same APIs give the same answers on every platform', () => {
    for (const [name, agent] of Object.entries(UA)) {
      for (const id of HEADLESS_IDS) {
        expect(probeCapability(id, { ...FULL, navigator: { ...FULL.navigator, ...agent } }), `${id} on ${name}`).toBe(true);
        expect(probeCapability(id, { navigator: agent, globals: {} }), `no ${id} on ${name}`).toBe(false);
      }
    }
  });

  it('is the only reader of the user agent, and only the Device copy asks for the hint', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .map((f) => f.replaceAll('\\', '/'))
      .filter((f) => f.endsWith('.ts') && !f.startsWith('__tests__/') && !f.startsWith('i18n/'));
    const using = (re: RegExp): string[] => files.filter((f) => re.test(readFileSync(join('src', f), 'utf8'))).sort();
    expect(using(/userAgent|navigator\.(?:platform|vendor)\b/)).toEqual(['services/capabilities.ts']);
    expect(using(/getPlatformHint/)).toEqual(['services/capabilities.ts', 'workspaces/views/device/capability-copy.ts']);
    expect(using(/getBrowserName/), 'a line in a report, nothing else').toEqual(['services/capabilities.ts', 'ui/error-box.ts']);
  });
});

describe('#93 Device workspace without USB access', () => {
  const nav = navigator as unknown as Record<string, unknown>;
  const define = (props: Record<string, unknown>): void => {
    for (const [key, value] of Object.entries(props)) Object.defineProperty(nav, key, { configurable: true, value });
  };
  const stage = (): HTMLElement => document.getElementById('workspaceStage')!;
  const banner = (): string => stage().querySelector('.dev-capability-banner:not(#devAndroidNote)')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const openDevice = (): void => {
    resetArchEnv('kcomp-v2');
    initWorkspaceShell();
    setActiveWorkspace('device');
  };

  beforeEach(async () => { await deviceSession.resetForTests(); });
  afterEach(async () => {
    for (const key of ['serial', 'usb', 'hid', 'userAgent', 'userAgentData', 'maxTouchPoints']) delete nav[key];
    await deviceSession.resetForTests();
    resetWorkspaceShell();
    document.body.innerHTML = '';
  });

  it('has a translated text for every platform, and none of the mobile ones sends the user to a desktop browser', () => {
    for (const platform of ['other', 'ios', 'android'] as const) {
      for (const key of Object.values(getMissingCapabilityCopy(platform))) {
        for (const [lang, dict] of Object.entries({ en, de, sq })) expect(dict.strings[key], `${lang} ${key}`).toBeTruthy();
        if (platform !== 'other') expect(en.strings[key], key).not.toMatch(/Edge|Brave/);
      }
    }
  });

  it('simulated iOS: names the platform limit, disables USB and still runs the Demo Stream', async () => {
    define(UA.ipad);
    openDevice();
    expect(banner()).toContain('iPhone or iPad (Apple WebKit restriction)');
    expect(banner()).toContain('Demo Stream');
    expect(banner()).not.toContain('Edge');
    expect(stage().querySelector('#devAutoResetInfo')!.textContent).toBe(en.strings['dev.autoResetInfoIos']);
    expect(stage().querySelector<HTMLButtonElement>('#btnDevConnect')!.disabled).toBe(true);

    stage().querySelector<HTMLButtonElement>('#btnDevSim')!.click();
    await until(() => expect(deviceSession.getSnapshot().portState).toBe('monitoring'));
    expect(deviceSession.getSnapshot().mode).toBe('simulator');
  });

  it('Android without Web Serial: Chrome 148 and the in-app browser hint', () => {
    define(UA.androidChrome);
    openDevice();
    expect(banner()).toContain('Chrome 148');
    expect(banner()).toContain('In-app browsers');
    expect(stage().querySelector<HTMLButtonElement>('#btnDevConnect')!.disabled).toBe(true);
  });

  it('Android with Web Serial: USB is offered like anywhere else, only the missing WebHID reset is explained', () => {
    define({ ...UA.androidChrome, serial: FULL.navigator.serial });
    openDevice();
    expect(banner()).toBe('');
    expect(stage().querySelector<HTMLButtonElement>('#btnDevConnect')!.disabled).toBe(false);
    expect(stage().querySelector('#devAutoResetInfo')!.textContent).toBe(en.strings['dev.autoResetInfoNoWebHidAndroid']);
  });

  it('#94: marks boards nobody has flashed from Android yet, for the API the upload really needs, and nowhere else', () => {
    const [serial, usbasp] = ['kcomp-v2', 'tinyarcbuddy'].map((id) => ({ ...BOARDS[id].flashProfile!, androidVerified: undefined }));
    expect(getExperimentalFlashNote(serial, 'android'), 'without Web Serial the banner explains it').toBeNull();
    define({ serial: FULL.navigator.serial });
    expect(getExperimentalFlashNote(serial, 'android')?.note).toBe('dev.androidNoteSerial');
    expect(getExperimentalFlashNote(usbasp, 'android')).toBeNull();
    define({ usb: FULL.navigator.usb });
    expect(getExperimentalFlashNote(usbasp, 'android')?.note).toBe('dev.androidNoteUsb');
    expect(getExperimentalFlashNote({ ...serial, androidVerified: '2027-01-15' }, 'android')).toBeNull();
    expect(getExperimentalFlashNote({ ...serial, protocol: 'none' }, 'android')).toBeNull();
    expect([getExperimentalFlashNote(serial, 'other'), getExperimentalFlashNote(serial, 'ios'), getExperimentalFlashNote(undefined, 'android')]).toEqual([null, null, null]);
    for (const key of ['dev.androidBadge', 'dev.androidNoteSerial', 'dev.androidNoteUsb']) {
      for (const [lang, dict] of Object.entries({ en, de, sq })) expect(dict.strings[key], `${lang} ${key}`).toBeTruthy();
    }
  });

  it('#94: a board names the day of its Android test, checked by the board validator', () => {
    const errors = (androidVerified: unknown): readonly string[] => {
      const board = structuredClone(BOARDS['kcomp-v2']);
      return validateBoardJson({ ...board, flashProfile: { ...board.flashProfile, androidVerified } }).errors;
    };
    expect(errors('2027-01-15')).toEqual([]);
    for (const wrong of [true, '', '15.01.2027', '2027-02-30', '2027-1-5']) {
      expect(errors(wrong), String(wrong)).toEqual(['flashProfile.androidVerified: date YYYY-MM-DD required']);
    }
  });

  it('#94: the Android note changes no control', () => {
    const controls = (): string[] => Array.from(stage().querySelectorAll<HTMLButtonElement>('.dev-toolbar button, .dev-toolbar select, #devUploadPanel button'))
      .map((el) => `${el.id} ${el.disabled} ${el.classList.contains('hidden')}`);
    define({ serial: FULL.navigator.serial });
    openDevice();
    expect(stage().querySelector('#devAndroidNote')).toBeNull();
    const desktop = controls();
    resetWorkspaceShell();
    document.body.innerHTML = '';
    define(UA.androidChrome);
    openDevice();
    const note = stage().querySelector<HTMLElement>('#devAndroidNote')!;
    expect(note.textContent).toContain(en.strings['dev.androidBadge']);
    expect(note.textContent).toContain('Chrome 148');
    expect(note.classList.contains('dev-only-flash'), 'below 1024 px only in the Flash section').toBe(true);
    expect(controls()).toEqual(desktop);
  });

  it('desktop without Web Serial keeps its text', () => {
    openDevice();
    expect(banner()).toContain(en.strings['dev.noWebSerialTitle']);
    expect(stage().querySelector('#devAutoResetInfo')!.textContent).toBe(en.strings['dev.autoResetInfoNoWebSerial']);
  });

  it('flash info lists Android and iOS and shows WebUSB next to the other two APIs', () => {
    define({ usb: FULL.navigator.usb });
    openDevice();
    stage().querySelector<HTMLButtonElement>('#btnDevFlashInfo')!.click();
    const body = stage().querySelector<HTMLElement>('#devFlashInfoBody')!;
    const rows = Array.from(body.querySelectorAll('tbody tr')).map((tr) => Array.from(tr.querySelectorAll('td')).slice(0, 3).map((td) => td.textContent!.trim()));
    expect(rows).toContainEqual(['Android Chrome', '✓', '✕']);
    expect(rows).toContainEqual(['iPhone / iPad', '✕', '✕']);
    expect(body.textContent).toContain('Chrome 148');
    expect(Array.from(body.querySelectorAll('.dev-cap-chip.is-ok')).map((el) => el.textContent)).toEqual(['✓ WebUSB: Available']);
  });

  it('the availability helpers and API getters give the answer of the service', () => {
    const answers = (): boolean[] => [isWebSerialAvailable(), isWebUsbAvailable(), isWebHidAvailable()];
    expect(answers()).toEqual([false, false, false]);
    expect([getNavigatorSerial(), getNavigatorUsb(), getNavigatorHid()]).toEqual([null, null, null]);
    define({ serial: FULL.navigator.serial, usb: FULL.navigator.usb, hid: FULL.navigator.hid });
    expect(answers()).toEqual([true, true, true]);
    expect([getNavigatorSerial(), getNavigatorUsb(), getNavigatorHid()]).toEqual([nav.serial, nav.usb, nav.hid]);
  });
});
