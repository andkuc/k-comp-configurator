// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Global Hardware Workbench DOM Event & Keyboard Shortcut Bindings
import type { FlashTargetOptions } from '../types';
import { getActiveBoard, getActiveOnboardVariant, getNextOnboardVariantId, setActiveCarrierEnabled } from '../boards';
import { getSketchDownloadFilename, normalizeCodeProfile } from '../core/code-profiles';
import { computeDipStates, toggleOnboardComponent } from '../core/hardware';
import {
  applyProjectDocument,
  clearAutoSaveDraft,
  loadPreset,
  performRedo,
  performUndo,
  pushUndoState,
  resetToNewDesign,
  scheduleAutoSave,
  shareConfigLink
} from '../core/persistence';
import { getProjectSlug, isCatalogGroupMode, state } from '../core/state';
import { closeLanguageMenu, t } from '../i18n/index';
import { appBus } from '../store';
import { activateWorkspace, getActiveWorkspace } from '../workspaces';
import { applyPinLegendState, saveLayoutPrefs, setAutoSaveEnabled, toggleTheme } from './chrome-prefs';
import { renderSketchCode } from './code-preview';
import { $, setMobileView, showToast, syncProjectNameUI, syncWorkbenchToggles } from './dom-utils';
import { renderCatalogList, renderCategoryTabs } from './inspector';
import { isCompactViewport } from './layout/viewport';
import { refreshOpenBlockInfoSafe } from './lazy-modals';
import { saveProjectFile } from './project-actions';
import { bindGlobalShortcuts } from './shortcuts';
import { closeHudOptions, closeMobileMenu, closeProjectMenu, closeShortcutsHelp, syncCarrierToggleUI } from './topbar-chrome';
import { placementInputFor } from './workbench/placement/input';

export interface AppEventDeps {
  recomputeAndRender: () => void;
  switchBoard: (boardId: string) => Promise<void>;
  openPrintStopSheet: () => void;
  openProjectCharterLazy: () => Promise<void>;
  openSvgLibrary: () => void;
  openAboutModal: () => void;
  openSettingsModal: () => void;
  closeSettingsModal: () => void;
  exportMasterSvg: () => void;
  quickRotateComponent: (instanceId: string, deltaDeg: number) => void;
  syncCarrierVisuals: () => void;
  renderDockedComponentsAndWires: () => void;
  resetViewFit: () => void;
  applyViewBox: () => void;
  setHoveredNet: (netId: string | null) => void;
  setHwHover: (hwId: string | null) => void;
  flashTarget: (opts: FlashTargetOptions) => void;
}

export function bindUIEvents(deps: AppEventDeps): void {
  const searchInput = $('#searchInput') as HTMLInputElement | null;
  searchInput?.addEventListener('input', (e: Event) => {
    state.search = (e.target as HTMLInputElement).value;
    renderCatalogList();
  });
  searchInput?.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    const first = $('#catalogList .cat-item:not(.maxed)') as HTMLElement | null;
    if (first?.dataset.add) {
      e.preventDefault();
      // Click-to-place (#70/#72): Enter starts placing the top match at its suggested slot (focus moves to the hint
      // bar, arrow keys move it), Enter again places it; Shift+Enter adds immediately.
      appBus.emit('placement:request', {
        id: first.dataset.add, quick: e.shiftKey, repeatConfirms: true, input: 'keyboard', mobile: isCompactViewport()
      });
    } else if (first?.dataset.obCard) {
      e.preventDefault();
      toggleOnboardComponent(first.dataset.obCard);
    }
  });

  const projInp = $('#projectNameInput') as HTMLInputElement | null;
  projInp?.addEventListener('input', (e: Event) => {
    state.projectName = (e.target as HTMLInputElement).value;
    syncProjectNameUI();
    renderSketchCode(computeDipStates());
  });

  const presetSel = $('#presetSelect') as HTMLSelectElement | null;
  presetSel?.addEventListener('change', (e: Event) => {
    const sel = e.target as HTMLSelectElement;
    if (sel.value) void loadPreset(sel.value);
    sel.value = '';
  });

  ($('#boardSelect') as HTMLSelectElement | null)?.addEventListener('change', (e: Event) => {
    const val = (e.target as HTMLSelectElement).value;
    if (val) void deps.switchBoard(val);
  });

  ($('#codeProfileSelect') as HTMLSelectElement | null)?.addEventListener('change', (e: Event) => {
    state.codeProfile = normalizeCodeProfile((e.target as HTMLSelectElement).value, getActiveBoard());
    renderSketchCode(computeDipStates());
    scheduleAutoSave();
  });

  ($('#btnCarrierToggle') as HTMLElement | null)?.addEventListener('click', () => {
    const board = getActiveBoard();
    if (!board.carrier) return;
    pushUndoState();
    state.carrierEnabled = !state.carrierEnabled;
    setActiveCarrierEnabled(state.carrierEnabled);
    deps.syncCarrierVisuals();
    syncCarrierToggleUI();
    deps.resetViewFit();
    deps.recomputeAndRender();
    showToast(state.carrierEnabled ? t('toast.carrierOn') : t('toast.carrierOff'));
  });

  ($('#btnNewDesign') as HTMLElement | null)?.addEventListener('click', () => {
    closeProjectMenu();
    resetToNewDesign();
  });

  const switchAutoSave = (next: boolean): void => {
    setAutoSaveEnabled(next);
    if (next) {
      scheduleAutoSave(true);
      showToast(t('toast.autoSaveEnabled'));
    } else {
      clearAutoSaveDraft();
      showToast(t('toast.autoSaveDisabled'));
    }
  };
  appBus.on('ui:setAutoSave', ({ enabled }) => {
    if (enabled !== !!state.autoSaveEnabled) switchAutoSave(enabled);
  });

  const switchTheme = (): void => {
    const next = toggleTheme();
    showToast(next === 'light' ? t('toast.themeLight') : t('toast.themeDark'));
    deps.renderDockedComponentsAndWires();
    refreshOpenBlockInfoSafe();
  };
  ($('#btnThemeToggle') as HTMLElement | null)?.addEventListener('click', switchTheme);
  appBus.on('ui:setTheme', ({ theme }) => {
    if (theme !== state.theme) switchTheme();
  });

  ($('#btnUndo') as HTMLElement | null)?.addEventListener('click', () => { void performUndo(); });
  ($('#btnRedo') as HTMLElement | null)?.addEventListener('click', () => { void performRedo(); });
  ($('#btnShareLink') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); void shareConfigLink(); });
  ($('#btnSaveProject') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); void saveProjectFile(); });
  ($('#btnLoadProject') as HTMLElement | null)?.addEventListener('click', () => {
    closeProjectMenu();
    ($('#projectFileInput') as HTMLInputElement | null)?.click();
  });

  ($('#projectFileInput') as HTMLInputElement | null)?.addEventListener('change', async (e: Event) => {
    const inp = e.target as HTMLInputElement;
    const file = inp.files?.[0];
    inp.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      await applyProjectDocument(JSON.parse(text), true);
      showToast(t('toast.loadedFile', { file: file.name }));
    } catch (err) {
      console.error(err);
      showToast(t('toast.loadError'));
    }
  });

  ($('#btnPrintStop') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); deps.openPrintStopSheet(); });
  ($('#btnProjectCharter') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); void deps.openProjectCharterLazy(); });
  ($('#btnPrintTabLab') as HTMLElement | null)?.addEventListener('click', () => deps.openPrintStopSheet());
  ($('#btnPrintTabCharter') as HTMLElement | null)?.addEventListener('click', () => { void deps.openProjectCharterLazy(); });
  ($('#btnPrintShareLink') as HTMLElement | null)?.addEventListener('click', () => { void shareConfigLink(); });
  ($('#btnDoPrint') as HTMLElement | null)?.addEventListener('click', () => window.print());
  ($('#btnClosePrintModal') as HTMLElement | null)?.addEventListener('click', () => {
    ($('#printModal') as HTMLElement | null)?.classList.add('hidden');
  });
  ($('#printModal') as HTMLElement | null)?.addEventListener('click', (e: MouseEvent) => {
    const modal = $('#printModal') as HTMLElement | null;
    if (e.target === modal) modal?.classList.add('hidden');
  });

  const hudOptBtn = $('#btnHudOptions') as HTMLElement | null;
  const hudOptPop = $('#hudOptionsPopover') as HTMLElement | null;
  if (hudOptBtn && hudOptPop) {
    hudOptBtn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      closeShortcutsHelp();
      const willOpen = hudOptPop.classList.contains('hidden');
      hudOptPop.classList.toggle('hidden', !willOpen);
      hudOptBtn.setAttribute('aria-expanded', String(willOpen));
    });
    document.addEventListener('click', (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && !hudOptPop.contains(target) && target !== hudOptBtn) closeHudOptions();
    });
  }

  ($('#btnPinLegendToggle') as HTMLElement | null)?.addEventListener('click', (e: MouseEvent) => {
    e.stopPropagation();
    state.pinLegendCollapsed = !state.pinLegendCollapsed;
    applyPinLegendState();
    saveLayoutPrefs();
  });

  ($('#btnWireMode') as HTMLElement | null)?.addEventListener('click', () => {
    state.wireMode = state.wireMode === 'smart' ? 'curved' : 'smart';
    syncWorkbenchToggles();
    showToast(state.wireMode === 'smart' ? t('toast.wireSmart') : t('toast.wireCurved'));
    deps.renderDockedComponentsAndWires();
  });
  ($('#btnSnapGrid') as HTMLElement | null)?.addEventListener('click', () => {
    state.snapToGrid = !state.snapToGrid;
    syncWorkbenchToggles();
    showToast(state.snapToGrid ? t('toast.gridOn') : t('toast.gridOff'));
  });
  ($('#btnAutoLayout') as HTMLElement | null)?.addEventListener('click', () => closeHudOptions());
  ($('#btnResetPositions') as HTMLElement | null)?.addEventListener('click', () => closeHudOptions());

  // Bidirectional Code <-> PCB Hardware Hover Highlighting
  const codeOut = $('#codeOutput') as HTMLElement | null;
  if (codeOut) {
    codeOut.addEventListener('mouseover', (e: MouseEvent) => {
      const line = (e.target as HTMLElement | null)?.closest<HTMLElement>('.code-line[data-hw-id]');
      deps.setHwHover(line?.dataset.hwId || null);
    });
    codeOut.addEventListener('mouseleave', () => deps.setHwHover(null));
    codeOut.addEventListener('click', (e: MouseEvent) => {
      const line = (e.target as HTMLElement | null)?.closest<HTMLElement>('.code-line[data-hw-id]');
      const hwId = line?.dataset.hwId;
      if (!hwId) return;
      if (hwId.startsWith('onboard_')) {
        deps.flashTarget({ onboardId: hwId });
      } else if (hwId.startsWith('board_')) {
        deps.flashTarget({ boardAnchorId: hwId });
      } else {
        state.focusedId = hwId;
        deps.recomputeAndRender();
        deps.flashTarget({ instanceId: hwId, panIfOffscreen: true });
      }
    });
  }

  const helpBtn = $('#btnShortcutsHelp') as HTMLElement | null;
  const helpPop = $('#shortcutsPopover') as HTMLElement | null;
  if (helpBtn && helpPop) {
    helpBtn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      closeHudOptions();
      const willOpen = helpPop.classList.contains('hidden');
      helpPop.classList.toggle('hidden', !willOpen);
      helpBtn.setAttribute('aria-expanded', String(willOpen));
    });
    document.addEventListener('click', (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && !helpPop.contains(target) && target !== helpBtn) closeShortcutsHelp();
    });
  }

  document.querySelectorAll<HTMLElement>('#codeJumpBar [data-jump-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.jumpTarget;
      const lineEl = $(`#codeOutput .code-line[data-jump="${target}"]`) as HTMLElement | null;
      if (lineEl) {
        lineEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        lineEl.classList.add('is-jump-flash');
        setTimeout(() => lineEl.classList.remove('is-jump-flash'), 1100);
      }
    });
  });

  document.querySelectorAll<HTMLElement>('.grp-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (isCatalogGroupMode(btn.dataset.groupMode)) {
        state.groupMode = btn.dataset.groupMode;
      }
      state.category = 'All';
      renderCategoryTabs();
      renderCatalogList();
    });
  });

  ($('#btnOledMode') as HTMLElement | null)?.addEventListener('click', () => {
    const modeOb = getActiveBoard().onboardPeripherals.find((o) => o.modeVariants?.length && state.onboard[o.id]);
    if (!modeOb) return;
    const nextId = getNextOnboardVariantId(modeOb, state.onboardVariants);
    if (!nextId) return;
    pushUndoState();
    state.onboardVariants[modeOb.id] = nextId;
    const nextVariant = getActiveOnboardVariant(modeOb, state.onboardVariants);
    showToast(nextVariant?.isLowMemory ? t('toast.oledPaged') : t('toast.oledFull'));
    deps.recomputeAndRender();
  });

  const closeInfoModal = (): void => {
    state.openInfoCompId = null;
    ($('#compInfoModal') as HTMLElement | null)?.classList.add('hidden');
  };
  ($('#btnCloseInfoModal') as HTMLElement | null)?.addEventListener('click', closeInfoModal);
  ($('#compInfoModal') as HTMLElement | null)?.addEventListener('click', (e: MouseEvent) => {
    if (e.target === $('#compInfoModal')) closeInfoModal();
  });
  ($('#btnInfoAddComp') as HTMLElement | null)?.addEventListener('click', (e: MouseEvent) => {
    const cid = ($('#btnInfoAddComp') as HTMLElement | null)?.dataset.compId;
    if (!cid) return;
    closeInfoModal();
    if (cid.startsWith('onboard_')) {
      toggleOnboardComponent(cid);
    } else {
      appBus.emit('placement:request', { id: cid, quick: e.shiftKey, input: placementInputFor(e), mobile: isCompactViewport() });
    }
  });

  const projMenuBtn = $('#btnProjectMenu') as HTMLElement | null;
  const projMenuPop = $('#projectMenuPopover') as HTMLElement | null;
  if (projMenuBtn && projMenuPop) {
    projMenuBtn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      closeLanguageMenu();
      const isOpen = projMenuPop.classList.toggle('open');
      projMenuBtn.setAttribute('aria-expanded', String(isOpen));
    });
    document.addEventListener('click', (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && !projMenuPop.contains(target) && target !== projMenuBtn) closeProjectMenu();
    });
  }

  bindGlobalShortcuts({
    closeInfoModal,
    closeSettingsModal: deps.closeSettingsModal,
    setHoveredNet: deps.setHoveredNet,
    setHwHover: deps.setHwHover,
    recomputeAndRender: deps.recomputeAndRender,
    quickRotateComponent: deps.quickRotateComponent
  });

  ($('#btnExportDiagram') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); deps.exportMasterSvg(); });
  ($('#btnSvgLibrary') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); deps.openSvgLibrary(); });
  ($('#btnCloseModal') as HTMLElement | null)?.addEventListener('click', () => {
    ($('#svgModal') as HTMLElement | null)?.classList.add('hidden');
  });
  ($('#svgModal') as HTMLElement | null)?.addEventListener('click', (e: MouseEvent) => {
    const modal = $('#svgModal') as HTMLElement | null;
    if (e.target === modal) modal?.classList.add('hidden');
  });
  ($('#btnOpenSettings') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); deps.openSettingsModal(); });
  ($('#btnCloseSettingsModal') as HTMLElement | null)?.addEventListener('click', () => deps.closeSettingsModal());
  ($('#settingsModal') as HTMLElement | null)?.addEventListener('click', (e: MouseEvent) => {
    if (e.target === $('#settingsModal')) deps.closeSettingsModal();
  });
  ($('#btnOpenAbout') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); deps.openAboutModal(); });
  ($('#btnCloseAboutModal') as HTMLElement | null)?.addEventListener('click', () => {
    ($('#aboutModal') as HTMLElement | null)?.classList.add('hidden');
  });
  ($('#aboutModal') as HTMLElement | null)?.addEventListener('click', (e: MouseEvent) => {
    const modal = $('#aboutModal') as HTMLElement | null;
    if (e.target === modal) modal?.classList.add('hidden');
  });

  ($('#btnCopyCode') as HTMLElement | null)?.addEventListener('click', async () => {
    const copyBtn = $('#btnCopyCode') as HTMLElement | null;
    const codeText = state.latestSketch || ($('#codeOutput code') as HTMLElement | null)?.textContent || '';
    await navigator.clipboard.writeText(codeText);
    if (copyBtn) {
      copyBtn.textContent = t('inspector.copied');
      setTimeout(() => { copyBtn.textContent = t('inspector.copyCode'); }, 1300);
    }
  });
  ($('#btnDownloadIno') as HTMLElement | null)?.addEventListener('click', () => {
    const codeText = state.latestSketch || ($('#codeOutput code') as HTMLElement | null)?.textContent || '';
    const blob = new Blob([codeText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = getSketchDownloadFilename(getProjectSlug(`${getActiveBoard().id}_init`), state.codeProfile, getActiveBoard());
    a.click();
    URL.revokeObjectURL(url);
  });
  ($('#btnCodeToDevice') as HTMLElement | null)?.addEventListener('click', () => {
    void activateWorkspace('device');
  });

  document.querySelectorAll<HTMLElement>('.itab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll<HTMLElement>('.itab').forEach((tb) => tb.classList.remove('active'));
      document.querySelectorAll<HTMLElement>('.tab-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      if (tab.dataset.tab) ($('#' + tab.dataset.tab) as HTMLElement | null)?.classList.add('active');
    });
  });

  ($('#masterSvg') as HTMLElement | null)?.addEventListener('click', (e: MouseEvent) => {
    const el = e.target as HTMLElement | null;
    if (
      state.suppressClick ||
      el?.closest('.comp-card-svg') ||
      el?.closest('.wire-drag-handle') ||
      el?.closest('[data-dip]') ||
      el?.closest('.ob-pcb-hit')
    ) {
      return;
    }
    if (state.focusedId) {
      state.focusedId = null;
      deps.recomputeAndRender();
    }
  });

  document.querySelectorAll<HTMLElement>('.mnav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.mview;
      if (!view) return;
      // #81: the bottom nav switches Hardware panels only, so leave Device/Shield/Program first (no dead end).
      if (getActiveWorkspace() !== 'hardware') void activateWorkspace('hardware');
      setMobileView(view);
    });
  });

  const menuBtn = $('#btnMobileMenu') as HTMLElement | null;
  const menuBox = $('#topbarActions') as HTMLElement | null;
  if (menuBtn && menuBox) {
    menuBtn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const isOpen = menuBox.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', String(isOpen));
    });
    menuBox.addEventListener('click', (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest('.lang-menu-wrap') || el?.closest('#btnProjectMenu')) return;
      closeMobileMenu();
    });
    document.addEventListener('click', (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && !menuBox.contains(target) && target !== menuBtn) closeMobileMenu();
    });
  }

  window.addEventListener('resize', () => {
    deps.applyViewBox();
  });
}
