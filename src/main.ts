// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// K-Comp Configurator — TypeScript + Vite Entrypoint & Application Bootstrap
import './styles/style.css';
import { CATALOG } from './catalog';
import { detectInitialBoardId, detectInitialCarrier, setActiveBoard, setActiveCarrierEnabled } from './boards';
import { state, getActiveOnboardDefs } from './core/state';
import { fetchSvgAssetText } from './core/svg-asset';
import { $, syncProjectNameUI, showToast, setMobileView, updateMobileNavIndicators, syncWorkbenchToggles } from './ui/dom-utils';
import {
  initTheme, applyThemeToDom, applyUiScaleToDom, loadLayoutPrefs, applyPinLegendState, detectInitialAutoSaveEnabled
} from './ui/chrome-prefs';
import { bindCompactTopbar } from './ui/layout/compact-topbar';
import { bindKeyboardLayout } from './ui/layout/keyboard';
import { bindMobileViewPolicy, openDefaultPane } from './ui/layout/mobile-view';
import { isMobileShell } from './ui/layout/viewport';
import { appBus, projectStore, settingsStore, type DerivedWorkspace } from './store';
import {
  mountBoardSvg, syncCarrierVisuals, applyViewBox, resetViewFit, zoomToBoard,
  quickRotateComponent, updateResetPositionsVisibility,
  bindViewportAndDragEvents, updateBoardSvgState,
  renderDockedComponentsAndWires, exportMasterSvg, setHoveredNet, setHwHover, flashTarget, panToComponent
} from './ui/workbench';
import {
  bindSidebarResizer, bindInspectorResizer, renderOnboardBar, renderDipStrip,
  renderCategoryTabs, renderCatalogList, renderSram, renderCurrent,
  renderWarnings, renderActiveComponentsInspector,
  showCustomTooltip, pinTooltip, moveTooltip, hideTooltip
} from './ui/inspector';
import { buildSketchString } from './core/codegen';
import { renderSketchCode } from './ui/code-preview';
import { renderCodeBlocksUI, bindCodeBlocksEvents, setSpotlightBlock } from './ui/code-blocks-panel';
import { renderApiBrowserUI, bindApiBrowserEvents } from './ui/api-browser';
import {
  openComponentInfo, openSvgLibrary,
  openAboutModal, openSettingsModal, closeSettingsModal, renderSettingsModalBody
} from './ui/modals';
import {
  captureSnapshot, pushUndoState, performUndo,
  tryLoadFromUrlHash, loadPreset, scheduleAutoSave, tryLoadFromAutoSave
} from './core/persistence';
import { updateHistoryButtons } from './ui/history';
import { announceStartupProject, bindShareLabels, populatePresets } from './ui/project-actions';
import {
  applyFeatureSettingsToDom, syncBoardHeaderUI, syncCarrierToggleUI, syncCompilerProviderFromSettings
} from './ui/topbar-chrome';
import { openBlockInfoLazy, openBlocksOverviewLazy, openLabSheetLazy, openProjectCharterLazy, refreshOpenBlockInfoSafe } from './ui/lazy-modals';
import { giveOwnSupply, notifyHardwareCircuitLocaleChange, syncHardwareCircuitUi, takeOffSupply } from './ui/circuit-bridge';
import { switchBoard, type BoardSwitchOptions } from './ui/board-switcher';
import { bindUIEvents } from './ui/app-events';
import { bindTitleTips } from './ui/input/title-tips';
import { registerWebGlProbe } from './ui/webgl-probe';
import { bindDeviceWakeLock } from './ui/wake-lock-binding';
import { initI18nAsync, t, applyI18nToDom, renderLanguageSwitcher, onLocaleChange } from './i18n/index';
import { activateWorkspace, initWorkspaceShell, renderActiveWorkspaceStage, renderWorkspaceSwitcher } from './workspaces';

function recomputeAndRender(): void {
  projectStore.recompute();
}

const boardSwitchDeps = {
  mountBoardSvg,
  zoomToBoard,
  resetViewFit,
  recomputeAndRender
};

function handleSwitchBoard(boardId: string, opts?: BoardSwitchOptions): Promise<void> {
  return switchBoard(boardId, boardSwitchDeps, opts);
}

function renderWorkspaceViews(derived: DerivedWorkspace): void {
  const { dipStates, warnings, sram, usbCurrent, supplies } = derived;

  syncCarrierVisuals();
  syncCarrierToggleUI();
  updateBoardSvgState(dipStates);
  renderDockedComponentsAndWires();
  renderOnboardBar(dipStates);
  renderDipStrip(dipStates);
  renderCatalogList();
  renderSram(sram);
  renderCurrent(usbCurrent, supplies);
  renderWarnings(warnings);
  renderActiveComponentsInspector(dipStates, supplies);
  syncHardwareCircuitUi(derived);
  renderCodeBlocksUI();
  renderApiBrowserUI();
  renderSketchCode(dipStates);
  updateResetPositionsVisibility();
  updateMobileNavIndicators(warnings);
  renderActiveWorkspaceStage(derived);
  scheduleAutoSave();
}

// Wire central ProjectStore & Typed Application Event/Command Bus once before bootstrapping
projectStore.subscribe(renderWorkspaceViews);
settingsStore.subscribe(() => {
  syncCompilerProviderFromSettings();
  applyFeatureSettingsToDom();
  applyUiScaleToDom();
  if (state.bootComplete) recomputeAndRender();
});
appBus.on('ui:toast', ({ msg, opts }) => showToast(msg, opts ?? null));
appBus.on('ui:syncProjectName', () => syncProjectNameUI());
appBus.on('ui:syncWorkbenchToggles', () => syncWorkbenchToggles());
appBus.on('ui:setMobileView', ({ view }) => setMobileView(view));
bindMobileViewPolicy();
appBus.on('codeblock:spotlight', ({ blockId }) => setSpotlightBlock(blockId));
appBus.on('supply:own', ({ instanceId }) => { void giveOwnSupply(instanceId); });
appBus.on('supply:off', ({ instanceId }) => takeOffSupply(instanceId));
appBus.on('history:push', () => pushUndoState());
appBus.on('history:undo', () => { void performUndo(); });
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
appBus.handle('history:captureSnapshot', () => captureSnapshot());
appBus.handle('codegen:getSketch', () => buildSketchString(projectStore.getDerived().dipStates));
appBus.handle('board:switch', ({ boardId, opts }) => handleSwitchBoard(boardId, opts as BoardSwitchOptions));

function refreshLanguageUI(): void {
  applyI18nToDom();
  syncProjectNameUI();
  syncWorkbenchToggles();
  applyPinLegendState();
  applyThemeToDom();
  syncBoardHeaderUI();
  populatePresets();
  renderCategoryTabs();
  renderLanguageSwitcher($('#langSwitchSlot'), (loc) => {
    showToast(t('toast.langSwitched', { name: loc.nativeName }));
  });
  recomputeAndRender();
  notifyHardwareCircuitLocaleChange();

  if (state.openInfoCompId && !$('#compInfoModal')?.classList.contains('hidden')) {
    openComponentInfo(state.openInfoCompId);
  }
  if (!$('#printModal')?.classList.contains('hidden')) {
    if (state.printModalTab === 'charter') void openProjectCharterLazy();
    else void openLabSheetLazy();
  }
  if (!$('#svgModal')?.classList.contains('hidden')) {
    openSvgLibrary();
  }
  applyFeatureSettingsToDom();
  if (!$('#aboutModal')?.classList.contains('hidden')) {
    openAboutModal();
  }
  if (!$('#settingsModal')?.classList.contains('hidden')) {
    renderSettingsModalBody();
  }
  refreshOpenBlockInfoSafe();
}

async function init(): Promise<void> {
  try {
    await initI18nAsync();
    settingsStore.init();
    applyUiScaleToDom();
    syncCompilerProviderFromSettings();
    initTheme();
    registerWebGlProbe();
    applyI18nToDom();
    bindShareLabels();
    bindCompactTopbar();
    // Before any workspace: a field that rises above the keyboard is measured without the bottom nav (#97).
    bindKeyboardLayout();
    bindTitleTips();
    // Topbar and bottom nav take their final height before the board is fitted into the rest (mobile shell).
    renderWorkspaceSwitcher();
    applyThemeToDom();
    renderLanguageSwitcher($('#langSwitchSlot'), (loc) => {
      showToast(t('toast.langSwitched', { name: loc.nativeName }));
    });
    onLocaleChange(() => refreshLanguageUI());

    const initialBoardId = detectInitialBoardId();
    const boardProfile = setActiveBoard(initialBoardId);
    state.boardId = boardProfile.id;
    state.codeProfile = boardProfile.defaultCodeProfile;
    state.carrierEnabled = detectInitialCarrier(boardProfile);
    setActiveCarrierEnabled(state.carrierEnabled);
    const boardSvgText = await fetchSvgAssetText(boardProfile.svgAsset);
    state.catalog = CATALOG;
    mountBoardSvg(boardSvgText);

    state.onboard = {};
    state.onboardVariants = {};
    for (const ob of getActiveOnboardDefs()) {
      state.onboard[ob.id] = false;
    }
    syncBoardHeaderUI();

    populatePresets();
    renderCategoryTabs();
    bindUIEvents({
      recomputeAndRender,
      switchBoard: (id) => handleSwitchBoard(id),
      openPrintStopSheet: () => void openLabSheetLazy(),
      openProjectCharterLazy,
      openSvgLibrary,
      openAboutModal,
      openSettingsModal,
      closeSettingsModal,
      exportMasterSvg,
      quickRotateComponent,
      syncCarrierVisuals,
      renderDockedComponentsAndWires,
      resetViewFit,
      applyViewBox,
      setHoveredNet,
      setHwHover,
      flashTarget
    });
    bindCodeBlocksEvents();
    bindApiBrowserEvents();
    bindViewportAndDragEvents();
    bindSidebarResizer();
    bindInspectorResizer();
    syncProjectNameUI();

    loadLayoutPrefs();
    openDefaultPane();
    state.autoSaveEnabled = detectInitialAutoSaveEnabled();
    const shareLink = await tryLoadFromUrlHash();
    const loadedFromAuto = shareLink !== 'loaded' && await tryLoadFromAutoSave();
    if (shareLink !== 'loaded' && !loadedFromAuto) {
      if (isMobileShell()) zoomToBoard();
      else applyViewBox();
    }
    announceStartupProject(shareLink, loadedFromAuto);
    state.bootComplete = true;
    updateHistoryButtons();
    syncWorkbenchToggles();
    applyThemeToDom();
    applyFeatureSettingsToDom();
    initWorkspaceShell();
    bindDeviceWakeLock();
    recomputeAndRender();
  notifyHardwareCircuitLocaleChange();

    if (settingsStore.getPendingCompilerUrl()) {
      showToast(t('compiler.urlPendingToast'), {
        actionLabel: t('ws.device'),
        duration: 7000,
        onAction: () => { void activateWorkspace('device'); }
      });
    }
    if (import.meta.env.VITE_ENABLE_AI_ASSISTANT !== 'false') {
      void import('./extensions/ai-assistant').then((m) => m.mountAiAssistant());
    }
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.has('doc-editor')) {
      const targetMod = urlParams.get('doc-editor') || undefined;
      void import('./ui/doc-editor').then((m) => m.mountDocEditor(targetMod));
    }
  } catch (err: any) {
    console.error('K-Comp Configurator init failed:', err);
    const banner = $('#corsBanner');
    if (banner) {
      const isFileOrFetch =
        window.location.protocol === 'file:' ||
        (err && (err.message === 'HTTP load failed' || (err.name === 'TypeError' && /fetch/i.test(err.message))));
      if (!isFileOrFetch) {
        banner.innerHTML = `<strong>Startup error:</strong> <code>${String(err && err.message ? err.message : err).replaceAll('<', '&lt;')}</code> (see browser DevTools Console for details).`;
      }
      banner.classList.remove('hidden');
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { void init(); });
} else {
  void init();
}
