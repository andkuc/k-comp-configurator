// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// K-Comp Configurator — TypeScript + Vite Entrypoint & Application Bootstrap
import './styles/style.css';
import { CATALOG } from './catalog';
import { detectInitialBoardId, detectInitialCarrier, getBoardById } from './boards';
import { state } from './core/state';
import { $, syncProjectNameUI, showToast, syncWorkbenchToggles } from './ui/dom-utils';
import {
  initTheme, applyThemeToDom, applyUiScaleToDom, loadLayoutPrefs, applyPinLegendState, detectInitialAutoSaveEnabled
} from './ui/chrome-prefs';
import { bindCompactTopbar } from './ui/layout/compact-topbar';
import { bindKeyboardLayout } from './ui/layout/keyboard';
import { openDefaultPane } from './ui/layout/mobile-view';
import { isMobileShell } from './ui/layout/viewport';
import { settingsStore } from './store';
import { startProject } from './store/project';
import {
  applyViewBox, zoomToBoard, quickRotateComponent, bindViewportAndDragEvents,
  renderDockedComponentsAndWires, exportMasterSvg, setHoveredNet, setHwHover, flashTarget
} from './ui/workbench';
import { bindSidebarResizer, bindInspectorResizer, renderCategoryTabs } from './ui/inspector';
import { bindCodeBlocksEvents } from './ui/code-blocks-panel';
import { bindApiBrowserEvents } from './ui/api-browser';
import {
  openComponentInfo, openSvgLibrary, openAboutModal, openSettingsModal, closeSettingsModal, renderSettingsModalBody
} from './ui/modals';
import { loadBoardArt } from './ui/design-art';
import { openDraft } from './ui/draft';
import { openShareLink } from './ui/share-link';
import { showBoardOfProject } from './ui/board-switcher';
import { updateHistoryButtons } from './ui/history';
import { announceStartupProject, bindShareLabels, populatePresets } from './ui/project-actions';
import { applyFeatureSettingsToDom, syncBoardHeaderUI, syncCompilerProviderFromSettings } from './ui/topbar-chrome';
import { openLabSheetLazy, openProjectCharterLazy, refreshOpenBlockInfoSafe } from './ui/lazy-modals';
import { notifyHardwareCircuitLocaleChange } from './ui/circuit-bridge';
import { bindUIEvents } from './ui/app-events';
import { bindTitleTips } from './ui/input/title-tips';
import { registerWebGlProbe } from './ui/webgl-probe';
import { bindDeviceWakeLock } from './ui/wake-lock-binding';
import { initI18nAsync, t, applyI18nToDom, renderLanguageSwitcher, onLocaleChange } from './i18n/index';
import { activateWorkspace, initWorkspaceShell, renderWorkspaceSwitcher } from './workspaces';
import { followProject, recomputeAndRender, wireApp } from './app-wiring';

wireApp();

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

    const boardId = detectInitialBoardId();
    startProject(boardId, detectInitialCarrier(getBoardById(boardId)!));
    await loadBoardArt(boardId);
    state.catalog = CATALOG;
    showBoardOfProject();
    renderCategoryTabs();
    bindUIEvents({
      recomputeAndRender,
      openPrintStopSheet: () => void openLabSheetLazy(),
      openProjectCharterLazy,
      openSvgLibrary,
      openAboutModal,
      openSettingsModal,
      closeSettingsModal,
      exportMasterSvg,
      quickRotateComponent,
      renderDockedComponentsAndWires,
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
    const shareLink = await openShareLink();
    const loadedFromAuto = shareLink !== 'loaded' && await openDraft();
    if (shareLink !== 'loaded' && !loadedFromAuto) {
      if (isMobileShell()) zoomToBoard();
      else applyViewBox();
    }
    announceStartupProject(shareLink, loadedFromAuto);
    followProject();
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
