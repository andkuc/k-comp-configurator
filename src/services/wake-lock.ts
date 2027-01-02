// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Screen Wake Lock (#94): keeps the screen on while a board is flashed or monitored over USB. DOM-free: the UI layer
// (src/ui/wake-lock-binding.ts) says whether the page is visible and passes on `visibilitychange`.
import { hasCapability } from './capabilities';
import type { DeviceSessionSnapshot } from './device-session';
import { letGo } from './let-go';

export interface WakeLockSentinelLike {
  release(): Promise<void>;
  addEventListener?(type: 'release', listener: () => void): void;
}

export interface WakeLockHost {
  isVisible(): boolean;
  /** Default: `navigator.wakeLock`, or null where the browser has none. */
  request?(): Promise<WakeLockSentinelLike> | null;
}

export interface WakeLockController {
  setWanted(wanted: boolean): void;
  /** Browsers drop the lock of a hidden page and refuse new ones, so it is asked for again when the page is back. */
  onVisibilityChange(): void;
  isHeld(): boolean;
}

/** Real work on a real board; the Demo Stream has nothing to lose when the screen goes dark. */
export function needsWakeLock(snap: Pick<DeviceSessionSnapshot, 'flashActive' | 'portState' | 'mode'>): boolean {
  return snap.flashActive || (snap.portState === 'monitoring' && snap.mode === 'web-serial');
}

function requestScreenLock(): Promise<WakeLockSentinelLike> | null {
  if (!hasCapability('wakeLock')) return null;
  const nav = navigator as unknown as { wakeLock: { request(type: 'screen'): Promise<WakeLockSentinelLike> } };
  return nav.wakeLock.request('screen');
}

export function createWakeLock(host: WakeLockHost): WakeLockController {
  let wanted = false;
  let pending = false;
  let held: WakeLockSentinelLike | null = null;

  const active = (): boolean => wanted && host.isVisible();

  function release(): void {
    const lock = held;
    held = null;
    void letGo(() => lock?.release());
  }

  /** A refusal (battery saver, hidden page) is no error: the next change of `wanted` or visibility tries again. */
  async function acquire(): Promise<void> {
    if (held || pending) return;
    pending = true;
    try {
      const lock = await (host.request ?? requestScreenLock)();
      if (!lock) return;
      held = lock;
      lock.addEventListener?.('release', () => { if (held === lock) held = null; });
      // The upload may have ended, or the page may have been hidden, while the browser was asked.
      if (!active()) release();
    } catch (_) {
      // see above
    } finally {
      pending = false;
    }
  }

  function sync(): void {
    if (active()) void acquire();
    else release();
  }

  return {
    setWanted(next: boolean): void {
      if (next === wanted) return;
      wanted = next;
      sync();
    },
    onVisibilityChange: sync,
    isHeld: () => held !== null
  };
}
