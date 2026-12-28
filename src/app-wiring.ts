// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What happens on which event: stores, app bus and the drawing of all views after a change. main.ts calls it once at the
// start and followProject() at its end, the tests of project changes call them too.
import { showToast, setMobileView, syncProjectNameUI, updateMobileNavIndicators } from './ui/dom-utils';
import { applyUiScaleToDom } from './ui/chrome-prefs';
import { bindMobileViewPolicy } from './ui/layout/mobile-view';
import { appBus, projectStore, settingsStore } from './store';
import type { DerivedWorkspace } from './types';
import {
  syncCarrierVisuals, applyViewBox, resetViewFit, zoomToBoard, updateResetPositionsVisibility, updateBoardSvgState,
  renderDockedComponentsAndWires, setHoveredNet, setHwHover, flashTarget, panToComponent
} from './ui/workbench';
import {
  renderOnboardBar, renderDipStrip, renderCatalogList, renderSram, renderCurrent, renderWarnings, renderActiveComponentsInspector,
  showCustomTooltip, pinTooltip, moveTooltip, hideTooltip
} from './ui/inspector';
import { buildSketchString } from './core/codegen';
import { renderSketchCode } from './ui/code-preview';
import { renderCodeBlocksUI, setSpotlightBlock } from './ui/code-blocks-panel';
import { renderApiBrowserUI } from './ui/api-browser';
import { openComponentInfo, openSettingsModal } from './ui/modals';
import { loadPreset } from './store/project';
import { state } from './store/state';
import { uiSessionStore } from './store/ui-session';
import { updateHistoryButtons } from './ui/history';
import { applyFeatureSettingsToDom, syncCarrierToggleUI, syncCodeProfileUI, syncCompilerProviderFromSettings } from './ui/topbar-chrome';
import { openBlockInfoLazy, openBlocksOverviewLazy, refreshOpenBlockInfoSafe } from './ui/lazy-modals';
import { giveOwnSupply, syncHardwareCircuitUi, takeOffSupply } from './ui/circuit-bridge';
import { showBoardOfProject } from './ui/board-switcher';
import { loadDesignArt } from './ui/design-art';
import { bindDraft } from './ui/draft';
import { bindShareLink } from './ui/share-link';
import { renderActiveWorkspaceStage } from './workspaces';

export function recomputeAndRender(): void {
  projectStore.recompute();
}

function renderWorkspaceViews(derived: DerivedWorkspace): void {
  syncCarrierVisuals();
  syncCarrierToggleUI();
  syncCodeProfileUI();
  updateBoardSvgState(derived);
  renderDockedComponentsAndWires();
  renderOnboardBar(derived.onboardStates);
  renderDipStrip(derived.dipStates);
  renderCatalogList();
  renderSram(derived.sram);
  renderCurrent(derived);
  renderWarnings(derived.warnings);
  renderActiveComponentsInspector(derived);
  syncHardwareCircuitUi(derived);
  renderCodeBlocksUI();
  renderApiBrowserUI();
  renderSketchCode(derived);
  updateResetPositionsVisibility();
  updateMobileNavIndicators(derived.warnings);
  renderActiveWorkspaceStage(derived);
}

/** Name and charter are not on the canvas: a new name goes into the topbar and the head of the sketch. */
function showTexts(): void {
  syncProjectNameUI();
  renderSketchCode(projectStore.getDerived());
}

/**
 * The project of the start is open: from now on it goes into the draft, and a changed setting draws the page again. So does the
 * theme, because everything in SVG takes its colours while it is drawn.
 */
export function followProject(): void {
  settingsStore.subscribe(recomputeAndRender);
  uiSessionStore.subscribe((_, changed) => {
    if (!changed.includes('theme')) return;
    renderWorkspaceViews(projectStore.getDerived());
    refreshOpenBlockInfoSafe();
  });
  bindDraft();
}

/** Wires stores and bus, once before the start. */
export function wireApp(): void {
  projectStore.subscribe(renderWorkspaceViews);
  appBus.on('project:changed', ({ parts }) => { if (parts.includes('texts')) showTexts(); });
  appBus.on('board:changed', showBoardOfProject);
  appBus.handle('design:loadArt', loadDesignArt);
  bindShareLink();
  settingsStore.subscribe(() => {
    syncCompilerProviderFromSettings();
    applyFeatureSettingsToDom();
    applyUiScaleToDom();
  });
  appBus.on('ui:toast', ({ msg, opts }) => showToast(msg, opts ?? null));
  appBus.on('ui:setMobileView', ({ view }) => setMobileView(view));
  bindMobileViewPolicy();
  appBus.on('codeblock:spotlight', ({ blockId }) => setSpotlightBlock(blockId));
  appBus.on('supply:own', ({ instanceId }) => { void giveOwnSupply(instanceId); });
  appBus.on('supply:off', ({ instanceId }) => takeOffSupply(instanceId));
  appBus.on('history:updateButtons', () => updateHistoryButtons());
  appBus.on('modal:openComponentInfo', ({ compId }) => openComponentInfo(compId));
  appBus.on('modal:openBlockInfo', ({ type }) => openBlockInfoLazy(type));
  appBus.on('modal:openBlocksOverview', () => openBlocksOverviewLazy());
  appBus.on('modal:openSettings', ({ section }) => openSettingsModal(section));
  appBus.on('tooltip:showCustom', ({ html, ev }) => showCustomTooltip(html, ev));
  appBus.on('tooltip:pin', ({ html, at }) => pinTooltip(html, at));
  appBus.on('tooltip:move', ({ ev }) => moveTooltip(ev));
  appBus.on('tooltip:hide', () => hideTooltip());
  appBus.on('hover:net', ({ netId }) => setHoveredNet(netId));
  appBus.on('hover:hw', ({ hwId }) => setHwHover(hwId));
  appBus.on('viewport:applyViewBox', () => applyViewBox());
  appBus.on('viewport:resetFit', () => resetViewFit());
  appBus.on('viewport:zoomToBoard', () => zoomToBoard());
  appBus.on('viewport:panToComponent', ({ instanceId }) => panToComponent(instanceId));
  appBus.on('target:flash', (opts) => flashTarget(opts));
  appBus.on('preset:load', ({ presetId }) => { void loadPreset(presetId); });
  appBus.handle('codegen:getSketch', () => buildSketchString(state, projectStore.getDerived()));
}
