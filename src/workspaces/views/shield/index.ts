// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy-Loaded 4-Phase 2-Layer Plug-In Shield PCB Layout Workspace Module
import type { CopperLayerId, FabProfileId, ShieldModuleMountMode } from '../../../types';
import { escapeHtml, isLightTheme } from '../../../core/state';
import { settingsStore } from '../../../store';
import type { DerivedWorkspace } from '../../../store/bus';
import type { WorkspaceContext, WorkspaceModule } from '../../types';
import { renderShieldCanvas2D } from './canvas-renderer';
import { runShieldExportAction, type ShieldExportAction } from './export-panel';
import { createShieldInteractionController } from './interaction';
import {
  renderShieldInspectorHtml,
  renderShieldPaletteHtml,
  renderUnsupportedShieldHtml
} from './panels';
import { ShieldSessionStore, type ShieldPhase, type ShieldToolMode, type ShieldViewMode } from './session-store';
import { renderShieldStackupView } from './stackup-view';
import { renderCanvasHudHtml, renderShieldHeaderHtml } from './toolbar-template';
import { bindMechInspectorEvents } from './mech-inspector';
import { bindOutlineInspectorEvents } from './outline-inspector';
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

  const isProPreset = (): boolean => {
    const p = settingsStore.get().preset;
    return p === 'professional' || p === 'custom';
  };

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
          refreshHeader();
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
        refreshHeader();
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
      renderShieldStackupView(canvas, store, isLightTheme());
    } else {
      const ist = interaction.state;
      renderShieldCanvas2D(canvas, store, {
        lightTheme: isLightTheme(),
        ghostWorldUm: ist.ghostWorldUm,
        ghostRotationDeg: ist.ghostRotationDeg,
        draggingPartId: ist.draggingPartId,
        dragPreviewPosUm: ist.dragPreviewPosUm,
        activeOutlineHandle: ist.activeOutlineHandle,
        hoveredOutlineHandle: ist.hoveredOutlineHandle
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
      hudStat.textContent = `${store.doc.parts.length} Parts · ${store.doc.traces.length} Seg · ${store.doc.vias.length} Via · ${openAir} Air${msg}`;
    }
  };

  const refreshHeader = (derivedOverride?: DerivedWorkspace): void => {
    if (!host || !context) return;
    const derived = derivedOverride || context.getDerived();
    const hdrSlot = host.querySelector<HTMLElement>('[data-shield-header-slot]');
    const hudSlot = host.querySelector<HTMLElement>('[data-shield-hud-slot]');
    if (hdrSlot) {
      hdrSlot.innerHTML = renderShieldHeaderHtml(store, derived, context.t, isProPreset());
      bindHeaderEvents(hdrSlot, derived);
    }
    if (hudSlot) {
      hudSlot.innerHTML = renderCanvasHudHtml(store, context.t);
      bindHudEvents(hudSlot, derived);
    }
    syncStatusBar();
  };

  const refreshPanels = (derivedOverride?: DerivedWorkspace): void => {
    if (!host || !context) return;
    const derived = derivedOverride || context.getDerived();
    const palEl = host.querySelector<HTMLElement>('.shield-palette');
    const insEl = host.querySelector<HTMLElement>('.shield-inspector');
    if (palEl) palEl.innerHTML = renderShieldPaletteHtml(store, context.t);
    if (insEl) insEl.innerHTML = renderShieldInspectorHtml(store, context.t, derived, isProPreset());
    refreshHeader(derived);
    bindPanelEvents(derived);
    drawCanvas();
  };

  const interaction = createShieldInteractionController(store, {
    drawCanvas,
    refreshPanels: () => refreshPanels(),
    refreshHeader: () => refreshHeader(),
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
    store.hydrateForBoard(derived.board);

    if (!store.doc || !derived.board.mechanical) {
      renderUnsupported(derived);
      return;
    }

    host.innerHTML = `
      <div class="shield-ws-shell">
        <div data-shield-header-slot>${renderShieldHeaderHtml(store, derived, t, isProPreset())}</div>
        <div class="shield-body">
          <aside class="shield-palette">${renderShieldPaletteHtml(store, t)}</aside>
          <div class="shield-canvas-wrap">
            <div class="shield-hud-layer" data-shield-hud-slot>${renderCanvasHudHtml(store, t)}</div>
            <canvas class="shield-canvas" aria-label="Shield PCB Canvas"></canvas>
            <div class="shield-3d-slot hidden" data-shield-3d-slot></div>
            <div class="shield-status-hud">
              <span data-shield-hud-stats>—</span>
              <span data-shield-shortcut-hint>${escapeHtml(t('shield.shortcutBar'))}</span>
              <span data-shield-cursor>—</span>
            </div>
          </div>
          <aside class="shield-inspector">${renderShieldInspectorHtml(store, t, derived, isProPreset())}</aside>
        </div>
      </div>`;

    canvas = host.querySelector<HTMLCanvasElement>('.shield-canvas');
    slot3d = host.querySelector<HTMLElement>('[data-shield-3d-slot]');
    const hdrSlot = host.querySelector<HTMLElement>('[data-shield-header-slot]');
    const hudSlot = host.querySelector<HTMLElement>('[data-shield-hud-slot]');
    if (hdrSlot) bindHeaderEvents(hdrSlot, derived);
    if (hudSlot) bindHudEvents(hudSlot, derived);
    bindPanelEvents(derived);
    if (canvas) interaction.bindCanvas(canvas);

    syncStatusBar();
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
    slot.querySelector<HTMLSelectElement>('[data-shield-preset]')?.addEventListener('change', (ev) => {
      store.changePreset((ev.target as HTMLSelectElement).value);
      if (canvas) store.fitToCanvas(canvas.clientWidth || 800, canvas.clientHeight || 520);
      refreshPanels(derived);
    });
    slot.querySelector<HTMLSelectElement>('[data-shield-rules]')?.addEventListener('change', (ev) => {
      store.changeFabProfile((ev.target as HTMLSelectElement).value as FabProfileId);
      refreshPanels(derived);
    });
    slot.querySelector<HTMLSelectElement>('[data-shield-grid]')?.addEventListener('change', (ev) => {
      store.gridUm = Number((ev.target as HTMLSelectElement).value) || 2540;
      drawCanvas();
    });
    slot.querySelector<HTMLElement>('[data-shield-side]')?.addEventListener('click', () => {
      store.activeSide = store.activeSide === 'top' ? 'bottom' : 'top';
      refreshHeader(derived);
    });
    slot.querySelectorAll<HTMLElement>('[data-tool-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.setToolMode((btn.dataset.toolMode as ShieldToolMode) || 'select');
        store.viewMode = '2d';
        refreshHeader(derived);
        drawCanvas();
      });
    });
    slot.querySelector<HTMLElement>('[data-toggle-layer]')?.addEventListener('click', () => {
      store.dropViaAndFlipLayer();
      refreshPanels(derived);
    });
    slot.querySelectorAll<HTMLElement>('[data-view-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.viewMode as ShieldViewMode | undefined;
        store.viewMode = next === '3d' || next === 'stackup' ? next : '2d';
        refreshHeader(derived);
        drawCanvas();
      });
    });
    slot.querySelector<HTMLElement>('[data-stackup-axis]')?.addEventListener('click', () => {
      store.stackupAxis = store.stackupAxis === 'front' ? 'side' : 'front';
      refreshHeader(derived);
      drawCanvas();
    });
    slot.querySelector<HTMLElement>('[data-toggle="ipc"]')?.addEventListener('click', () => {
      store.showIpcOverlay = !store.showIpcOverlay;
      refreshHeader(derived);
      drawCanvas();
    });
    slot.querySelectorAll<HTMLElement>('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const a = btn.dataset.act;
        if (a === 'undo') store.undo();
        else if (a === 'redo') store.redo();
        else if (a === 'astar') {
          store.viewMode = '2d';
          store.canvasStyle = 'cad';
          store.runAStarAssist();
        } else if (a === 'gnd-pour') {
          store.toggleGndPour('B.Cu');
        }
        refreshPanels(derived);
      });
    });
    slot.querySelectorAll<HTMLElement>('[data-shield-export]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.shieldExport as ShieldExportAction | undefined;
        if (act && context) void runShieldExportAction(act, store, context.t);
      });
    });
    slot.querySelectorAll<HTMLElement>('[data-ws-return]').forEach((btn) => {
      btn.addEventListener('click', () => {
        void context?.switchWorkspace('hardware');
      });
    });
  }

  function bindHudEvents(slot: HTMLElement, derived: DerivedWorkspace): void {
    slot.querySelectorAll<HTMLElement>('[data-view-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.viewMode as ShieldViewMode | undefined;
        store.viewMode = next === '3d' || next === 'stackup' ? next : '2d';
        refreshHeader(derived);
        drawCanvas();
      });
    });
    slot.querySelectorAll<HTMLElement>('[data-canvas-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.canvasStyle = btn.dataset.canvasStyle === 'preview' ? 'preview' : 'cad';
        refreshHeader(derived);
        drawCanvas();
      });
    });
    slot.querySelector<HTMLElement>('[data-stackup-axis]')?.addEventListener('click', () => {
      store.stackupAxis = store.stackupAxis === 'front' ? 'side' : 'front';
      refreshHeader(derived);
      drawCanvas();
    });
    slot.querySelectorAll<HTMLElement>('[data-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tg = btn.dataset.toggle;
        if (tg === 'xray') store.showXRay = !store.showXRay;
        if (tg === 'keepouts') store.showKeepOuts = !store.showKeepOuts;
        refreshHeader(derived);
        drawCanvas();
      });
    });
    slot.querySelectorAll<HTMLElement>('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!canvas) return;
        const a = btn.dataset.act;
        if (a === 'zoom-in') store.zoomBy(1.22, canvas.clientWidth || 800, canvas.clientHeight || 520);
        else if (a === 'zoom-out') store.zoomBy(1 / 1.22, canvas.clientWidth || 800, canvas.clientHeight || 520);
        else if (a === 'fit') store.fitToCanvas(canvas.clientWidth || 800, canvas.clientHeight || 520);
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
    host.querySelectorAll<HTMLElement>('[data-select-shield-part]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.selectShieldPart;
        const part = store.doc?.parts.find((p) => p.id === pid);
        if (!part) return;
        store.selectedPartId = part.id;
        store.viewMode = '2d';
        if (canvas) store.panToWorldUm(part.xUm, part.yUm, canvas.clientWidth || 800, canvas.clientHeight || 520);
        refreshPanels(derived);
      });
    });
    host.querySelectorAll<HTMLElement>('[data-place-fp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fpId = btn.dataset.placeFp || null;
        const wasSame = store.placingFootprintId === fpId;
        store.setToolMode('select');
        store.placingFootprintId = wasSame ? null : fpId;
        if (store.placingFootprintId) store.viewMode = '2d';
        refreshPanels(derived);
      });
    });
    host.querySelector<HTMLElement>('[data-silk-text-apply]')?.addEventListener('click', () => {
      const inp = host?.querySelector<HTMLInputElement>('[data-silk-text-input]');
      if (inp && inp.value.trim()) {
        store.addSilkscreenText(inp.value);
        refreshPanels(derived);
      }
    });
    host.querySelector<HTMLSelectElement>('[data-change-pkg]')?.addEventListener('change', (ev) => {
      const sel = ev.currentTarget as HTMLSelectElement;
      const pid = sel.dataset.changePkg;
      if (pid && sel.value) {
        store.changePartPackage(pid, sel.value);
        refreshPanels(derived);
      }
    });
    host.querySelectorAll<HTMLElement>('[data-change-mod-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.changeModMode;
        const mode = btn.dataset.modMode as ShieldModuleMountMode | undefined;
        if (pid && mode) {
          store.changeModuleBridgeMode(pid, mode);
          refreshPanels(derived);
        }
      });
    });
    host.querySelectorAll<HTMLElement>('[data-part-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.partAct;
        if (act === 'rotate') store.rotateSelected(90);
        else if (act === 'flip') store.flipSelectedSide();
        else if (act === 'delete') store.deleteSelected();
        refreshPanels(derived);
      });
    });
    bindMechInspectorEvents(host, store, () => refreshPanels(derived));
    bindOutlineInspectorEvents(host, store, () => refreshPanels(derived));
    host.querySelectorAll<HTMLElement>('[data-toggle-pour]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const layer = btn.dataset.togglePour as CopperLayerId;
        store.toggleGndPour(layer);
        refreshPanels(derived);
      });
    });
    host.querySelectorAll<HTMLInputElement>('[data-pour-opt]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const opt = chk.dataset.pourOpt;
        const patch = opt === 'thermal' ? { thermalRelief: chk.checked } : { removeDeadCopper: chk.checked };
        for (const z of store.doc?.zones || []) {
          if (z.netId === 'NET_GND') store.updateGndPourOption(z.layer, patch);
        }
        refreshPanels(derived);
      });
    });
    host.querySelectorAll<HTMLElement>('[data-astar-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.astarAct === 'accept') store.acceptAStarPreview();
        else store.cancelDrafts();
        refreshPanels(derived);
      });
    });
    host.querySelectorAll<HTMLElement>('[data-coach-fix]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const issId = btn.dataset.coachFix;
        const iss = store.preflight?.issues.find((i) => i.id === issId);
        if (iss?.fix) {
          store.applyCoachFix(iss.fix);
          refreshPanels(derived);
        }
      });
    });
    host.querySelectorAll<HTMLElement>('[data-coach-focus]').forEach((card) => {
      card.addEventListener('click', () => {
        const issId = card.dataset.coachFocus;
        const iss = store.preflight?.issues.find((i) => i.id === issId);
        if (!iss) return;
        store.focusedIssueId = iss.id;
        if (iss.xUm !== undefined && iss.yUm !== undefined && canvas) {
          store.viewMode = '2d';
          store.panToWorldUm(iss.xUm, iss.yUm, canvas.clientWidth || 800, canvas.clientHeight || 520);
        }
        refreshPanels(derived);
      });
    });
    host.querySelectorAll<HTMLElement>('.shield-palette [data-shield-export], .shield-inspector [data-shield-export]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.shieldExport as ShieldExportAction | undefined;
        if (act && context) {
          void runShieldExportAction(act, store, context.t).then(() => {
            if (act === 'qr') refreshPanels(context?.getDerived() || derived);
          });
        }
      });
    });
    host.querySelectorAll<HTMLElement>('.shield-palette [data-ws-return]').forEach((btn) => {
      btn.addEventListener('click', () => {
        void context?.switchWorkspace('hardware');
      });
    });
  }

  return {
    id: 'shield',
    mount(container: HTMLElement, ctx: WorkspaceContext): void {
      host = container;
      context = ctx;
      window.addEventListener('keydown', interaction.onKeyDown);
      renderFull(ctx.getDerived(), true);
    },
    unmount(): void {
      window.removeEventListener('keydown', interaction.onKeyDown);
      if (resizeObs) {
        resizeObs.disconnect();
        resizeObs = null;
      }
      interaction.resetTransient();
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
