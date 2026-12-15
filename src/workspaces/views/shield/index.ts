// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy-Loaded 2-Layer Plug-In Shield PCB Workspace Module (v0.5.0-a..c)
import type { CopperLayerId, FabProfileId, ModuleShieldBridgeMode } from '../../../types';
import { getCircuitPatternSpec, type ShieldPatternId } from '../../../core/shield';
import { CATALOG } from '../../../catalog';
import { escapeHtml, isLightTheme, state } from '../../../core/state';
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
import { bindMultimeterEvents, renderMultimeterControlsHtml, renderSchematicStageHtml } from './schematic-view';
import { ShieldSessionStore, type ShieldToolMode } from './session-store';
import { renderShieldStackupView } from './stackup-view';

export function createShieldWorkspaceModule(): WorkspaceModule {
  const store = new ShieldSessionStore();
  let host: HTMLElement | null = null;
  let context: WorkspaceContext | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let resizeObs: ResizeObserver | null = null;

  const drawCanvas = (): void => {
    if (!store.doc) return;
    if (store.viewMode === 'schematic') {
      const schemSlot = host?.querySelector<HTMLElement>('[data-shield-schematic-slot]');
      if (schemSlot && context) {
        schemSlot.innerHTML = renderSchematicStageHtml(store, context.t);
        bindMultimeterEvents(schemSlot, store, () => drawCanvas());
      }
      return;
    }
    if (!canvas) return;
    if (store.viewMode === 'stackup') {
      renderShieldStackupView(canvas, store, isLightTheme());
    } else {
      const ist = interaction.state;
      renderShieldCanvas2D(canvas, store, {
        lightTheme: isLightTheme(),
        ghostWorldUm: ist.ghostWorldUm,
        draggingPartId: ist.draggingPartId,
        dragPreviewPosUm: ist.dragPreviewPosUm
      });
    }
  };

  const syncToolbarButtons = (): void => {
    if (!host) return;
    host.querySelectorAll<HTMLElement>('[data-tool-mode]').forEach((el) => {
      el.classList.toggle('btn-primary', el.dataset.toolMode === store.toolMode);
    });
    const layerBtn = host.querySelector<HTMLElement>('[data-toggle-layer]');
    if (layerBtn) {
      layerBtn.textContent = store.activeLayer;
      layerBtn.classList.toggle('is-layer-top', store.activeLayer === 'F.Cu');
      layerBtn.classList.toggle('is-layer-bot', store.activeLayer === 'B.Cu');
    }
    const ipcBtn = host.querySelector<HTMLElement>('[data-toggle="ipc"]');
    if (ipcBtn) ipcBtn.classList.toggle('active', store.showIpcOverlay);
    const undoBtn = host.querySelector<HTMLButtonElement>('[data-act="undo"]');
    const redoBtn = host.querySelector<HTMLButtonElement>('[data-act="redo"]');
    if (undoBtn) undoBtn.disabled = !store.commands.canUndo();
    if (redoBtn) redoBtn.disabled = !store.commands.canRedo();
    const hudStat = host.querySelector<HTMLElement>('[data-shield-hud-stats]');
    if (hudStat && store.doc) {
      const conn = store.preflight?.connectivity;
      const openAir = conn ? conn.totalAirwires : 0;
      const msg = store.statusMessage ? ` · ${store.statusMessage}` : '';
      hudStat.textContent = `${store.doc.parts.length} Parts · ${store.doc.traces.length} Seg · ${store.doc.vias.length} Via · ${openAir} Air${msg}`;
    }
  };

  const refreshPanels = (derivedOverride?: DerivedWorkspace): void => {
    if (!host || !context) return;
    const derived = derivedOverride || context.getDerived();
    const palEl = host.querySelector<HTMLElement>('.shield-palette');
    const insEl = host.querySelector<HTMLElement>('.shield-inspector');
    if (palEl) palEl.innerHTML = renderShieldPaletteHtml(store, context.t);
    if (insEl) insEl.innerHTML = renderShieldInspectorHtml(store, context.t, derived);
    syncToolbarButtons();
    bindPanelEvents(derived);
    drawCanvas();
  };

  const interaction = createShieldInteractionController(store, {
    drawCanvas,
    refreshPanels: () => refreshPanels(),
    refreshToolbar: syncToolbarButtons,
    getCursorEl: () => host?.querySelector<HTMLElement>('[data-shield-cursor]') || null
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
    const { t } = context;
    store.hydrateForBoard(derived.board);

    if (!store.doc || !derived.board.mechanical) {
      renderUnsupported(derived);
      return;
    }

    const mech = derived.board.mechanical;
    const presets = mech.shieldPresets || [];
    const presetOpts = presets
      .map(
        (p) => `<option value="${escapeHtml(p.id)}" ${store.doc?.outline.presetId === p.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>`
      )
      .join('');

    const gridOpts = [
      { um: 2540, label: '2.54 mm' },
      { um: 1270, label: '1.27 mm' },
      { um: 635, label: '0.635 mm' },
      { um: 100, label: '0.10 mm' }
    ]
      .map((g) => `<option value="${g.um}" ${store.gridUm === g.um ? 'selected' : ''}>Grid ${g.label}</option>`)
      .join('');

    const hdrSummary = `${mech.headers.length}× (${mech.headers.map((h) => `${h.pinCount}p @ ${h.pitchMm}mm`).join(', ')})`;
    const hasBotPour = store.doc.zones.some((z) => z.netId === 'NET_GND' && z.layer === 'B.Cu');

    host.innerHTML = `
      <div class="shield-ws-shell">
        <div class="shield-toolbar">
          <div class="shield-tb-group">
            <span class="shield-tb-board" title="${escapeHtml(hdrSummary)}">${escapeHtml(derived.board.shortName)} · ${mech.widthMm.toFixed(1)} × ${mech.heightMm.toFixed(1)} mm</span>
            ${presets.length ? `<select class="shield-select" data-shield-preset aria-label="Shield Preset">${presetOpts}</select>` : ''}
            <select class="shield-select" data-shield-rules aria-label="Manufacturing Profile">
              <option value="fab-standard-2layer" ${store.doc.rules.profileId === 'fab-standard-2layer' ? 'selected' : ''}>${escapeHtml(t('shield.fabStandard'))}</option>
              <option value="lab-cnc-mill" ${store.doc.rules.profileId === 'lab-cnc-mill' ? 'selected' : ''}>${escapeHtml(t('shield.fabCnc'))}</option>
            </select>
            <select class="shield-select" data-shield-grid aria-label="Grid">${gridOpts}</select>
          </div>
          <div class="shield-tb-group">
            <button type="button" class="btn btn-xs ${store.toolMode === 'select' ? 'btn-primary' : ''}" data-tool-mode="select">${escapeHtml(t('shield.toolSelect'))}</button>
            <button type="button" class="btn btn-xs ${store.toolMode === 'route' ? 'btn-primary' : ''}" data-tool-mode="route" title="${escapeHtml(t('shield.routeHint'))}">${escapeHtml(t('shield.toolRoute'))} (W)</button>
            <button type="button" class="btn btn-xs ${store.toolMode === 'via' ? 'btn-primary' : ''}" data-tool-mode="via" title="Via + Layer Flip (V)">Via (V)</button>
            <button type="button" class="btn btn-xs shield-layer-btn ${store.activeLayer === 'F.Cu' ? 'is-layer-top' : 'is-layer-bot'}" data-toggle-layer title="${escapeHtml(t('shield.toggleLayer'))}">${store.activeLayer}</button>
            <button type="button" class="btn btn-xs" data-act="astar" title="${escapeHtml(t('shield.astarHint'))}">${escapeHtml(t('shield.astarBtn'))}</button>
            <button type="button" class="btn btn-xs ${hasBotPour ? 'active' : ''}" data-act="gnd-pour" title="${escapeHtml(t('shield.gndPourTitle'))}">GND Pour</button>
            <button type="button" class="btn btn-xs ${store.showIpcOverlay ? 'active' : ''}" data-toggle="ipc" title="${escapeHtml(t('shield.ipcHint'))}">IPC-2221</button>
            <button type="button" class="btn btn-xs ${store.showMultimeter ? 'active' : ''}" data-toggle="multimeter" title="${escapeHtml(t('shield.meterHint'))}">⚡ ${escapeHtml(t('shield.meterBtn'))}</button>
          </div>
          <div class="shield-tb-group">
            <button type="button" class="btn btn-xs ${store.viewMode === '2d' ? 'btn-primary' : ''}" data-view-mode="2d">2D</button>
            <button type="button" class="btn btn-xs ${store.viewMode === 'schematic' ? 'btn-primary' : ''}" data-view-mode="schematic">${escapeHtml(t('shield.viewSchematic'))}</button>
            <button type="button" class="btn btn-xs ${store.viewMode === 'stackup' ? 'btn-primary' : ''}" data-view-mode="stackup">2.5D Stack-Up</button>
            ${
              store.viewMode === 'stackup'
                ? `<button type="button" class="btn btn-xs" data-stackup-axis>${store.stackupAxis === 'front' ? 'X–Z Front' : 'Y–Z Side'}</button>`
                : `<button type="button" class="btn btn-xs ${store.showXRay ? 'active' : ''}" data-toggle="xray">X-Ray</button>
                   <button type="button" class="btn btn-xs ${store.showKeepOuts ? 'active' : ''}" data-toggle="keepouts">Keep-Outs</button>`
            }
            <button type="button" class="btn btn-xs" data-act="undo" ${store.commands.canUndo() ? '' : 'disabled'} title="Undo (Ctrl+Z)">↶</button>
            <button type="button" class="btn btn-xs" data-act="redo" ${store.commands.canRedo() ? '' : 'disabled'} title="Redo (Ctrl+Y)">↷</button>
            <button type="button" class="btn btn-xs" data-act="fit">${escapeHtml(t('shield.fit'))}</button>
            <button type="button" class="btn btn-xs btn-primary" data-shield-export="zip" title="${escapeHtml(t('shield.exportZip'))}">⬇ ZIP</button>
          </div>
        </div>
        <div class="shield-body">
          <aside class="shield-palette">${renderShieldPaletteHtml(store, t)}</aside>
          <div class="shield-canvas-wrap">
            ${store.viewMode === '2d' && store.showMultimeter ? `<div data-shield-meter-bar>${renderMultimeterControlsHtml(store, t)}</div>` : ''}
            ${store.viewMode === 'schematic' ? `<div class="shield-schematic-slot" data-shield-schematic-slot></div>` : `<canvas class="shield-canvas" aria-label="Shield PCB Canvas"></canvas>`}
            <div class="shield-status-hud">
              <span data-shield-hud-stats>—</span>
              <span>Space: Knee · V: Via/Layer</span>
              <span data-shield-cursor>—</span>
            </div>
          </div>
          <aside class="shield-inspector">${renderShieldInspectorHtml(store, t, derived)}</aside>
        </div>
      </div>`;

    canvas = host.querySelector<HTMLCanvasElement>('.shield-canvas');
    bindEvents(derived);
    syncToolbarButtons();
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

  function bindPanelEvents(derived: DerivedWorkspace): void {
    if (!host) return;
    host.querySelectorAll<HTMLElement>('[data-pal-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.palTab;
        if (tab === 'patterns' || tab === 'modules' || tab === 'parts') {
          store.paletteTab = tab;
          store.placingFootprintId = null;
          refreshPanels(derived);
        }
      });
    });
    host.querySelectorAll<HTMLElement>('[data-add-pattern]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.addPattern as ShieldPatternId;
        const spec = getCircuitPatternSpec(pid);
        if (!spec) return;
        const pinSel = host?.querySelector<HTMLSelectElement>(`[data-pat-pin="${pid}"]`);
        const count = (store.doc?.patterns.filter((p) => p.patternId === pid).length || 0) + 1;
        store.placeCircuitPattern(pid, `${spec.defaultLabel}${count}`, pinSel?.value || undefined);
        store.viewMode = '2d';
        refreshPanels(context?.getDerived() || derived);
      });
    });
    host.querySelectorAll<HTMLElement>('[data-grad-inst]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const instId = btn.dataset.gradInst;
        const mode = btn.dataset.gradMode as ModuleShieldBridgeMode;
        const inst = state.active.find((a) => a.instanceId === instId);
        const def = (state.catalog || CATALOG).components.find((c) => c.id === inst?.compId);
        if (!inst || !def) return;
        store.graduateModule(inst, def, mode);
        store.viewMode = '2d';
        refreshPanels(context?.getDerived() || derived);
      });
    });
    host.querySelector<HTMLElement>('[data-explode-pat]')?.addEventListener('click', (ev) => {
      const patId = (ev.currentTarget as HTMLElement).dataset.explodePat;
      if (patId) {
        store.explodePattern(patId);
        refreshPanels(context?.getDerived() || derived);
      }
    });
    host.querySelectorAll<HTMLElement>('[data-shield-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.paletteCategory = btn.dataset.shieldCat || 'all';
        refreshPanels(derived);
      });
    });
    host.querySelector<HTMLElement>('[data-shield-side]')?.addEventListener('click', () => {
      store.activeSide = store.activeSide === 'top' ? 'bottom' : 'top';
      refreshPanels(derived);
    });
    host.querySelectorAll<HTMLElement>('[data-place-fp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fpId = btn.dataset.placeFp || null;
        store.setToolMode('select');
        store.placingFootprintId = store.placingFootprintId === fpId ? null : fpId;
        if (store.placingFootprintId) store.viewMode = '2d';
        refreshPanels(derived);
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
    host.querySelector<HTMLInputElement>('[data-prop-ref]')?.addEventListener('change', (ev) => {
      const val = (ev.target as HTMLInputElement).value.trim();
      if (val) {
        store.updateSelectedProps({ refDes: val });
        refreshPanels(derived);
      }
    });
    host.querySelector<HTMLInputElement>('[data-prop-val]')?.addEventListener('change', (ev) => {
      store.updateSelectedProps({ valueLabel: (ev.target as HTMLInputElement).value.trim() });
      refreshPanels(derived);
    });
    host.querySelectorAll<HTMLElement>('[data-toggle-pour]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const layer = btn.dataset.togglePour as CopperLayerId;
        store.toggleGndPour(layer);
        renderFull(context?.getDerived() || derived, false);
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
          renderFull(context?.getDerived() || derived, false);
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
    host.querySelectorAll<HTMLElement>('.shield-inspector [data-shield-export]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.shieldExport as ShieldExportAction | undefined;
        if (act && context) {
          void runShieldExportAction(act, store, context.t).then(() => {
            if (act === 'qr') refreshPanels(context?.getDerived() || derived);
          });
        }
      });
    });
  }

  function bindEvents(derived: DerivedWorkspace): void {
    if (!host) return;
    bindPanelEvents(derived);

    host.querySelector<HTMLSelectElement>('[data-shield-preset]')?.addEventListener('change', (ev) => {
      store.changePreset((ev.target as HTMLSelectElement).value);
      if (canvas) store.fitToCanvas(canvas.clientWidth || 800, canvas.clientHeight || 520);
      renderFull(derived, false);
    });
    host.querySelector<HTMLSelectElement>('[data-shield-rules]')?.addEventListener('change', (ev) => {
      store.changeFabProfile((ev.target as HTMLSelectElement).value as FabProfileId);
      refreshPanels(derived);
    });
    host.querySelector<HTMLSelectElement>('[data-shield-grid]')?.addEventListener('change', (ev) => {
      store.gridUm = Number((ev.target as HTMLSelectElement).value) || 2540;
      drawCanvas();
    });
    host.querySelectorAll<HTMLElement>('[data-tool-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.setToolMode((btn.dataset.toolMode as ShieldToolMode) || 'select');
        store.viewMode = '2d';
        syncToolbarButtons();
        drawCanvas();
      });
    });
    host.querySelector<HTMLElement>('[data-toggle-layer]')?.addEventListener('click', () => {
      store.dropViaAndFlipLayer();
      refreshPanels(derived);
    });
    host.querySelectorAll<HTMLElement>('[data-view-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vm = btn.dataset.viewMode;
        store.viewMode = vm === 'stackup' ? 'stackup' : (vm === 'schematic' ? 'schematic' : '2d');
        renderFull(derived, false);
      });
    });
    host.querySelector<HTMLElement>('[data-stackup-axis]')?.addEventListener('click', () => {
      store.stackupAxis = store.stackupAxis === 'front' ? 'side' : 'front';
      renderFull(derived, false);
    });
    host.querySelectorAll<HTMLElement>('[data-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tg = btn.dataset.toggle;
        if (tg === 'xray') store.showXRay = !store.showXRay;
        if (tg === 'keepouts') store.showKeepOuts = !store.showKeepOuts;
        if (tg === 'ipc') store.showIpcOverlay = !store.showIpcOverlay;
        if (tg === 'multimeter') store.showMultimeter = !store.showMultimeter;
        renderFull(derived, false);
      });
    });
    const meterSlot = host.querySelector<HTMLElement>('[data-shield-meter-bar]');
    if (meterSlot && context) {
      const ctxRef = context;
      const rebindMeter = (): void => {
        meterSlot.innerHTML = renderMultimeterControlsHtml(store, ctxRef.t);
        bindMultimeterEvents(meterSlot, store, rebindMeter);
        drawCanvas();
      };
      bindMultimeterEvents(meterSlot, store, rebindMeter);
    }
    host.querySelectorAll<HTMLElement>('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const a = btn.dataset.act;
        if (a === 'undo') store.undo();
        else if (a === 'redo') store.redo();
        else if (a === 'fit' && canvas) store.fitToCanvas(canvas.clientWidth || 800, canvas.clientHeight || 520);
        else if (a === 'astar') {
          store.viewMode = '2d';
          store.runAStarAssist();
        } else if (a === 'gnd-pour') {
          store.toggleGndPour('B.Cu');
          renderFull(derived, false);
          return;
        }
        refreshPanels(derived);
      });
    });

    host.querySelectorAll<HTMLElement>('.shield-toolbar [data-shield-export]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.shieldExport as ShieldExportAction | undefined;
        if (act && context) void runShieldExportAction(act, store, context.t);
      });
    });

    if (canvas) interaction.bindCanvas(canvas);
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
      store.dispose();
      canvas = null;
      if (host) host.innerHTML = '';
      host = null;
      context = null;
    },
    onProjectChange(derived: DerivedWorkspace): void {
      if (store.board?.id !== derived.board.id) {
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
