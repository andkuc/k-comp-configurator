// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Keeps a drag at its element while the pointer is somewhere else, and lets go of it again

export function capturePointer(el: Element | null, pointerId: number): void {
  try {
    el?.setPointerCapture?.(pointerId);
  } catch {
    // The finger is up already, so there is no drag to follow
  }
}

export function releasePointer(el: Element | null, pointerId: number | undefined): void {
  if (pointerId !== undefined && el?.hasPointerCapture?.(pointerId)) el.releasePointerCapture(pointerId);
}
