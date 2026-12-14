// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless MicroPython Firmware Verification & Optional Local Compile-Server Cache Fetcher
import type { BoardProfile } from '../../types';
import type { CompilerServerProfile } from '../compiler-provider';
import { normalizeCompilerServerUrl } from '../compiler-provider';
import { inspectEspBinary } from './esp-binary';

export interface MicropythonBinaryVerification {
  readonly ok: boolean;
  readonly isEspImage: boolean;
  readonly sha256: string | null;
  readonly sha256Matched: boolean;
  readonly recommendedOffset: number;
  readonly warning?: string;
  readonly error?: string;
}

export interface CachedMicropythonFirmwareResult {
  readonly bytes: Uint8Array;
  readonly filename: string;
  readonly version: string;
  readonly flashOffset: number;
  readonly eraseAll: boolean;
  readonly sha256: string | null;
  readonly sha256Matched: boolean;
}

export function boardHasMicropythonFirmware(board: BoardProfile | null | undefined): boolean {
  return Boolean(board?.flashProfile?.micropythonFirmware);
}

/** Detects MicroPythonReplFlasher errors caused by missing MicroPython firmware on the target MCU. */
export function isMicropythonReplMissingError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /no micropython repl detected/i.test(msg);
}

/** Computes lowercase SHA-256 hex via Web Crypto API (returns null if crypto.subtle is unavailable). */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string | null> {
  const subtle = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;
  if (!subtle || typeof subtle.digest !== 'function') return null;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Validates a user-provided or server-cached MicroPython `.bin` firmware image against the board profile:
 * verifies ESP image magic (`0xE9`) and compares SHA-256 against the pinned upstream checksum.
 */
export async function verifyMicropythonBinary(
  bytes: Uint8Array,
  board: BoardProfile
): Promise<MicropythonBinaryVerification> {
  const spec = board.flashProfile?.micropythonFirmware;
  const defaultOffset = spec?.flashOffset ?? 0;

  if (bytes.byteLength < 4096) {
    return {
      ok: false,
      isEspImage: false,
      sha256: null,
      sha256Matched: false,
      recommendedOffset: defaultOffset,
      error: `Selected file is too small (${bytes.byteLength} B) to be a valid MicroPython firmware image.`
    };
  }

  const inspection = inspectEspBinary(bytes, defaultOffset);
  const isEspImage = inspection.hasImageHeader && (inspection.kind === 'merged' || inspection.kind === 'app');
  if (!isEspImage) {
    return {
      ok: false,
      isEspImage: false,
      sha256: null,
      sha256Matched: false,
      recommendedOffset: defaultOffset,
      error: 'Selected file does not start with a valid ESP32-S3 firmware header (0xE9).'
    };
  }

  const sha256 = await computeSha256Hex(bytes);
  const expected = spec?.sha256?.toLowerCase() ?? '';
  const sha256Matched = Boolean(sha256 && expected && sha256 === expected);
  const warning =
    sha256 && expected && !sha256Matched
      ? `SHA-256 differs from pinned MicroPython v${spec?.version} (using custom/newer release).`
      : undefined;

  return {
    ok: true,
    isEspImage: true,
    sha256,
    sha256Matched,
    recommendedOffset: defaultOffset,
    ...(warning ? { warning } : {})
  };
}

/**
 * Downloads the locally cached official MicroPython `.bin` from a connected local lab/compile server
 * (`GET /api/v1/firmware/:boardId/micropython`) and verifies its SHA-256 checksum before flashing.
 */
export async function fetchCachedMicropythonFirmware(
  server: CompilerServerProfile,
  board: BoardProfile,
  opts: { fetchImpl?: typeof fetch; signal?: AbortSignal } = {}
): Promise<CachedMicropythonFirmwareResult> {
  const baseUrl = normalizeCompilerServerUrl(server.url);
  if (!baseUrl) {
    throw new Error(`Invalid compile server URL: "${server.url}"`);
  }
  const spec = board.flashProfile?.micropythonFirmware;
  const fetchFn = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  const headers: Record<string, string> = {};
  if (server.authToken?.trim()) {
    headers.Authorization = `Bearer ${server.authToken.trim()}`;
  }

  const res = await fetchFn(`${baseUrl}/api/v1/firmware/${encodeURIComponent(board.id)}/micropython`, {
    method: 'GET',
    headers,
    signal: opts.signal
  });
  if (!res.ok) {
    throw new Error(`Server firmware download failed (HTTP ${res.status}).`);
  }

  const bytes = new Uint8Array(await res.arrayBuffer());
  const check = await verifyMicropythonBinary(bytes, board);
  if (!check.ok) {
    throw new Error(check.error || 'Downloaded MicroPython firmware image failed verification.');
  }
  const expectedSha = (res.headers.get('x-firmware-sha256') || spec?.sha256 || '').trim().toLowerCase();
  if (expectedSha && check.sha256 && check.sha256 !== expectedSha) {
    throw new Error(
      `MicroPython firmware SHA-256 mismatch (expected ${expectedSha.slice(0, 12)}…, got ${check.sha256.slice(0, 12)}…).`
    );
  }

  const offsetHeader = res.headers.get('x-firmware-offset');
  const parsedOffset = offsetHeader !== null ? Number.parseInt(offsetHeader, 10) : NaN;
  const flashOffset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : (spec?.flashOffset ?? 0);

  return {
    bytes,
    filename: res.headers.get('x-firmware-filename') || spec?.filename || `${board.id}-micropython.bin`,
    version: res.headers.get('x-firmware-version') || spec?.version || 'latest',
    flashOffset,
    eraseAll: spec?.eraseAll ?? true,
    sha256: check.sha256,
    sha256Matched: check.sha256Matched || Boolean(expectedSha && check.sha256 === expectedSha)
  };
}
