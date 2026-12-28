// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic WebUSB USBasp Protocol, Brick-Guard, Tiny Arc Buddy & K-Comp V2 Optiboot Bootloader Test Suite
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOARDS, KCOMP_V2_BOARD, loadBoardBootloaderHex, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { initI18n } from '../i18n';
import {
  USBASP_FUNC_CONNECT,
  USBASP_FUNC_DISCONNECT,
  USBASP_FUNC_ENABLEPROG,
  USBASP_FUNC_READFLASH,
  USBASP_FUNC_SETISPSCK,
  USBASP_FUNC_TRANSMIT,
  USBASP_FUNC_WRITEFLASH,
  USBASP_ISP_SCK_AUTO,
  USBASP_PID,
  USBASP_VID,
  assertSafeAvrFuses,
  burnUsbaspFusesAndBootloader,
  createIHexArtifact,
  deviceSession,
  flashUsbaspArtifact,
  formatUsbaspError,
  registerCompilerProvider,
  type CompileResult,
  type CompilerProvider,
  type WebUsbControlTransferParams,
  type WebUsbDeviceLike,
  type WebUsbInTransferResult,
  type WebUsbNavigatorApi,
  type WebUsbOutTransferResult
} from '../services';
import { projectStore, settingsStore } from '../store';
import { initWorkspaceShell, resetWorkspaceShell, setActiveWorkspace } from '../workspaces';
import { state } from './helpers/project-state';

interface MockUsbaspTargetConfig {
  signature: [number, number, number];
  flashSize: number;
  initialFuses: { low: number; high: number; extended: number; lock: number };
  /** If true, ENABLEPROG fails at USBASP_ISP_SCK_AUTO to simulate a factory-fresh 1 MHz chip. */
  requireSlowSck?: boolean;
  /** Simulate ATmega328P unused upper efuse bits reading back as 0x05 instead of 0xFD. */
  efuseReadMask?: number;
  /** Simulate ATmega328P unused upper lock bits reading back with 0xC0 set. */
  lockReadOrMask?: number;
}

function createMockUsbaspDevice(cfg: MockUsbaspTargetConfig) {
  const flash = new Uint8Array(cfg.flashSize).fill(0xff);
  const fuses = { ...cfg.initialFuses };
  let opened = false;
  let connected = false;
  let currentSck = USBASP_ISP_SCK_AUTO;
  let chipEraseCount = 0;
  let sckHistory: number[] = [];

  const device: WebUsbDeviceLike = {
    get opened() {
      return opened;
    },
    vendorId: USBASP_VID,
    productId: USBASP_PID,
    productName: 'USBasp Mock',
    configuration: { configurationValue: 1 },
    async open() {
      opened = true;
    },
    async close() {
      opened = false;
    },
    async selectConfiguration() {},
    async claimInterface() {},
    async releaseInterface() {},
    async controlTransferIn(setup: WebUsbControlTransferParams, length: number): Promise<WebUsbInTransferResult> {
      // Regression guard: Windows WinUSB rejects zero-length controlTransferIn (wLength=0, dir=IN)!
      if (length <= 0) {
        throw new Error("Failed to execute 'controlTransferIn' on 'USBDevice': A transfer error has occurred.");
      }
      const req = setup.request;
      if (req === USBASP_FUNC_SETISPSCK) {
        currentSck = setup.value;
        sckHistory.push(currentSck);
        return { status: 'ok', data: new DataView(new Uint8Array([0x00]).buffer) };
      }
      if (req === USBASP_FUNC_ENABLEPROG) {
        const failFast = Boolean(cfg.requireSlowSck && currentSck === USBASP_ISP_SCK_AUTO);
        return { status: 'ok', data: new DataView(new Uint8Array([failFast ? 0x01 : 0x00]).buffer) };
      }
      if (req === USBASP_FUNC_TRANSMIT) {
        const b0 = setup.value & 0xff;
        const b1 = (setup.value >> 8) & 0xff;
        const b2 = setup.index & 0xff;
        const b3 = (setup.index >> 8) & 0xff;
        const resp = new Uint8Array([0x00, b0, b1, 0x00]);
        if (b0 === 0x30 && b1 === 0x00 && b2 <= 2) {
          resp[3] = cfg.signature[b2];
        } else if (b0 === 0xf0) {
          resp[3] = 0x00; // Ready
        } else if (b0 === 0xac && b1 === 0x80) {
          flash.fill(0xff);
          chipEraseCount++;
        } else if (b0 === 0x50 && b1 === 0x00) {
          resp[3] = fuses.low;
        } else if (b0 === 0x58 && b1 === 0x08) {
          resp[3] = fuses.high;
        } else if (b0 === 0x50 && b1 === 0x08) {
          resp[3] = cfg.efuseReadMask !== undefined ? (fuses.extended & cfg.efuseReadMask) : fuses.extended;
        } else if (b0 === 0x58 && b1 === 0x00) {
          resp[3] = cfg.lockReadOrMask !== undefined ? (fuses.lock | cfg.lockReadOrMask) : fuses.lock;
        } else if (b0 === 0xac && b1 === 0xa0) {
          fuses.low = b3;
        } else if (b0 === 0xac && b1 === 0xa8) {
          fuses.high = b3;
        } else if (b0 === 0xac && b1 === 0xa4) {
          fuses.extended = b3;
        } else if (b0 === 0xac && b1 === 0xe0) {
          fuses.lock = b3;
        }
        return { status: 'ok', data: new DataView(resp.buffer) };
      }
      if (req === USBASP_FUNC_READFLASH) {
        const addr = setup.value;
        const slice = flash.slice(addr, addr + length);
        return { status: 'ok', data: new DataView(slice.buffer, slice.byteOffset, slice.byteLength) };
      }
      return { status: 'stall' };
    },
    async controlTransferOut(setup: WebUsbControlTransferParams, data?: BufferSource): Promise<WebUsbOutTransferResult> {
      if (setup.request === USBASP_FUNC_CONNECT) {
        connected = true;
        return { status: 'ok', bytesWritten: 0 };
      }
      if (setup.request === USBASP_FUNC_DISCONNECT) {
        connected = false;
        return { status: 'ok', bytesWritten: 0 };
      }
      if (setup.request !== USBASP_FUNC_WRITEFLASH || !data) {
        return { status: 'stall', bytesWritten: 0 };
      }
      const bytes =
        data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      flash.set(bytes, setup.value);
      return { status: 'ok', bytesWritten: bytes.byteLength };
    }
  };

  return {
    device,
    flash,
    fuses,
    get connected() {
      return connected;
    },
    get chipEraseCount() {
      return chipEraseCount;
    },
    get sckHistory() {
      return sckHistory;
    }
  };
}

function makeTinySampleHex(): string {
  const payload = [0x12, 0xc0, 0x2b, 0xc0, 0x2a, 0xc0, 0x29, 0xc0, 0x28, 0xc0, 0x27, 0xc0, 0x26, 0xc0, 0x25, 0xc0];
  const bytes = [payload.length, 0x00, 0x00, 0x00, ...payload];
  const csum = (-bytes.reduce((a, b) => a + b, 0)) & 0xff;
  const line = ':' + [...bytes, csum].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
  return `${line}\n:00000001FF`;
}

describe('Headless WebUSB USBasp Flasher, Auto-Slow-SCK & Brick-Guard', () => {
  it('matches canonical Thomas Fischl usbasp.h numeric vendor request opcodes', () => {
    expect(USBASP_FUNC_CONNECT).toBe(1);
    expect(USBASP_FUNC_DISCONNECT).toBe(2);
    expect(USBASP_FUNC_TRANSMIT).toBe(3);
    expect(USBASP_FUNC_READFLASH).toBe(4);
    expect(USBASP_FUNC_ENABLEPROG).toBe(5);
    expect(USBASP_FUNC_WRITEFLASH).toBe(6);
    expect(USBASP_FUNC_SETISPSCK).toBe(10);
  });

  it('flashes & verifies Tiny Arc Buddy ATtiny85 HEX with automatic Slow-SCK fallback for 1 MHz chips', async () => {
    const tinyBoard = BOARDS['tinyarcbuddy'];
    expect(tinyBoard).toBeDefined();
    const mock = createMockUsbaspDevice({
      signature: [0x1e, 0x93, 0x0b],
      flashSize: 8192,
      initialFuses: { low: 0x62, high: 0xdf, extended: 0xff, lock: 0xff },
      requireSlowSck: true
    });

    const artifact = createIHexArtifact(makeTinySampleHex(), 'tinyarcbuddy.hex', 'tinyarcbuddy');
    const logs: string[] = [];
    const res = await flashUsbaspArtifact(mock.device, tinyBoard, artifact, {
      stepDelayMs: 0,
      onLog: (m) => logs.push(m)
    });

    expect(res.ok).toBe(true);
    expect(res.strategyId).toBe('usbasp-webusb');
    expect(res.verified).toBe(true);
    expect(res.bytesWritten).toBe(16);
    expect(mock.chipEraseCount).toBe(1);
    expect(mock.sckHistory.length).toBeGreaterThanOrEqual(2);
    expect(mock.flash[0]).toBe(0x12);
    expect(mock.flash[1]).toBe(0xc0);
    expect(mock.connected).toBe(false);
    expect(mock.device.opened).toBe(false);
    expect(logs.some((l) => l.includes('93.75 kHz'))).toBe(true);
  });

  it('burns Tiny Arc Buddy 8 MHz fuses (0xE2 / 0xDF / 0xFF) and enforces hard brick-guard against RSTDISBL/DWEN/ICSP-disable', async () => {
    const tinyBoard = BOARDS['tinyarcbuddy'];
    const mock = createMockUsbaspDevice({
      signature: [0x1e, 0x93, 0x0b],
      flashSize: 8192,
      initialFuses: { low: 0x62, high: 0xdf, extended: 0xff, lock: 0xff },
      requireSlowSck: true
    });

    const res = await burnUsbaspFusesAndBootloader(mock.device, tinyBoard, { stepDelayMs: 0 });
    expect(res.ok).toBe(true);
    expect(res.fusesVerified).toBe(true);
    expect(res.bootloaderFlashed).toBe(false);
    expect(mock.fuses.low).toBe(0xe2);
    expect(mock.fuses.high).toBe(0xdf);
    expect(mock.fuses.extended).toBe(0xff);

    // Brick-guard blocks dangerous high fuses
    expect(() => assertSafeAvrFuses('attiny85', { low: 0xe2, high: 0x5f, extended: 0xff })).toThrow(/RSTDISBL/);
    expect(() => assertSafeAvrFuses('attiny85', { low: 0xe2, high: 0x9f, extended: 0xff })).toThrow(/DWEN/);
    expect(() => assertSafeAvrFuses('atmega328p', { low: 0xff, high: 0xff, extended: 0xfd })).toThrow(/ICSP/);

    // Signature mismatch aborts BEFORE chip erase
    const wrongChip = createMockUsbaspDevice({
      signature: [0x1e, 0x95, 0x0f], // ATmega328P instead of ATtiny85
      flashSize: 32768,
      initialFuses: { low: 0xff, high: 0xde, extended: 0xfd, lock: 0x0f }
    });
    await expect(burnUsbaspFusesAndBootloader(wrongChip.device, tinyBoard, { stepDelayMs: 0 })).rejects.toThrow(
      /signature mismatch/i
    );
    expect(wrongChip.chipEraseCount).toBe(0);

    // Actionable Windows Zadig/WinUSB hint on SecurityError / AccessDenied
    const accessErr = new Error('Access denied.');
    accessErr.name = 'SecurityError';
    expect(formatUsbaspError(accessErr)).toContain('WinUSB');
    expect(formatUsbaspError(accessErr)).toContain('Zadig');
  });

  it('burns real K-Comp V2 Optiboot bootloader.hex @ 0x7E00 + fuses (0xFF / 0xDE / 0xFD, lock 0x0F) with masked ATmega328P readback', async () => {
    const bootHex = await loadBoardBootloaderHex('kcomp-v2');
    expect(bootHex).toBeTruthy();
    expect(bootHex).toContain(':107E0000');

    const mock = createMockUsbaspDevice({
      signature: [0x1e, 0x95, 0x0f],
      flashSize: 32768,
      initialFuses: { low: 0x62, high: 0xd9, extended: 0xff, lock: 0xff },
      requireSlowSck: true,
      efuseReadMask: 0x07, // ATmega328P reads 0xFD back as 0x05
      lockReadOrMask: 0xc0 // ATmega328P reads 0x0F back as 0xCF
    });

    const res = await burnUsbaspFusesAndBootloader(mock.device, KCOMP_V2_BOARD, {
      bootloaderRawHex: bootHex,
      stepDelayMs: 0
    });
    expect(res.ok).toBe(true);
    expect(res.fusesVerified).toBe(true);
    expect(res.bootloaderFlashed).toBe(true);
    expect(res.bytesWritten).toBeGreaterThanOrEqual(490);
    expect(mock.fuses.low).toBe(0xff);
    expect(mock.fuses.high).toBe(0xde);
    expect(mock.fuses.extended).toBe(0xfd);
    expect(mock.fuses.lock).toBe(0x0f);
    // First opcode of Optiboot at 0x7E00 is 0x11 0x24 (eor r1, r1)
    expect(mock.flash[0x7e00]).toBe(0x11);
    expect(mock.flash[0x7e01]).toBe(0x24);
    // Optiboot version marker at 0x7FFE..0x7FFF is 0x04 0x04
    expect(mock.flash[0x7ffe]).toBe(0x04);
    expect(mock.flash[0x7fff]).toBe(0x04);
  });
});

describe('Device Workspace WebUSB USBasp UI Integration', () => {
  const originalUsbDescriptor = Object.getOwnPropertyDescriptor(navigator, 'usb');

  function setMockNavigatorUsb(api: WebUsbNavigatorApi | undefined): void {
    Object.defineProperty(navigator, 'usb', {
      configurable: true,
      writable: true,
      value: api
    });
  }

  beforeEach(() => {
    initI18n();
    projectStore.reset();
    settingsStore.reset();
    state.catalog = CATALOG;
    state.active = [];
    state.codeBlocks = [];
    document.body.innerHTML = `
      <nav id="workspaceSwitchSlot"></nav>
      <main id="workspace" class="workspace"></main>
      <section id="workspaceStage" class="workspace-stage hidden"></section>
    `;
  });

  afterEach(async () => {
    if (originalUsbDescriptor) {
      Object.defineProperty(navigator, 'usb', originalUsbDescriptor);
    } else {
      delete (navigator as unknown as { usb?: unknown }).usb;
    }
    vi.restoreAllMocks();
    registerCompilerProvider(null);
    await deviceSession.resetForTests();
    resetWorkspaceShell();
    setActiveBoard('kcomp-v2');
    state.boardId = 'kcomp-v2';
    state.codeProfile = 'board-driver-cpp';
    document.body.innerHTML = '';
  });

  it('enables direct Build & Flash (USBasp), Flash .hex (USBasp) & Burn Fuses (8 MHz) on Tiny Arc Buddy when WebUSB is available', async () => {
    const b = setActiveBoard('tinyarcbuddy');
    state.boardId = b.id;
    state.codeProfile = b.defaultCodeProfile;
    state.latestSketch = '#include <TinyArcBuddy.h>\nvoid setup() { buddyInit(); }\nvoid loop() {}\n';

    const mock = createMockUsbaspDevice({
      signature: [0x1e, 0x93, 0x0b],
      flashSize: 8192,
      initialFuses: { low: 0xe2, high: 0xdf, extended: 0xff, lock: 0xff }
    });
    const usbApi: WebUsbNavigatorApi = {
      async getDevices() {
        return [mock.device];
      },
      async requestDevice() {
        return mock.device;
      }
    };
    setMockNavigatorUsb(usbApi);

    const sampleHexBytes = new TextEncoder().encode(makeTinySampleHex());
    const mockCompiler: CompilerProvider = {
      id: 'mock-tiny-srv',
      name: 'Local Tiny Server',
      listSupportedBoards: () => ['tinyarcbuddy'],
      async checkHealth() {
        return { online: true, providerName: 'Local Tiny Server', boards: ['tinyarcbuddy'] };
      },
      async compile(): Promise<CompileResult> {
        return {
          ok: true,
          durationMs: 55,
          diagnostics: [],
          artifacts: [{ format: 'ihex', filename: 'tinyarcbuddy.hex', data: sampleHexBytes }]
        };
      }
    };
    registerCompilerProvider(mockCompiler);

    initWorkspaceShell();
    setActiveWorkspace('device');

    const stage = document.getElementById('workspaceStage')!;
    const btnFlashFile = stage.querySelector<HTMLButtonElement>('#btnDevFlashFile')!;
    const btnBuildFlash = stage.querySelector<HTMLButtonElement>('#btnDevBuildFlash')!;
    const btnFuses = stage.querySelector<HTMLButtonElement>('#btnDevExtProgFuses')!;

    expect(btnFlashFile.classList.contains('hidden')).toBe(false);
    expect(btnFlashFile.textContent).toContain('USBasp');
    expect(btnBuildFlash.textContent).toContain('Build & Flash (USBasp)');
    expect(btnFuses.classList.contains('hidden')).toBe(false);
    expect(btnFuses.textContent).toContain('Burn Fuses (8 MHz)');

    // Clicking Build & Flash compiles and flashes directly into the mock ATtiny85 via WebUSB!
    btnBuildFlash.click();
    await vi.waitFor(
      () => {
        expect(mock.flash[0]).toBe(0x12);
        expect(mock.chipEraseCount).toBe(1);
      },
      { timeout: 4000 }
    );
  });

  it('shows K-Comp V2 Bootloader & Fuses USBasp card only in Intermediate/Professional presets (hidden in Beginner)', () => {
    const b = setActiveBoard('kcomp-v2');
    state.boardId = b.id;
    state.codeProfile = b.defaultCodeProfile;
    setMockNavigatorUsb({
      async getDevices() {
        return [];
      },
      async requestDevice() {
        throw new Error('NotFoundError');
      }
    });

    settingsStore.applyPreset('beginner');
    initWorkspaceShell();
    setActiveWorkspace('device');

    const stage = document.getElementById('workspaceStage')!;
    expect(stage.querySelector('#devUsbaspCard')?.classList.contains('hidden')).toBe(true);

    settingsStore.applyPreset('intermediate');
    const card = stage.querySelector<HTMLElement>('#devUsbaspCard')!;
    expect(card.classList.contains('hidden')).toBe(false);
    expect(card.querySelector('#btnDevUsbaspBurn')?.textContent).toContain('Burn Bootloader & Fuses');
  });
});
