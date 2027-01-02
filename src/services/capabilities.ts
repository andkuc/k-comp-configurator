// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Browser Capability Service (#93): one probe per CAPABILITY_ID, plus a coarse platform hint that only words messages
import type { CapabilityId } from '../types';

/** Where the probes look; tests pass their own. Read on every call, nothing is cached. */
export interface CapabilityEnv {
  readonly navigator?: unknown;
  readonly globals?: unknown;
}

/** Capabilities that need the DOM to find out. `src/ui/` registers their probes. */
export type UiCapabilityId = Extract<CapabilityId, 'webgl2'>;

/** Only for the wording of a message. Never decide with it whether something is offered (concept §8.6). */
export type PlatformHint = 'ios' | 'android' | 'other';

type Bag = Record<string, unknown>;
type Probe = (nav: unknown, globals: unknown) => boolean;

const read = (owner: unknown, key: string): unknown => (owner as Bag | null | undefined)?.[key];
const has = (owner: unknown, key: string): boolean => typeof read(owner, key) === 'function';

/** The stream classes are older than their `deflate-raw` format, which the constructor rejects then. */
function supportsDeflateRaw(streamClass: unknown): boolean {
  if (typeof streamClass !== 'function') return false;
  try {
    new (streamClass as new (format: string) => unknown)('deflate-raw');
    return true;
  } catch (_) {
    return false;
  }
}

const PROBES: Record<Exclude<CapabilityId, UiCapabilityId>, Probe> = {
  serial: (nav) => has(read(nav, 'serial'), 'requestPort'),
  serialSignals: (_, globals) => has(read(read(globals, 'SerialPort'), 'prototype'), 'setSignals'),
  usb: (nav) => has(read(nav, 'usb'), 'getDevices') && has(read(nav, 'usb'), 'requestDevice'),
  hid: (nav) => has(read(nav, 'hid'), 'getDevices') && has(read(nav, 'hid'), 'requestDevice'),
  saveFilePicker: (_, globals) => has(globals, 'showSaveFilePicker'),
  compression: (_, globals) => supportsDeflateRaw(read(globals, 'CompressionStream')),
  decompression: (_, globals) => supportsDeflateRaw(read(globals, 'DecompressionStream')),
  wasm: (_, globals) => has(read(globals, 'WebAssembly'), 'instantiate'),
  worker: (_, globals) => has(globals, 'Worker'),
  share: (nav) => has(nav, 'share'),
  wakeLock: (nav) => has(read(nav, 'wakeLock'), 'request'),
  clipboardWrite: (nav) => has(read(nav, 'clipboard'), 'writeText')
};

const uiProbes = new Map<UiCapabilityId, () => boolean>();
/** A "yes" stays; a "no" is asked again, because a lost graphics context can come back. */
const confirmedUiCapabilities = new Set<UiCapabilityId>();

const liveEnv = (): CapabilityEnv => ({ navigator: read(globalThis, 'navigator'), globals: globalThis });
const isUiCapability = (id: CapabilityId): id is UiCapabilityId => id === 'webgl2';

/** Registers the probe of a UI capability; it runs when somebody asks for the first time. `null` removes it. */
export function registerCapabilityProbe(id: UiCapabilityId, probe: (() => boolean) | null): void {
  confirmedUiCapabilities.delete(id);
  if (probe) uiProbes.set(id, probe);
  else uiProbes.delete(id);
}

function probeUiCapability(id: UiCapabilityId): boolean | undefined {
  if (confirmedUiCapabilities.has(id)) return true;
  const answer = uiProbes.get(id)?.();
  if (answer) confirmedUiCapabilities.add(id);
  return answer;
}

/** `true` / `false`, or `undefined` when nobody can tell: no probe registered, or the probe threw. */
export function probeCapability(id: CapabilityId, env: CapabilityEnv = liveEnv()): boolean | undefined {
  try {
    return isUiCapability(id) ? probeUiCapability(id) : PROBES[id](env.navigator, env.globals);
  } catch (_) {
    return undefined;
  }
}

/** True only when the browser definitely has it. */
export function hasCapability(id: CapabilityId, env?: CapabilityEnv): boolean {
  return probeCapability(id, env) === true;
}

/**
 * Safari has no `userAgentData`, so the user agent string is the fallback. An iPad asks for desktop pages and calls
 * itself a Macintosh; its touch points tell it from a Mac.
 */
export function getPlatformHint(env: CapabilityEnv = liveEnv()): PlatformHint {
  const nav = env.navigator;
  const platform = read(read(nav, 'userAgentData'), 'platform');
  const agent = String(platform || read(nav, 'userAgent') || '');
  if (/android/i.test(agent)) return 'android';
  if (/\b(?:iOS|iPhone|iPad|iPod)\b/.test(agent)) return 'ios';
  if (/Macintosh/.test(agent) && Number(read(nav, 'maxTouchPoints')) > 1) return 'ios';
  return 'other';
}

/** What the browser calls itself, as a line for the report of an error (#213). Nothing is decided by it. */
export const getBrowserName = (env: CapabilityEnv = liveEnv()): string => String(read(env.navigator, 'userAgent') || 'unknown');
