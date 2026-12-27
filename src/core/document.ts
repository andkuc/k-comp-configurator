// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Canonical ProjectDocument v1 Schema Validator & Deflate-Raw Base64URL Hash Codec
import type { CircuitDocument, PinAttachment, ProjectDocument, ProjectNode, WireWaypoint } from '../types';
import { hasCapability } from '../services/capabilities';
import { hasProposalContent, normalizeProposal } from './proposal';
import { isPatternId } from './patterns';
import { sanitizeCircuitDocument } from './circuit-summary';
import { sanitizeShieldDocument } from './shield-summary';

export const PROJECT_SCHEMA_ID = 'kcomp-project/1' as const;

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

async function parseHashPayload(rawHashPayload: string): Promise<ProjectDocument> {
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
  const parsed = JSON.parse(jsonStr);
  return validateProjectDocument(parsed);
}

/** Decodes the part after `#cfg=`. Every failure is a `ShareLinkError` with a reason the UI can show (#93). */
export async function decodeDocumentFromHashPayload(rawHashPayload: string): Promise<ProjectDocument> {
  try {
    return await parseHashPayload(rawHashPayload);
  } catch (err) {
    if (err instanceof ShareLinkError) throw err;
    throw new ShareLinkError('damaged', err instanceof Error && err.message ? err.message : 'Undecodable #cfg payload');
  }
}

export function sanitizePinAttachment(raw: unknown): PinAttachment | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.kind === 'board-pin') return { kind: 'board-pin' };
  if (obj.kind === 'board-breadboard') return { kind: 'board-breadboard', forceRail: true };
  if (obj.kind === 'carrier-row') {
    const idx = typeof obj.holeIndex === 'number' && Number.isInteger(obj.holeIndex) ? obj.holeIndex : undefined;
    return idx !== undefined ? { kind: 'carrier-row', holeIndex: idx } : { kind: 'carrier-row' };
  }
  if (obj.kind === 'carrier-rail' && typeof obj.railId === 'string' && obj.railId) {
    const idx = typeof obj.holeIndex === 'number' && Number.isInteger(obj.holeIndex) ? obj.holeIndex : undefined;
    return idx !== undefined
      ? { kind: 'carrier-rail', railId: obj.railId, holeIndex: idx }
      : { kind: 'carrier-rail', railId: obj.railId };
  }
  return null;
}

export function sanitizeWireWaypoints(raw: unknown): Record<string, WireWaypoint[]> {
  const out: Record<string, WireWaypoint[]> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [pinId, ptsRaw] of Object.entries(raw as Record<string, unknown>)) {
    if (!pinId || !Array.isArray(ptsRaw) || ptsRaw.length === 0) continue;
    const clean: WireWaypoint[] = [];
    for (const pt of ptsRaw.slice(0, 32)) {
      if (!pt || typeof pt !== 'object') continue;
      const x = Number((pt as Record<string, unknown>).x);
      const y = Number((pt as Record<string, unknown>).y);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        clean.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
      }
    }
    if (clean.length > 0) out[pinId] = clean;
  }
  return out;
}

/** Module pins on nets of the circuit. A net that the circuit does not have is left out, and the pin is open again. */
function sanitizeSupplyNets(raw: unknown, circuit: CircuitDocument | null): Record<string, string> {
  if (!raw || typeof raw !== 'object' || !circuit) return {};
  const known = new Set(circuit.nets.map((n) => n.id));
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === 'string' && known.has(e[1])));
}

export function validateProjectDocument(raw: unknown): ProjectDocument {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid K-Comp project document');
  }
  const obj = raw as Record<string, any>;
  if (obj.schema !== PROJECT_SCHEMA_ID || !Array.isArray(obj.nodes) || obj.nodes.length === 0) {
    throw new Error(`Expected project document schema "${PROJECT_SCHEMA_ID}" with at least one node`);
  }

  const nodes: ProjectNode[] = obj.nodes.map((n: any, idx: number) => {
    if (!n || typeof n !== 'object' || typeof n.boardId !== 'string') {
      throw new Error(`Invalid project node at index ${idx}`);
    }
    const circuit = sanitizeCircuitDocument(n.circuit);
    const modules = Array.isArray(n.modules)
      ? n.modules
          .filter((m: any) => m && typeof m === 'object' && typeof m.compId === 'string')
          .map((m: any) => {
            const attachments: Record<string, PinAttachment> = {};
            if (m.attachments && typeof m.attachments === 'object') {
              for (const [k, v] of Object.entries(m.attachments)) {
                const clean = sanitizePinAttachment(v);
                if (clean) attachments[k] = clean;
              }
            }
            const wireWaypoints = sanitizeWireWaypoints(m.wireWaypoints);
            const supplyNets = sanitizeSupplyNets(m.supplyNets, circuit);
            return {
              compId: String(m.compId),
              i2cHeader: typeof m.i2cHeader === 'string' ? m.i2cHeader : null,
              ...(typeof m.i2cAddrOverride === 'string' && m.i2cAddrOverride ? { i2cAddrOverride: m.i2cAddrOverride } : {}),
              pinMap: m.pinMap && typeof m.pinMap === 'object' ? { ...m.pinMap } : {},
              ...(Object.keys(supplyNets).length ? { supplyNets } : {}),
              ...(Object.keys(attachments).length ? { attachments } : {}),
              ...(Object.keys(wireWaypoints).length ? { wireWaypoints } : {}),
              position: m.position && typeof m.position === 'object' ? { ...m.position } : null,
              rotation: Number(m.rotation) || 0
            };
          })
      : [];

    const codeBlocks = Array.isArray(n.codeBlocks)
      ? n.codeBlocks
          .filter((b: any) => b && typeof b === 'object' && typeof b.type === 'string' && isPatternId(b.type))
          .map((b: any) => ({
            type: String(b.type),
            config: b.config && typeof b.config === 'object' ? { ...b.config } : {}
          }))
      : [];

    const onboardVariants: Record<string, string> = {};
    if (n.onboardVariants && typeof n.onboardVariants === 'object') {
      for (const [k, v] of Object.entries(n.onboardVariants)) {
        if (typeof k === 'string' && typeof v === 'string' && v.trim()) {
          onboardVariants[k] = v.trim();
        }
      }
    }

    const shield = sanitizeShieldDocument(n.shield);

    return {
      id: typeof n.id === 'string' && n.id ? n.id : `node_${idx}`,
      boardId: n.boardId,
      codeProfile: typeof n.codeProfile === 'string' ? n.codeProfile : 'board-driver-cpp',
      carrierId: typeof n.carrierId === 'string' ? n.carrierId : null,
      powerDistribution: n.powerDistribution === 'rail' ? 'rail' : 'smart',
      onboard: n.onboard && typeof n.onboard === 'object' ? { ...n.onboard } : {},
      ...(Object.keys(onboardVariants).length ? { onboardVariants } : {}),
      modules,
      codeBlocks,
      ...(circuit ? { circuit } : {}),
      ...(shield ? { shield } : {})
    };
  });

  const propNormalized = obj.proposal ? normalizeProposal(obj.proposal) : null;

  return {
    schema: PROJECT_SCHEMA_ID,
    appVersion: typeof obj.appVersion === 'string' ? obj.appVersion : '0.3.0',
    name: typeof obj.name === 'string' ? obj.name : '',
    nodes,
    links: Array.isArray(obj.links) ? obj.links : [],
    ...(propNormalized && hasProposalContent(propNormalized) ? { proposal: propNormalized } : {}),
    uiPrefs: {
      wireMode: obj.uiPrefs?.wireMode === 'curved' ? 'curved' : 'smart',
      snapToGrid: typeof obj.uiPrefs?.snapToGrid === 'boolean' ? obj.uiPrefs.snapToGrid : true,
      codeHints: typeof obj.uiPrefs?.codeHints === 'boolean' ? obj.uiPrefs.codeHints : true
    },
    ...(obj.meta && typeof obj.meta === 'object' ? { meta: obj.meta } : {})
  };
}
