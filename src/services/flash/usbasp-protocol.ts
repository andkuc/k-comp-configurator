// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless WebUSB USBasp Wire Protocol (Control Transfers, Auto-Slow-SCK, AVR ICSP, Brick-Guard)
import type { BoardFuseSpec } from '../../types';
import type { WebUsbDeviceLike } from './web-usb-types';

export const USBASP_VID = 0x16c0;
export const USBASP_PID = 0x05dc;

// Thomas Fischl USBasp vendor control request codes
export const USBASP_FUNC_CONNECT = 1;
export const USBASP_FUNC_DISCONNECT = 2;
export const USBASP_FUNC_TRANSMIT = 3;
export const USBASP_FUNC_READFLASH = 4;
export const USBASP_FUNC_ENABLEPROG = 5;
export const USBASP_FUNC_WRITEFLASH = 6;
export const USBASP_FUNC_SETLONGADDRESS = 9;
export const USBASP_FUNC_SETISPSCK = 10;

export const USBASP_BLOCKFLAG_FIRST = 0x01;
export const USBASP_BLOCKFLAG_LAST = 0x02;

export const USBASP_ISP_SCK_AUTO = 0;
export const USBASP_ISP_SCK_8 = 5;
export const USBASP_ISP_SCK_32 = 7;
export const USBASP_ISP_SCK_93_75 = 8;

const USBASP_MAX_BLOCK = 128;

// AVR High-Fuse safety bitmasks (ATtiny85 & ATmega328P share exact bits 7, 6, 5 on HFUSE)
const FUSE_BIT_RSTDISBL = 0x80; // 0 = programmed -> disables external RESET (bricks ICSP!)
const FUSE_BIT_DWEN = 0x40;     // 0 = programmed -> debugWIRE disables ICSP
const FUSE_BIT_ICSP_EN = 0x20;  // 0 = programmed -> ICSP enabled (1 disables ICSP!)

export interface AvrFuseReadback {
  readonly low: number;
  readonly high: number;
  readonly extended: number;
  readonly lock: number;
}

export function formatHexByte(value: number): string {
  return `0x${(value & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}

export function formatSignatureHex(sig: readonly [number, number, number]): string {
  return sig.map((b) => formatHexByte(b)).join(' ');
}

/**
 * Hard software brick-guard: rejects dangerous AVR high-fuse bits that would permanently disable
 * low-voltage ICSP programming (RSTDISBL=0, DWEN=0, or ICSP-enable=1).
 */
export function assertSafeAvrFuses(mcuId: string, fuses: BoardFuseSpec): void {
  const high = fuses.high & 0xff;
  const normalized = mcuId.toLowerCase();
  if (normalized === 'attiny85' || normalized === 'atmega328p') {
    if ((high & FUSE_BIT_RSTDISBL) === 0) {
      throw new Error(
        `Refused unsafe high fuse ${formatHexByte(high)} for ${mcuId}: RSTDISBL=0 would disable RESET and lock out ICSP.`
      );
    }
    if ((high & FUSE_BIT_DWEN) === 0) {
      throw new Error(
        `Refused unsafe high fuse ${formatHexByte(high)} for ${mcuId}: DWEN=0 would disable standard ICSP.`
      );
    }
    if ((high & FUSE_BIT_ICSP_EN) !== 0) {
      throw new Error(
        `Refused unsafe high fuse ${formatHexByte(high)} for ${mcuId}: ICSP programming enable bit must stay 0.`
      );
    }
  }
}

/** Formats WebUSB errors with actionable Windows WinUSB/Zadig hints when OS driver blocks access. */
export function formatUsbaspError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  if (
    name === 'SecurityError' ||
    /access denied|unable to claim interface|failed to open/i.test(raw)
  ) {
    return `${raw} — On Windows, WebUSB requires the WinUSB driver for USBasp (VID 16C0 / PID 05DC) via Zadig.`;
  }
  return raw;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const e = new Error('USBasp operation aborted.');
    e.name = 'AbortError';
    throw e;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const REQUEST_NAMES: Readonly<Record<number, string>> = {
  [USBASP_FUNC_CONNECT]: 'CONNECT',
  [USBASP_FUNC_DISCONNECT]: 'DISCONNECT',
  [USBASP_FUNC_TRANSMIT]: 'TRANSMIT',
  [USBASP_FUNC_READFLASH]: 'READFLASH',
  [USBASP_FUNC_WRITEFLASH]: 'WRITEFLASH',
  [USBASP_FUNC_ENABLEPROG]: 'ENABLEPROG',
  [USBASP_FUNC_SETLONGADDRESS]: 'SETLONGADDRESS',
  [USBASP_FUNC_SETISPSCK]: 'SETISPSCK'
};

function requestLabel(req: number): string {
  return REQUEST_NAMES[req] ? `${REQUEST_NAMES[req]}(${req})` : `REQ(${req})`;
}

export class UsbaspProtocol {
  private readonly device: WebUsbDeviceLike;
  private readonly stepDelayMs: number;
  private claimed = false;

  constructor(device: WebUsbDeviceLike, opts: { stepDelayMs?: number } = {}) {
    this.device = device;
    this.stepDelayMs = opts.stepDelayMs ?? 15;
  }

  async open(): Promise<void> {
    try {
      if (!this.device.opened) {
        await this.device.open();
      }
      if (!this.device.configuration || this.device.configuration.configurationValue !== 1) {
        await this.device.selectConfiguration(1);
      }
      await this.device.claimInterface(0);
      this.claimed = true;
    } catch (err: unknown) {
      throw new Error(formatUsbaspError(err));
    }
  }

  async close(): Promise<void> {
    try {
      await this.disconnect();
    } catch {
      // Best-effort disconnect on teardown
    }
    if (this.claimed && typeof this.device.releaseInterface === 'function') {
      try {
        await this.device.releaseInterface(0);
      } catch {
        // Ignore release errors on unplug
      }
      this.claimed = false;
    }
    if (this.device.opened) {
      try {
        await this.device.close();
      } catch {
        // Ignore close errors on unplug
      }
    }
  }

  private async ctrlIn(request: number, value: number, index: number, length: number): Promise<Uint8Array> {
    if (length <= 0) {
      throw new Error(`Internal USBasp error: ctrlIn(${requestLabel(request)}) requires length > 0 on WinUSB.`);
    }
    let res;
    try {
      res = await this.device.controlTransferIn(
        { requestType: 'vendor', recipient: 'device', request, value: value & 0xffff, index: index & 0xffff },
        length
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`USBasp ${requestLabel(request)} IN(${length}) transfer failed: ${msg}`);
    }
    if (res.status !== 'ok') {
      throw new Error(`USBasp ${requestLabel(request)} IN(${length}) returned status "${res.status}".`);
    }
    if (!res.data) return new Uint8Array(0);
    return new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength);
  }

  private async ctrlOut(request: number, value: number, index: number, data?: Uint8Array): Promise<void> {
    let res;
    try {
      res = await this.device.controlTransferOut(
        { requestType: 'vendor', recipient: 'device', request, value: value & 0xffff, index: index & 0xffff },
        data ? (data as unknown as BufferSource) : undefined
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`USBasp ${requestLabel(request)} OUT(${data?.byteLength ?? 0}) transfer failed: ${msg}`);
    }
    if (res.status !== 'ok') {
      throw new Error(`USBasp ${requestLabel(request)} OUT(${data?.byteLength ?? 0}) returned status "${res.status}".`);
    }
  }

  async setIspSck(sckOption: number): Promise<boolean> {
    try {
      const res = await this.ctrlIn(USBASP_FUNC_SETISPSCK, sckOption, 0, 4);
      return res.length > 0 && res[0] === 0;
    } catch {
      // Older USBasp clone firmwares ignore/stall SETISPSCK and auto-negotiate clock
      if (this.stepDelayMs > 0) await sleep(this.stepDelayMs);
      return false;
    }
  }

  async connect(): Promise<void> {
    // USB 2.0 / WinUSB requires OUT direction (or length > 0) for no-data control transfers!
    await this.ctrlOut(USBASP_FUNC_CONNECT, 0, 0);
  }

  async disconnect(): Promise<void> {
    await this.ctrlOut(USBASP_FUNC_DISCONNECT, 0, 0);
  }

  async enableProg(): Promise<boolean> {
    const res = await this.ctrlIn(USBASP_FUNC_ENABLEPROG, 0, 0, 4);
    return res.length > 0 && res[0] === 0;
  }

  /**
   * Connects to target AVR with automatic Slow-SCK fallback (handles factory-fresh 1 MHz chips).
   * Returns the SCK option that succeeded.
   */
  async connectWithSckFallback(
    opts: { preferSlowSck?: boolean; signal?: AbortSignal; onRetry?: (label: string) => void } = {}
  ): Promise<{ sckOption: number; sckLabel: string }> {
    const candidates: ReadonlyArray<{ opt: number; label: string }> = opts.preferSlowSck
      ? [
          { opt: USBASP_ISP_SCK_93_75, label: '93.75 kHz (slow)' },
          { opt: USBASP_ISP_SCK_32, label: '32 kHz (slow)' },
          { opt: USBASP_ISP_SCK_8, label: '8 kHz (ultra-slow)' },
          { opt: USBASP_ISP_SCK_AUTO, label: 'auto' }
        ]
      : [
          { opt: USBASP_ISP_SCK_AUTO, label: 'auto' },
          { opt: USBASP_ISP_SCK_93_75, label: '93.75 kHz (slow)' },
          { opt: USBASP_ISP_SCK_32, label: '32 kHz (slow)' },
          { opt: USBASP_ISP_SCK_8, label: '8 kHz (ultra-slow)' }
        ];

    for (let i = 0; i < candidates.length; i++) {
      throwIfAborted(opts.signal);
      const { opt, label } = candidates[i];
      if (i > 0) {
        opts.onRetry?.(label);
        await this.disconnect().catch(() => {});
        await sleep(this.stepDelayMs);
      }
      await this.setIspSck(opt);
      await this.connect();
      if (this.stepDelayMs > 0) await sleep(Math.max(this.stepDelayMs, 50));
      if (await this.enableProg()) {
        return { sckOption: opt, sckLabel: label };
      }
    }

    throw new Error(
      'Target MCU did not respond to ICSP EnableProg (even at 8 kHz slow SCK). Check 6-pin ICSP orientation, power, and isolation switch S1 = OFF.'
    );
  }

  async transmit(b0: number, b1: number, b2: number, b3: number): Promise<Uint8Array> {
    const value = (b0 & 0xff) | ((b1 & 0xff) << 8);
    const index = (b2 & 0xff) | ((b3 & 0xff) << 8);
    const res = await this.ctrlIn(USBASP_FUNC_TRANSMIT, value, index, 4);
    if (res.length < 4) {
      throw new Error(`USBasp TRANSMIT returned short frame (${res.length} bytes).`);
    }
    return res;
  }

  async pollReady(timeoutMs = 150): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const res = await this.transmit(0xf0, 0x00, 0x00, 0x00);
      if ((res[3] & 0x01) === 0) return;
      if (this.stepDelayMs > 0) await sleep(Math.min(this.stepDelayMs, 5));
    }
    if (this.stepDelayMs > 0) await sleep(this.stepDelayMs);
  }

  async readSignature(): Promise<[number, number, number]> {
    const s0 = (await this.transmit(0x30, 0x00, 0x00, 0x00))[3];
    const s1 = (await this.transmit(0x30, 0x00, 0x01, 0x00))[3];
    const s2 = (await this.transmit(0x30, 0x00, 0x02, 0x00))[3];
    return [s0, s1, s2];
  }

  async chipErase(): Promise<void> {
    await this.transmit(0xac, 0x80, 0x00, 0x00);
    if (this.stepDelayMs > 0) await sleep(this.stepDelayMs);
    await this.pollReady(200);
  }

  async readFuses(): Promise<AvrFuseReadback> {
    const low = (await this.transmit(0x50, 0x00, 0x00, 0x00))[3];
    const high = (await this.transmit(0x58, 0x08, 0x00, 0x00))[3];
    const extended = (await this.transmit(0x50, 0x08, 0x00, 0x00))[3];
    const lock = (await this.transmit(0x58, 0x00, 0x00, 0x00))[3];
    return { low, high, extended, lock };
  }

  async writeFuseByte(which: 'low' | 'high' | 'extended' | 'lock', value: number): Promise<void> {
    const cmd2 = which === 'low' ? 0xa0 : (which === 'high' ? 0xa8 : (which === 'extended' ? 0xa4 : 0xe0));
    await this.transmit(0xac, cmd2, 0x00, value & 0xff);
    if (this.stepDelayMs > 0) await sleep(Math.min(this.stepDelayMs, 10));
    await this.pollReady(150);
  }

  async writeFlashPage(address: number, pageData: Uint8Array, pageSize: number): Promise<void> {
    if (address >= 0x10000) {
      await this.ctrlOut(USBASP_FUNC_SETLONGADDRESS, address & 0xffff, (address >>> 16) & 0xffff);
    }
    const total = pageData.byteLength;
    for (let off = 0; off < total; off += USBASP_MAX_BLOCK) {
      const end = Math.min(off + USBASP_MAX_BLOCK, total);
      const chunk = pageData.subarray(off, end);
      let flags = 0;
      if (off === 0) flags |= USBASP_BLOCKFLAG_FIRST;
      if (end >= total) flags |= USBASP_BLOCKFLAG_LAST;
      const addr = address + off;
      const index = (pageSize & 0xff) | ((flags & 0x0f) << 8) | (((pageSize >> 8) & 0x0f) << 12);
      await this.ctrlOut(USBASP_FUNC_WRITEFLASH, addr & 0xffff, index, chunk);
    }
  }

  async readFlashRange(address: number, length: number): Promise<Uint8Array> {
    if (address >= 0x10000) {
      await this.ctrlOut(USBASP_FUNC_SETLONGADDRESS, address & 0xffff, (address >>> 16) & 0xffff);
    }
    const out = new Uint8Array(length);
    for (let off = 0; off < length; off += USBASP_MAX_BLOCK) {
      const chunkLen = Math.min(USBASP_MAX_BLOCK, length - off);
      const addr = address + off;
      const part = await this.ctrlIn(USBASP_FUNC_READFLASH, addr & 0xffff, (addr >>> 16) & 0xffff, chunkLen);
      if (part.byteLength !== chunkLen) {
        throw new Error(`USBasp READFLASH short read at 0x${addr.toString(16)} (${part.byteLength}/${chunkLen} B).`);
      }
      out.set(part, off);
    }
    return out;
  }
}
