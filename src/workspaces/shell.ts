// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Top-Level Workspace Shell with Strict Module Lifecycle (mount/unmount/onProjectChange/onActiveNodeChange) & Lazy Loading.
// Below the desktop width (< 1024 px, #91, #92): workspace button, bottom nav and banner come from the descriptors' `mobile` specs.
import { escapeHtml } from '../core/html';
import { appBus, projectStore, settingsStore, uiSessionStore } from '../store';
import type { DerivedWorkspace } from '../types';
import { deviceSession } from '../services';
import { onLocaleChange, t } from '../i18n/index';
import { closeSheet } from '../ui/layout/sheet';
import { getSizeClass, onSizeClassChange } from '../ui/layout/viewport';
import {
  chooseSection,
  getActiveSection,
  markActiveSection,
  rememberSection,
  renderMobileBanner,
  renderMobileNav,
  resetMobileBanners
} from './mobile-nav';
import {
  DEFAULT_WORKSPACE_ID,
  WORKSPACES,
  detectInitialWorkspaceId,
  getWorkspaceDescriptor,
  getWorkspaceLoader,
  isValidWorkspaceId,
  resetWorkspaceLoaders,
  type WorkspaceDescriptor,
  type WorkspaceId
} from './registry';
import type { WorkspaceContext, WorkspaceHistory, WorkspaceModule } from './types';
import { openWorkspaceSheet, renderWorkspaceButton } from './workspace-sheet';

let activeWorkspaceId: WorkspaceId = DEFAULT_WORKSPACE_ID;
let mountedModule: WorkspaceModule | null = null;
let mountedContainer: HTMLElement | null = null;
let lastDeviceConnected = false;
let shellUnsubs: Array<() => void> = [];

const loadedModules = new Map<WorkspaceId, WorkspaceModule>();
const pendingLoads = new Map<WorkspaceId, Promise<WorkspaceModule | null>>();
/** Lazy loads that failed. Only a deliberate switch or "Try again" starts another attempt, never a redraw. */
const failedLoads = new Set<WorkspaceId>();

/** The module, or a promise while a lazy one loads (null when that fails), or null without a loader or after a failure. */
function resolveWorkspaceModule(wsId: WorkspaceId): WorkspaceModule | Promise<WorkspaceModule | null> | null {
  const known = loadedModules.get(wsId) ?? pendingLoads.get(wsId);
  if (known) return known;
  if (failedLoads.has(wsId)) return null;
  const result = getWorkspaceLoader(wsId)?.();
  if (!result) return null;
  if (!(result instanceof Promise)) {
    loadedModules.set(wsId, result);
    return result;
  }
  const pending = result
    .then((mod) => {
      loadedModules.set(wsId, mod);
      pendingLoads.delete(wsId);
      return mod;
    })
    .catch((err: unknown) => {
      pendingLoads.delete(wsId);
      failedLoads.add(wsId);
      console.warn(`Failed to lazy-load workspace "${wsId}":`, err);
      return null;
    });
  pendingLoads.set(wsId, pending);
  return pending;
}

function activeDescriptor(): WorkspaceDescriptor {
  return getWorkspaceDescriptor(activeWorkspaceId) ?? WORKSPACES[0];
}

function createWorkspaceContext(derivedOverride?: DerivedWorkspace): WorkspaceContext {
  const owner = activeDescriptor();
  return {
    targetVersion: owner.targetVersion,
    getDerived: () => derivedOverride || projectStore.getDerived(),
    getActiveNodeId: () => projectStore.getActiveNodeId(),
    switchWorkspace: (id: WorkspaceId) => activateWorkspace(id),
    openHardwareCodeTab: () => {
      setActiveWorkspace('hardware');
      const codeTab = document.querySelector<HTMLElement>('.itab[data-tab="tabCode"]');
      if (codeTab) codeTab.click();
    },
    setSection: (sectionId: string) => rememberSection(owner, sectionId),
    t
  };
}

function ensureShellSubscriptions(): void {
  if (shellUnsubs.length) return;
  lastDeviceConnected = deviceSession.isConnected();
  shellUnsubs = [
    appBus.on('workspace:open', ({ workspaceId }) => { void activateWorkspace(workspaceId); }),
    appBus.on('node:changed', ({ nodeId }) => {
      if (mountedModule?.onActiveNodeChange) {
        mountedModule.onActiveNodeChange(nodeId);
      }
    }),
    deviceSession.subscribe((snap) => {
      const nowConnected = snap.portState === 'monitoring';
      if (nowConnected !== lastDeviceConnected) {
        lastDeviceConnected = nowConnected;
        renderWorkspaceSwitcher();
      }
    }),
    settingsStore.subscribe(() => {
      const featureKey = getWorkspaceDescriptor(activeWorkspaceId)?.featureKey;
      if (featureKey && !settingsStore.getFeature(featureKey)) {
        setActiveWorkspace(DEFAULT_WORKSPACE_ID);
        return;
      }
      renderWorkspaceSwitcher();
    }),
    onLocaleChange(() => {
      refreshWorkspaceLocale();
    }),
    // Any writer of a section (nav tap, preset load, "Wiring" shortcut, a view's own buttons) ends up here.
    uiSessionStore.subscribe((_snap, changed) => {
      if (changed.includes('mobileView') || changed.includes('workspaceSections')) markActiveSection(activeDescriptor());
    }),
    onSizeClassChange(() => {
      closeSheet();
      renderMobileBanner(activeDescriptor());
      syncModuleLayout();
    })
  ];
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
    syncModuleLayout();
  }
}

function unmountCurrentModule(): void {
  if (mountedModule) {
    mountedModule.unmount();
    mountedModule = null;
    mountedContainer = null;
    appBus.emit('history:updateButtons');
  }
}

export function getActiveWorkspace(): WorkspaceId {
  return activeWorkspaceId;
}

/** Workspaces whose feature is on, plus the active one (e.g. opened through `?ws=` while its feature is off). */
function getVisibleWorkspaces(): WorkspaceDescriptor[] {
  const feats = settingsStore.get().features;
  return WORKSPACES.filter((w) => !w.featureKey || feats[w.featureKey] || w.id === activeWorkspaceId);
}

/** The mounted module, unless it still belongs to the previous workspace while the next one loads. */
function activeModule(): WorkspaceModule | null {
  return mountedModule?.id === activeWorkspaceId ? mountedModule : null;
}

/** The own history of the open workspace, or null when its steps are those of the project (#130). */
export function getActiveWorkspaceHistory(): WorkspaceHistory | null {
  return activeModule()?.history ?? null;
}

function selectSection(sectionId: string): void {
  if (chooseSection(activeDescriptor(), sectionId)) activeModule()?.onSectionChange?.(sectionId);
}

/** Tells the mounted module the size class and, below the desktop width, which section the nav shows. */
function syncModuleLayout(): void {
  const mod = activeModule();
  if (!mod) return;
  const size = getSizeClass();
  mod.onViewportChange?.({ size });
  const section = size === 'expanded' ? null : getActiveSection(activeDescriptor());
  if (section !== null) mod.onSectionChange?.(section);
}

function openWorkspaceMenu(): void {
  openWorkspaceSheet(getVisibleWorkspaces(), activeWorkspaceId, (id) => { void activateWorkspace(id); });
}

/** Desktop tablist plus the compact shell (workspace button, bottom nav, banner); CSS shows one of the two. */
export function renderWorkspaceSwitcher(): void {
  const visibleWorkspaces = getVisibleWorkspaces();
  const active = activeDescriptor();
  renderWorkspaceButton(visibleWorkspaces, active, openWorkspaceMenu);
  renderMobileNav(active, selectSection);
  renderMobileBanner(active);
  const slot = document.querySelector<HTMLElement>('#workspaceSwitchSlot');
  if (!slot) return;
  slot.classList.toggle('hidden', visibleWorkspaces.length <= 1);
  slot.dataset.tabCount = String(visibleWorkspaces.length);
  slot.innerHTML = visibleWorkspaces.map((w) => {
    const isActive = w.id === activeWorkspaceId;
    const isLive = w.isLive?.() ?? false;
    const tagHtml = isLive
      ? `<span class="ws-live-dot" aria-hidden="true"></span>`
      : (w.status === 'preview' && w.targetVersion
          ? `<span class="ws-ver-dot" aria-hidden="true"></span>`
          : '');
    return `
      <button type="button"
              class="ws-tab-btn ${isActive ? 'active' : ''}"
              data-ws-id="${w.id}"
              role="tab"
              aria-selected="${String(isActive)}"
              title="${escapeHtml(t(w.titleKey, { ver: w.targetVersion }))}">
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
  ensureShellSubscriptions();
  const alreadyMounted = mountedModule === mod && mountedContainer === stage;
  if (alreadyMounted && mod.onProjectChange) {
    mod.onProjectChange(derived || projectStore.getDerived());
    return;
  }
  if (!alreadyMounted) unmountCurrentModule();
  mod.mount(stage, createWorkspaceContext(derived));
  mountedModule = mod;
  mountedContainer = stage;
  syncModuleLayout();
  appBus.emit('history:updateButtons');
}

/** The lazy part of a workspace did not arrive: say so and offer a way on instead of loading in circles. */
function renderLoadFailure(stage: HTMLElement): void {
  const ws = activeDescriptor();
  stage.innerHTML = `
    <div class="ws-stage-card">
      <div class="ws-stage-head">
        <div>
          <h2>${escapeHtml(t('ws.loadFailed', { name: t(ws.labelKey) }))}</h2>
          <p>${escapeHtml(t('ws.loadFailedHint'))}</p>
        </div>
        <div class="ws-stage-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-ws-back>← ${escapeHtml(t('ws.backToHardware'))}</button>
          <button type="button" class="btn btn-primary btn-sm" data-ws-retry>${escapeHtml(t('ws.loadRetry'))}</button>
        </div>
      </div>
    </div>`;
  stage.querySelector('[data-ws-back]')?.addEventListener('click', () => { void activateWorkspace(DEFAULT_WORKSPACE_ID); });
  stage.querySelector('[data-ws-retry]')?.addEventListener('click', () => { void activateWorkspace(ws.id); });
}

export function renderActiveWorkspaceStage(derived?: DerivedWorkspace): void {
  const hwMain = document.querySelector<HTMLElement>('#workspace');
  const stage = document.querySelector<HTMLElement>('#workspaceStage');
  if (!hwMain || !stage) return;

  const isHardware = activeWorkspaceId === 'hardware';
  hwMain.classList.toggle('hidden', !isHardware);
  stage.classList.toggle('hidden', isHardware);
  document.body.setAttribute('data-workspace', activeWorkspaceId);
  (isHardware ? hwMain : stage).setAttribute('aria-label', t(activeDescriptor().labelKey));

  if (isHardware) {
    unmountCurrentModule();
    return;
  }

  const wsId = activeWorkspaceId;
  const mod = resolveWorkspaceModule(wsId);
  if (mod && !(mod instanceof Promise)) {
    mountResolvedModule(stage, mod, derived);
    return;
  }
  // Both cards replace the stage content, so the previous view has to go properly first.
  unmountCurrentModule();
  if (mod) {
    stage.innerHTML = `<div class="ws-stage-card"><p class="shield-loading-msg" role="status">${escapeHtml(t('shield.loading'))}</p></div>`;
    void mod.then(() => {
      if (activeWorkspaceId === wsId) renderActiveWorkspaceStage();
    });
  } else if (failedLoads.has(wsId)) {
    renderLoadFailure(stage);
  }
}

/** A deliberate switch; also gives a workspace whose loading failed another try. */
function selectWorkspace(nextId: string): WorkspaceId {
  const resolved: WorkspaceId = isValidWorkspaceId(nextId) ? nextId : DEFAULT_WORKSPACE_ID;
  activeWorkspaceId = resolved;
  failedLoads.delete(resolved);
  uiSessionStore.patch({ activeWorkspace: resolved });
  renderWorkspaceSwitcher();
  return resolved;
}

export function setActiveWorkspace(nextId: string): WorkspaceId {
  selectWorkspace(nextId);
  renderActiveWorkspaceStage();
  return activeWorkspaceId;
}

export async function activateWorkspace(nextId: string): Promise<WorkspaceId> {
  const resolved = selectWorkspace(nextId);
  const mod = resolveWorkspaceModule(resolved);
  if (mod instanceof Promise) await mod;

  if (activeWorkspaceId === resolved) {
    renderActiveWorkspaceStage();
  }
  return activeWorkspaceId;
}

export function initWorkspaceShell(): WorkspaceId {
  ensureShellSubscriptions();
  activeWorkspaceId = detectInitialWorkspaceId();
  uiSessionStore.patch({ activeWorkspace: activeWorkspaceId });
  renderWorkspaceSwitcher();
  renderActiveWorkspaceStage();
  return activeWorkspaceId;
}

export function resetWorkspaceShell(): void {
  closeSheet();
  unmountCurrentModule();
  shellUnsubs.forEach((unsubscribe) => unsubscribe());
  shellUnsubs = [];
  resetMobileBanners();
  lastDeviceConnected = false;
  loadedModules.clear();
  pendingLoads.clear();
  failedLoads.clear();
  resetWorkspaceLoaders();
  activeWorkspaceId = DEFAULT_WORKSPACE_ID;
}
