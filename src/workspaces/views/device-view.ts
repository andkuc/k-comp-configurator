// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Device Workspace View Orchestrator: Serial Monitor, Live Plotter, Browser Flasher, Multi-Server Compile & L0 Self-Test
import { escapeHtml } from '../../core/html';
import { state } from '../../store/state';
import { getProjectSlug } from '../../core/project-name';
import {
  buildSimulatorContextFromBoard,
  createMicroPythonScriptArtifact,
  deviceSession,
  isMicropythonReplMissingError,
  isWebSerialAvailable,
  type DeviceSessionSnapshot
} from '../../services';
import { appBus } from '../../store/bus';
import type { DerivedWorkspace } from '../../types';
import { settingsStore } from '../../store/settings';
import { uiSessionStore } from '../../store/ui-session';
import { getSizeClass, matchesViewport, onViewportChange } from '../../ui/layout/viewport';
import type { WorkspaceContext, WorkspaceModule } from '../types';
import { createDevicePlotter, type DevicePlotterController } from './device-plotter';
import { createDeviceCompilePanel } from './device/device-compile-panel';
import { createDeviceFlashControls } from './device/device-flash-controls';
import { createDeviceFlashInfoModal } from './device/device-flash-info-modal';
import { createDeviceMonitorPanel } from './device/device-monitor-panel';
import { isDeviceSection, resolveDeviceLayout, sectionForViewMode, type DeviceLayout, type DeviceSection } from './device/device-sections';
import { createDeviceSelfTestPanel, getCurrentSelfTestSpec } from './device/device-selftest-panel';
import { buildDeviceShellHtml } from './device/device-shell-template';
import { createDeviceMicropythonFirmware } from './device/device-micropython-firmware';
import { createDeviceUsbaspControls } from './device/device-usbasp-controls';
import {
  triggerDataUrlDownload,
  type DeviceViewHostContext,
  type DeviceViewMode
} from './device/shared';

export type { DeviceViewMode };

function getStatusMeta(snap: DeviceSessionSnapshot, t: WorkspaceContext['t']): { cls: string; label: string } {
  if (snap.portState === 'monitoring') {
    if (snap.mode === 'simulator') {
      return { cls: 'is-sim', label: t('dev.statusSim') };
    }
    return { cls: 'is-connected', label: t('dev.statusConnected') };
  }
  if (snap.portState === 'flashing' || snap.portState === 'releasing') {
    return { cls: 'is-busy', label: t('dev.statusFlashing') };
  }
  if (snap.portState === 'connecting' || snap.portState === 'reconnecting') {
    return { cls: 'is-busy', label: t('dev.statusConnecting') };
  }
  if (snap.portState === 'error') {
    return { cls: 'is-error', label: t('dev.statusError') };
  }
  return { cls: '', label: t('dev.statusDisconnected') };
}

export function createDeviceWorkspaceModule(): WorkspaceModule {
  let host: HTMLElement | null = null;
  let context: WorkspaceContext | null = null;
  let currentDerived: DerivedWorkspace | null = null;
  let sessionUnsub: (() => void) | null = null;
  let themeUnsub: (() => void) | null = null;
  let settingsUnsub: (() => void) | null = null;
  let compilerBusUnsub: (() => void) | null = null;
  let shortUnsub: (() => void) | null = null;
  let plotter: DevicePlotterController | null = null;
  /** View switch of the desktop page; below 1024 px the bottom-nav section decides (#94). */
  let desktopMode: DeviceViewMode = 'split';
  let section: DeviceSection = 'monitor';
  let rafId = 0;
  let dirty = false;
  let initializedBaudForBoard: string | null = null;

  const hostContext: DeviceViewHostContext = {
    getHost: () => host,
    getContext: () => context,
    getDerived: () => currentDerived,
    updateLiveDom: () => {
      updateLiveDom();
    }
  };

  const compilePanel = createDeviceCompilePanel({
    ...hostContext,
    getResetPreference: () => flashControls.getResetPreference(),
    acquireUsbaspForGesture: (b) => usbaspControls.acquireForGesture(b),
    flashViaUsbasp: (b, art, dev) => usbaspControls.flashArtifactViaUsbasp(b, art, dev)
  });

  const usbaspControls = createDeviceUsbaspControls({
    ...hostContext,
    isCompileActive: () => compilePanel.isCompileActive()
  });

  const mpFirmware = createDeviceMicropythonFirmware({
    ...hostContext,
    isCompileActive: () => compilePanel.isCompileActive(),
    getResetPreference: () => flashControls.getResetPreference(),
    getCompilerHealth: () => compilePanel.getLastHealth()
  });

  const selfTestPanel = createDeviceSelfTestPanel({
    ...hostContext,
    isCompileActive: () => compilePanel.isCompileActive(),
    onFlashSelfTestSketch: (filename, content, label) => {
      void compilePanel.runCompileFlow(true, { filename, content, label });
    },
    onRunMicroPythonSelfTest: (filename, content) => {
      if (!context) return;
      const ctxRef = context;
      const d = currentDerived || ctxRef.getDerived();
      const artifact = createMicroPythonScriptArtifact(content, {
        filename,
        remotePath: filename,
        boardId: d.board.id,
        runAfterWrite: false,
        execAfterWrite: "import sys; sys.modules.pop('_kcomp_selftest', None); import _kcomp_selftest\r\n"
      });
      void deviceSession
        .flashArtifact(artifact, d.board, { verify: true })
        .then((res) => {
          appBus.emit('ui:toast', {
            msg: ctxRef.t('dev.replUploadSuccess', {
              file: filename,
              bytes: res.bytesWritten,
              board: d.board.shortName
            })
          });
        })
        .catch((err: unknown) => {
          if (isMicropythonReplMissingError(err)) {
            mpFirmware.notifyReplMissing();
          }
          if (!(err instanceof Error && (err.name === 'AbortError' || err.name === 'NotFoundError'))) {
            appBus.emit('ui:toast', { msg: err instanceof Error ? err.message : String(err) });
          }
        });
    }
  });

  const flashControls = createDeviceFlashControls({
    ...hostContext,
    isCompileActive: () => compilePanel.isCompileActive(),
    flashViaUsbasp: (b, art) => usbaspControls.flashArtifactViaUsbasp(b, art),
    onMicropythonReplMissing: () => mpFirmware.notifyReplMissing()
  });

  const flashInfoModal = createDeviceFlashInfoModal(hostContext);

  const monitorPanel = createDeviceMonitorPanel({
    ...hostContext,
    getLayout: currentLayout,
    onResetPlotBounds: () => {
      plotter?.resetBounds();
    }
  });

  function currentLayout(): DeviceLayout {
    return resolveDeviceLayout({ size: getSizeClass(), short: matchesViewport('short'), section, desktopMode });
  }

  function applyLayoutToDom(): void {
    if (!host) return;
    const layout = currentLayout();
    const shell = host.querySelector<HTMLElement>('.dev-workspace-shell');
    if (shell) {
      if (getSizeClass() === 'expanded') delete shell.dataset.devSection;
      else shell.dataset.devSection = section;
    }
    const bodyGrid = host.querySelector<HTMLElement>('#devBodyGrid');
    if (bodyGrid) {
      bodyGrid.classList.remove('mode-monitor', 'mode-split', 'mode-plotter', 'mode-flash');
      bodyGrid.classList.add(`mode-${layout}`);
    }
    host.querySelectorAll<HTMLButtonElement>('[data-dev-view-mode]').forEach((btn) => {
      const isAct = btn.dataset.devViewMode === desktopMode;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-pressed', String(isAct));
    });
    if (layout === 'split' || layout === 'plotter') {
      plotter?.render();
    }
  }

  function refreshLayout(): void {
    applyLayoutToDom();
    updateLiveDom();
  }

  function updateLiveDom(): void {
    if (!host || !context) return;
    const { t } = context;
    const snap = deviceSession.getSnapshot();
    const derived = currentDerived || context.getDerived();
    const connected = snap.portState === 'monitoring';
    const webSerialOk = isWebSerialAvailable();

    // 1. Connection status badge + connect/disconnect buttons
    const statusEl = host.querySelector<HTMLElement>('#devStatusPill');
    if (statusEl) {
      const meta = getStatusMeta(snap, t);
      statusEl.className = `dev-status-pill ${meta.cls}`.trim();
      const portText = snap.deviceInfo
        ? `${meta.label} · ${snap.deviceInfo.portLabel} (${snap.deviceInfo.baudRate})`
        : meta.label;
      statusEl.innerHTML = `<span class="dev-status-dot" aria-hidden="true"></span><span>${escapeHtml(portText)}</span>`;
    }

    const btnConn = host.querySelector<HTMLButtonElement>('#btnDevConnect');
    if (btnConn) {
      if (connected && snap.mode === 'web-serial') {
        btnConn.textContent = t('dev.disconnect');
        btnConn.className = 'btn btn-danger btn-sm';
        btnConn.disabled = false;
      } else {
        btnConn.textContent = t('dev.connectUsb');
        btnConn.className = 'btn btn-primary btn-sm';
        btnConn.disabled = !webSerialOk || snap.portState === 'connecting';
      }
    }

    const btnSim = host.querySelector<HTMLButtonElement>('#btnDevSim');
    if (btnSim) {
      const simActive = connected && snap.mode === 'simulator';
      btnSim.textContent = simActive ? t('dev.stopSim') : t('dev.startSim');
      btnSim.className = simActive ? 'btn btn-danger btn-sm' : 'btn btn-ghost btn-sm';
    }

    const baudSel = host.querySelector<HTMLSelectElement>('#devBaudSelect');
    if (baudSel) {
      if (String(snap.baudRate) !== baudSel.value) {
        baudSel.value = String(snap.baudRate);
      }
      baudSel.disabled = connected;
    }

    const btnReset = host.querySelector<HTMLButtonElement>('#btnDevReset');
    if (btnReset) btnReset.disabled = !connected || snap.flashActive;

    // 2. Delegate focused DOM updates to submodules
    flashControls.update(snap, derived);
    usbaspControls.update(derived);
    mpFirmware.update(derived);
    compilePanel.update();
    selfTestPanel.update();
    monitorPanel.update(snap, derived);

    // 3. Update Canvas 2D Live Plotter cleanly within the same rAF pass
    if (plotter) {
      plotter.update(deviceSession.getPlotSamples(), deviceSession.getPlotChannels());
    }
  }

  function scheduleUpdate(): void {
    dirty = true;
    if (rafId) return;
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (dirty) {
          dirty = false;
          updateLiveDom();
        }
      });
    } else {
      dirty = false;
      updateLiveDom();
    }
  }

  function renderShell(derived: DerivedWorkspace, opts: { skipHealthRefresh?: boolean } = {}): void {
    if (!host || !context) return;
    const { t } = context;
    const board = derived.board;
    const webSerialOk = isWebSerialAvailable();
    const defaultBaud = board.targetMeta?.defaultBaud || 115200;

    if (!deviceSession.isConnected() && initializedBaudForBoard !== board.id) {
      initializedBaudForBoard = board.id;
      deviceSession.setBaudRate(defaultBaud);
    }

    host.innerHTML = buildDeviceShellHtml({
      derived,
      t,
      snap: deviceSession.getSnapshot(),
      webSerialOk,
      viewMode: desktopMode,
      filterQuery: monitorPanel.getFilterQuery(),
      resetPreference: flashControls.getResetPreference()
    });

    // Mount HiDPI Canvas 2D Live Plotter into #devPlotterPane
    const plotPane = host.querySelector<HTMLElement>('#devPlotterPane');
    if (plotPane) {
      if (plotter) {
        plotter.destroy();
        plotter = null;
      }
      plotter = createDevicePlotter(plotPane, t, (dataUrl) => {
        triggerDataUrlDownload(`${getProjectSlug(state, 'kcomp')}-plot.png`, dataUrl);
      });
    }

    // Bind top-level view-mode and connection controls
    compilePanel.bind(host);
    usbaspControls.bind(host);
    mpFirmware.bind(host);
    selfTestPanel.bind(host);

    host.querySelectorAll<HTMLButtonElement>('[data-dev-view-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.dataset.devViewMode;
        if (m === 'monitor' || m === 'split' || m === 'plotter') {
          desktopMode = m;
          section = sectionForViewMode(m);
          context?.setSection(section);
          refreshLayout();
        }
      });
    });

    host.querySelector<HTMLButtonElement>('#btnDevConnect')?.addEventListener('click', async () => {
      const s = deviceSession.getSnapshot();
      if (s.portState === 'monitoring' && s.mode === 'web-serial') {
        await deviceSession.disconnect();
        return;
      }
      try {
        await deviceSession.connectWebSerial(s.baudRate);
      } catch (err: unknown) {
        if (!(err instanceof Error && err.name === 'NotFoundError')) {
          appBus.emit('ui:toast', { msg: err instanceof Error ? err.message : String(err) });
        }
      }
    });

    host.querySelector<HTMLButtonElement>('#btnDevSim')?.addEventListener('click', async () => {
      const s = deviceSession.getSnapshot();
      if (s.portState === 'monitoring' && s.mode === 'simulator') {
        await deviceSession.disconnect();
        return;
      }
      await deviceSession.connectSimulator(() => {
        const d = currentDerived || context!.getDerived();
        const spec = getCurrentSelfTestSpec(d);
        return buildSimulatorContextFromBoard(
          d.board,
          state.active.map((a) => a.compId),
          state.onboard,
          {
            expectedI2cAddrs: spec.expectedI2c.map((dev) => dev.address),
            inputPinIds: spec.inputPins.map((p) => p.boardPinId)
          }
        );
      }, s.baudRate);
    });

    host.querySelector<HTMLSelectElement>('#devBaudSelect')?.addEventListener('change', (ev) => {
      const val = parseInt((ev.target as HTMLSelectElement).value, 10);
      if (Number.isFinite(val)) deviceSession.setBaudRate(val);
    });

    host.querySelector<HTMLButtonElement>('#btnDevReset')?.addEventListener('click', () => {
      const d = currentDerived || context?.getDerived();
      if (d) void deviceSession.resetBoard(d.board.mcu.id);
    });

    flashControls.bind(host);
    flashInfoModal.bind(host);
    monitorPanel.bind(host);

    monitorPanel.resetRenderCursor();
    applyLayoutToDom();
    monitorPanel.renderQuickSendRow();
    updateLiveDom();
    if (!opts.skipHealthRefresh) {
      compilePanel.refreshHealth();
    }
  }

  return {
    id: 'device',
    mount(container: HTMLElement, ctx: WorkspaceContext): void {
      host = container;
      context = ctx;
      currentDerived = ctx.getDerived();
      monitorPanel.resetAutoScroll();
      renderShell(currentDerived);

      if (sessionUnsub) sessionUnsub();
      sessionUnsub = deviceSession.subscribe(() => {
        scheduleUpdate();
      });

      if (themeUnsub) themeUnsub();
      themeUnsub = uiSessionStore.subscribe((_snap, keys) => {
        if (keys.includes('theme')) {
          plotter?.render();
        }
      });

      if (settingsUnsub) settingsUnsub();
      settingsUnsub = settingsStore.subscribe(() => {
        updateLiveDom();
      });

      if (compilerBusUnsub) compilerBusUnsub();
      compilerBusUnsub = appBus.on('compiler:changed', () => {
        compilePanel.refreshHealth();
      });

      // The shell reports size classes; `short` can flip within one (split screen).
      if (shortUnsub) shortUnsub();
      shortUnsub = onViewportChange('short', refreshLayout);
    },
    unmount(): void {
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      compilePanel.unmount();
      if (sessionUnsub) {
        sessionUnsub();
        sessionUnsub = null;
      }
      if (themeUnsub) {
        themeUnsub();
        themeUnsub = null;
      }
      if (settingsUnsub) {
        settingsUnsub();
        settingsUnsub = null;
      }
      if (compilerBusUnsub) {
        compilerBusUnsub();
        compilerBusUnsub = null;
      }
      if (shortUnsub) {
        shortUnsub();
        shortUnsub = null;
      }
      flashInfoModal.unmount();
      monitorPanel.unmount();
      if (plotter) {
        plotter.destroy();
        plotter = null;
      }
      if (host) host.innerHTML = '';
      host = null;
      context = null;
      monitorPanel.resetRenderCursor();
    },
    onProjectChange(derived: DerivedWorkspace): void {
      currentDerived = derived;
      if (!host || !context) return;
      const board = derived.board;
      if (!deviceSession.isConnected() && initializedBaudForBoard !== board.id) {
        initializedBaudForBoard = board.id;
        deviceSession.setBaudRate(board.targetMeta?.defaultBaud || 115200);
      }
      monitorPanel.renderQuickSendRow();
      updateLiveDom();
    },
    onActiveNodeChange(): void {
      if (context) {
        this.onProjectChange?.(context.getDerived());
      }
    },
    onSectionChange(sectionId: string): void {
      if (sectionId === section || !isDeviceSection(sectionId)) return;
      section = sectionId;
      refreshLayout();
    },
    onViewportChange(): void {
      refreshLayout();
    },
    onLocaleChange(): void {
      if (!host || !context) return;
      const sendDraft = host.querySelector<HTMLInputElement>('#devSendInput')?.value ?? '';
      const wasFlashInfoOpen = flashInfoModal.isOpen();
      const prevMode = plotter?.getAnalysisMode();
      const prevTb = plotter?.getTimebase();
      const prevScale = plotter ? { ...plotter.getScaleConfig() } : null;
      const prevHidden = plotter ? Array.from(plotter.getHiddenChannels()) : [];
      const prevFftCh = plotter?.getFftChannel() ?? null;

      renderShell(currentDerived || context.getDerived(), { skipHealthRefresh: true });

      const sendInp = host.querySelector<HTMLInputElement>('#devSendInput');
      if (sendInp && sendDraft) sendInp.value = sendDraft;
      if (plotter) {
        if (prevTb) plotter.setTimebase(prevTb);
        if (prevScale) plotter.setScaleConfig(prevScale);
        for (const ch of prevHidden) plotter.toggleChannel(ch);
        if (prevFftCh) plotter.setFftChannel(prevFftCh);
        if (prevMode) plotter.setAnalysisMode(prevMode);
      }
      if (wasFlashInfoOpen) {
        flashInfoModal.reopen();
      }
    }
  };
}
