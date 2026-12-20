// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Clean-Eject Entrypoint for the Optional AI Assistant Extension (0 KB Overhead When Disabled)
import './ai-assistant.css';
import { appBus } from '../../store/bus';
import { onLocaleChange, t } from '../../i18n/index';
import { aiStore } from './ai-store';
import { renderAiSettingsPanel } from './settings-panel';
import {
  recordCompileSnapshot,
  setActiveWorkspaceForAi
} from './live-collector';
import type { AiDrawerController } from './drawer-view';

let mounted = false;
let drawerController: AiDrawerController | null = null;
let drawerLoading: Promise<AiDrawerController> | null = null;
let unsubscribers: Array<() => void> = [];

async function ensureDrawer(): Promise<AiDrawerController> {
  if (drawerController) return drawerController;
  if (!drawerLoading) {
    drawerLoading = import('./drawer-view').then((mod) => {
      drawerController = mod.createAiDrawer();
      return drawerController;
    });
  }
  return drawerLoading;
}

function syncToolbarButton(): void {
  const slot = document.getElementById('topbarExtensionSlot');
  if (!slot) return;

  if (!aiStore.isReadyForToolbar()) {
    slot.innerHTML = '';
    drawerController?.close();
    return;
  }

  const profile = aiStore.getActiveProfile();
  const isOpen = drawerController?.isOpen() ?? false;
  let btn = slot.querySelector<HTMLButtonElement>('#btnAiAssistantToggle');
  if (!btn) {
    btn = document.createElement('button');
    btn.id = 'btnAiAssistantToggle';
    btn.type = 'button';
    btn.className = 'btn btn-ghost btn-sm ai-topbar-btn';
    btn.addEventListener('click', () => {
      void ensureDrawer().then((ctrl) => {
        ctrl.toggle();
        syncToolbarButton();
      });
    });
    slot.appendChild(btn);
  }
  btn.classList.toggle('is-open', isOpen);
  btn.setAttribute('aria-pressed', String(isOpen));
  btn.title = t('ai.topbarTitle');
  btn.textContent = `✦ ${profile?.label || t('ai.topbarLabel')}`;
}

export function mountAiAssistant(): void {
  if (mounted) return;
  mounted = true;

  aiStore.init();
  syncToolbarButton();

  unsubscribers = [
    aiStore.subscribe(() => {
      syncToolbarButton();
      drawerController?.refreshContext();
    }),
    appBus.on('settings:renderExtensions', ({ container }) => {
      if (container && typeof (container as HTMLElement).appendChild === 'function') {
        renderAiSettingsPanel(container as HTMLElement);
      }
    }),
    appBus.on('device:compileResult', (payload) => {
      recordCompileSnapshot({ ...payload, timestampMs: Date.now() });
      drawerController?.refreshContext();
    }),
    appBus.on('workspace:changed', ({ workspaceId }) => {
      setActiveWorkspaceForAi(workspaceId);
      drawerController?.refreshContext();
    }),
    appBus.on('workspace:updated', () => {
      drawerController?.refreshContext();
    }),
    appBus.on('settings:changed', () => {
      drawerController?.refreshContext();
    }),
    onLocaleChange(() => {
      syncToolbarButton();
      drawerController?.refreshContext();
    })
  ];

  if (aiStore.getPendingUrlConfig()) {
    appBus.emit('ui:toast', {
      msg: t('ai.urlPendingToast'),
      opts: {
        actionLabel: t('menu.settings'),
        duration: 8000,
        onAction: () => appBus.emit('modal:openSettings', { section: 'extensions' })
      }
    });
  }
}

export function disposeAiAssistant(): void {
  for (const unsub of unsubscribers) unsub();
  unsubscribers = [];
  drawerController?.dispose();
  drawerController = null;
  drawerLoading = null;
  const slot = document.getElementById('topbarExtensionSlot');
  if (slot) slot.innerHTML = '';
  mounted = false;
}
