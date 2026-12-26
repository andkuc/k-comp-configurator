// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Device Workspace Suite (v0.4.0): WebSerialTransport, SimulatorTransport, DeviceSessionController & Monitor UI
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ESP32_S3_DEVKIT_BOARD, KCOMP_V2_BOARD, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { addCodeBlock } from '../core/code-blocks';
import { addComponent } from '../core/hardware';
import { state, getActiveOnboardDefs } from '../core/state';
import { initI18n, setLocaleAsync } from '../i18n';
import { appBus } from '../store';
import {
  DeviceSessionController,
  SimulatorTransport,
  WebSerialTransport,
  computeChannelSpectrum,
  deviceSession,
  estimateSampleRate,
  extractTimelineMs,
  identifyUsbSerialChip,
  parseSerialPlotLine,
  sliceSamplesByTimeWindow,
  type SerialPlotSample,
  type WebSerialNavigatorApi,
  type WebSerialOutputSignals,
  type WebSerialPortLike
} from '../services';
import { projectStore } from '../store';
import { initWorkspaceShell, resetWorkspaceShell, setActiveWorkspace } from '../workspaces';
import { computeCursorMeasurement, computePlotYBounds, getPlotChannelColor, resolveHoverSampleIndex } from '../workspaces/views/device-plotter';
import { evaluateAutoResetSupport, formatExternalProgrammerCli } from '../workspaces/views/device/shared';
import { applyProjectDocument } from '../core/persistence';
import { PROJECT_SCHEMA_ID } from '../core/document';

function createMockSerialApi(chunks: string[], vendorId = 0x303a, productId = 0x1001) {
  const written: string[] = [];
  const signals: WebSerialOutputSignals[] = [];
  let closed = false;
  let openedBaud = 0;

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  let readableStream: ReadableStream<Uint8Array> | null = null;
  let writableStream: WritableStream<Uint8Array> | null = null;

  const port: WebSerialPortLike = {
    get readable() {
      return readableStream;
    },
    get writable() {
      return writableStream;
    },
    getInfo() {
      return { usbVendorId: vendorId, usbProductId: productId };
    },
    async open(opts) {
      openedBaud = opts.baudRate;
      closed = false;
      let idx = 0;
      readableStream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (idx < chunks.length) {
            controller.enqueue(encoder.encode(chunks[idx++]));
          } else {
            controller.close();
          }
        }
      });
      writableStream = new WritableStream<Uint8Array>({
        write(chunk) {
          written.push(decoder.decode(chunk));
        }
      });
    },
    async close() {
      closed = true;
      readableStream = null;
      writableStream = null;
    },
    async setSignals(sig) {
      signals.push({ ...sig });
    }
  };

  const api: WebSerialNavigatorApi = {
    async requestPort() {
      return port;
    },
    async getPorts() {
      return [port];
    }
  };

  return {
    api,
    written,
    signals,
    getOpenedBaud: () => openedBaud,
    isClosed: () => closed
  };
}

function setupDeviceDom(boardId = 'esp32-s3-devkit') {
  initI18n();
  resetWorkspaceShell();
  projectStore.reset();
  const board = setActiveBoard(boardId);
  state.boardId = board.id;
  state.codeProfile = board.defaultCodeProfile;
  state.carrierEnabled = Boolean(board.carrier?.defaultEnabled);
  state.catalog = CATALOG;
  state.active = [];
  state.codeBlocks = [];
  state.onboard = {};
  for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
  if (board.capabilities.hasWirelessSlot) state.onboard.onboard_wireless = false;

  state.svgCache.clear();
  for (const comp of CATALOG.components) {
    state.svgCache.set(comp.svgFile, document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  }

  document.body.innerHTML = `
    <nav id="workspaceSwitchSlot"></nav>
    <section id="workspaceStage" class="workspace-stage hidden"></section>
    <main id="workspace" class="workspace"></main>`;
}

describe('WebSerialTransport & USB Bridge Identification (v0.4.0)', () => {
  it('identifies common K-Comp V2 and ESP32-S3 USB-UART bridges from VID/PID', () => {
    expect(identifyUsbSerialChip(0x303a, 0x1001)).toContain('Espressif');
    expect(identifyUsbSerialChip(0x1a86, 0x7523)).toContain('CH340');
    expect(identifyUsbSerialChip(0x10c4, 0xea60)).toContain('CP210x');
    expect(identifyUsbSerialChip(0x0403, 0x6001)).toContain('FTDI');
  });

  it('connects to a mocked Web Serial port, splits UTF-8 chunks into lines, writes commands, resets & closes cleanly', async () => {
    const mock = createMockSerialApi(['temp:23.4, hum:', '58.1\r\nReady!\n']);
    const transport = new WebSerialTransport({ serialApi: mock.api });
    const received: string[] = [];
    transport.onLine((l) => received.push(l));

    const info = await transport.connect(115200);
    expect(info.portLabel).toContain('Espressif');
    expect(mock.getOpenedBaud()).toBe(115200);
    expect(transport.getState()).toBe('monitoring');

    // Allow microtasks to drain the ReadableStream chunks
    await new Promise((r) => setTimeout(r, 20));
    expect(received).toEqual(['temp:23.4, hum:58.1', 'Ready!']);

    await transport.writeText('STATUS\n');
    expect(mock.written).toEqual(['STATUS\n']);

    // connect() deasserts DTR/RTS so CH343/CP2102 bridges never hold EN low
    expect(mock.signals).toEqual([{ dataTerminalReady: false, requestToSend: false }]);

    await transport.resetBoard('esp32s3');
    expect(mock.signals).toEqual([
      { dataTerminalReady: false, requestToSend: false },
      { dataTerminalReady: false, requestToSend: true },
      { dataTerminalReady: false, requestToSend: false }
    ]);

    await transport.disconnect();
    expect(transport.getState()).toBe('disconnected');
    expect(mock.isClosed()).toBe(true);
  });
});

describe('SimulatorTransport & DeviceSessionController (v0.4.0)', () => {
  it('generates hardware-aware telemetry for placed sensors and exports .txt & .csv cleanly', async () => {
    const session = new DeviceSessionController(200, 100);
    await session.connectSimulator(() => ({
      boardName: ESP32_S3_DEVKIT_BOARD.name,
      boardShortName: ESP32_S3_DEVKIT_BOARD.shortName,
      mcu: 'esp32s3',
      activeCompIds: ['bmi160'],
      onboardIds: []
    }), 115200, 25);

    expect(session.isConnected()).toBe(true);
    await new Promise((r) => setTimeout(r, 90));

    const snap = session.getSnapshot();
    expect(snap.plotChannels).toEqual(['ax', 'ay', 'az']);
    expect(snap.sampleCount).toBeGreaterThanOrEqual(1);

    await session.sendText('STATUS');
    const logTxt = session.exportLogText();
    expect(logTxt).toContain('STATUS');
    expect(logTxt).toContain('Board=ESP32-S3');

    const csv = session.exportPlotCsv();
    expect(csv.split('\n')[0]).toBe('timestamp_ms,ax,ay,az');

    await session.disconnect();
    expect(session.isConnected()).toBe(false);
  });

  it('produces ECG telemetry when AD8232 is active in SimulatorTransport', () => {
    const sim = new SimulatorTransport(() => ({
      boardName: 'ESP32-S3',
      boardShortName: 'ESP32-S3',
      mcu: 'esp32s3',
      activeCompIds: ['ad8232'],
      onboardIds: []
    }));
    const line = sim.stepOnce();
    expect(line).toMatch(/^t:\d+, ecg:\d+$/);
  });
});

describe('Device Workspace Serial Monitor UI & Persistent Session Lifecycle (v0.4.0)', () => {
  beforeEach(async () => {
    await deviceSession.resetForTests();
    setupDeviceDom('esp32-s3-devkit');
  });

  afterEach(async () => {
    await deviceSession.resetForTests();
    resetWorkspaceShell();
    document.body.innerHTML = '';
  });

  it('mounts the Serial Monitor, renders char_parser Quick-Send chips, and preserves live connection across workspace switches', async () => {
    await addComponent('aht10', { skipUndo: true });
    addCodeBlock('char_parser');
    projectStore.recompute();

    initWorkspaceShell();
    setActiveWorkspace('device');

    const stage = document.getElementById('workspaceStage')!;
    expect(stage.innerHTML).toContain('ESPTOOL');
    expect(stage.querySelector('#devLogViewport')).not.toBeNull();
    // char_parser default chars ("S, X, 1, 2") appear as Quick-Send chips!
    const quickChips = Array.from(stage.querySelectorAll('[data-dev-quick-cmd]')).map((el) => el.textContent);
    expect(quickChips).toEqual(['S', 'X', '1', '2']);

    // Start Demo Stream directly via UI button
    stage.querySelector<HTMLButtonElement>('#btnDevSim')!.click();
    await new Promise((r) => setTimeout(r, 240));
    expect(deviceSession.isConnected()).toBe(true);

    // Switch back to Hardware -> session stays LIVE and Device tab shows green live dot!
    setActiveWorkspace('hardware');
    expect(deviceSession.isConnected()).toBe(true);
    expect(document.querySelector('[data-ws-id="device"] .ws-live-dot')).not.toBeNull();

    // Return to Device -> existing buffered lines & telemetry hydrate immediately!
    setActiveWorkspace('device');
    expect(stage.querySelector('#devLogViewport')!.textContent).toContain('[SIM]');
  });
});


describe('Canvas 2D Live Plotter Math, Controls & Split View (v0.4.1)', () => {
  beforeEach(async () => {
    await deviceSession.resetForTests();
    setupDeviceDom('esp32-s3-devkit');
  });

  afterEach(async () => {
    await deviceSession.resetForTests();
    resetWorkspaceShell();
    document.body.innerHTML = '';
  });

  it('computes damped auto-scale bounds, respects fixed Y-bounds, maps hover X to sample index, and provides distinct colors', () => {
    const samples = [
      { timestampMs: 1000, channels: { temp: 20, hum: 50 } },
      { timestampMs: 1100, channels: { temp: 30, hum: 60 } }
    ];

    const autoB = computePlotYBounds(samples, ['temp', 'hum'], { autoScale: true, fixedMin: null, fixedMax: null });
    expect(autoB.min).toBeLessThan(20);
    expect(autoB.max).toBeGreaterThan(60);

    // Fixed bounds override auto-scale cleanly
    const fixedB = computePlotYBounds(samples, ['temp'], { autoScale: false, fixedMin: 0, fixedMax: 100 });
    expect(fixedB).toEqual({ min: 0, max: 100 });

    // Flat signal still produces non-zero visual span
    const flatB = computePlotYBounds(
      [{ timestampMs: 1000, channels: { v: 42 } }],
      ['v'],
      { autoScale: true, fixedMin: null, fixedMax: null }
    );
    expect(flatB.max).toBeGreaterThan(42);
    expect(flatB.min).toBeLessThan(42);

    // Hover index mapping
    expect(resolveHoverSampleIndex(54, 54, 200, 11)).toBe(0);
    expect(resolveHoverSampleIndex(154, 54, 200, 11)).toBe(5);
    expect(resolveHoverSampleIndex(254, 54, 200, 11)).toBe(10);
    expect(resolveHoverSampleIndex(10, 54, 200, 11)).toBe(-1);

    // Theme-aware channel colors
    expect(getPlotChannelColor(0, false)).not.toBe(getPlotChannelColor(1, false));
    expect(getPlotChannelColor(0, false)).not.toBe(getPlotChannelColor(0, true));
  });

  it('switches cleanly between Split, Monitor, and Plotter modes and populates clickable channel legend from Demo Stream', async () => {
    await addComponent('bmi160', { skipUndo: true });
    projectStore.recompute();

    initWorkspaceShell();
    setActiveWorkspace('device');

    const stage = document.getElementById('workspaceStage')!;
    const grid = stage.querySelector<HTMLElement>('#devBodyGrid')!;
    expect(grid.classList.contains('mode-split')).toBe(true);
    expect(stage.querySelector('#devPlotCanvas')).not.toBeNull();

    // Switch to Plotter-only mode
    stage.querySelector<HTMLButtonElement>('[data-dev-view-mode="plotter"]')!.click();
    expect(grid.classList.contains('mode-plotter')).toBe(true);

    // Switch to Monitor-only mode
    stage.querySelector<HTMLButtonElement>('[data-dev-view-mode="monitor"]')!.click();
    expect(grid.classList.contains('mode-monitor')).toBe(true);

    // Return to Split and start Demo Stream -> BMI160 channels (ax, ay, az) appear as toggleable legend chips
    stage.querySelector<HTMLButtonElement>('[data-dev-view-mode="split"]')!.click();
    stage.querySelector<HTMLButtonElement>('#btnDevSim')!.click();
    await new Promise((r) => setTimeout(r, 260));

    const chChips = Array.from(stage.querySelectorAll<HTMLButtonElement>('[data-plot-ch]'));
    expect(chChips.map((b) => b.dataset.plotCh)).toEqual(['ax', 'ay', 'az']);

    // Clicking a channel chip toggles its muted state cleanly
    chChips[0].click();
    expect(stage.querySelector<HTMLButtonElement>('[data-plot-ch="ax"]')!.classList.contains('is-muted')).toBe(true);

    // Toggling Auto Y exposes fixed Y-min / Y-max inputs
    stage.querySelector<HTMLButtonElement>('#btnDevPlotAuto')!.click();
    expect(stage.querySelector<HTMLElement>('#devPlotFixedWrap')!.classList.contains('hidden')).toBe(false);
  });
});


describe('ECG Timebase, Hardware Timestamps, Measurement Cursor & Opt-In Radix-2 FFT (v0.4.2)', () => {
  beforeEach(async () => {
    await deviceSession.resetForTests();
    setupDeviceDom('esp32-s3-devkit');
  });

  afterEach(async () => {
    await deviceSession.resetForTests();
    resetWorkspaceShell();
    document.body.innerHTML = '';
  });

  it('extracts optional MCU hardware timestamps (t:/ms:) cleanly without plotting them as a data channel', () => {
    const withHw = parseSerialPlotLine('t:12480, ecg:542', 99999);
    expect(withHw).toEqual({
      timestampMs: 99999,
      hwTimestampMs: 12480,
      channels: { ecg: 542 }
    });

    // Single-channel `t:23.4` (e.g. temperature) is preserved as a normal channel when no other channel exists!
    const singleTemp = parseSerialPlotLine('t:23.4', 1000);
    expect(singleTemp).toEqual({
      timestampMs: 1000,
      channels: { t: 23.4 }
    });
  });

  it('de-jitters USB burst plateaus, slices exact time windows, and computes Δt/Hz/BPM cursor metrics', () => {
    // 4 samples arriving in the same millisecond USB burst after a 20 ms gap
    const burst: SerialPlotSample[] = [
      { timestampMs: 1000, channels: { v: 1 } },
      { timestampMs: 1020, channels: { v: 2 } },
      { timestampMs: 1020, channels: { v: 3 } },
      { timestampMs: 1020, channels: { v: 4 } },
      { timestampMs: 1020, channels: { v: 5 } }
    ];
    const { timesMs, usesHardwareClock } = extractTimelineMs(burst);
    expect(usesHardwareClock).toBe(false);
    // Monotonically strictly increasing after de-jittering
    for (let i = 1; i < timesMs.length; i++) {
      expect(timesMs[i]).toBeGreaterThan(timesMs[i - 1]);
    }

    // Time-window slicing retains trailing 5s + 1 anchor sample
    const series: SerialPlotSample[] = [];
    for (let i = 0; i < 100; i++) {
      series.push({ timestampMs: i * 100, hwTimestampMs: i * 100, channels: { ecg: 500 } });
    }
    const sliced = sliceSamplesByTimeWindow(series, 5000);
    expect(sliced.usesHardwareClock).toBe(true);
    expect(sliced.tEndMs - sliced.tStartMs).toBe(5000);
    expect(sliced.samples.length).toBeGreaterThanOrEqual(50);

    // 2-point measurement cursor for 800 ms R-R interval -> 1.25 Hz / 75 BPM
    const meas = computeCursorMeasurement(1000, 1800, 512, 860, 'ecg');
    expect(meas).not.toBeNull();
    expect(meas!.dtMs).toBe(800);
    expect(meas!.freqHz).toBeCloseTo(1.25, 2);
    expect(meas!.bpm).toBe(75);
    expect(meas!.dy).toBe(348);
  });

  it('detects exact 50 Hz mains hum and 1.2 Hz heartbeat peaks via pure Radix-2 FFT with DC removal & Hann window', () => {
    const fs = 200; // 200 Hz -> Nyquist 100 Hz
    const count = 512;
    const samples: SerialPlotSample[] = [];
    for (let i = 0; i < count; i++) {
      const tSec = i / fs;
      // Large DC offset (512) + dominant 50 Hz hum (amp 40) + 1.2 Hz pulse (amp 10)
      const val = 512 + 40 * Math.sin(2 * Math.PI * 50 * tSec) + 10 * Math.sin(2 * Math.PI * 1.2 * tSec);
      samples.push({
        timestampMs: 10000 + i * 5,
        hwTimestampMs: i * 5,
        channels: { ecg: val }
      });
    }

    const rate = estimateSampleRate(samples);
    expect(rate.hz).toBeCloseTo(200, 0);
    expect(rate.usesHardwareClock).toBe(true);

    const spec = computeChannelSpectrum(samples, 'ecg', 512);
    expect(spec.ok).toBe(true);
    expect(spec.fftSize).toBe(512);
    expect(spec.nyquistHz).toBeCloseTo(100, 0);
    expect(spec.peak).not.toBeNull();
    expect(spec.peak!.freqHz).toBeGreaterThan(49.4);
    expect(spec.peak!.freqHz).toBeLessThan(50.6);

    // Insufficient samples returns clean non-crashing status
    const tooFew = computeChannelSpectrum(samples.slice(0, 10), 'ecg');
    expect(tooFew.ok).toBe(false);
    expect(tooFew.reason).toBe('insufficient-samples');
  });

  it('switches cleanly between Time (5s ECG default) and opt-in FFT mode in the Device Workspace UI', async () => {
    await addComponent('ad8232', { skipUndo: true });
    projectStore.recompute();

    initWorkspaceShell();
    setActiveWorkspace('device');

    const stage = document.getElementById('workspaceStage')!;
    const tbSel = stage.querySelector<HTMLSelectElement>('#devPlotTimebaseSel')!;
    expect(tbSel.value).toBe('5s');

    // Start 200 Hz AD8232 ECG Demo Stream -> rate badge shows HW clock!
    stage.querySelector<HTMLButtonElement>('#btnDevSim')!.click();
    await new Promise((r) => setTimeout(r, 260));

    expect(deviceSession.getPlotChannels()).toEqual(['ecg']);
    expect(stage.querySelector('#devPlotRateBadge')!.textContent).toContain('HW');

    // Toggle Opt-In FFT mode -> timebase hides cleanly, FFT button becomes active
    stage.querySelector<HTMLButtonElement>('[data-plot-mode="fft"]')!.click();
    expect(stage.querySelector<HTMLButtonElement>('[data-plot-mode="fft"]')!.classList.contains('active')).toBe(true);
    expect(tbSel.classList.contains('hidden')).toBe(true);

    // Return to Time mode cleanly
    stage.querySelector<HTMLButtonElement>('[data-plot-mode="time"]')!.click();
    expect(tbSel.classList.contains('hidden')).toBe(false);
  });
});

describe('Device UI Restructuring & Browser-Gated Auto-Reset (#14 / #15)', () => {
  const navRecord = navigator as unknown as Record<string, unknown>;
  let origSerial: unknown;
  let origHid: unknown;

  beforeEach(async () => {
    origSerial = navRecord.serial;
    origHid = navRecord.hid;
    delete navRecord.serial;
    delete navRecord.hid;
    await deviceSession.resetForTests();
    setupDeviceDom('kcomp-v2');
  });

  afterEach(async () => {
    if (origSerial === undefined) delete navRecord.serial;
    else navRecord.serial = origSerial;
    if (origHid === undefined) delete navRecord.hid;
    else navRecord.hid = origHid;
    await deviceSession.resetForTests();
    resetWorkspaceShell();
    document.body.innerHTML = '';
  });

  it('evaluates board auto-reset support declaratively from flashProfile.resetChain and browser APIs', () => {
    expect(evaluateAutoResetSupport(KCOMP_V2_BOARD, { webSerial: true, webHid: true })).toEqual({
      supported: true,
      reason: 'supported-webhid',
      requiresWebHid: true,
      primaryStrategy: 'mcp2221-webhid'
    });
    expect(evaluateAutoResetSupport(KCOMP_V2_BOARD, { webSerial: true, webHid: false })).toEqual({
      supported: false,
      reason: 'unsupported-no-webhid',
      requiresWebHid: true,
      primaryStrategy: 'mcp2221-webhid'
    });
    expect(evaluateAutoResetSupport(KCOMP_V2_BOARD, { webSerial: false, webHid: false })).toEqual({
      supported: false,
      reason: 'unsupported-no-webserial',
      requiresWebHid: true,
      primaryStrategy: 'mcp2221-webhid'
    });
    expect(evaluateAutoResetSupport(ESP32_S3_DEVKIT_BOARD, { webSerial: true, webHid: false })).toEqual({
      supported: true,
      reason: 'supported-cdc',
      requiresWebHid: false,
      primaryStrategy: 'cdc-dtr-rts'
    });
    expect(evaluateAutoResetSupport(ESP32_S3_DEVKIT_BOARD, { webSerial: false, webHid: false })).toEqual({
      supported: false,
      reason: 'unsupported-no-webserial',
      requiresWebHid: false,
      primaryStrategy: 'cdc-dtr-rts'
    });
  });

  it('groups toolbar into 3 zones, toggles Upload & Reset panel, and gates Auto-Reset controls by browser support', () => {
    initWorkspaceShell();
    setActiveWorkspace('device');

    const stage = document.getElementById('workspaceStage')!;
    expect(stage.querySelector('.dev-tb-group[data-dev-group="conn"]')).not.toBeNull();
    expect(stage.querySelector('.dev-tb-fw')).not.toBeNull();
    expect(stage.querySelector('.dev-tb-view')).not.toBeNull();

    // Collapsible Upload & Reset panel starts closed
    const toggleBtn = stage.querySelector<HTMLButtonElement>('#btnDevUploadOpts')!;
    const uploadPanel = stage.querySelector<HTMLElement>('#devUploadPanel')!;
    expect(uploadPanel.classList.contains('hidden')).toBe(true);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');

    toggleBtn.click();
    expect(uploadPanel.classList.contains('hidden')).toBe(false);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');

    // Without Web Serial / WebHID, Auto-Reset controls stay hidden and info explains why
    const resetSel = stage.querySelector<HTMLSelectElement>('#devResetModeSelect')!;
    const pairBtn = stage.querySelector<HTMLButtonElement>('#btnDevPairHid')!;
    const infoEl = stage.querySelector<HTMLElement>('#devAutoResetInfo')!;
    expect(resetSel.classList.contains('hidden')).toBe(true);
    expect(pairBtn.classList.contains('hidden')).toBe(true);
    expect(infoEl.textContent).toContain('Web Serial');

    // Close panel cleanly
    stage.querySelector<HTMLButtonElement>('#btnDevUploadPanelClose')!.click();
    expect(uploadPanel.classList.contains('hidden')).toBe(true);

    // With Web Serial + WebHID on K-Comp V2: Auto-Reset + MCP2221 pairing appear with GP3/S1-1 info
    navRecord.serial = { requestPort: async () => ({}), getPorts: async () => [] };
    navRecord.hid = { requestDevice: async () => [], getDevices: async () => [] };
    resetWorkspaceShell();
    initWorkspaceShell();
    setActiveWorkspace('device');

    const stage2 = document.getElementById('workspaceStage')!;
    stage2.querySelector<HTMLButtonElement>('#btnDevUploadOpts')!.click();
    expect(stage2.querySelector<HTMLSelectElement>('#devResetModeSelect')!.classList.contains('hidden')).toBe(false);
    expect(stage2.querySelector<HTMLButtonElement>('#btnDevPairHid')!.classList.contains('hidden')).toBe(false);
    expect(stage2.querySelector<HTMLElement>('#devAutoResetInfo')!.textContent).toContain('MCP2221');

    // With Web Serial only (no WebHID) on K-Comp V2: Auto-Reset hides & info explains WebHID requirement
    delete navRecord.hid;
    resetWorkspaceShell();
    initWorkspaceShell();
    setActiveWorkspace('device');

    const stage3 = document.getElementById('workspaceStage')!;
    stage3.querySelector<HTMLButtonElement>('#btnDevUploadOpts')!.click();
    expect(stage3.querySelector<HTMLSelectElement>('#devResetModeSelect')!.classList.contains('hidden')).toBe(true);
    expect(stage3.querySelector<HTMLButtonElement>('#btnDevPairHid')!.classList.contains('hidden')).toBe(true);
    expect(stage3.querySelector<HTMLElement>('#devAutoResetInfo')!.textContent).toContain('WebHID');

    // On ESP32-S3 with Web Serial (no WebHID needed): Auto-Reset is visible with CDC DTR/RTS info
    setupDeviceDom('esp32-s3-devkit');
    initWorkspaceShell();
    setActiveWorkspace('device');

    const stage4 = document.getElementById('workspaceStage')!;
    stage4.querySelector<HTMLButtonElement>('#btnDevUploadOpts')!.click();
    expect(stage4.querySelector<HTMLSelectElement>('#devResetModeSelect')!.classList.contains('hidden')).toBe(false);
    expect(stage4.querySelector<HTMLButtonElement>('#btnDevPairHid')!.classList.contains('hidden')).toBe(true);
    expect(stage4.querySelector<HTMLElement>('#devAutoResetInfo')!.textContent).toContain('DTR/RTS');
  });

  it('re-renders topbar workspace switcher and mounted Device Workspace shell/plotter/modal immediately on live locale change (no F5)', async () => {
    try {
      await setLocaleAsync('en');
      initWorkspaceShell();
      setActiveWorkspace('device');

      const switcher = document.getElementById('workspaceSwitchSlot')!;
      const stage = document.getElementById('workspaceStage')!;

      // Initial English labels
      expect(switcher.querySelector('[data-ws-id="device"] .ws-tab-lbl')?.textContent).toBe('Device');
      expect(switcher.querySelector('[data-ws-id="program"] .ws-tab-lbl')?.textContent).toBe('Program');
      expect(stage.querySelector('#btnDevSend')?.textContent).toBe('Send');
      expect(stage.querySelector('#btnDevUploadOpts')?.textContent).toContain('Upload');

      // Preserve user state across live language switch: send draft, plotter timebase, open flash-info modal
      const sendInput = stage.querySelector<HTMLInputElement>('#devSendInput')!;
      sendInput.value = 'status?';
      const tbSel = stage.querySelector<HTMLSelectElement>('#devPlotTimebaseSel')!;
      tbSel.value = '30s';
      tbSel.dispatchEvent(new Event('change'));
      stage.querySelector<HTMLButtonElement>('#btnDevUploadOpts')!.click();
      stage.querySelector<HTMLButtonElement>('#btnDevFlashInfo')!.click();
      expect(stage.querySelector('#devFlashInfoModal')?.classList.contains('hidden')).toBe(false);

      // Switch EN -> DE without reloading
      await setLocaleAsync('de');

      expect(switcher.querySelector('[data-ws-id="device"] .ws-tab-lbl')?.textContent).toBe('Gerät');
      expect(switcher.querySelector('[data-ws-id="program"] .ws-tab-lbl')?.textContent).toBe('Programm');
      expect(stage.querySelector('#btnDevSend')?.textContent).toBe('Senden');
      expect(stage.querySelector('#btnDevConnect')?.textContent).toContain('USB verbinden');
      expect(stage.querySelector('#btnDevUploadOpts')?.textContent).toContain('Upload');
      expect(stage.querySelector('#devSendInput')?.getAttribute('placeholder')).toContain('Befehl');
      expect(stage.querySelector<HTMLInputElement>('#devSendInput')?.value).toBe('status?');
      expect(stage.querySelector<HTMLSelectElement>('#devPlotTimebaseSel')?.value).toBe('30s');
      expect(stage.querySelector('#devFlashInfoModal')?.classList.contains('hidden')).toBe(false);
      expect(stage.querySelector('#devFlashInfoTitle')?.textContent).toContain('Kompatibilität');

      // Switch DE -> EN without reloading
      await setLocaleAsync('en');
      expect(switcher.querySelector('[data-ws-id="device"] .ws-tab-lbl')?.textContent).toBe('Device');
      expect(stage.querySelector('#btnDevSend')?.textContent).toBe('Send');
    } finally {
      await setLocaleAsync('en');
    }
  });

  it('formats external-programmer CLI hints and warns explicitly on unknown boardId/compId in applyProjectDocument (#47)', async () => {
    const extBoard = {
      ...KCOMP_V2_BOARD,
      id: 'tiny-arc-buddy',
      flashProfile: {
        ...KCOMP_V2_BOARD.flashProfile!,
        protocol: 'external-programmer' as const,
        programmerName: 'USBasp (ISP)',
        cliHint: 'avrdude -c usbasp -p t85 -U flash:w:{file}:i'
      },
      compile: {
        ...KCOMP_V2_BOARD.compile!,
        outputFilename: 'tiny-arc-buddy.hex'
      }
    };
    expect(formatExternalProgrammerCli(extBoard)).toBe('avrdude -c usbasp -p t85 -U flash:w:tiny-arc-buddy.hex:i');
    expect(formatExternalProgrammerCli(extBoard, 'custom.hex')).toBe('avrdude -c usbasp -p t85 -U flash:w:custom.hex:i');

    const toasts: string[] = [];
    const unsub = appBus.on('ui:toast', ({ msg }) => toasts.push(msg));
    try {
      await applyProjectDocument(
        {
          schema: PROJECT_SCHEMA_ID,
          appVersion: '0.4.6',
          name: 'UnknownTest',
          nodes: [
            {
              id: 'node_0',
              boardId: 'nonexistent-board-xyz',
              codeProfile: 'board-driver-cpp',
              carrierId: null,
              powerDistribution: 'smart',
              onboard: {},
              modules: [{ compId: 'mystery-sensor-99', pinMap: {} }],
              codeBlocks: []
            }
          ],
          links: [],
          uiPrefs: { wireMode: 'smart', snapToGrid: true, codeHints: true }
        },
        false
      );
    } finally {
      unsub();
    }

    expect(toasts.some((m) => m.includes('nonexistent-board-xyz'))).toBe(true);
    expect(toasts.some((m) => m.includes('mystery-sensor-99'))).toBe(true);
  });
});
