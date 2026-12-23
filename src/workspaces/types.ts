// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Strict Top-Level Workspace Module Lifecycle Contracts (Hardware | Program | Device | Shield PCB)
import type { DerivedWorkspace } from '../store/bus';
import type { FeatureKey } from '../store/settings-types';

export type WorkspaceId = 'hardware' | 'program' | 'device' | 'shield';

/** Everything the shell knows about a workspace: a new one is one row in `WORKSPACES`, without shell changes (#54 C3). */
export interface WorkspaceDescriptor {
  id: WorkspaceId;
  icon: string;
  labelKey: string;
  titleKey: string;
  status: 'active' | 'preview';
  targetVersion?: string;
  /** Feature flag that shows the workspace; without one it is always available. */
  featureKey?: FeatureKey;
  /** Creates the view module, once per session. Hardware has none: its view is the static `#workspace`. */
  load?: WorkspaceLoader;
  /** Live connection dot on the workspace tab. */
  isLive?: () => boolean;
}

export interface WorkspaceContext {
  getDerived: () => DerivedWorkspace;
  getActiveNodeId: () => string;
  switchWorkspace: (id: WorkspaceId) => Promise<WorkspaceId>;
  openHardwareCodeTab: () => void;
  t: (key: string, params?: Record<string, unknown> | null) => string;
}

export interface WorkspaceModule {
  readonly id: WorkspaceId;
  mount(container: HTMLElement, ctx: WorkspaceContext): void;
  unmount(): void;
  onProjectChange?(derived: DerivedWorkspace): void;
  onActiveNodeChange?(nodeId: string): void;
  onLocaleChange?(): void;
}

/** Returns the module right away (part of the main bundle) or a promise (lazy chunk behind a dynamic `import()`). */
export type WorkspaceLoader = () => WorkspaceModule | Promise<WorkspaceModule>;
