// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// MicroPython Serverless Raw-REPL Uploader, selftest.py & Device Workspace Integration Tests (M2)
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ESP32_S3_DEVKIT_BOARD, KCOMP_V2_BOARD, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { initI18n, t } from '../i18n';
import { state, getActiveOnboardDefs } from '../core/state';
import { addComponent, computeDipStates } from '../core/hardware';
import { buildSketchString } from '../core/codegen';
import { buildSelfTestSpec, generateMicroPythonSelfTest } from '../core/selftest';
import {
  EsptoolFlasher,
  MicroPythonReplFlasher,
  bytesToBase64,
  computeSha256Hex,
  createEspSingleBinArtifact,
  createMicroPythonScriptArtifact,
  deviceSession,
  fetchCachedMicropythonFirmware,
  flashStrategyRegistry,
  isMicropythonReplMissingError,
  registerCompilerProvider,
  verifyMicropythonBinary,
  type WebSerialPortLike
} from '../services';
import { appBus, projectStore, settingsStore } from '../store';
import { createDeviceWorkspaceModule } from '../workspaces/views/device-view';

interface MockReplState {
  opened: boolean;
  closed: boolean;
  inRawRepl: boolean;
  files: Record<string, Uint8Array>;
  activeFile: string | null;
  activeChunks: Uint8Array[];
  postExitTx: string;
  softRebooted: boolean;
  injectExecError: string | null;
  silent: boolean;
  ignoreFirstCtrlA: number;
  signalCalls: Array<{ dataTerminalReady?: boolean; requestToSend?: boolean }>;
}

function concatBytes(chunks: ReadonlyArray<Uint8Array>): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function createMockMicroPythonPort(opts: {
  injectExecError?: string | null;
  silent?: boolean;
  ignoreFirstCtrlA?: number;
} = {}): {
  port: WebSerialPortLike;
  repl: MockReplState;
} {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const repl: MockReplState = {
    opened: false,
    closed: false,
    inRawRepl: false,
    files: {},
    activeFile: null,
    activeChunks: [],
    postExitTx: '',
    softRebooted: false,
    injectExecError: opts.injectExecError ?? null,
    silent: Boolean(opts.silent),
    ignoreFirstCtrlA: opts.ignoreFirstCtrlA ?? 0,
    signalCalls: []
  };

  let rxController: ReadableStreamDefaultController<Uint8Array> | null = null;
  let rawCmdBuf = '';

  const pushRx = (text: string): void => {
    if (rxController) {
      rxController.enqueue(encoder.encode(text));
    }
  };

  const handleRawCommand = (cmd: string): void => {
    if (repl.injectExecError) {
      pushRx(`OK\x04${repl.injectExecError}\x04>`);
      return;
    }
    const openMatch = cmd.match(/_f\s*=\s*open\('([^']+)',\s*'wb'\)/);
    if (openMatch) {
      repl.activeFile = openMatch[1];
      repl.activeChunks = [];
      pushRx('OK\x04\x04>');
      return;
    }
    const writeMatch = cmd.match(/_f\.write\(_b\.a2b_base64\('([A-Za-z0-9+/=]*)'\)\)/);
    if (writeMatch && repl.activeFile) {
      const bin = Buffer.from(writeMatch[1], 'base64');
      repl.activeChunks.push(new Uint8Array(bin));
      pushRx('OK\x04\x04>');
      return;
    }
    if (cmd.includes('_f.close()') && repl.activeFile) {
      repl.files[repl.activeFile] = concatBytes(repl.activeChunks);
      repl.activeFile = null;
      repl.activeChunks = [];
      pushRx('OK\x04\x04>');
      return;
    }
    const statMatch = cmd.match(/os\.stat\('([^']+)'\)\[6\]/);
    if (statMatch) {
      const f = repl.files[statMatch[1]];
      if (!f) {
        pushRx('OK\x04OSError: [Errno 2] ENOENT\x04>');
      } else {
        pushRx(`OK${f.length}\r\n\x04\x04>`);
      }
      return;
    }
    pushRx('OKran-in-ram\r\n\x04\x04>');
  };

  let readable: ReadableStream<Uint8Array> | null = null;
  let writable: WritableStream<Uint8Array> | null = null;

  const port: WebSerialPortLike = {
    get readable() {
      return readable;
    },
    get writable() {
      return writable;
    },
    async open() {
      repl.opened = true;
      repl.closed = false;
      readable = new ReadableStream<Uint8Array>({
        start(ctrl) {
          rxController = ctrl;
        }
      });
      writable = new WritableStream<Uint8Array>({
        write(chunk) {
          if (repl.silent) return;
          for (const b of chunk) {
            if (!repl.inRawRepl) {
              if (b === 0x01) {
                if (repl.ignoreFirstCtrlA > 0) {
                  repl.ignoreFirstCtrlA--;
                  continue;
                }
                repl.inRawRepl = true;
                rawCmdBuf = '';
                pushRx('raw REPL; CTRL-B to exit\r\n>');
              } else if (b === 0x04) {
                repl.softRebooted = true;
              } else if (b !== 0x03 && b !== 0x0d) {
                repl.postExitTx += decoder.decode(new Uint8Array([b]));
              } else if (b === 0x0d && repl.postExitTx.length > 0) {
                repl.postExitTx += '\r';
              }
            } else if (b === 0x02) {
              repl.inRawRepl = false;
              pushRx('\r\n>>> ');
            } else if (b === 0x04) {
              const cmd = rawCmdBuf;
              rawCmdBuf = '';
              handleRawCommand(cmd);
            } else {
              rawCmdBuf += decoder.decode(new Uint8Array([b]));
            }
          }
        }
      });
    },
    async close() {
      repl.closed = true;
      try {
        rxController?.close();
      } catch (_) {}
      rxController = null;
      readable = null;
      writable = null;
    },
    async setSignals(signals) {
      repl.signalCalls.push({ ...signals });
    },
    getInfo() {
      return { usbVendorId: 0x303a, usbProductId: 0x1001 };
    }
  };

  return { port, repl };
}

function resetM2Env() {
  initI18n();
  projectStore.reset();
  registerCompilerProvider(null);
  const board = setActiveBoard('esp32-s3-devkit');
  state.boardId = board.id;
  state.codeProfile = 'micropython-esp32';
  state.carrierEnabled = Boolean(board.carrier?.defaultEnabled);
  state.catalog = CATALOG;
  state.projectName = 'Classroom Lab';
  state.active = [];
  state.codeBlocks = [];
  state.onboard = {};
  for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
  state.svgCache.clear();
  for (const comp of CATALOG.components) {
    state.svgCache.set(comp.svgFile, document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  }
}

describe('MicroPython Raw-REPL Protocol Flasher (Serverless M2)', () => {
  beforeEach(async () => {
    await deviceSession.resetForTests();
    resetM2Env();
  });

  afterEach(async () => {
    await deviceSession.resetForTests();
  });

  it('encodes UTF-8 base64 accurately and resolves strategy only for MicroPython-capable boards', () => {
    for (const sample of ['', 'a', 'ab', 'abc', 'I²C 23.5°C — ESP32-S3!']) {
      const bytes = new TextEncoder().encode(sample);
      expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    }

    const artifact = createMicroPythonScriptArtifact('print("hi")\r\n', {
      filename: 'main.py',
      remotePath: 'main.py',
      boardId: 'esp32-s3-devkit'
    });
    expect(artifact.source).toBe('print("hi")\n');
    expect(artifact.byteLength).toBe(12);
    expect(artifact.runAfterWrite).toBe(true);

    expect(flashStrategyRegistry.resolve(ESP32_S3_DEVKIT_BOARD, artifact)?.id).toBe('micropython-repl');
    expect(flashStrategyRegistry.resolve(KCOMP_V2_BOARD, artifact)).toBeNull();
  });

  it('uploads multi-chunk UTF-8 main.py via Raw-REPL, verifies remote file size, and triggers soft reboot', async () => {
    const bigScript = [
      '# ESP32-S3 Classroom Script — Temperatur (°C) & I²C',
      ...Array.from({ length: 45 }, (_, i) => `print("line_${i}: value=", ${i * 3.14})`)
    ].join('\n');
    const artifact = createMicroPythonScriptArtifact(bigScript, {
      filename: 'main.py',
      remotePath: 'main.py',
      boardId: ESP32_S3_DEVKIT_BOARD.id,
      runAfterWrite: true
    });
    expect(artifact.byteLength).toBeGreaterThan(1024);

    const { port, repl } = createMockMicroPythonPort();
    const flasher = new MicroPythonReplFlasher({ settleDelayMs: 1, enterTimeoutMs: 500, execTimeoutMs: 500 });
    const progressPct: number[] = [];

    const res = await flasher.flash(port, ESP32_S3_DEVKIT_BOARD, artifact, {
      verify: true,
      onProgress: (p) => progressPct.push(p.percent)
    });

    expect(res.ok).toBe(true);
    expect(res.verified).toBe(true);
    expect(res.strategyId).toBe('micropython-repl');
    expect(res.bytesWritten).toBe(artifact.byteLength);
    expect(repl.closed).toBe(true);
    expect(repl.softRebooted).toBe(true);
    expect(new TextDecoder().decode(repl.files['main.py'])).toBe(artifact.source);
    expect(progressPct[progressPct.length - 1]).toBe(100);
  });

  it('runs _kcomp_selftest.py via execAfterWrite without overwriting main.py or triggering soft reboot', async () => {
    const { port, repl } = createMockMicroPythonPort();
    repl.files['main.py'] = new TextEncoder().encode('# student main.py\n');

    const artifact = createMicroPythonScriptArtifact('print("@KTEST {}")\n', {
      filename: '_kcomp_selftest.py',
      remotePath: '_kcomp_selftest.py',
      runAfterWrite: false,
      execAfterWrite: "import sys; sys.modules.pop('_kcomp_selftest', None); import _kcomp_selftest\r\n"
    });
    const flasher = new MicroPythonReplFlasher({ settleDelayMs: 1, enterTimeoutMs: 500, execTimeoutMs: 500 });

    const res = await flasher.flash(port, ESP32_S3_DEVKIT_BOARD, artifact, { verify: true });
    expect(res.ok).toBe(true);
    expect(new TextDecoder().decode(repl.files['main.py'])).toBe('# student main.py\n');
    expect(new TextDecoder().decode(repl.files['_kcomp_selftest.py'])).toBe('print("@KTEST {}")\n');
    expect(repl.softRebooted).toBe(false);
    expect(repl.postExitTx).toContain('import _kcomp_selftest');
  });

  it('surfaces MicroPython tracebacks and missing-REPL timeouts cleanly while always closing the port', async () => {
    const artifact = createMicroPythonScriptArtifact('print(1)\n');
    const flasher = new MicroPythonReplFlasher({ settleDelayMs: 1, enterTimeoutMs: 40, execTimeoutMs: 80 });

    const { port: errPort, repl: errRepl } = createMockMicroPythonPort({
      injectExecError: 'OSError: [Errno 28] ENOSPC'
    });
    await expect(flasher.flash(errPort, ESP32_S3_DEVKIT_BOARD, artifact)).rejects.toThrow(/ENOSPC/);
    expect(errRepl.closed).toBe(true);

    const { port: silentPort, repl: silentRepl } = createMockMicroPythonPort({ silent: true });
    await expect(flasher.flash(silentPort, ESP32_S3_DEVKIT_BOARD, artifact)).rejects.toThrow(
      /No MicroPython REPL detected/i
    );
    expect(silentRepl.closed).toBe(true);
    expect(silentRepl.signalCalls[0]).toEqual({ dataTerminalReady: false, requestToSend: false });

    // Regression guard: a delayed first boot (e.g., LittleFS formatting after erase_flash) causes
    // attempt 1 to time out; attempt 2 must reuse the in-flight reader without dropping the REPL banner.
    const { port: slowPort, repl: slowRepl } = createMockMicroPythonPort({ ignoreFirstCtrlA: 1 });
    const slowRes = await flasher.flash(slowPort, ESP32_S3_DEVKIT_BOARD, artifact);
    expect(slowRes.ok).toBe(true);
    expect(slowRepl.signalCalls[0]).toEqual({ dataTerminalReady: false, requestToSend: false });
    expect(slowRepl.closed).toBe(true);
  });
});

describe('Standalone MicroPython selftest.py & Serverless Device Workspace UI', () => {
  beforeEach(async () => {
    await deviceSession.resetForTests();
    resetM2Env();
  });

  afterEach(async () => {
    await deviceSession.resetForTests();
    document.body.innerHTML = '';
  });

  it('generates a standalone @KTEST MicroPython self-test script with I2C, ADC, PWM and zero forbidden terms', async () => {
    await addComponent('bmp280', { skipUndo: true });
    await addComponent('soil-moisture', { skipUndo: true });
    await addComponent('sg90-180', { skipUndo: true });

    const derived = projectStore.recompute();
    const spec = buildSelfTestSpec({
      board: derived.board,
      catalog: CATALOG,
      active: state.active,
      onboard: state.onboard,
      dipStates: derived.dipStates,
      netlist: derived.netlist
    });
    const py = generateMicroPythonSelfTest(spec);

    expect(py).toContain('from machine import Pin, I2C, ADC, PWM');
    expect(py).toContain('I2C_SDA_PIN = 8');
    expect(py).toContain('I2C_SCL_PIN = 9');
    expect(py).toContain('_i2c = I2C(0, scl=Pin(I2C_SCL_PIN), sda=Pin(I2C_SDA_PIN), freq=100_000)');
    expect(py).toContain('ADC.ATTN_11DB');
    expect(py).toContain('"board": "esp32-s3-devkit"');
    expect(py).toContain('print("@KTEST " + json.dumps(payload))');
    expect(py).toContain('KTEST_ACT_COOLDOWN_MS = 1500');
    expect(py).toContain('if cmd == "SCAN":');
    expect(py).toContain('elif cmd == "ACT":');
    expect(py).not.toMatch(/\bArduino\b/i);
    expect(py).not.toMatch(/\bSPI\b/);
  });

  it('shows serverless Upload & Run .py and Run Self-Test (.py) controls in Device Workspace without a compile server', async () => {
    await addComponent('bmp280', { skipUndo: true });
    const derived = projectStore.recompute();
    appBus.handle('codegen:getSketch', () => buildSketchString(computeDipStates()));

    const container = document.createElement('div');
    document.body.appendChild(container);
    const mod = createDeviceWorkspaceModule();
    mod.mount(container, {
      getDerived: () => derived,
      getActiveNodeId: () => 'node_0',
      switchWorkspace: async (id) => id,
      openHardwareCodeTab: () => {},
      setSection: () => {},
      t
    });

    // Primary serverless MicroPython button visible; C++ compile buttons hidden
    const btnRepl = container.querySelector<HTMLButtonElement>('#btnDevReplRun')!;
    const btnVerify = container.querySelector<HTMLButtonElement>('#btnDevVerify')!;
    const btnBuildFlash = container.querySelector<HTMLButtonElement>('#btnDevBuildFlash')!;
    expect(btnRepl.classList.contains('hidden')).toBe(false);
    expect(btnVerify.classList.contains('hidden')).toBe(true);
    expect(btnBuildFlash.classList.contains('hidden')).toBe(true);
    expect(container.querySelector('.dev-target-chip')!.textContent).toContain('RAW-REPL');

    // Open Self-Test drawer -> Run Self-Test (.py) is visible EVEN WITHOUT a compile server!
    container.querySelector<HTMLButtonElement>('#btnDevSelfTest')!.click();
    const btnStRun = container.querySelector<HTMLButtonElement>('#btnDevSelfTestFlash')!;
    expect(btnStRun.classList.contains('hidden')).toBe(false);
    expect(btnStRun.textContent).toContain('.py');
    expect(container.querySelector('#btnDevSelfTestDownload')!.textContent).toContain('.py');

    // Start Demo Simulator -> button becomes enabled and uploads via SimulatorFlasher
    container.querySelector<HTMLButtonElement>('#btnDevSim')!.click();
    await new Promise((r) => setTimeout(r, 40));
    expect(deviceSession.isConnected()).toBe(true);

    const artifact = createMicroPythonScriptArtifact(buildSketchString(computeDipStates()), {
      filename: 'main.py',
      remotePath: 'main.py',
      boardId: derived.board.id
    });
    const simRes = await deviceSession.flashArtifact(artifact, derived.board, { simStepDelayMs: 2 });
    expect(simRes.ok).toBe(true);
    expect(simRes.bytesWritten).toBe(artifact.byteLength);

    mod.unmount();
  });

  it('verifies MicroPython .bin images, passes eraseAll=true to esptool-js & renders Option A + Option B guided installer UI', async () => {
    // 1. Binary verification catches invalid/tiny files and accepts valid 0xE9 ESP32-S3 images
    const badCheck = await verifyMicropythonBinary(new Uint8Array([0x00, 0x01, 0x02]), ESP32_S3_DEVKIT_BOARD);
    expect(badCheck.ok).toBe(false);

    const validBin = new Uint8Array(8192).fill(0x55);
    validBin[0] = 0xe9;
    const goodCheck = await verifyMicropythonBinary(validBin, ESP32_S3_DEVKIT_BOARD);
    expect(goodCheck.ok).toBe(true);
    expect(goodCheck.recommendedOffset).toBe(0);

    // 2. fetchCachedMicropythonFirmware validates X-Firmware-Sha256 cleanly
    const actualSha = (await computeSha256Hex(validBin)) || '';
    const fetched = await fetchCachedMicropythonFirmware(
      { id: 'lab', label: 'Lab', url: 'http://localhost:8787' },
      ESP32_S3_DEVKIT_BOARD,
      {
        fetchImpl: (async () => ({
          ok: true,
          status: 200,
          headers: new Headers({
            'x-firmware-sha256': actualSha,
            'x-firmware-version': '1.29.0',
            'x-firmware-offset': '0',
            'x-firmware-filename': 'mp.bin'
          }),
          async arrayBuffer() {
            return validBin.buffer.slice(validBin.byteOffset, validBin.byteOffset + validBin.byteLength);
          }
        })) as unknown as typeof fetch
      }
    );
    expect(fetched.bytes.byteLength).toBe(8192);
    expect(fetched.eraseAll).toBe(true);
    expect(fetched.flashOffset).toBe(0);
    expect(isMicropythonReplMissingError(new Error('No MicroPython REPL detected (timeout).'))).toBe(true);

    // 3. EsptoolFlasher forwards eraseAll: true to esploader.writeFlash()
    let seenEraseAll = false;
    const flasher = new EsptoolFlasher({
      loader: async () => ({
        Transport: class {
          async disconnect() {}
        } as never,
        ESPLoader: class {
          async main() {
            return 'ESP32-S3';
          }
          async writeFlash(opts: { eraseAll: boolean }) {
            seenEraseAll = opts.eraseAll;
          }
          async after() {}
        } as never
      })
    });
    const fakePort: WebSerialPortLike = {
      readable: null,
      writable: null,
      async open() {},
      async close() {},
      async setSignals() {},
      getInfo: () => ({ usbVendorId: 0x1a86, usbProductId: 0x55d3 })
    };
    const mpArt = createEspSingleBinArtifact(validBin, 0, 'mp.bin', 'esp32-s3-devkit');
    await flasher.flash(fakePort, ESP32_S3_DEVKIT_BOARD, mpArt, { verify: false, eraseAll: true });
    expect(seenEraseAll).toBe(true);

    // 4. Device Workspace UI: Option A serverless installer card + Option B 1-click server button
    const container = document.createElement('div');
    document.body.appendChild(container);
    const mod = createDeviceWorkspaceModule();
    const derived = projectStore.recompute();

    settingsStore.reset();
    settingsStore.setActiveCompilerServer('local-docker', true);
    registerCompilerProvider({
      id: 'local-docker',
      name: 'Local Lab',
      listSupportedBoards: () => ['esp32-s3-devkit'],
      async checkHealth() {
        return {
          online: true,
          providerName: 'Local Lab',
          boards: ['esp32-s3-devkit'],
          micropythonBoards: ['esp32-s3-devkit']
        };
      },
      async compile() {
        return { ok: true, durationMs: 1, diagnostics: [], artifacts: [] };
      }
    });

    mod.mount(container, {
      getDerived: () => derived,
      getActiveNodeId: () => 'node_0',
      switchWorkspace: async (id) => id,
      openHardwareCodeTab: () => {},
      setSection: () => {},
      t
    });
    await new Promise((r) => setTimeout(r, 25));

    // Upload drawer shows MicroPython firmware card; clicking opens banner with official micropython.org link + 1-click Server button
    const mpCard = container.querySelector<HTMLElement>('#devMpFwCard')!;
    expect(mpCard.classList.contains('hidden')).toBe(false);
    container.querySelector<HTMLButtonElement>('#btnDevMpFwOpen')!.click();

    const banner = container.querySelector<HTMLElement>('#devMpFwBanner')!;
    expect(banner.classList.contains('hidden')).toBe(false);
    const dlLink = banner.querySelector<HTMLAnchorElement>('#btnDevMpFwDownload')!;
    expect(dlLink.href).toBe('https://micropython.org/download/ESP32_GENERIC_S3/');
    const srvBtn = banner.querySelector<HTMLButtonElement>('#btnDevMpFwServerInstall')!;
    expect(srvBtn.classList.contains('hidden')).toBe(false);
    expect(srvBtn.textContent).toContain('1.29.0');

    mod.unmount();
    registerCompilerProvider(null);
  });
});
