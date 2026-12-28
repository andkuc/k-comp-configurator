// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the UI remembers beside the project, as far as several files share it. What only one file needs stays private there (#54).
import type { CanvasSelection } from '../types';
import { appBus } from './bus';

export const DEFAULT_NODE_ID = 'node_0';

export interface UiSessionSnapshot {
  activeWorkspace: string;
  activeNodeId: string;
  /** What draws with it is drawn again by a change, see `followProject()` in app-wiring.ts. */
  theme: 'dark' | 'light';
  /** Read and set it with `canvasSelection` in ./canvas-selection. */
  selection: CanvasSelection | null;
  /** The technique block whose editor is open. */
  editingBlockId: string | null;
  sidebarCollapsed: boolean;
  inspectorCollapsed: boolean;
  pinLegendCollapsed: boolean;
  /** Compact-layout Hardware panel (`board`, `parts`, `wiring`, `code`); the only owner since #88. */
  mobileView: string;
  /** A module was added while another compact panel was showing: the next switch to `board` fits the view. */
  needsMobileFit: boolean;
  /** Phones only (compact, short): the onboard strip is unfolded (#92). Folded at every start. */
  onboardStripOpen: boolean;
  /** Last section per workspace (#91), except Hardware, whose section is `mobileView`. Replace the object on change. */
  workspaceSections: Readonly<Record<string, string>>;
}

type UiSessionListener = (
  snapshot: Readonly<UiSessionSnapshot>,
  changedKeys: ReadonlyArray<keyof UiSessionSnapshot>
) => void;

const DEFAULT_SESSION: Readonly<UiSessionSnapshot> = {
  activeWorkspace: 'hardware',
  activeNodeId: DEFAULT_NODE_ID,
  theme: 'dark',
  selection: null,
  editingBlockId: null,
  sidebarCollapsed: false,
  inspectorCollapsed: false,
  pinLegendCollapsed: false,
  mobileView: 'board',
  needsMobileFit: false,
  onboardStripOpen: false,
  workspaceSections: {}
};

/** Replaced by every change, so a snapshot somebody holds stays as it was. */
let session = DEFAULT_SESSION;
const listeners = new Set<UiSessionListener>();

export const uiSessionStore = {
  get: (): Readonly<UiSessionSnapshot> => session,

  patch(partial: Partial<UiSessionSnapshot>): Readonly<UiSessionSnapshot> {
    const before = session;
    const changed = (Object.keys(partial) as Array<keyof UiSessionSnapshot>)
      .filter((key) => partial[key] !== undefined && partial[key] !== before[key]);
    if (changed.length === 0) return session;

    const now = { ...before, ...Object.fromEntries(changed.map((key) => [key, partial[key]])) };
    session = now;
    for (const fn of Array.from(listeners)) fn(now, changed);
    if (changed.includes('activeWorkspace')) {
      appBus.emit('workspace:changed', { workspaceId: now.activeWorkspace, previousId: before.activeWorkspace });
    }
    if (changed.includes('activeNodeId')) {
      appBus.emit('node:changed', { nodeId: now.activeNodeId, previousNodeId: before.activeNodeId });
    }
    return session;
  },

  setActiveNodeId(nodeId: string): string {
    return this.patch({ activeNodeId: (nodeId || '').trim() || DEFAULT_NODE_ID }).activeNodeId;
  },

  getActiveNodeId: (): string => session.activeNodeId,

  subscribe(listener: UiSessionListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  reset(): void {
    session = DEFAULT_SESSION;
    listeners.clear();
  }
};

export const isLightTheme = (): boolean => session.theme === 'light';
