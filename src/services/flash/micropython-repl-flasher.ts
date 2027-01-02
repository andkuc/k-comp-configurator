// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Serverless MicroPython Raw-REPL Upload & Execution Strategy (Web Serial)
import type { BoardProfile } from '../../types';
import type { WebSerialPortLike } from '../web-serial-types';
import { letGo } from '../let-go';
import { isEspNativeUsbPort } from './esptool-flasher';
import {
  createAbortError,
  sleepAbortable,
  throwIfAborted,
  type FirmwareArtifact,
  type FlashResult,
  type FlashRunOptions,
  type FlashStrategy,
  type MicroPythonScriptArtifact
} from './types';

const CTRL_A = 0x01; // Enter Raw REPL
const CTRL_B = 0x02; // Exit Raw REPL -> friendly REPL (>>>)
const CTRL_C = 0x03; // KeyboardInterrupt
const CTRL_D = 0x04; // Execute in Raw REPL / Soft-Reboot in friendly REPL

const RAW_REPL_BANNER = 'raw REPL; CTRL-B to exit';
const WRITE_CHUNK_BYTES = 256;
const FILE_CHUNK_BYTES = 512;

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < len;
    const has2 = i + 2 < len;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += B64_ALPHABET[(triple >> 18) & 0x3f];
    out += B64_ALPHABET[(triple >> 12) & 0x3f];
    out += has1 ? B64_ALPHABET[(triple >> 6) & 0x3f] : '=';
    out += has2 ? B64_ALPHABET[triple & 0x3f] : '=';
  }
  return out;
}

function escapePyString(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

class ReplStreamChannel {
  private readonly port: WebSerialPortLike;
  private readonly encoder = new TextEncoder();
  private readonly decoder = new TextDecoder();
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private inFlightRead: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
  private pending = '';

  constructor(port: WebSerialPortLike) {
    this.port = port;
  }

  private ensureReader(): ReadableStreamDefaultReader<Uint8Array> {
    if (!this.reader) {
      if (!this.port.readable) {
        throw new Error('Serial port is not readable.');
      }
      this.reader = this.port.readable.getReader();
    }
    return this.reader;
  }

  clearBuffer(): void {
    this.pending = '';
  }

  async writeBytes(data: Uint8Array, signal?: AbortSignal): Promise<void> {
    throwIfAborted(signal);
    if (!this.port.writable) {
      throw new Error('Serial port is not writable.');
    }
    const writer = this.port.writable.getWriter();
    try {
      for (let off = 0; off < data.length; off += WRITE_CHUNK_BYTES) {
        throwIfAborted(signal);
        const slice = data.subarray(off, Math.min(data.length, off + WRITE_CHUNK_BYTES));
        await writer.write(slice);
        if (off + WRITE_CHUNK_BYTES < data.length) {
          await sleepAbortable(6, signal);
        }
      }
    } finally {
      writer.releaseLock();
    }
  }

  async writeText(text: string, signal?: AbortSignal): Promise<void> {
    await this.writeBytes(this.encoder.encode(text), signal);
  }

  async readUntil(marker: string, timeoutMs: number, signal?: AbortSignal): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    const reader = this.ensureReader();

    while (true) {
      throwIfAborted(signal);
      const hit = this.pending.indexOf(marker);
      if (hit !== -1) {
        const consumed = this.pending.slice(0, hit + marker.length);
        this.pending = this.pending.slice(hit + marker.length);
        return consumed;
      }

      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`Timed out waiting for MicroPython REPL response ("${marker.replace(/\x04/g, 'CTRL-D')}").`);
      }

      const chunk = await this.readNextWithTimeout(reader, remaining, signal);
      if (chunk === null) {
        throw new Error('Serial stream closed unexpectedly during MicroPython REPL session.');
      }
      this.pending += this.decoder.decode(chunk, { stream: true });
    }
  }

  private readNextWithTimeout(
    reader: ReadableStreamDefaultReader<Uint8Array>,
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<Uint8Array | null> {
    if (!this.inFlightRead) {
      this.inFlightRead = reader.read();
    }
    const readPromise = this.inFlightRead;
    return new Promise<Uint8Array | null>((resolve, reject) => {
      let settled = false;
      const cleanup = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = (): void => {
        if (settled) return;
        settled = true;
        cleanup();
        this.inFlightRead = null;
        void letGo(() => reader.cancel());
        reject(createAbortError());
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('MicroPython REPL read timeout.'));
      }, timeoutMs);

      signal?.addEventListener('abort', onAbort, { once: true });

      readPromise.then(
        (res) => {
          if (this.inFlightRead === readPromise) {
            this.inFlightRead = null;
          }
          if (settled) {
            if (!res.done && res.value) {
              this.pending += this.decoder.decode(res.value, { stream: true });
            }
            return;
          }
          settled = true;
          cleanup();
          resolve(res.done ? null : (res.value ?? new Uint8Array(0)));
        },
        (err: unknown) => {
          if (this.inFlightRead === readPromise) {
            this.inFlightRead = null;
          }
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        }
      );
    });
  }

  async release(): Promise<void> {
    this.inFlightRead = null;
    if (!this.reader) return;
    const r = this.reader;
    this.reader = null;
    await letGo(() => r.cancel());
    void letGo(() => r.releaseLock());
  }
}

export interface MicroPythonReplFlasherOptions {
  /** Override timeout in ms for entering Raw REPL (useful for fast unit tests). */
  enterTimeoutMs?: number;
  /** Override timeout in ms per Raw-REPL command execution. */
  execTimeoutMs?: number;
  /** Override settle delay in ms between control bytes (useful for fast unit tests). */
  settleDelayMs?: number;
}

export class MicroPythonReplFlasher implements FlashStrategy {
  readonly id = 'micropython-repl';
  readonly protocol = 'esptool' as const;

  private readonly enterTimeoutMs: number;
  private readonly execTimeoutMs: number;
  private readonly settleDelayMs: number;

  constructor(opts: MicroPythonReplFlasherOptions = {}) {
    this.enterTimeoutMs = opts.enterTimeoutMs ?? 2500;
    this.execTimeoutMs = opts.execTimeoutMs ?? 5000;
    this.settleDelayMs = opts.settleDelayMs ?? 60;
  }

  supports(board: BoardProfile, artifact: FirmwareArtifact): boolean {
    return (
      artifact.format === 'micropython-script' &&
      board.supportedCodeProfiles.includes('micropython-esp32')
    );
  }

  private async enterRawRepl(
    channel: ReplStreamChannel,
    port: WebSerialPortLike,
    signal?: AbortSignal
  ): Promise<void> {
    let lastErr: unknown = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      throwIfAborted(signal);
      if (
        attempt === 3 &&
        this.settleDelayMs >= 10 &&
        !isEspNativeUsbPort(port) &&
        typeof port.setSignals === 'function'
      ) {
        // Last-resort recovery for UART-bridge ESP32-S3 boards left stuck in ROM/stub mode:
        // pulse EN=LOW -> EN=HIGH with GPIO0=HIGH and allow MicroPython to boot.
        try {
          await port.setSignals({ dataTerminalReady: false, requestToSend: true });
          await sleepAbortable(100, signal);
          await port.setSignals({ dataTerminalReady: false, requestToSend: false });
          await sleepAbortable(900, signal);
        } catch {
          // Not every bridge has these lines. Whether the board answers now shows below, and so does a cancelled upload.
        }
      }
      channel.clearBuffer();
      // Interrupt any running user loop (double Ctrl-C)
      await channel.writeBytes(new Uint8Array([0x0d, CTRL_C, CTRL_C]), signal);
      await sleepAbortable(this.settleDelayMs, signal);
      // Enter Raw REPL (Ctrl-A)
      await channel.writeBytes(new Uint8Array([0x0d, CTRL_A]), signal);
      try {
        await channel.readUntil(RAW_REPL_BANNER, this.enterTimeoutMs, signal);
        await channel.readUntil('>', this.enterTimeoutMs, signal);
        return;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') throw err;
        lastErr = err;
        await sleepAbortable(this.settleDelayMs, signal);
      }
    }
    const detail = lastErr instanceof Error ? lastErr.message : String(lastErr);
    throw new Error(
      `No MicroPython REPL detected (${detail}). Ensure MicroPython firmware is installed on the board.`
    );
  }

  private async execRaw(
    channel: ReplStreamChannel,
    code: string,
    signal?: AbortSignal
  ): Promise<string> {
    throwIfAborted(signal);
    await channel.writeText(code, signal);
    await channel.writeBytes(new Uint8Array([CTRL_D]), signal);

    const okAck = await channel.readUntil('OK', this.execTimeoutMs, signal);
    if (!okAck.endsWith('OK')) {
      throw new Error('MicroPython Raw REPL did not acknowledge command with OK.');
    }

    const rawOut = await channel.readUntil('\x04', this.execTimeoutMs, signal);
    const rawErr = await channel.readUntil('\x04', this.execTimeoutMs, signal);
    await channel.readUntil('>', this.execTimeoutMs, signal);

    const stdout = rawOut.slice(0, -1);
    const stderr = rawErr.slice(0, -1).trim();
    if (stderr.length > 0) {
      throw new Error(`MicroPython error:\n${stderr}`);
    }
    return stdout;
  }

  async flash(
    port: WebSerialPortLike,
    board: BoardProfile,
    artifact: FirmwareArtifact,
    options: FlashRunOptions = {}
  ): Promise<FlashResult> {
    if (artifact.format !== 'micropython-script') {
      throw new Error(`MicroPythonReplFlasher only supports micropython-script artifacts (got ${artifact.format}).`);
    }
    const pyArtifact: MicroPythonScriptArtifact = artifact;
    const startedAt = Date.now();
    const signal = options.signal;
    const verify = options.verify ?? true;
    const baudRate = board.targetMeta?.defaultBaud || 115200;

    options.onProgress?.({ phase: 'sync', percent: 5, message: `Opening serial port @ ${baudRate} baud…` });
    await port.open({ baudRate });
    if (typeof port.setSignals === 'function') {
      try {
        await port.setSignals({ dataTerminalReady: false, requestToSend: false });
      } catch {
        // Not every bridge has these lines, and the upload works without them
      }
    }
    await sleepAbortable(this.settleDelayMs, signal);

    const channel = new ReplStreamChannel(port);
    let verified = false;
    try {
      options.onProgress?.({ phase: 'sync', percent: 12, message: 'Interrupting board & entering MicroPython Raw REPL…' });
      await this.enterRawRepl(channel, port, signal);
      options.onLog?.(`[REPL] Raw REPL synced on ${board.shortName} @ ${baudRate} baud.`, 'sys');

      const payloadBytes = new TextEncoder().encode(pyArtifact.source);

      if (pyArtifact.remotePath) {
        const safePath = escapePyString(pyArtifact.remotePath);
        options.onProgress?.({ phase: 'erase', percent: 20, message: `Opening ${pyArtifact.remotePath} on device…` });
        await this.execRaw(
          channel,
          `try:\n import ubinascii as _b\nexcept ImportError:\n import binascii as _b\n_f = open('${safePath}', 'wb')\n`,
          signal
        );

        const totalChunks = Math.max(1, Math.ceil(payloadBytes.length / FILE_CHUNK_BYTES));
        for (let idx = 0; idx < totalChunks; idx++) {
          throwIfAborted(signal);
          const start = idx * FILE_CHUNK_BYTES;
          const end = Math.min(payloadBytes.length, start + FILE_CHUNK_BYTES);
          const b64 = bytesToBase64(payloadBytes.subarray(start, end));
          await this.execRaw(channel, `_f.write(_b.a2b_base64('${b64}'))\n`, signal);
          const pct = 22 + Math.round(((idx + 1) / totalChunks) * 63);
          options.onProgress?.({
            phase: 'write',
            percent: pct,
            message: `Writing ${pyArtifact.remotePath} (${end}/${payloadBytes.length} B)…`
          });
        }

        await this.execRaw(channel, '_f.close()\ndel _f\n', signal);

        if (verify) {
          options.onProgress?.({ phase: 'verify', percent: 90, message: `Verifying ${pyArtifact.remotePath} size…` });
          const statOut = await this.execRaw(
            channel,
            `import os\nprint(os.stat('${safePath}')[6])\n`,
            signal
          );
          const remoteSize = parseInt(statOut.trim(), 10);
          if (remoteSize !== payloadBytes.length) {
            throw new Error(
              `Verification failed for ${pyArtifact.remotePath}: expected ${payloadBytes.length} B, got ${statOut.trim() || 'unknown'}.`
            );
          }
          verified = true;
        }
      } else {
        // RAM-only execution inside Raw REPL
        options.onProgress?.({ phase: 'write', percent: 55, message: `Executing ${pyArtifact.filename} in RAM…` });
        const stdout = await this.execRaw(channel, pyArtifact.source, signal);
        if (stdout.trim()) {
          for (const line of stdout.replace(/\r\n/g, '\n').split('\n')) {
            if (line.trim()) options.onLog?.(line, 'sys');
          }
        }
        verified = true;
      }

      // Exit Raw REPL back to friendly REPL (Ctrl-B)
      options.onProgress?.({ phase: 'reset', percent: 95, message: 'Exiting Raw REPL & starting script…' });
      await channel.writeBytes(new Uint8Array([CTRL_B]), signal);
      await sleepAbortable(this.settleDelayMs, signal);

      if (pyArtifact.execAfterWrite) {
        await channel.writeText(pyArtifact.execAfterWrite, signal);
        await sleepAbortable(this.settleDelayMs, signal);
        options.onLog?.(`[REPL] Started ${pyArtifact.remotePath || pyArtifact.filename}.`, 'sys');
      } else if (pyArtifact.runAfterWrite) {
        // Ctrl-D in friendly REPL performs a soft reboot and automatically runs main.py
        await channel.writeBytes(new Uint8Array([CTRL_D]), signal);
        await sleepAbortable(this.settleDelayMs, signal);
        options.onLog?.(`[REPL] Soft-reboot triggered — running ${pyArtifact.remotePath || 'main.py'}.`, 'sys');
      }

      options.onProgress?.({
        phase: 'reset',
        percent: 100,
        message: `Uploaded ${pyArtifact.filename} (${payloadBytes.length} B).`
      });

      return {
        ok: true,
        strategyId: this.id,
        bytesWritten: payloadBytes.length,
        verified,
        resetUsed: 'none',
        durationMs: Date.now() - startedAt
      };
    } finally {
      await channel.release();
      await letGo(() => port.close());
    }
  }
}
