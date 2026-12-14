// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless WebUSB USBasp Flasher & Bootloader/Fuse Programmer (ATtiny85 & ATmega328P)
import type { BoardProfile } from '../../types';
import { createIHexArtifact, sliceSegmentsIntoPages } from './intel-hex';
import type { FlashResult, FlashRunOptions, IHexFirmwareArtifact } from './types';
import {
  USBASP_PID,
  USBASP_VID,
  UsbaspProtocol,
  assertSafeAvrFuses,
  formatHexByte,
  formatSignatureHex,
  formatUsbaspError
} from './usbasp-protocol';
import { getNavigatorUsb, type WebUsbDeviceLike, type WebUsbNavigatorApi } from './web-usb-types';

export interface UsbaspFlashOptions extends FlashRunOptions {
  /** Override WebUSB API for deterministic unit tests. */
  usbApi?: WebUsbNavigatorApi | null;
  /** Start directly with Slow SCK (recommended for factory-fresh 1 MHz chips). */
  preferSlowSck?: boolean;
  /** Override step delay (ms) for fast deterministic unit tests. */
  stepDelayMs?: number;
}

export interface UsbaspBurnBootloaderOptions extends UsbaspFlashOptions {
  /** Optional raw Intel HEX string for the bootloader (e.g. K-Comp V2 Optiboot). Omit for fuses-only targets like ATtiny85. */
  bootloaderRawHex?: string | null;
}

export interface UsbaspBurnResult extends FlashResult {
  readonly fusesVerified: boolean;
  readonly bootloaderFlashed: boolean;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const e = new Error('USBasp operation aborted.');
    e.name = 'AbortError';
    throw e;
  }
}

export function boardSupportsUsbasp(board: BoardProfile | null | undefined): boolean {
  return board?.flashProfile?.webUsbProgrammer === 'usbasp';
}

export function boardHasUsbaspFuseConfig(board: BoardProfile | null | undefined): boolean {
  return Boolean(boardSupportsUsbasp(board) && board?.flashProfile?.fuses);
}

/** Finds an already-permitted USBasp device without opening a browser picker. */
export async function findPairedUsbaspDevice(
  usbApi: WebUsbNavigatorApi | null = getNavigatorUsb()
): Promise<WebUsbDeviceLike | null> {
  if (!usbApi) return null;
  const devices = await usbApi.getDevices();
  return devices.find((d) => d.vendorId === USBASP_VID && d.productId === USBASP_PID) ?? null;
}

/**
 * Acquires a USBasp device — reuses an already-permitted device if present, otherwise triggers the
 * WebUSB picker. Must be called synchronously inside a user click gesture before long async work!
 */
export async function acquireUsbaspDevice(
  usbApi: WebUsbNavigatorApi | null = getNavigatorUsb(),
  forcePicker = false
): Promise<WebUsbDeviceLike> {
  if (!usbApi) {
    throw new Error('WebUSB API is not available in this browser (requires Chromium over HTTPS or localhost).');
  }
  if (!forcePicker) {
    const existing = await findPairedUsbaspDevice(usbApi);
    if (existing) return existing;
  }
  return await usbApi.requestDevice({
    filters: [{ vendorId: USBASP_VID, productId: USBASP_PID }]
  });
}

async function verifyTargetSignature(
  proto: UsbaspProtocol,
  board: BoardProfile,
  onLog?: FlashRunOptions['onLog']
): Promise<[number, number, number]> {
  const sig = await proto.readSignature();
  onLog?.(`[USBasp] Target MCU signature: ${formatSignatureHex(sig)}`, 'sys');
  const expected = board.flashProfile?.signature;
  if (expected && (sig[0] !== expected[0] || sig[1] !== expected[1] || sig[2] !== expected[2])) {
    throw new Error(
      `MCU signature mismatch for ${board.shortName}: expected ${formatSignatureHex(expected)}, got ${formatSignatureHex(sig)}.`
    );
  }
  return sig;
}

async function writeAndVerifyPages(
  proto: UsbaspProtocol,
  board: BoardProfile,
  artifact: IHexFirmwareArtifact,
  opts: UsbaspFlashOptions,
  verify: boolean,
  pctStart: number,
  pctEnd: number,
  maxFlashBytes?: number
): Promise<{ bytesWritten: number; pagesWritten: number }> {
  const pageSize = board.flashProfile?.pageSizeBytes ?? 64;
  const flashMax = maxFlashBytes ?? board.flashProfile?.flashSizeBytes ?? board.electrical.flashBytes;
  const pages = sliceSegmentsIntoPages(artifact.segments, pageSize);
  if (pages.length === 0) {
    throw new Error('Firmware image contains zero programmable flash pages.');
  }

  for (const page of pages) {
    if (page.address + page.data.byteLength > flashMax) {
      throw new Error(
        `Firmware page at 0x${page.address.toString(16)} exceeds ${board.shortName} flash limit (${flashMax} B).`
      );
    }
  }

  const writeSpan = verify ? (pctEnd - pctStart) * 0.65 : (pctEnd - pctStart);
  for (let i = 0; i < pages.length; i++) {
    throwIfAborted(opts.signal);
    const page = pages[i];
    await proto.writeFlashPage(page.address, page.data, pageSize);
    const pct = Math.round(pctStart + ((i + 1) / pages.length) * writeSpan);
    opts.onProgress?.({
      phase: 'write',
      percent: pct,
      message: `Writing flash page ${i + 1}/${pages.length} via USBasp…`
    });
  }

  if (verify) {
    const verifyStart = pctStart + writeSpan;
    const verifySpan = pctEnd - verifyStart;
    for (let i = 0; i < pages.length; i++) {
      throwIfAborted(opts.signal);
      const page = pages[i];
      const readBack = await proto.readFlashRange(page.address, page.data.byteLength);
      for (let b = 0; b < page.data.byteLength; b++) {
        if (readBack[b] !== page.data[b]) {
          const absAddr = page.address + b;
          throw new Error(
            `Flash verification mismatch at 0x${absAddr.toString(16)}: wrote ${formatHexByte(page.data[b])}, read ${formatHexByte(readBack[b])}.`
          );
        }
      }
      const pct = Math.round(verifyStart + ((i + 1) / pages.length) * verifySpan);
      opts.onProgress?.({
        phase: 'verify',
        percent: pct,
        message: `Verifying flash page ${i + 1}/${pages.length}…`
      });
    }
  }

  return { bytesWritten: artifact.byteLength, pagesWritten: pages.length };
}

/** Flashes an Intel HEX firmware artifact directly to an AVR MCU via WebUSB USBasp. */
export async function flashUsbaspArtifact(
  device: WebUsbDeviceLike,
  board: BoardProfile,
  artifact: IHexFirmwareArtifact,
  opts: UsbaspFlashOptions = {}
): Promise<FlashResult> {
  const startedAt = Date.now();
  const verify = opts.verify !== false;
  const proto = new UsbaspProtocol(device, { stepDelayMs: opts.stepDelayMs });

  opts.onLog?.(
    `[USBasp] Opening ${device.productName || 'USBasp'} (VID 16C0 / PID 05DC) for ${board.shortName}…`,
    'sys'
  );
  opts.onProgress?.({ phase: 'sync', percent: 5, message: 'Connecting to USBasp programmer…' });

  await proto.open();
  try {
    throwIfAborted(opts.signal);
    const { sckLabel } = await proto.connectWithSckFallback({
      preferSlowSck: opts.preferSlowSck,
      signal: opts.signal,
      onRetry: (lbl) => opts.onLog?.(`[USBasp] Retrying ICSP sync at ${lbl}…`, 'sys')
    });
    opts.onLog?.(`[USBasp] ICSP programming mode active (SCK: ${sckLabel}).`, 'sys');

    await verifyTargetSignature(proto, board, opts.onLog);

    opts.onProgress?.({ phase: 'erase', percent: 15, message: 'Erasing target flash memory…' });
    await proto.chipErase();
    opts.onLog?.('[USBasp] Chip erase complete.', 'sys');

    const { bytesWritten, pagesWritten } = await writeAndVerifyPages(proto, board, artifact, opts, verify, 20, 96);

    opts.onProgress?.({ phase: 'verify', percent: 100, message: 'USBasp flash complete!' });
    const durationMs = Date.now() - startedAt;
    opts.onLog?.(
      `[USBasp] Flashed ${bytesWritten} B (${pagesWritten} pages${verify ? ', verified' : ''}) in ${durationMs} ms.`,
      'sys'
    );
    return {
      ok: true,
      strategyId: 'usbasp-webusb',
      resetUsed: 'manual',
      bytesWritten,
      verified: verify,
      durationMs
    };
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    throw new Error(formatUsbaspError(err));
  } finally {
    await proto.close();
  }
}

/**
 * Burns declarative MCU fuses (e.g. Tiny Arc Buddy 8 MHz RC) and optional bootloader HEX
 * (e.g. K-Comp V2 Optiboot @ 0x7E00 + lock bits) via WebUSB USBasp with hard brick-guard.
 */
export async function burnUsbaspFusesAndBootloader(
  device: WebUsbDeviceLike,
  board: BoardProfile,
  opts: UsbaspBurnBootloaderOptions = {}
): Promise<UsbaspBurnResult> {
  const fuses = board.flashProfile?.fuses;
  if (!fuses) {
    throw new Error(`${board.shortName} does not declare ICSP fuse configuration.`);
  }
  assertSafeAvrFuses(board.mcu.id, fuses);

  const startedAt = Date.now();
  const verify = opts.verify !== false;
  const proto = new UsbaspProtocol(device, { stepDelayMs: opts.stepDelayMs });

  opts.onLog?.(
    `[USBasp] Starting ${opts.bootloaderRawHex ? 'Bootloader & Fuse' : 'Fuse'} burn for ${board.shortName} (L=${formatHexByte(fuses.low)} H=${formatHexByte(fuses.high)} E=${formatHexByte(fuses.extended)})…`,
    'sys'
  );
  opts.onProgress?.({ phase: 'sync', percent: 5, message: 'Syncing USBasp (slow SCK for fresh chip)…' });

  await proto.open();
  try {
    throwIfAborted(opts.signal);
    const { sckLabel } = await proto.connectWithSckFallback({
      preferSlowSck: opts.preferSlowSck !== false,
      signal: opts.signal,
      onRetry: (lbl) => opts.onLog?.(`[USBasp] Retrying ICSP sync at ${lbl}…`, 'sys')
    });
    opts.onLog?.(`[USBasp] ICSP sync OK (SCK: ${sckLabel}).`, 'sys');

    await verifyTargetSignature(proto, board, opts.onLog);

    opts.onProgress?.({ phase: 'erase', percent: 15, message: 'Erasing chip & unlocking flash…' });
    await proto.chipErase();
    if (fuses.unlock !== undefined) {
      await proto.writeFuseByte('lock', fuses.unlock);
    }

    opts.onProgress?.({ phase: 'write', percent: 30, message: 'Writing Low / High / Extended fuses…' });
    await proto.writeFuseByte('low', fuses.low);
    await proto.writeFuseByte('high', fuses.high);
    await proto.writeFuseByte('extended', fuses.extended);

    const rb = await proto.readFuses();
    const extMask = fuses.extendedMask ?? 0xff;
    if (
      rb.low !== (fuses.low & 0xff) ||
      rb.high !== (fuses.high & 0xff) ||
      (rb.extended & extMask) !== (fuses.extended & extMask)
    ) {
      throw new Error(
        `Fuse verification failed: expected L=${formatHexByte(fuses.low)} H=${formatHexByte(fuses.high)} E=${formatHexByte(fuses.extended)}, read L=${formatHexByte(rb.low)} H=${formatHexByte(rb.high)} E=${formatHexByte(rb.extended)}.`
      );
    }
    opts.onLog?.(
      `[USBasp] Fuses verified: L=${formatHexByte(rb.low)} H=${formatHexByte(rb.high)} E=${formatHexByte(rb.extended)}.`,
      'sys'
    );

    let bytesWritten = 0;
    let bootloaderFlashed = false;
    if (opts.bootloaderRawHex) {
      const bootArtifact = createIHexArtifact(
        opts.bootloaderRawHex,
        board.flashProfile?.bootloaderHexFile || 'bootloader.hex',
        board.id
      );
      const res = await writeAndVerifyPages(
        proto,
        board,
        bootArtifact,
        opts,
        verify,
        45,
        90,
        board.electrical.flashBytes
      );
      bytesWritten = res.bytesWritten;
      bootloaderFlashed = true;
      opts.onLog?.(`[USBasp] Bootloader flashed & verified (${bytesWritten} B).`, 'sys');
    }

    if (fuses.lock !== undefined) {
      opts.onProgress?.({ phase: 'verify', percent: 94, message: 'Writing bootloader lock bits…' });
      await proto.writeFuseByte('lock', fuses.lock);
      const lockRb = (await proto.readFuses()).lock;
      const lockMask = fuses.lockMask ?? 0x3f;
      if ((lockRb & lockMask) !== (fuses.lock & lockMask)) {
        throw new Error(
          `Lock-bit verification failed: expected ${formatHexByte(fuses.lock)}, read ${formatHexByte(lockRb)}.`
        );
      }
      opts.onLog?.(`[USBasp] Lock bits verified (${formatHexByte(lockRb)}).`, 'sys');
    }

    opts.onProgress?.({ phase: 'verify', percent: 100, message: 'Fuses & bootloader burn complete!' });
    const durationMs = Date.now() - startedAt;
    return {
      ok: true,
      strategyId: 'usbasp-webusb',
      resetUsed: 'manual',
      bytesWritten,
      verified: verify,
      durationMs,
      fusesVerified: true,
      bootloaderFlashed
    };
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    throw new Error(formatUsbaspError(err));
  } finally {
    await proto.close();
  }
}
