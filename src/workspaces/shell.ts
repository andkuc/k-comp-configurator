// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Top-Level Workspace Shell with Strict Module Lifecycle (mount/unmount/onProjectChange/onActiveNodeChange) & Lazy Loading
import { escapeHtml } from '../core/state';
import { appBus, projectStore, settingsStore, uiSessionStore, type DerivedWorkspace } from '../store';
import { deviceSession } from '../services';
import { onLocaleChange, t } from '../i18n/index';
import {
  DEFAULT_WORKSPACE_ID,
  WORKSPACES,
  detectInitialWorkspaceId,
  getWorkspaceLoader,
  isValidWorkspaceId,
  registerWorkspaceLoader,
  resetWorkspaceLoaders,
  type WorkspaceDescriptor,
  type WorkspaceId
} from './registry';
import type { WorkspaceContext, WorkspaceModule } from './types';
import { createProgramWorkspaceModule } from './views/program-view';
import { createDeviceWorkspaceModule } from './views/device-view';

let activeWorkspaceId: WorkspaceId = DEFAULT_WORKSPACE_ID;
let mountedModule: WorkspaceModule | null = null;
let mountedContainer: HTMLElement | null = null;
let nodeBusUnsub: (() => void) | null = null;
let deviceStatusUnsub: (() => void) | null = null;
let lastDeviceConnected = false;
let settingsUnsub: (() => void) | null = null;
let localeUnsub: (() => void) | null = null;

const builtinModules = new Map<WorkspaceId, WorkspaceModule>();
const customModules = new Map<WorkspaceId, WorkspaceModule>();
const pendingLoads = new Map<WorkspaceId, Promise<WorkspaceModule | null>>();

function ensureBuiltinLazyLoaders(): void {
  if (!getWorkspaceLoader('shield')) {
    registerWorkspaceLoader('shield', () =>
      import('./views/shield/index').then((m) => m.createShieldWorkspaceModule())
    );
  }
}

function getOrCreateBuiltinModule(wsId: WorkspaceId): WorkspaceModule | null {
  if (wsId === 'hardware' || wsId === 'shield') return null;
  const existing = builtinModules.get(wsId);
  if (existing) return existing;
  const mod: WorkspaceModule = wsId === 'program' ? createProgramWorkspaceModule() : createDeviceWorkspaceModule();
  builtinModules.set(wsId, mod);
  return mod;
}

function createWorkspaceContext(derivedOverride?: DerivedWorkspace): WorkspaceContext {
  return {
    getDerived: () => derivedOverride || projectStore.getDerived(),
    getActiveNodeId: () => projectStore.getActiveNodeId(),
    switchWorkspace: (id: WorkspaceId) => activateWorkspace(id),
    openHardwareCodeTab: () => {
      setActiveWorkspace('hardware');
      const codeTab = document.querySelector<HTMLElement>('.itab[data-tab="tabCode"]');
      if (codeTab) codeTab.click();
    },
    t
  };
}

function ensureNodeChangeListener(): void {
  if (!nodeBusUnsub) {
    nodeBusUnsub = appBus.on('node:changed', ({ nodeId }) => {
      if (mountedModule?.onActiveNodeChange) {
        mountedModule.onActiveNodeChange(nodeId);
      }
    });
  }
  if (!deviceStatusUnsub) {
    lastDeviceConnected = deviceSession.isConnected();
    deviceStatusUnsub = deviceSession.subscribe((snap) => {
      const nowConnected = snap.portState === 'monitoring';
      if (nowConnected !== lastDeviceConnected) {
        lastDeviceConnected = nowConnected;
        renderWorkspaceSwitcher();
      }
    });
  }
  if (!settingsUnsub) {
    settingsUnsub = settingsStore.subscribe(() => {
      const feats = settingsStore.get().features;
      if (activeWorkspaceId === 'device' && !feats.deviceWorkspace) {
        setActiveWorkspace('hardware');
        return;
      }
      if (activeWorkspaceId === 'shield' && !feats.shieldWorkspace) {
        setActiveWorkspace('hardware');
        return;
      }
      if (activeWorkspaceId === 'program' && !feats.previewWorkspaces) {
        setActiveWorkspace('hardware');
        return;
      }
      renderWorkspaceSwitcher();
    });
  }
  if (!localeUnsub) {
    localeUnsub = onLocaleChange(() => {
      refreshWorkspaceLocale();
    });
  }
}

export function refreshWorkspaceLocale(): void {
  renderWorkspaceSwitcher();
  if (!mountedModule || !mountedContainer) return;
  if (mountedModule.onLocaleChange) {
    mountedModule.onLocaleChange();
  } else if (mountedModule.onProjectChange) {
    mountedModule.onProjectChange(projectStore.getDerived());
  } else {
    mountedModule.mount(mountedContainer, createWorkspaceContext());
  }
}

function unmountCurrentModule(): void {
  if (mountedModule) {
    mountedModule.unmount();
    mountedModule = null;
    mountedContainer = null;
  }
}

export function registerWorkspaceModule(mod: WorkspaceModule): void {
  customModules.set(mod.id, mod);
}

export function getActiveWorkspace(): WorkspaceId {
  return activeWorkspaceId;
}

function getVisibleWorkspaces(): WorkspaceDescriptor[] {
  const feats = settingsStore.get().features;
  return WORKSPACES.filter((w) => {
    if (w.id === 'hardware') return true;
    if (w.id === 'device') return feats.deviceWorkspace || activeWorkspaceId === 'device';
    if (w.id === 'shield') return feats.shieldWorkspace || activeWorkspaceId === 'shield';
    return feats.previewWorkspaces || activeWorkspaceId === w.id;
  });
}

// #81 interim (≤ 960 px, where the tablist is hidden): a "Workspaces" group in the ⋯ popover. #91 replaces it.
function renderMobileWorkspaceGroup(visibleWorkspaces: WorkspaceDescriptor[]): void {
  const group = document.querySelector<HTMLElement>('#mobileWorkspaceSlot');
  if (!group) return;
  group.classList.toggle('hidden', visibleWorkspaces.length <= 1);
  group.innerHTML = `
    <div id="mobileWorkspaceLbl" class="pm-group-lbl">${escapeHtml(t('mobile.workspaces'))}</div>
    ${visibleWorkspaces.map((w) => `
      <button type="button" class="pm-item mobile-ws-item" data-mws-id="${w.id}"${w.id === activeWorkspaceId ? ' aria-current="page"' : ''}
              title="${escapeHtml(t(w.titleKey))}">
        <span aria-hidden="true">${w.icon}</span>
        <span class="pm-label">${escapeHtml(t(w.labelKey))}</span>
      </button>`).join('')}
    <div class="pm-sep" role="separator"></div>`;
  group.querySelectorAll<HTMLElement>('[data-mws-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.mwsId;
      if (target) void activateWorkspace(target);
    });
  });
}

export function renderWorkspaceSwitcher(): void {
  const visibleWorkspaces = getVisibleWorkspaces();
  renderMobileWorkspaceGroup(visibleWorkspaces);
  const slot = document.querySelector<HTMLElement>('#workspaceSwitchSlot');
  if (!slot) return;
  slot.classList.toggle('hidden', visibleWorkspaces.length <= 1);
  slot.dataset.tabCount = String(visibleWorkspaces.length);
  const devLive = deviceSession.isConnected();
  slot.innerHTML = visibleWorkspaces.map((w) => {
    const isActive = w.id === activeWorkspaceId;
    const isLiveDev = w.id === 'device' && devLive;
    const tagHtml = isLiveDev
      ? `<span class="ws-live-dot" aria-hidden="true"></span>`
      : (w.status === 'preview' && w.targetVersion
          ? `<span class="ws-ver-dot" aria-hidden="true"></span>`
          : '');
    return `
      <button type="button"
              class="ws-tab-btn ${isActive ? 'active' : ''} ${w.status === 'preview' ? 'is-preview' : ''} ${isLiveDev ? 'is-live' : ''}"
              data-ws-id="${w.id}"
              role="tab"
              aria-selected="${String(isActive)}"
              title="${escapeHtml(t(w.titleKey))}">
        <span class="ws-tab-ico" aria-hidden="true">${w.icon}</span>
        <span class="ws-tab-lbl">${escapeHtml(t(w.labelKey))}</span>
        ${tagHtml}
      </button>`;
  }).join('');

  slot.querySelectorAll<HTMLElement>('[data-ws-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.wsId;
      if (target) void activateWorkspace(target);
    });
  });
}

function mountResolvedModule(stage: HTMLElement, mod: WorkspaceModule, derived?: DerivedWorkspace): void {
  ensureNodeChangeListener();
  if (mountedModule === mod && mountedContainer === stage) {
    if (mod.onProjectChange) {
      mod.onProjectChange(derived || projectStore.getDerived());
    } else {
      mod.mount(stage, createWorkspaceContext(derived));
    }
    return;
  }
  unmountCurrentModule();
  mod.mount(stage, createWorkspaceContext(derived));
  mountedModule = mod;
  mountedContainer = stage;
}

export function renderActiveWorkspaceStage(derived?: DerivedWorkspace): void {
  const hwMain = document.querySelector<HTMLElement>('#workspace');
  const stage = document.querySelector<HTMLElement>('#workspaceStage');
  if (!hwMain || !stage) return;

  const isHardware = activeWorkspaceId === 'hardware';
  hwMain.classList.toggle('hidden', !isHardware);
  stage.classList.toggle('hidden', isHardware);
  document.body.setAttribute('data-workspace', activeWorkspaceId);

  if (isHardware) {
    unmountCurrentModule();
    return;
  }

  ensureBuiltinLazyLoaders();
  const mod = customModules.get(activeWorkspaceId) || getOrCreateBuiltinModule(activeWorkspaceId);
  if (mod) {
    mountResolvedModule(stage, mod, derived);
    return;
  }
  const loader = getWorkspaceLoader(activeWorkspaceId);
  if (loader) {
    stage.innerHTML = `<div class="ws-stage-card"><p class="shield-loading-msg">${escapeHtml(t('shield.loading'))}</p></div>`;
    void activateWorkspace(activeWorkspaceId);
  }
}

export function setActiveWorkspace(nextId: string): WorkspaceId {
  const resolved: WorkspaceId = isValidWorkspaceId(nextId) ? nextId : DEFAULT_WORKSPACE_ID;
  activeWorkspaceId = resolved;
  uiSessionStore.patch({ activeWorkspace: resolved });
  renderWorkspaceSwitcher();
  renderActiveWorkspaceStage();
  return activeWorkspaceId;
}

export async function activateWorkspace(nextId: string): Promise<WorkspaceId> {
  ensureBuiltinLazyLoaders();
  const resolved: WorkspaceId = isValidWorkspaceId(nextId) ? nextId : DEFAULT_WORKSPACE_ID;
  activeWorkspaceId = resolved;
  uiSessionStore.patch({ activeWorkspace: resolved });
  renderWorkspaceSwitcher();

  if (resolved !== 'hardware' && !customModules.has(resolved)) {
    const loader = getWorkspaceLoader(resolved);
    if (loader) {
      let loadPromise = pendingLoads.get(resolved);
      if (!loadPromise) {
        loadPromise = loader()
          .then((mod) => {
            customModules.set(resolved, mod);
            pendingLoads.delete(resolved);
            return mod;
          })
          .catch((err: unknown) => {
            pendingLoads.delete(resolved);
            console.warn(`Failed to lazy-load workspace "${resolved}":`, err);
            return null;
          });
        pendingLoads.set(resolved, loadPromise);
      }
      await loadPromise;
    }
  }

  if (activeWorkspaceId === resolved) {
    renderActiveWorkspaceStage();
  }
  return activeWorkspaceId;
}

export function initWorkspaceShell(): WorkspaceId {
  ensureNodeChangeListener();
  activeWorkspaceId = detectInitialWorkspaceId();
  uiSessionStore.patch({ activeWorkspace: activeWorkspaceId });
  renderWorkspaceSwitcher();
  renderActiveWorkspaceStage();
  return activeWorkspaceId;
}

export function resetWorkspaceShell(): void {
  unmountCurrentModule();
  if (nodeBusUnsub) {
    nodeBusUnsub();
    nodeBusUnsub = null;
  }
  if (deviceStatusUnsub) {
    deviceStatusUnsub();
    deviceStatusUnsub = null;
  }
  if (settingsUnsub) {
    settingsUnsub();
    settingsUnsub = null;
  }
  if (localeUnsub) {
    localeUnsub();
    localeUnsub = null;
  }
  lastDeviceConnected = false;
  builtinModules.clear();
  customModules.clear();
  pendingLoads.clear();
  resetWorkspaceLoaders();
  activeWorkspaceId = DEFAULT_WORKSPACE_ID;
}
