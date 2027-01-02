// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Global Hardware Workbench DOM Event & Keyboard Shortcut Bindings
import type { FlashTargetOptions } from '../types';
import { boardOf, getActiveOnboardVariant, getNextOnboardVariantId } from '../boards';
import { getSketchDownloadFilename } from '../core/code-profiles';
import { state } from '../store/state';
import { getProjectSlug } from '../core/project-name';
import { t } from '../i18n/index';
import { appBus } from '../store';
import {
  loadPreset, openProject, resetToNewDesign, setCarrierEnabled, setCodeProfile, setOnboardVariant, setPowerRailMode, setProjectName, setViewSetting,
  toggleOnboardComponent
} from '../store/project';
import { activateWorkspace } from '../workspaces';
import { uiSessionStore } from '../store/ui-session';
import { isAutoSaveEnabled, setAutoSaveEnabled, togglePinLegend, toggleTheme } from './chrome-prefs';
import { chooseBoard } from './board-switcher';
import { $, showToast } from './dom-utils';
import { clearDraft, writeDraft } from './draft';
import { redoStep, undoStep } from './history';
import { groupCatalogBy, searchCatalog } from './inspector';
import { closeLanguageMenu } from './language-switcher';
import { closeDialog } from './layout/dialog';
import { hasTouchPointer, isMobileShell } from './layout/viewport';
import { closeInfoDialog } from './modals';
import { NOT_OPENED, announceOutcomes, describeOpenProblem } from './open-outcome';
import { saveProjectFile, shareProjectLink } from './project-actions';
import { bindGlobalShortcuts } from './shortcuts';
import {
  closeHudOptions, closeMobileMenu, closeProjectMenu, closeShortcutsHelp, toggleMobileMenu
} from './topbar-chrome';
import { selectOnCanvas } from './workbench/canvas-selection';
import { placementInputFor } from './workbench/placement/input';

export interface AppEventDeps {
  openPrintStopSheet: () => void;
  openProjectCharterLazy: () => Promise<void>;
  openSvgLibrary: () => void;
  openAboutModal: () => void;
  openSettingsModal: () => void;
  closeSettingsModal: () => void;
  exportMasterSvg: () => void;
  applyViewBox: () => void;
  setHoveredNet: (netId: string | null) => void;
  setHwHover: (hwId: string | null) => void;
  flashTarget: (opts: FlashTargetOptions) => void;
}

/** Close button and backdrop of a dialog; Escape is in shortcuts.ts. */
function bindDialogClosers(dialog: string, button: string, close = (): void => closeDialog($(dialog))): void {
  $(button)?.addEventListener('click', () => close());
  $(dialog)?.addEventListener('click', (e: MouseEvent) => { if (e.target === e.currentTarget) close(); });
}

const getSketch = (): string => appBus.invoke('codegen:getSketch') ?? '';

export function bindUIEvents(deps: AppEventDeps): void {
  const searchInput = $('#searchInput') as HTMLInputElement | null;
  searchInput?.addEventListener('input', () => searchCatalog(searchInput.value));
  searchInput?.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    const first = $('#catalogList .cat-item:not(.maxed)') as HTMLElement | null;
    if (first?.dataset.add) {
      e.preventDefault();
      // Click-to-place (#70/#72): Enter starts placing the top match at its suggested slot (focus moves to the hint
      // bar, arrow keys move it), Enter again places it; Shift+Enter adds immediately.
      appBus.emit('placement:request', {
        id: first.dataset.add, quick: e.shiftKey, repeatConfirms: true, input: 'keyboard', mobile: isMobileShell()
      });
    } else if (first?.dataset.obCard) {
      e.preventDefault();
      toggleOnboardComponent(first.dataset.obCard);
    }
  });

  const projInp = $('#projectNameInput') as HTMLInputElement | null;
  projInp?.addEventListener('input', () => setProjectName(projInp.value));

  const presetSel = $('#presetSelect') as HTMLSelectElement | null;
  presetSel?.addEventListener('change', (e: Event) => {
    const sel = e.target as HTMLSelectElement;
    if (sel.value) void loadPreset(sel.value);
    sel.value = '';
  });

  ($('#boardSelect') as HTMLSelectElement | null)?.addEventListener('change', (e: Event) => {
    const val = (e.target as HTMLSelectElement).value;
    if (val) void chooseBoard(val);
  });

  ($('#codeProfileSelect') as HTMLSelectElement | null)?.addEventListener('change', (e: Event) => {
    setCodeProfile((e.target as HTMLSelectElement).value);
  });

  ($('#btnCarrierToggle') as HTMLElement | null)?.addEventListener('click', () => {
    if (!boardOf(state).carrier) return;
    setCarrierEnabled(!state.carrierEnabled);
    showToast(state.carrierEnabled ? t('toast.carrierOn') : t('toast.carrierOff'));
  });

  ($('#btnNewDesign') as HTMLElement | null)?.addEventListener('click', () => {
    closeProjectMenu();
    resetToNewDesign();
  });

  const switchAutoSave = (next: boolean): void => {
    setAutoSaveEnabled(next);
    if (next) {
      writeDraft();
      showToast(t('toast.autoSaveEnabled'));
    } else {
      clearDraft();
      showToast(t('toast.autoSaveDisabled'));
    }
  };
  appBus.on('ui:setAutoSave', ({ enabled }) => {
    if (enabled !== isAutoSaveEnabled()) switchAutoSave(enabled);
  });

  const switchTheme = (): void => {
    showToast(toggleTheme() === 'light' ? t('toast.themeLight') : t('toast.themeDark'));
  };
  ($('#btnThemeToggle') as HTMLElement | null)?.addEventListener('click', switchTheme);
  appBus.on('ui:setTheme', ({ theme }) => {
    if (theme !== uiSessionStore.get().theme) switchTheme();
  });

  ($('#btnUndo') as HTMLElement | null)?.addEventListener('click', undoStep);
  ($('#btnRedo') as HTMLElement | null)?.addEventListener('click', redoStep);
  ($('#btnShareLink') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); void shareProjectLink(); });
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
    const opened = t('toast.loadedFile', { file: file.name });
    try {
      announceOutcomes([{ ...await openProject(JSON.parse(await file.text())), opened }]);
    } catch (err) {
      console.error(err);
      announceOutcomes([{ ...NOT_OPENED, opened, problem: describeOpenProblem(err, 'open.fileFailed', { file: file.name }) }]);
    }
  });

  ($('#btnPrintStop') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); deps.openPrintStopSheet(); });
  ($('#btnProjectCharter') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); void deps.openProjectCharterLazy(); });
  ($('#btnPrintTabLab') as HTMLElement | null)?.addEventListener('click', () => deps.openPrintStopSheet());
  ($('#btnPrintTabCharter') as HTMLElement | null)?.addEventListener('click', () => { void deps.openProjectCharterLazy(); });
  ($('#btnPrintShareLink') as HTMLElement | null)?.addEventListener('click', () => { void shareProjectLink(); });
  ($('#btnDoPrint') as HTMLElement | null)?.addEventListener('click', () => window.print());
  bindDialogClosers('#printModal', '#btnClosePrintModal');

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
    togglePinLegend();
  });

  ($('#btnWireMode') as HTMLElement | null)?.addEventListener('click', () => {
    setViewSetting('wireMode', state.wireMode === 'smart' ? 'curved' : 'smart');
    showToast(state.wireMode === 'smart' ? t('toast.wireSmart') : t('toast.wireCurved'));
  });
  ($('#btnSnapGrid') as HTMLElement | null)?.addEventListener('click', () => {
    setViewSetting('snapToGrid', !state.snapToGrid);
    showToast(state.snapToGrid ? t('toast.gridOn') : t('toast.gridOff'));
  });
  ($('#btnPowerRailMode') as HTMLElement | null)?.addEventListener('click', () => {
    setPowerRailMode(state.powerRailMode === 'rail' ? 'smart' : 'rail');
  });
  ($('#btnAutoLayout') as HTMLElement | null)?.addEventListener('click', () => closeHudOptions());
  ($('#btnResetPositions') as HTMLElement | null)?.addEventListener('click', () => closeHudOptions());

  // Bidirectional Code <-> PCB Hardware Hover Highlighting
  const codeOut = $('#codeOutput') as HTMLElement | null;
  if (codeOut) {
    // Mouse and pen; a tap flashes the target instead (click below)
    codeOut.addEventListener('pointerover', (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const line = (e.target as HTMLElement | null)?.closest<HTMLElement>('.code-line[data-hw-id]');
      deps.setHwHover(line?.dataset.hwId || null);
    });
    codeOut.addEventListener('pointerleave', () => deps.setHwHover(null));
    codeOut.addEventListener('click', (e: MouseEvent) => {
      const line = (e.target as HTMLElement | null)?.closest<HTMLElement>('.code-line[data-hw-id]');
      const hwId = line?.dataset.hwId;
      if (!hwId) return;
      if (hwId.startsWith('onboard_')) {
        deps.flashTarget({ onboardId: hwId });
      } else if (hwId.startsWith('board_')) {
        deps.flashTarget({ boardAnchorId: hwId });
      } else {
        selectOnCanvas({ kind: 'module', instanceId: hwId });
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
      // Touch gestures (#95) only where there is a touch screen; it may be plugged in later
      $('#touchHelp')?.classList.toggle('hidden', !hasTouchPointer());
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
      const { groupMode } = btn.dataset;
      if (groupMode === 'topic' || groupMode === 'bus') groupCatalogBy(groupMode);
    });
  });

  ($('#btnOledMode') as HTMLElement | null)?.addEventListener('click', () => {
    const modeOb = boardOf(state).onboardPeripherals.find((o) => o.modeVariants?.length && state.onboard[o.id]);
    if (!modeOb) return;
    const nextId = getNextOnboardVariantId(modeOb, state.onboardVariants);
    if (!nextId) return;
    setOnboardVariant(modeOb.id, nextId);
    const nextVariant = getActiveOnboardVariant(modeOb, state.onboardVariants);
    showToast(nextVariant?.isLowMemory ? t('toast.oledPaged') : t('toast.oledFull'));
  });

  bindDialogClosers('#compInfoModal', '#btnCloseInfoModal', closeInfoDialog);
  ($('#btnInfoAddComp') as HTMLElement | null)?.addEventListener('click', (e: MouseEvent) => {
    const cid = ($('#btnInfoAddComp') as HTMLElement | null)?.dataset.compId;
    if (!cid) return;
    if (cid.startsWith('onboard_')) {
      toggleOnboardComponent(cid);
    } else {
      appBus.emit('placement:request', { id: cid, quick: e.shiftKey, input: placementInputFor(e), mobile: isMobileShell() });
    }
    closeInfoDialog(); // last: the focus goes back to a button that the change has just drawn again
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
    closeInfoModal: closeInfoDialog,
    closeSettingsModal: deps.closeSettingsModal,
    setHoveredNet: deps.setHoveredNet,
    setHwHover: deps.setHwHover
  });

  ($('#btnExportDiagram') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); deps.exportMasterSvg(); });
  ($('#btnSvgLibrary') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); deps.openSvgLibrary(); });
  bindDialogClosers('#svgModal', '#btnCloseModal');
  ($('#btnOpenSettings') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); deps.openSettingsModal(); });
  bindDialogClosers('#settingsModal', '#btnCloseSettingsModal', deps.closeSettingsModal);
  ($('#btnOpenAbout') as HTMLElement | null)?.addEventListener('click', () => { closeProjectMenu(); deps.openAboutModal(); });
  bindDialogClosers('#aboutModal', '#btnCloseAboutModal');

  ($('#btnCopyCode') as HTMLElement | null)?.addEventListener('click', async () => {
    const copyBtn = $('#btnCopyCode') as HTMLElement | null;
    await navigator.clipboard.writeText(getSketch());
    if (copyBtn) {
      copyBtn.textContent = t('inspector.copied');
      setTimeout(() => { copyBtn.textContent = t('inspector.copyCode'); }, 1300);
    }
  });
  ($('#btnDownloadIno') as HTMLElement | null)?.addEventListener('click', () => {
    const blob = new Blob([getSketch()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = getSketchDownloadFilename(getProjectSlug(state, `${state.boardId}_init`), state.codeProfile, boardOf(state));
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

  const menuBtn = $('#btnMobileMenu') as HTMLElement | null;
  const menuBox = $('#topbarActions') as HTMLElement | null;
  if (menuBtn && menuBox) {
    menuBtn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      toggleMobileMenu();
    });
    menuBox.addEventListener('click', (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest('.lang-menu-wrap, #btnProjectMenu, #topbarNameSlot')) return;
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
