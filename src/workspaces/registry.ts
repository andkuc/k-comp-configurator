// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Top-Level Workspace Registry: Self-Contained Descriptors & Loader Overrides (Hardware | Program | Device | Shield PCB)
import { deviceSession } from '../services';
import { SECTION_ICONS } from './section-icons';
import type { WorkspaceDescriptor, WorkspaceId, WorkspaceLoader } from './types';
import { createDeviceWorkspaceModule } from './views/device-view';
import { createProgramWorkspaceModule } from './views/program-view';

export type { WorkspaceDescriptor, WorkspaceId, WorkspaceLoader };

export const DEFAULT_WORKSPACE_ID: WorkspaceId = 'hardware';

export const WORKSPACES: WorkspaceDescriptor[] = [
  {
    id: 'hardware',
    icon: '⊞',
    labelKey: 'ws.hardware',
    titleKey: 'ws.hardwareTitle',
    status: 'active',
    mobile: {
      support: { compact: 'full', medium: 'full' },
      sections: [
        { id: 'board', labelKey: 'mobile.board', icon: SECTION_ICONS.board, indicator: 'warning' },
        { id: 'parts', labelKey: 'mobile.parts', icon: SECTION_ICONS.parts },
        { id: 'wiring', labelKey: 'mobile.wiring', icon: SECTION_ICONS.wiring, indicator: 'count' },
        { id: 'code', labelKey: 'mobile.code', icon: SECTION_ICONS.code }
      ]
    }
  },
  {
    id: 'program',
    icon: '◫',
    labelKey: 'ws.program',
    titleKey: 'ws.programTitle',
    status: 'preview',
    targetVersion: 'v0.6',
    featureKey: 'previewWorkspaces',
    load: () => createProgramWorkspaceModule(),
    // The preview card has nothing to edit; v0.6 turns this into a compact viewer with Code / API sections.
    mobile: { support: { compact: 'full', medium: 'full' }, sections: [] }
  },
  {
    id: 'device',
    icon: '⚡',
    labelKey: 'ws.device',
    titleKey: 'ws.deviceTitle',
    status: 'active',
    featureKey: 'deviceWorkspace',
    load: () => createDeviceWorkspaceModule(),
    isLive: () => deviceSession.isConnected(),
    // No `requires` on Flash (#94): compiling, the .hex download, the self-test file and flashing into the Demo Stream work
    // without USB, and the buttons that need it are disabled one by one.
    mobile: {
      support: { compact: 'full', medium: 'full' },
      sections: [
        { id: 'monitor', labelKey: 'dev.viewMonitor', icon: SECTION_ICONS.monitor },
        { id: 'plotter', labelKey: 'dev.viewPlotter', icon: SECTION_ICONS.plotter },
        { id: 'flash', labelKey: 'dev.sectionFlash', icon: SECTION_ICONS.flash }
      ]
    }
  },
  {
    id: 'shield',
    icon: '⬡',
    labelKey: 'ws.shield',
    titleKey: 'ws.shieldTitle',
    status: 'active',
    featureKey: 'shieldWorkspace',
    load: () => import('./views/shield/index').then((m) => m.createShieldWorkspaceModule()),
    // Without WebGL 2 the desktop shows the section instead of 3D; here it is in the view sheet of the board (#96, #163).
    mobile: {
      support: { compact: 'full', medium: 'full' },
      sections: [
        { id: 'board', labelKey: 'mobile.board', icon: SECTION_ICONS.board },
        { id: '3d', labelKey: 'shield.view3d', icon: SECTION_ICONS.view3d, requires: ['webgl2'] },
        { id: 'phases', labelKey: 'shield.sectionPhases', icon: SECTION_ICONS.phases },
        { id: 'check', labelKey: 'shield.sectionCheck', icon: SECTION_ICONS.check }
      ]
    }
  }
];

const loaderOverrides = new Map<WorkspaceId, WorkspaceLoader>();

export function getWorkspaceDescriptor(id: WorkspaceId): WorkspaceDescriptor | undefined {
  return WORKSPACES.find((w) => w.id === id);
}

/** Replaces the descriptor's `load()` until `resetWorkspaceLoaders()`. */
export function registerWorkspaceLoader(id: WorkspaceId, loader: WorkspaceLoader): void {
  loaderOverrides.set(id, loader);
}

export function getWorkspaceLoader(id: WorkspaceId): WorkspaceLoader | undefined {
  return loaderOverrides.get(id) ?? getWorkspaceDescriptor(id)?.load;
}

export function resetWorkspaceLoaders(): void {
  loaderOverrides.clear();
}

export function isValidWorkspaceId(id: string | null | undefined): id is WorkspaceId {
  return WORKSPACES.some((w) => w.id === id);
}

export function detectInitialWorkspaceId(): WorkspaceId {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = (params.get('workspace') || params.get('ws') || '').toLowerCase().trim();
    if (isValidWorkspaceId(raw)) return raw;
  } catch (_) {}
  return DEFAULT_WORKSPACE_ID;
}
