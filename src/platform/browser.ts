// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the app asks the browser for besides the page: the parameters of the address and the storage (#213). None of this fails.
// Without a browser (tests, command line), or with the storage switched off, there is simply nothing. Every layer may use it.

/** `?name=` of the address, in small letters and without spaces around it. With several names the first one that is there, otherwise ''. */
export function readUrlParam(...names: ReadonlyArray<string>): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return names.map((name) => (params.get(name) ?? '').trim().toLowerCase()).find(Boolean) ?? '';
}

/** `local` stays until somebody clears it, `session` ends with the tab. */
export type StorageKind = 'local' | 'session';

/** Throws when the browser does not let the page have it, so only the functions below ask for it. */
const storageOf = (kind: StorageKind): Storage => (kind === 'local' ? localStorage : sessionStorage);

/** `null` without an entry, and without a storage. */
export function readStored(key: string, kind: StorageKind = 'local'): string | null {
  try {
    return storageOf(kind).getItem(key);
  } catch {
    return null;
  }
}

/** A stored object, or `null` when there is none that can be read: the app then starts as it does on a new computer. */
export function readStoredObject(key: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(readStored(key) ?? 'null');
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** False when nothing was stored, because the storage is full or switched off. Whoever keeps the work of somebody there has to say so. */
export function writeStored(key: string, value: string, kind: StorageKind = 'local'): boolean {
  try {
    storageOf(kind).setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function removeStored(key: string, kind: StorageKind = 'local'): void {
  try {
    storageOf(kind).removeItem(key);
  } catch {
    // What nobody can read is as good as gone
  }
}

/** Removes every entry whose key starts with `prefix`, from both storages, and returns the keys. */
export function removeAllStored(prefix: string): string[] {
  const removed: string[] = [];
  for (const kind of ['local', 'session'] as const) {
    try {
      const keys = Object.keys(storageOf(kind)).filter((key) => key.startsWith(prefix));
      for (const key of keys) {
        storageOf(kind).removeItem(key);
        removed.push(key);
      }
    } catch {
      // What nobody can read is as good as gone; the other storage still gets its turn
    }
  }
  return removed;
}
