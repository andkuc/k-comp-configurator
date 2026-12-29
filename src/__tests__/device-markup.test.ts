// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #211: lines from a serial port and answers of a compile server are written by somebody else, too. Whatever the device workspace and
// the settings show of them stays text.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n';
import { HttpCompilerProvider, deviceSession, registerCompilerProvider, type WebSerialNavigatorApi, type WebSerialPortLike } from '../services';
import { appBus, projectStore, settingsStore } from '../store';
import { renderSettingsModalBody } from '../ui/modals/settings';
import { initWorkspaceShell, resetWorkspaceShell, setActiveWorkspace } from '../workspaces';
import { EVIL_TAG, evilIn, evilMarkup } from './helpers/evil-project';
import { state, useBoard } from './helpers/project-state';

const SERVER = { id: 'someone', label: 'Someone', url: 'http://localhost:9191' };
const until = (check: () => void) => vi.waitFor(check, { timeout: 2000, interval: 10 });

/** Every text of an answer replaced, and every number given as a text. */
function spoilt(answer: unknown, field = 'answer'): unknown {
  if (Array.isArray(answer)) return answer.map((item) => spoilt(item, `${field}[]`));
  if (answer !== null && typeof answer === 'object') return Object.fromEntries(Object.entries(answer).map(([k, v]) => [k, spoilt(v, `${field}.${k}`)]));
  return typeof answer === 'boolean' ? answer : evilMarkup(field);
}

const HEALTH = {
  ok: true, apiVersion: '1', serverVersion: '1.0.0', boards: ['kcomp-v2'], micropythonBoards: ['kcomp-v2'], librariesHash: 'h',
  queue: { active: 0, queued: 0, maxConcurrent: 2 }, authRequired: false
};
const REFUSED = {
  ok: false, durationMs: 12, boardId: 'kcomp-v2', error: 'no', rawLog: 'main.ino:1:1: error: no',
  diagnostics: [{ severity: 'error', file: 'main.ino', line: 9, column: 3, message: 'no' }],
  memory: { flashUsed: 1, flashMax: 2, ramUsed: 1, ramMax: 2 }
};

function answerWith(health: unknown, compiled: unknown): void {
  vi.stubGlobal('fetch', async (url: RequestInfo | URL) => ({
    ok: true, status: 200, statusText: 'OK', json: async () => (String(url).endsWith('/health') ? health : compiled)
  }));
}

beforeEach(() => {
  initI18n();
  projectStore.reset();
  settingsStore.reset();
  state.codeProfile = useBoard('kcomp-v2').defaultCodeProfile;
  appBus.handle('codegen:getSketch', () => 'void setup() {}\nvoid loop() {}\n');
  document.body.innerHTML = `<nav id="workspaceSwitchSlot"></nav><section id="workspaceStage"></section><main id="workspace"></main>
    <div id="settingsModal"><div id="settingsModalBody"></div></div>`;
});

afterEach(async () => {
  await deviceSession.resetForTests();
  resetWorkspaceShell();
  registerCompilerProvider(null);
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

it.each([
  ['a diagnostic', { ...REFUSED, diagnostics: [{ ...REFUSED.diagnostics[0], file: evilMarkup('file'), severity: evilMarkup('severity'), message: evilMarkup('message') }] }],
  ['the log', { ...REFUSED, diagnostics: undefined, rawLog: `${evilMarkup('path')}:1:1: error: ${evilMarkup('message')}` }],
  ['the reason', { ...REFUSED, diagnostics: [], error: evilMarkup('error') }],
  ['every field', spoilt(REFUSED)]
])('markup in %s of a compile server stays text', async (_what, compiled) => {
  answerWith(spoilt(HEALTH), compiled);
  registerCompilerProvider(new HttpCompilerProvider({ profile: SERVER }));
  initWorkspaceShell();
  setActiveWorkspace('device');
  const stage = document.getElementById('workspaceStage')!;
  const verify = stage.querySelector<HTMLButtonElement>('#btnDevVerify')!;
  await until(() => expect(verify.classList).not.toContain('hidden'));
  verify.click();
  const panel = stage.querySelector<HTMLElement>('#devCompilePanel')!;
  await until(() => expect(panel.classList).toContain('is-err'));
  expect(panel.textContent).toContain(EVIL_TAG);
  expect(evilIn(document)).toEqual([]);
});

it('markup in what a server says about itself stays text in the settings', async () => {
  answerWith({ ...HEALTH, serverVersion: evilMarkup('version'), boards: [evilMarkup('board')], queue: spoilt(HEALTH.queue, 'queue') }, null);
  settingsStore.addCompilerServer(SERVER);
  renderSettingsModalBody();
  const body = document.getElementById('settingsModalBody')!;
  [...body.querySelectorAll<HTMLButtonElement>('[data-compiler-test]')].at(-1)!.click();
  await until(() => {
    for (const field of ['version', 'board', 'queue.active']) expect(body.textContent).toContain(`<${EVIL_TAG} title="${field}">`);
  });
  expect(evilIn(document)).toEqual([]);
});

/** A device that sends these lines as soon as somebody listens. */
function deviceThatSends(lines: string[]): WebSerialNavigatorApi {
  const sent = new TextEncoder().encode(lines.map((line) => `${line}\n`).join(''));
  const port: WebSerialPortLike = {
    readable: new ReadableStream<Uint8Array>({ start: (controller) => controller.enqueue(sent) }),
    writable: new WritableStream<Uint8Array>(),
    getInfo: () => ({ usbVendorId: 0x303a, usbProductId: 0x1001 }),
    open: async () => {},
    close: async () => {},
    setSignals: async () => {}
  };
  return { requestPort: async () => port, getPorts: async () => [port] };
}

it('markup in lines of a serial port stays text in the monitor, the channels and the plotter', async () => {
  initWorkspaceShell();
  setActiveWorkspace('device');
  const stage = document.getElementById('workspaceStage')!;
  stage.querySelector<HTMLButtonElement>('[data-dev-view-mode="split"]')!.click();
  const lines = [evilMarkup('line'), `${evilMarkup('channel')}:12.5`, `<${EVIL_TAG}>:3`, `temp:${evilMarkup('number')}`, 'temp:21.5'];
  await deviceSession.connectWebSerial(115200, { serialApi: deviceThatSends([...lines, ...lines]) });
  await until(() => {
    for (const field of ['line', 'channel', 'number']) expect(stage.querySelector('#devLogViewport')!.textContent).toContain(`<${EVIL_TAG} title="${field}">`);
    expect(stage.querySelector('[data-plot-ch]')).not.toBeNull();
  });
  expect(evilIn(document)).toEqual([]);
});
