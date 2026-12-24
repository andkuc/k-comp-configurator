// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy-Loaded 4-Phase 2-Layer Plug-In Shield PCB Layout Workspace Module
import { escapeHtml, isLightTheme } from '../../../core/state';
import { settingsStore } from '../../../store';
import { appBus, type DerivedWorkspace } from '../../../store/bus';
import { keepFocus } from '../../../ui/layout/dialog';
import type { WorkspaceContext, WorkspaceModule } from '../../types';
import { renderShieldCanvas2D } from './canvas-renderer';
import {
  bindShieldHeaderEvents,
  bindShieldHudEvents,
  bindShieldRailEvents,
  bindShieldStatusBarEvents,
  createShieldHistory,
  type ShieldChromeHost
} from './chrome-events';
import { createShieldCliHost } from './cli-host';
import { createCliKeyboard } from './cli-keyboard';
import { createShieldCommandBarController } from './command-bar';
import { runShieldExportAction, type ShieldExportAction } from './export-panel';
import { bindShieldGridDialogEvents, renderShieldGridDialogHtml } from './grid-dialog';
import { createShieldInteractionController } from './interaction';
import { bindShieldLayerPopoverEvents, renderShieldLayerPopoverHtml } from './layer-popover';
import { bindShieldOptionsBarEvents, renderShieldOptionsBarHtml, type ShieldOptionsBarHandlers } from './options-bar';
import {
  bindShieldPanelEvents,
  renderShieldCheckHtml,
  renderShieldInspectorHtml,
  renderShieldPaletteHtml,
  renderUnsupportedShieldHtml,
  type ShieldPanelEventHandlers
} from './panels';
import { ShieldSessionStore } from './session-store';
import { getShieldSkillCapabilities, meetsShieldSkill, type ShieldSkillCapabilities } from './skill-capabilities';
import { renderShieldStackupView } from './stackup-view';
import { getShieldToolDef, renderShieldToolRailHtml } from './tool-registry';
import { countBomParts, renderCanvasHudHtml, renderShieldHeaderHtml, renderShieldStatusBarHtml } from './toolbar-template';
import { createShieldTouchUi } from './touch-ui';
import { createShield3DHost } from './viewer3d-host';

export function createShieldWorkspaceModule(): WorkspaceModule {
  const store = new ShieldSessionStore();
  appBus.on('design:replaced', (e) => { store.designReplaced = e?.reason !== 'history'; }); // also while Shield is closed (#132)
  let host: HTMLElement | null = null;
  let context: WorkspaceContext | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let slot3d: HTMLElement | null = null;
  let resizeObs: ResizeObserver | null = null;

  const getCaps = (): ShieldSkillCapabilities => {
    const caps = getShieldSkillCapabilities(settingsStore.getBasePreset());
    return mobile.active ? { ...caps, commandLineDefaultOpen: false } : caps;
  };
  const fitCanvas = (): void => {
    if (mobile.active) mobile.fit();
    else if (canvas) store.fitToCanvas(canvas.clientWidth || 800, canvas.clientHeight || 520);
  };
  const panTo = (xUm: number, yUm: number): void => {
    mobile.revealCanvas();
    if (canvas) store.panToWorldUm(xUm, yUm, canvas.clientWidth || 800, canvas.clientHeight || 520);
  };
  // Solder-side view (#73): view-only mirror, session state only (never in the project or share links)
  const toggleViewFromBelow = (): void => {
    if (!canvas) return;
    store.setViewFromBelow(!store.viewFromBelow, canvas.clientWidth || 800, canvas.clientHeight || 520);
    refreshChrome();
    drawCanvas();
  };

  const cliHost = createShieldCliHost(store, getCaps, {
    fitCanvas,
    zoomBy: (f) => { if (canvas) store.zoomBy(f, canvas.clientWidth || 800, canvas.clientHeight || 520); },
    panTo
  });
  const cliBar = createShieldCommandBarController(store, cliHost, {
    onRefresh: (kind) => {
      if (kind === 'panels') refreshPanels();
      else if (kind === 'chrome') { refreshChrome(); drawCanvas(); }
      else if (kind === 'canvas') drawCanvas();
    },
    onToggleOpen: () => {
      refreshChrome();
      drawCanvas();
    }
  });

  const cliKeyboard = createCliKeyboard(() => host?.querySelector<HTMLElement>('[data-shield-cli-slot]') ?? null);
  const viewer3dHost = createShield3DHost(store, {
    getSlot: () => slot3d,
    getContext: () => context,
    isLightTheme,
    renderLoadingHtml: (text) => `<div class="shield-3d-loading">${escapeHtml(text)}</div>`,
    onFallback: () => {
      refreshChrome();
      drawCanvas();
    }
  });

  const drawCanvas = (): void => {
    if (!store.doc || !canvas) return;
    renderView(canvas);
    touchUi.syncOverlay();
  };

  const renderView = (canvas: HTMLCanvasElement): void => {
    const is3d = store.viewMode === '3d';
    canvas.classList.toggle('hidden', is3d);
    if (slot3d) slot3d.classList.toggle('hidden', !is3d);
    const hintEl = host?.querySelector<HTMLElement>('[data-shield-shortcut-hint]');
    if (hintEl && context) {
      hintEl.textContent = is3d ? context.t('shield.view3dHint') : context.t('shield.shortcutBar');
    }
    if (is3d) {
      viewer3dHost.ensure();
      return;
    }
    if (store.viewMode === 'stackup') {
      renderShieldStackupView(canvas, store, isLightTheme(), context?.t);
    } else {
      const ist = interaction.state;
      renderShieldCanvas2D(canvas, store, {
        lightTheme: isLightTheme(),
        ghostWorldUm: ist.ghostWorldUm,
        ghostRotationDeg: ist.ghostRotationDeg,
        draggingPartId: ist.draggingPartId,
        dragPreviewPosUm: ist.dragPreviewPosUm,
        activeOutlineHandle: ist.activeOutlineHandle,
        hoveredOutlineHandle: ist.hoveredOutlineHandle,
        groupBoxUm: ist.groupBoxUm,
        groupDragDeltaUm: ist.groupDragDeltaUm,
        activeRulerUm: ist.activeRulerUm,
        drawDraft: ist.drawDraft,
        draggingGraphicId: ist.draggingGraphicId,
        graphicDragDeltaUm: ist.graphicDragDeltaUm
      });
    }
  };

  const syncStatusBar = (): void => {
    if (!host || !store.doc) return;
    const hudStat = host.querySelector<HTMLElement>('[data-shield-hud-stats]');
    if (hudStat) {
      const conn = store.preflight?.connectivity;
      const openAir = conn ? conn.totalAirwires : 0;
      const msg = store.statusMessage ? ` · ${store.statusMessage}` : '';
      const base = context
        ? context.t('shield.statsBar', { parts: store.doc.parts.length, traces: store.doc.traces.length, vias: store.doc.vias.length, air: openAir })
        : `${store.doc.parts.length} Parts · ${store.doc.traces.length} Seg · ${store.doc.vias.length} Via · ${openAir} Air`;
      hudStat.textContent = `${base}${msg}`;
    }
  };

  const syncBomLayout = (): void => {
    if (!host) return;
    const bodyEl = host.querySelector<HTMLElement>('.shield-body');
    const palEl = host.querySelector<HTMLElement>('.shield-palette');
    bodyEl?.classList.toggle('is-bom-collapsed', !store.bomPanelOpen);
    palEl?.classList.toggle('hidden', !store.bomPanelOpen);
  };

  const refreshChrome = (derivedOverride?: DerivedWorkspace): void => {
    if (!host || !context) return;
    const derived = derivedOverride || context.getDerived();
    const caps = getCaps();
    const hdrSlot = host.querySelector<HTMLElement>('[data-shield-header-slot]');
    const optSlot = host.querySelector<HTMLElement>('[data-shield-options-slot]');
    const railSlot = host.querySelector<HTMLElement>('[data-shield-rail-slot]');
    const hudSlot = host.querySelector<HTMLElement>('[data-shield-hud-slot]');
    const popSlot = host.querySelector<HTMLElement>('[data-shield-popover-slot]');
    const cliSlot = host.querySelector<HTMLElement>('[data-shield-cli-slot]');
    const stSlot = host.querySelector<HTMLElement>('[data-shield-status-slot]');
    const cliOpen = cliBar.isOpen(caps);
    const wrap = host.querySelector<HTMLElement>('.shield-canvas-wrap');
    wrap?.classList.toggle('has-cli-open', cliOpen);
    if (wrap) wrap.dataset.shieldView = store.viewMode;

    if (hdrSlot) {
      hdrSlot.innerHTML = renderShieldHeaderHtml(store, derived, context.t);
      bindShieldHeaderEvents(hdrSlot, derived, chromeHost);
    }
    if (optSlot) {
      optSlot.innerHTML = renderShieldOptionsBarHtml(store, derived, caps, context.t);
      bindShieldOptionsBarEvents(optSlot, store, optionsHandlers(derived), context.t);
    }
    if (railSlot) {
      const railLeft = railSlot.firstElementChild?.scrollLeft ?? 0;
      railSlot.innerHTML = renderShieldToolRailHtml({
        activeTool: store.toolMode,
        phase: store.phase,
        bomOpen: store.bomPanelOpen && !mobile.active, // a sheet there
        bomCount: countBomParts(store.doc),
        caps,
        t: context.t
      });
      bindShieldRailEvents(railSlot, derived, chromeHost);
      if (railLeft) railSlot.firstElementChild!.scrollLeft = railLeft;
    }
    if (hudSlot) {
      hudSlot.innerHTML = renderCanvasHudHtml(store, context.t);
      bindShieldHudEvents(hudSlot, derived, chromeHost);
    }
    if (popSlot && mobile.active) {
      popSlot.innerHTML = ''; // grid and layers are sheets there
    } else if (popSlot) {
      popSlot.innerHTML =
        renderShieldGridDialogHtml(store, caps, context.t) +
        renderShieldLayerPopoverHtml(store, caps, context.t);
      bindShieldGridDialogEvents(popSlot, store, () => {
        refreshPanels(derived);
      });
      bindShieldLayerPopoverEvents(popSlot, store, () => {
        refreshChrome(derived);
        drawCanvas();
      });
    }
    if (cliSlot) {
      cliBar.renderInto(cliSlot, caps, context.t);
    }
    if (stSlot) {
      const prevCursor = stSlot.querySelector<HTMLElement>('[data-shield-cursor]')?.textContent || '—';
      stSlot.innerHTML = renderShieldStatusBarHtml(store, caps, context.t, cliOpen);
      const curEl = stSlot.querySelector<HTMLElement>('[data-shield-cursor]');
      if (curEl && prevCursor !== '—') curEl.textContent = prevCursor;
      bindShieldStatusBarEvents(stSlot, derived, chromeHost);
    }
    syncBomLayout();
    syncStatusBar();
    mobile.sync();
    appBus.emit('history:updateButtons');
  };

  const refreshPanels = (derivedOverride?: DerivedWorkspace): void => {
    if (!host || !context) return;
    const derived = derivedOverride || context.getDerived();
    const caps = getCaps();
    const palEl = host.querySelector<HTMLElement>('.shield-palette');
    const insEl = host.querySelector<HTMLElement>('.shield-inspector');
    if (palEl) palEl.innerHTML = renderShieldPaletteHtml(store, context.t);
    if (insEl) {
      insEl.innerHTML = mobile.active && mobile.section === 'check'
        ? renderShieldCheckHtml(store, context.t)
        : renderShieldInspectorHtml(store, context.t, derived, caps);
    }
    refreshChrome(derived);
    bindPanelEvents(derived);
    drawCanvas();
  };

  const chromeHost: ShieldChromeHost = {
    store,
    cliBar,
    getCaps,
    getHost: () => host,
    getCanvasSize: () => (canvas ? { width: canvas.clientWidth || 800, height: canvas.clientHeight || 520 } : null),
    getViewer3d: () => viewer3dHost.get(),
    refreshChrome: (derived) => refreshChrome(derived),
    refreshPanels: (derived) => refreshPanels(derived),
    drawCanvas: () => drawCanvas(),
    toggleViewFromBelow: () => toggleViewFromBelow(),
    returnToHardware: () => { void context?.switchWorkspace('hardware'); },
    openPartsSheet: () => {
      if (mobile.active) mobile.openSheet('parts');
      return mobile.active;
    }
  };

  const interaction = createShieldInteractionController(store, {
    drawCanvas,
    refreshPanels: () => refreshPanels(),
    refreshHeader: () => {
      refreshChrome();
      drawCanvas();
    },
    allowAltGrid: () => getCaps().allowAltGrid,
    canUseTool: (id) => {
      const def = getShieldToolDef(id);
      return def.available && meetsShieldSkill(getCaps().level, def.minSkill);
    },
    focusMetaInput: () => touchUi.focusMetaInput(),
    focusCommandLine: () => cliBar.focus(host?.querySelector<HTMLElement>('[data-shield-cli-slot]') || null, getCaps()),
    captureCommandLineKey: (ch) => cliBar.captureKey(host?.querySelector<HTMLElement>('[data-shield-cli-slot]') || null, getCaps(), ch),
    toggleViewFromBelow: () => toggleViewFromBelow(),
    getCursorEl: () => host?.querySelector<HTMLElement>('[data-shield-cursor]') || null,
    getTooltipEl: () => host?.querySelector<HTMLElement>('[data-shield-tooltip]') || null
  });

  const optionsHandlers = (derived: DerivedWorkspace): ShieldOptionsBarHandlers => ({
    onChanged: () => refreshPanels(derived),
    onHeaderRefresh: () => {
      refreshChrome(derived);
      drawCanvas();
    },
    onFitCanvas: fitCanvas,
    onExport: (act) => {
      if (context) void runShieldExportAction(act, store, context.t);
    }
  });
  const panelHandlers = (derived: DerivedWorkspace): ShieldPanelEventHandlers => ({
    onRefresh: () => refreshPanels(derived),
    onCloseBom: () => {
      store.bomPanelOpen = false;
      refreshChrome(derived);
      drawCanvas();
    },
    onPanTo: panTo,
    onExport: (act) => {
      if (!context) return;
      void runShieldExportAction(act, store, context.t).then(() => {
        if (act === 'qr') refreshPanels(context?.getDerived() || derived);
      });
    },
    onReturnHardware: chromeHost.returnToHardware
  });

  const touchUi = createShieldTouchUi({
    chrome: chromeHost,
    interaction,
    getContext: () => context,
    getCanvas: () => canvas,
    optionsHandlers,
    panelHandlers
  });
  const { mobile } = touchUi;

  function renderUnsupported(derived: DerivedWorkspace): void {
    if (!host || !context) return;
    host.innerHTML = renderUnsupportedShieldHtml(derived, context.t);
    host.querySelector<HTMLElement>('[data-ws-return]')?.addEventListener('click', () => {
      void context?.switchWorkspace('hardware');
    });
  }

  function renderFull(derived: DerivedWorkspace, fitAfter = false): void {
    if (!host || !context) return;
    viewer3dHost.dispose();
    const { t } = context;
    const caps = getCaps();
    store.hydrateForBoard(derived.board);

    if (!store.doc || !derived.board.mechanical) {
      renderUnsupported(derived);
      return;
    }

    host.innerHTML = `
      <div class="shield-ws-shell">
        <div class="shield-header-bar">
          <div data-shield-header-slot></div>
          <div data-shield-options-slot></div>
        </div>
        <div class="shield-mobile-slot" data-shield-mobile-slot></div>
        <div class="shield-body ${store.bomPanelOpen ? '' : 'is-bom-collapsed'}">
          <div class="shield-rail-slot" data-shield-rail-slot></div>
          <aside class="shield-palette ${store.bomPanelOpen ? '' : 'hidden'}" aria-label="${t('mobile.parts')}">${renderShieldPaletteHtml(store, t)}</aside>
          <div class="shield-canvas-wrap">
            <div class="shield-hud-layer" data-shield-hud-slot></div>
            <canvas class="shield-canvas" aria-label="Shield PCB Canvas"></canvas>
            <div class="shield-3d-slot hidden" data-shield-3d-slot></div>
            <div class="shield-popover-anchor" data-shield-popover-slot></div>
            <div data-shield-cli-slot></div>
            <div data-shield-status-slot></div>
            <div class="shield-touch-slot" data-shield-touch-slot></div>
          </div>
          <aside class="shield-inspector" aria-label="${escapeHtml(t('shield.inspectorTitle'))}">${renderShieldInspectorHtml(store, t, derived, caps)}</aside>
        </div>
      </div>`;

    canvas = host.querySelector<HTMLCanvasElement>('.shield-canvas');
    slot3d = host.querySelector<HTMLElement>('[data-shield-3d-slot]');
    refreshChrome(derived);
    bindPanelEvents(derived);
    if (canvas) {
      touchUi.bindCanvas(canvas);
      interaction.bindCanvas(canvas);
    }

    if (fitAfter) fitCanvas();
    drawCanvas();

    if (resizeObs) resizeObs.disconnect();
    if (canvas && typeof ResizeObserver !== 'undefined') {
      resizeObs = new ResizeObserver(() => {
        mobile.onCanvasResize();
        drawCanvas();
      });
      resizeObs.observe(canvas);
    }
  }

  function bindPanelEvents(derived: DerivedWorkspace): void {
    if (!host) return;
    bindShieldPanelEvents(host, store, panelHandlers(derived));
  }

  return {
    id: 'shield',
    history: createShieldHistory(chromeHost),
    mount(container: HTMLElement, ctx: WorkspaceContext): void {
      host = container;
      context = ctx;
      window.addEventListener('keydown', interaction.onKeyDown);
      window.addEventListener('keyup', interaction.onKeyUp);
      window.addEventListener('blur', interaction.onWindowBlur);
      window.addEventListener('blur', touchUi.reset);
      cliKeyboard.bind();
      renderFull(ctx.getDerived(), true);
    },
    unmount(): void {
      window.removeEventListener('keydown', interaction.onKeyDown);
      window.removeEventListener('keyup', interaction.onKeyUp);
      window.removeEventListener('blur', interaction.onWindowBlur);
      window.removeEventListener('blur', touchUi.reset);
      cliKeyboard.unmount();
      if (resizeObs) {
        resizeObs.disconnect();
        resizeObs = null;
      }
      touchUi.reset();
      mobile.closeSheet();
      mobile.reset();
      interaction.resetTransient();
      cliBar.reset();
      viewer3dHost.dispose();
      store.dispose();
      canvas = null;
      slot3d = null;
      if (host) host.innerHTML = '';
      host = null;
      context = null;
    },
    onProjectChange(derived: DerivedWorkspace): void {
      const boardChanged = store.board?.id !== derived.board.id;
      store.hydrateForBoard(derived.board);
      if (boardChanged || !store.doc) renderFull(derived, true);
      else keepFocus(() => refreshPanels(derived)); // comes shortly after each edit, maybe while a field has the focus (#134)
    },
    onActiveNodeChange(): void {
      if (context) renderFull(context.getDerived(), true);
    },
    onLocaleChange(): void {
      if (context) renderFull(context.getDerived(), false);
    },
    onSectionChange: (id) => mobile.onSectionChange(id),
    onViewportChange: () => mobile.onViewportChange()
  };
}
