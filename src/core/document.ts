// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A project as text for the address bar (`#cfg=`): deflate and Base64URL, there and back. What comes back is checked by
// `readProject()` (format/project-format.ts) like every other document from outside.
import type { ProjectDocument } from '../types';
import { hasCapability } from '../services/capabilities';

export function encodeBytesBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeBase64UrlBytes(b64: string): Uint8Array {
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function encodeBase64Url(str: string): string {
  return encodeBytesBase64Url(new TextEncoder().encode(str));
}

export function decodeBase64Url(b64: string): string {
  return new TextDecoder().decode(decodeBase64UrlBytes(b64));
}

async function drainReadableBytes(readable: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.length;
    }
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

async function deflateRawBytes(input: Uint8Array): Promise<Uint8Array | null> {
  if (!hasCapability('compression')) return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    const readP = drainReadableBytes(cs.readable);
    const writeP = writer.write(new Uint8Array(input)).then(() => writer.close());
    const [out] = await Promise.all([readP, writeP]);
    return out;
  } catch (_) {
    return null;
  }
}

async function inflateRawBytes(input: Uint8Array): Promise<Uint8Array> {
  if (!hasCapability('decompression')) {
    throw new ShareLinkError('unsupported', 'DecompressionStream (deflate-raw) is not supported in this browser');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const readP = drainReadableBytes(ds.readable);
  const writeP = writer.write(new Uint8Array(input)).then(() => writer.close());
  const [out] = await Promise.all([readP, writeP]);
  return out;
}

/** Why a `#cfg=` link cannot be opened: the link itself (cut off by a messenger, foreign content) or the browser. */
export type ShareLinkFailure = 'damaged' | 'unsupported';

export class ShareLinkError extends Error {
  readonly reason: ShareLinkFailure;

  constructor(reason: ShareLinkFailure, message: string) {
    super(message);
    this.name = 'ShareLinkError';
    this.reason = reason;
  }
}

export const SHARE_URL_MAX_PAYLOAD_CHARS = 6144;

export interface GuardedShareHashResult {
  readonly encoded: string;
  readonly strippedShieldRouting: boolean;
  readonly fullLength: number;
}

/**
 * Encodes a ProjectDocument for a `#cfg=` URL hash with Decision 4A size guard (~6 KB):
 * standard classroom shields fit completely; if a dense routed PCB exceeds the budget,
 * strips routing geometry (`traces`/`vias`/`zones`) while preserving parts, patterns & nets.
 */
export async function encodeShareDocumentWithShieldGuard(
  doc: ProjectDocument,
  maxChars = SHARE_URL_MAX_PAYLOAD_CHARS
): Promise<GuardedShareHashResult> {
  const full = await encodeDocumentToHashPayload(doc);
  if (full.length <= maxChars) {
    return { encoded: full, strippedShieldRouting: false, fullLength: full.length };
  }
  const hasShieldRouting = doc.nodes.some(
    (n) => Boolean(n.shield && (n.shield.traces.length > 0 || n.shield.vias.length > 0 || n.shield.zones.length > 0))
  );
  if (!hasShieldRouting) {
    return { encoded: full, strippedShieldRouting: false, fullLength: full.length };
  }
  const slimDoc: ProjectDocument = {
    ...doc,
    nodes: doc.nodes.map((n) =>
      n.shield
        ? { ...n, shield: { ...n.shield, traces: [], vias: [], zones: [] } }
        : n
    )
  };
  const slim = await encodeDocumentToHashPayload(slimDoc);
  return { encoded: slim, strippedShieldRouting: true, fullLength: full.length };
}

/**
 * Encodes a ProjectDocument for a `#cfg=` URL hash.
 * Uses native `deflate-raw` compression (`z.<b64>`) when available and shrinks
 * link size by ~55–75% (especially with filled Project Charters), falling back to `j.<b64>`.
 */
export async function encodeDocumentToHashPayload(doc: ProjectDocument): Promise<string> {
  const json = JSON.stringify(doc);
  const utf8 = new TextEncoder().encode(json);
  const compressed = await deflateRawBytes(utf8);
  if (compressed && compressed.length < utf8.length) {
    return `z.${encodeBytesBase64Url(compressed)}`;
  }
  return `j.${encodeBytesBase64Url(utf8)}`;
}

async function parseHashPayload(rawHashPayload: string): Promise<unknown> {
  let jsonStr = '';
  if (rawHashPayload.startsWith('z.')) {
    const compressed = decodeBase64UrlBytes(rawHashPayload.slice(2));
    const inflated = await inflateRawBytes(compressed);
    jsonStr = new TextDecoder().decode(inflated);
  } else if (rawHashPayload.startsWith('j.')) {
    jsonStr = decodeBase64Url(rawHashPayload.slice(2));
  } else {
    throw new Error('Unsupported #cfg hash payload prefix');
  }
  return JSON.parse(jsonStr);
}

/** Decodes the part after `#cfg=`, unchecked. Every failure is a `ShareLinkError` with a reason the UI can show (#93). */
export async function decodeDocumentFromHashPayload(rawHashPayload: string): Promise<unknown> {
  try {
    return await parseHashPayload(rawHashPayload);
  } catch (err) {
    if (err instanceof ShareLinkError) throw err;
    throw new ShareLinkError('damaged', err instanceof Error && err.message ? err.message : 'Undecodable #cfg payload');
  }
}
