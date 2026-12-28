// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The one thing that is selected on the Hardware canvas (#54). Setting it draws nothing: a running drag selects its module and
// must leave the picture alone (#128). `selectOnCanvas()` in ui/workbench/canvas-selection.ts selects and draws.
import type { CanvasSelection, CircuitWireRef } from '../types';
import { uiSessionStore } from './ui-session';

export const canvasSelection = {
  get: (): CanvasSelection | null => uiSessionStore.get().selection,
  set(selection: CanvasSelection | null): void {
    uiSessionStore.patch({ selection });
  },
  moduleId(): string | null {
    const { selection } = uiSessionStore.get();
    return selection?.kind === 'module' ? selection.instanceId : null;
  },
  partId(): string | null {
    const { selection } = uiSessionStore.get();
    return selection?.kind === 'part' ? selection.partId : null;
  },
  wire(): CircuitWireRef | null {
    const { selection } = uiSessionStore.get();
    return selection?.kind === 'wire' ? selection.wire : null;
  }
};
