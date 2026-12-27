// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Strict Top-Level Workspace Module Lifecycle & Mobile Contracts (Hardware | Program | Device | Shield PCB)
import type { DerivedWorkspace } from '../store/bus';
import type { FeatureKey } from '../store/settings-types';
import type { CapabilityId } from '../types';
import type { SizeClass } from '../ui/layout/breakpoints';

export type WorkspaceId = 'hardware' | 'program' | 'device' | 'shield';

/** `viewer` and `unsupported` only show the banner behind `hintKey`; they never block the workspace. */
export type MobileSupport = 'full' | 'viewer' | 'unsupported';

/** One entry of the bottom nav (docs/MOBILE_UI_CONCEPT.md §8.4). */
export interface WorkspaceSection {
  id: string;
  labelKey: string;
  /** Inner markup of a 24×24 stroke icon (`section-icons.ts`). */
  icon: string;
  /** All of them are needed; a missing one disables the section with a hint. */
  requires?: readonly CapabilityId[];
  /** Hardware only: the module count or the warning dot, filled by `updateMobileNavIndicators()`. */
  indicator?: 'count' | 'warning';
}

export interface WorkspaceMobileSpec {
  /** Expanded (desktop) is always `full`. */
  support: Record<Exclude<SizeClass, 'expanded'>, MobileSupport>;
  /** Bottom nav, at most five. With fewer than two there is nothing to switch and the nav is hidden. */
  sections: readonly WorkspaceSection[];
  /** Section shown first; default: the first one. */
  defaultSection?: string;
  /** A missing one shows a hint in the banner. */
  requires?: readonly CapabilityId[];
  /** Banner text, required for `viewer` and `unsupported`. */
  hintKey?: string;
}

export interface WorkspaceViewport {
  /** `compact` and `medium` have the section nav, `expanded` is the desktop layout (#92). */
  size: SizeClass;
}

/** Everything the shell knows about a workspace: a new one is one row in `WORKSPACES`, without shell changes (#54 C3). */
export interface WorkspaceDescriptor {
  id: WorkspaceId;
  icon: string;
  labelKey: string;
  titleKey: string;
  status: 'active' | 'preview';
  /** Release a `preview` workspace is planned for. The only place with this number: texts take it as `{ver}`. */
  targetVersion?: string;
  /** Feature flag that shows the workspace; without one it is always available. */
  featureKey?: FeatureKey;
  /** Creates the view module, once per session. Hardware has none: its view is the static `#workspace`. */
  load?: WorkspaceLoader;
  /** Live connection dot on the workspace tab. */
  isLive?: () => boolean;
  /** Behaviour on small screens: support, bottom-nav sections, requirements (#91). */
  mobile: WorkspaceMobileSpec;
}

export interface WorkspaceContext {
  /** `targetVersion` of the descriptor, for a view that announces it. */
  targetVersion?: string;
  getDerived: () => DerivedWorkspace;
  getActiveNodeId: () => string;
  switchWorkspace: (id: WorkspaceId) => Promise<WorkspaceId>;
  openHardwareCodeTab: () => void;
  /** Reports a section the view switched to by itself, so the bottom nav follows. Does not call `onSectionChange`. */
  setSection: (sectionId: string) => void;
  t: (key: string, params?: Record<string, unknown> | null) => string;
}

/** Undo steps of a workspace that edits a document of its own. */
export interface WorkspaceHistory {
  canUndo(): boolean;
  canRedo(): boolean;
  undo(): void;
  redo(): void;
}

export interface WorkspaceModule {
  readonly id: WorkspaceId;
  /**
   * Ctrl+Z, Ctrl+Y and ↶ ↷ in the topbar act on this one while the workspace is open (#130); without it they act on the
   * project. The module emits `history:updateButtons` when a step is added or taken back.
   */
  readonly history?: WorkspaceHistory;
  mount(container: HTMLElement, ctx: WorkspaceContext): void;
  unmount(): void;
  onProjectChange?(derived: DerivedWorkspace): void;
  onActiveNodeChange?(nodeId: string): void;
  onLocaleChange?(): void;
  /** A bottom-nav section was chosen, or the view opened below the desktop width with this section. */
  onSectionChange?(sectionId: string): void;
  /** After mount and whenever the size class changes. */
  onViewportChange?(viewport: WorkspaceViewport): void;
}

/** Returns the module right away (part of the main bundle) or a promise (lazy chunk behind a dynamic `import()`). */
export type WorkspaceLoader = () => WorkspaceModule | Promise<WorkspaceModule>;
