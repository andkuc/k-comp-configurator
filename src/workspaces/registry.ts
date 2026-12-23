// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Top-Level Workspace Registry: Self-Contained Descriptors & Loader Overrides (Hardware | Program | Device | Shield PCB)
import { deviceSession } from '../services';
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
    status: 'active'
  },
  {
    id: 'program',
    icon: '◫',
    labelKey: 'ws.program',
    titleKey: 'ws.programTitle',
    status: 'preview',
    targetVersion: 'v0.6',
    featureKey: 'previewWorkspaces',
    load: () => createProgramWorkspaceModule()
  },
  {
    id: 'device',
    icon: '⚡',
    labelKey: 'ws.device',
    titleKey: 'ws.deviceTitle',
    status: 'active',
    featureKey: 'deviceWorkspace',
    load: () => createDeviceWorkspaceModule(),
    isLive: () => deviceSession.isConnected()
  },
  {
    id: 'shield',
    icon: '⬡',
    labelKey: 'ws.shield',
    titleKey: 'ws.shieldTitle',
    status: 'active',
    featureKey: 'shieldWorkspace',
    load: () => import('./views/shield/index').then((m) => m.createShieldWorkspaceModule())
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
