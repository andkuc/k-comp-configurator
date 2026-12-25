// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Values That Glide to Where They Belong: the Line, the Height & the Turning Sheet, in One Frame Loop
import { prefersReducedMotion } from '../../../../ui/layout/viewport';

export type GlideKey = 'at' | 'z' | 'turn';

interface Glide {
  readonly from: number;
  readonly to: number;
  readonly ms: number;
  start: number | null;
}

export interface Motion {
  readonly now: Readonly<Record<GlideKey, number>>;
  /** Where a value is going, or where it is. */
  target(key: GlideKey): number;
  moves(key: GlideKey): boolean;
  /** At once. Does not draw: the caller does, with everything else it has changed. */
  put(key: GlideKey, value: number): void;
  /** Draws each step itself. With reduced motion it only jumps. */
  glide(key: GlideKey, to: number, ms?: number): void;
  stop(): void;
}

export function createMotion(draw: () => void): Motion {
  const now: Record<GlideKey, number> = { at: 0, z: 0, turn: 1 };
  const running = new Map<GlideKey, Glide>();
  let frame = 0;

  const step = (time: number): void => {
    frame = 0;
    for (const [key, g] of [...running]) {
      g.start ??= time;
      const part = Math.min(1, (time - g.start) / g.ms);
      const eased = part < 0.5 ? 2 * part * part : 1 - (2 - 2 * part) ** 2 / 2;
      now[key] = g.from + (g.to - g.from) * eased;
      if (part === 1) running.delete(key);
    }
    if (running.size > 0) frame = requestAnimationFrame(step);
    draw();
  };

  return {
    now,
    target: (key) => running.get(key)?.to ?? now[key],
    moves: (key) => running.has(key),
    put(key, value) {
      running.delete(key);
      now[key] = value;
    },
    glide(key, to, ms = 380) {
      if (prefersReducedMotion()) {
        running.delete(key);
        now[key] = to;
        draw();
        return;
      }
      running.set(key, { from: now[key], to, ms, start: null });
      if (!frame) frame = requestAnimationFrame(step);
    },
    stop() {
      running.clear();
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };
}
