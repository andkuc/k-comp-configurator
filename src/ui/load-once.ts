// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A part of the app that loads with the first click and stays. One that did not load is forgotten, so the next click tries again (#213).

export interface LoadedOnce<T> {
  load(): Promise<T>;
  /** What is loaded or on its way, for whoever has something to do only then. */
  pending(): Promise<T> | null;
  forget(): void;
}

export function loadOnce<T>(load: () => Promise<T>): LoadedOnce<T> {
  let current: Promise<T> | null = null;
  return {
    load() {
      if (current) return current;
      const mine = load().catch((err: unknown) => {
        if (current === mine) current = null;
        throw err;
      });
      return current = mine;
    },
    pending: () => current,
    forget: () => { current = null; }
  };
}
