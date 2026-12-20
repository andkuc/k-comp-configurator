// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy-Loaded 4-Phase 2-Layer Plug-In Shield PCB Layout Workspace Module
import { escapeHtml, isLightTheme } from '../../../core/state';
import { settingsStore } from '../../../store';
import type { DerivedWorkspace } from '../../../store/bus';
import type { WorkspaceContext, WorkspaceModule } from '../../types';
import { renderShieldCanvas2D } from './canvas-renderer';
import { createShieldCliHost } from './cli-host';
import { createShieldCommandBarController } from './command-bar';
import { runShieldExportAction, type ShieldExportAction } from './export-panel';
import { bindShieldGridDialogEvents, renderShieldGridDialogHtml } from './grid-dialog';
import { createShieldInteractionController } from './interaction';
import { bindShieldLayerPopoverEvents, renderShieldLayerPopoverHtml } from './layer-popover';
import { bindShieldOptionsBarEvents, renderShieldOptionsBarHtml } from './options-bar';
import {
  bindShieldPanelEvents,
  renderShieldInspectorHtml,
  renderShieldPaletteHtml,
  renderUnsupportedShieldHtml
} from './panels';
import {
  ShieldSessionStore,
  type ShieldPhase,
  type ShieldPopoverId,
  type ShieldToolMode,
  type ShieldViewMode
} from './session-store';
import { getShieldSkillCapabilities, meetsShieldSkill, type ShieldSkillCapabilities } from './skill-capabilities';
import { renderShieldStackupView } from './stackup-view';
import { getShieldToolDef, renderShieldToolRailHtml } from './tool-registry';
import {
  renderCanvasHudHtml,
  renderShieldHeaderHtml,
  renderShieldStatusBarHtml
} from './toolbar-template';
import type { Camera3DPreset, Shield3DViewerHandle } from './viewer3d/index';

export function createShieldWorkspaceModule(): WorkspaceModule {
  const store = new ShieldSessionStore();
  let host: HTMLElement | null = null;
  let context: WorkspaceContext | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let slot3d: HTMLElement | null = null;
  let viewer3d: Shield3DViewerHandle | null = null;
  let loading3d = false;
  let resizeObs: ResizeObserver | null = null;

  const getCaps = (): ShieldSkillCapabilities => getShieldSkillCapabilities(settingsStore.getBasePreset());
  // Solder-side view (#73): view-only mirror, session state only (never in the project or share links)
  const toggleViewFromBelow = (): void => {
    if (!canvas) return;
    store.setViewFromBelow(!store.viewFromBelow, canvas.clientWidth || 800, canvas.clientHeight || 520);
    refreshChrome();
    drawCanvas();
  };

  const cliHost = createShieldCliHost(store, getCaps, {
    fitCanvas: () => { if (canvas) store.fitToCanvas(canvas.clientWidth || 800, canvas.clientHeight || 520); },
    zoomBy: (f) => { if (canvas) store.zoomBy(f, canvas.clientWidth || 800, canvas.clientHeight || 520); },
    panTo: (xUm, yUm) => { if (canvas) store.panToWorldUm(xUm, yUm, canvas.clientWidth || 800, canvas.clientHeight || 520); }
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

  const countBomParts = (): number =>
    (store.doc?.parts || []).filter(
      (p) =>
        p.role !== 'base-header' &&
        p.role !== 'mounting-hole' &&
        p.role !== 'standoff' &&
        p.role !== 'jumper' &&
        p.role !== 'testpoint'
    ).length;

  const dispose3D = (): void => {
    if (viewer3d) {
      viewer3d.dispose();
      viewer3d = null;
    }
    loading3d = false;
  };

  const ensure3DViewer = (): void => {
    if (!slot3d || !context || !store.doc) return;
    if (viewer3d) {
      viewer3d.update(store, isLightTheme());
      viewer3d.setExplode(store.explodeFactor);
      viewer3d.resize();
      return;
    }
    if (loading3d) return;
    loading3d = true;
    slot3d.innerHTML = `<div class="shield-3d-loading">${escapeHtml(context.t('shield.loading3d'))}</div>`;
    void import('./viewer3d/index')
      .then((mod) => {
        loading3d = false;
        if (!slot3d || !context || store.viewMode !== '3d') return;
        const handle = mod.createShield3DViewer(slot3d);
        if (!handle) {
          store.viewMode = 'stackup';
          store.statusMessage = context.t('shield.webglFallback');
          refreshChrome();
          drawCanvas();
          return;
        }
        viewer3d = handle;
        viewer3d.update(store, isLightTheme());
        viewer3d.setExplode(store.explodeFactor);
      })
      .catch(() => {
        loading3d = false;
        if (!context) return;
        store.viewMode = 'stackup';
        store.statusMessage = context.t('shield.webglFallback');
        refreshChrome();
        drawCanvas();
      });
  };

  const drawCanvas = (): void => {
    if (!store.doc || !canvas) return;
    const is3d = store.viewMode === '3d';
    canvas.classList.toggle('hidden', is3d);
    if (slot3d) slot3d.classList.toggle('hidden', !is3d);
    const hintEl = host?.querySelector<HTMLElement>('[data-shield-shortcut-hint]');
    if (hintEl && context) {
      hintEl.textContent = is3d ? context.t('shield.view3dHint') : context.t('shield.shortcutBar');
    }
    if (is3d) {
      ensure3DViewer();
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
    host.querySelector<HTMLElement>('.shield-canvas-wrap')?.classList.toggle('has-cli-open', cliOpen);

    if (hdrSlot) {
      hdrSlot.innerHTML = renderShieldHeaderHtml(store, derived, context.t);
      bindHeaderEvents(hdrSlot, derived);
    }
    if (optSlot) {
      optSlot.innerHTML = renderShieldOptionsBarHtml(store, derived, caps, context.t);
      bindShieldOptionsBarEvents(optSlot, store, {
        onChanged: () => refreshPanels(derived),
        onHeaderRefresh: () => {
          refreshChrome(derived);
          drawCanvas();
        },
        onFitCanvas: () => {
          if (canvas) store.fitToCanvas(canvas.clientWidth || 800, canvas.clientHeight || 520);
        },
        onExport: (act) => {
          if (context) void runShieldExportAction(act, store, context.t);
        }
      }, context.t);
    }
    if (railSlot) {
      railSlot.innerHTML = renderShieldToolRailHtml({
        activeTool: store.toolMode,
        phase: store.phase,
        bomOpen: store.bomPanelOpen,
        bomCount: countBomParts(),
        caps,
        t: context.t
      });
      bindRailEvents(railSlot, derived);
    }
    if (hudSlot) {
      hudSlot.innerHTML = renderCanvasHudHtml(store, context.t);
      bindHudEvents(hudSlot, derived);
    }
    if (popSlot) {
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
      bindStatusBarEvents(stSlot, derived);
    }
    syncBomLayout();
    syncStatusBar();
  };

  const refreshPanels = (derivedOverride?: DerivedWorkspace): void => {
    if (!host || !context) return;
    const derived = derivedOverride || context.getDerived();
    const caps = getCaps();
    const palEl = host.querySelector<HTMLElement>('.shield-palette');
    const insEl = host.querySelector<HTMLElement>('.shield-inspector');
    if (palEl) palEl.innerHTML = renderShieldPaletteHtml(store, context.t);
    if (insEl) insEl.innerHTML = renderShieldInspectorHtml(store, context.t, derived, caps);
    refreshChrome(derived);
    bindPanelEvents(derived);
    drawCanvas();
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
    focusMetaInput: () => {
      const inp = host?.querySelector<HTMLInputElement>('[data-opt-meta-input]');
      if (inp) {
        inp.focus();
        inp.select();
      }
    },
    focusCommandLine: () => cliBar.focus(host?.querySelector<HTMLElement>('[data-shield-cli-slot]') || null, getCaps()),
    captureCommandLineKey: (ch) => cliBar.captureKey(host?.querySelector<HTMLElement>('[data-shield-cli-slot]') || null, getCaps(), ch),
    toggleViewFromBelow: () => toggleViewFromBelow(),
    getCursorEl: () => host?.querySelector<HTMLElement>('[data-shield-cursor]') || null,
    getTooltipEl: () => host?.querySelector<HTMLElement>('[data-shield-tooltip]') || null
  });

  function renderUnsupported(derived: DerivedWorkspace): void {
    if (!host || !context) return;
    host.innerHTML = renderUnsupportedShieldHtml(derived, context.t);
    host.querySelector<HTMLElement>('[data-ws-return]')?.addEventListener('click', () => {
      void context?.switchWorkspace('hardware');
    });
  }

  function renderFull(derived: DerivedWorkspace, fitAfter = false): void {
    if (!host || !context) return;
    dispose3D();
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
        <div class="shield-body ${store.bomPanelOpen ? '' : 'is-bom-collapsed'}">
          <div class="shield-rail-slot" data-shield-rail-slot></div>
          <aside class="shield-palette ${store.bomPanelOpen ? '' : 'hidden'}">${renderShieldPaletteHtml(store, t)}</aside>
          <div class="shield-canvas-wrap">
            <div class="shield-hud-layer" data-shield-hud-slot></div>
            <canvas class="shield-canvas" aria-label="Shield PCB Canvas"></canvas>
            <div class="shield-3d-slot hidden" data-shield-3d-slot></div>
            <div class="shield-popover-anchor" data-shield-popover-slot></div>
            <div data-shield-cli-slot></div>
            <div data-shield-status-slot></div>
          </div>
          <aside class="shield-inspector">${renderShieldInspectorHtml(store, t, derived, caps)}</aside>
        </div>
      </div>`;

    canvas = host.querySelector<HTMLCanvasElement>('.shield-canvas');
    slot3d = host.querySelector<HTMLElement>('[data-shield-3d-slot]');
    refreshChrome(derived);
    bindPanelEvents(derived);
    if (canvas) interaction.bindCanvas(canvas);

    if (fitAfter && canvas) {
      store.fitToCanvas(canvas.clientWidth || 800, canvas.clientHeight || 520);
    }
    drawCanvas();

    if (resizeObs) resizeObs.disconnect();
    if (canvas && typeof ResizeObserver !== 'undefined') {
      resizeObs = new ResizeObserver(() => drawCanvas());
      resizeObs.observe(canvas);
    }
  }

  function bindHeaderEvents(slot: HTMLElement, derived: DerivedWorkspace): void {
    slot.querySelectorAll<HTMLElement>('[data-shield-phase]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ph = btn.dataset.shieldPhase as ShieldPhase | undefined;
        if (!ph) return;
        store.setPhase(ph);
        refreshPanels(derived);
      });
    });
    slot.querySelectorAll<HTMLElement>('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const a = btn.dataset.act;
        if (a === 'undo') store.undo();
        else if (a === 'redo') store.redo();
        refreshPanels(derived);
      });
    });
    slot.querySelectorAll<HTMLElement>('[data-ws-return]').forEach((btn) => {
      btn.addEventListener('click', () => {
        void context?.switchWorkspace('hardware');
      });
    });
  }

  function bindRailEvents(slot: HTMLElement, derived: DerivedWorkspace): void {
    slot.querySelector<HTMLElement>('[data-toggle-bom]')?.addEventListener('click', () => {
      store.bomPanelOpen = !store.bomPanelOpen;
      refreshChrome(derived);
      drawCanvas();
    });
    slot.querySelectorAll<HTMLElement>('[data-tool-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.toolMode as ShieldToolMode | undefined;
        if (!mode) return;
        store.setToolMode(mode);
        store.viewMode = '2d';
        refreshChrome(derived);
        drawCanvas();
      });
    });
  }

  function bindStatusBarEvents(slot: HTMLElement, derived: DerivedWorkspace): void {
    slot.querySelectorAll<HTMLElement>('[data-toggle-popover]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const which = btn.dataset.togglePopover as Exclude<ShieldPopoverId, 'none'> | undefined;
        if (!which) return;
        store.togglePopover(which);
        refreshChrome(derived);
      });
    });
    slot.querySelector<HTMLElement>('[data-toggle-cli]')?.addEventListener('click', () => {
      const nowOpen = cliBar.toggle(getCaps());
      refreshChrome(derived);
      if (nowOpen) cliBar.focus(host?.querySelector<HTMLElement>('[data-shield-cli-slot]') || null, getCaps());
      drawCanvas();
    });
  }

  function bindHudEvents(slot: HTMLElement, derived: DerivedWorkspace): void {
    slot.querySelectorAll<HTMLElement>('[data-view-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.viewMode as ShieldViewMode | undefined;
        store.viewMode = next === '3d' || next === 'stackup' ? next : '2d';
        refreshChrome(derived);
        drawCanvas();
      });
    });
    slot.querySelectorAll<HTMLElement>('[data-canvas-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.canvasStyle = btn.dataset.canvasStyle === 'preview' ? 'preview' : 'cad';
        refreshChrome(derived);
        drawCanvas();
      });
    });
    slot.querySelector<HTMLElement>('[data-stackup-axis]')?.addEventListener('click', () => {
      store.stackupAxis = store.stackupAxis === 'front' ? 'side' : 'front';
      refreshChrome(derived);
      drawCanvas();
    });
    slot.querySelectorAll<HTMLElement>('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!canvas) return;
        const a = btn.dataset.act;
        if (a === 'zoom-in') store.zoomBy(1.22, canvas.clientWidth || 800, canvas.clientHeight || 520);
        else if (a === 'zoom-out') store.zoomBy(1 / 1.22, canvas.clientWidth || 800, canvas.clientHeight || 520);
        else if (a === 'fit') store.fitToCanvas(canvas.clientWidth || 800, canvas.clientHeight || 520);
        else if (a === 'view-below') return toggleViewFromBelow();
        drawCanvas();
      });
    });
    slot.querySelectorAll<HTMLElement>('[data-cam3d]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.cam3d as Camera3DPreset | undefined;
        if (preset) viewer3d?.setCameraPreset(preset);
      });
    });
    slot.querySelector<HTMLInputElement>('[data-shield-explode]')?.addEventListener('input', (ev) => {
      const val = Number((ev.currentTarget as HTMLInputElement).value) || 0;
      store.explodeFactor = Math.max(0, Math.min(1, val / 100));
      viewer3d?.setExplode(store.explodeFactor);
    });
    slot.querySelectorAll<HTMLElement>('[data-ws-return]').forEach((btn) => {
      btn.addEventListener('click', () => {
        void context?.switchWorkspace('hardware');
      });
    });
  }

  function bindPanelEvents(derived: DerivedWorkspace): void {
    if (!host) return;
    bindShieldPanelEvents(host, store, {
      onRefresh: () => refreshPanels(derived),
      onCloseBom: () => {
        store.bomPanelOpen = false;
        refreshChrome(derived);
        drawCanvas();
      },
      onPanTo: (xUm, yUm) => {
        if (canvas) store.panToWorldUm(xUm, yUm, canvas.clientWidth || 800, canvas.clientHeight || 520);
      },
      onExport: (act) => {
        if (!context) return;
        void runShieldExportAction(act, store, context.t).then(() => {
          if (act === 'qr') refreshPanels(context?.getDerived() || derived);
        });
      },
      onReturnHardware: () => {
        void context?.switchWorkspace('hardware');
      }
    });
  }

  return {
    id: 'shield',
    mount(container: HTMLElement, ctx: WorkspaceContext): void {
      host = container;
      context = ctx;
      window.addEventListener('keydown', interaction.onKeyDown);
      window.addEventListener('keyup', interaction.onKeyUp);
      window.addEventListener('blur', interaction.onWindowBlur);
      renderFull(ctx.getDerived(), true);
    },
    unmount(): void {
      window.removeEventListener('keydown', interaction.onKeyDown);
      window.removeEventListener('keyup', interaction.onKeyUp);
      window.removeEventListener('blur', interaction.onWindowBlur);
      if (resizeObs) {
        resizeObs.disconnect();
        resizeObs = null;
      }
      interaction.resetTransient();
      cliBar.reset();
      dispose3D();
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
      if (boardChanged || !store.doc) {
        renderFull(derived, true);
      } else {
        refreshPanels(derived);
      }
    },
    onActiveNodeChange(): void {
      if (context) renderFull(context.getDerived(), true);
    },
    onLocaleChange(): void {
      if (context) renderFull(context.getDerived(), false);
    }
  };
}
