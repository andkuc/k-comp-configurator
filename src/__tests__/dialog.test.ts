// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #131 Dialogs take the keyboard focus, keep it and give it back: every dialog of index.html through its real trigger, close
// button, backdrop and Escape, plus the shared layer (redrawn content, menus that closed, two layers, a view that is gone).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeDipStates } from '../core/hardware';
import { state } from '../core/state';
import { appBus } from '../store/bus';
import { bindUIEvents, type AppEventDeps } from '../ui/app-events';
import { bindCodeBlocksEvents } from '../ui/code-blocks-panel';
import { showToast } from '../ui/dom-utils';
import { renderCatalogList } from '../ui/inspector';
import { renderOnboardBar } from '../ui/inspector/onboard-strip';
import { closeDialog, holdTrigger, openDialog } from '../ui/layout/dialog';
import { closeSheet, openSheet } from '../ui/layout/sheet';
import { openBlockInfoLazy, openBlocksOverviewLazy, openLabSheetLazy, openProjectCharterLazy } from '../ui/lazy-modals';
import {
  closeSettingsModal, openAboutModal, openComponentInfo, openSettingsModal, openSvgLibrary
} from '../ui/modals';
import { activateWorkspace, initWorkspaceShell } from '../workspaces';
import { cascade, cssRules, declarations } from './helpers/css-cascade';
import { resetArchEnv } from './helpers/test-env';

/** The guide and the charter import their chunk on the first call. */
const LAZY_LOAD_MS = 10_000;
const $ = (sel: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(sel);
  if (!el) throw new Error(`missing: ${sel}`);
  return el;
};
const active = (): Element | null => document.activeElement;
const isOpen = (sel: string): boolean => !$(sel).classList.contains('hidden');
const inertCount = (): number => document.querySelectorAll('[inert]').length;
/** Mutation observer and `queueMicrotask`. */
const settle = (): Promise<void> => new Promise((done) => { setTimeout(done, 0); });

function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  (active() ?? document.body).dispatchEvent(ev);
  return ev;
}
/** Enter on a focused button. */
function activate(sel: string): HTMLElement {
  const el = $(sel);
  el.focus();
  expect(active(), sel).toBe(el);
  el.click();
  return el;
}

/** What the CSS hides and jsdom does not know. Below 1024 px the ⋯ menu holds the project menu. */
const HIDDEN = { desktop: '#projectMenuPopover:not(.open), #btnMobileMenu, .hidden', compact: '#topbarActions:not(.open), .hidden' };
let hiddenNow = HIDDEN.desktop;

const pageHtml = ((): string => {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
  return html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '');
})();
function drawPage(): void {
  renderCatalogList();
  renderOnboardBar(computeDipStates());
}

interface DialogCase {
  name: string;
  root: string;
  close: string;
  /** Opens it; returns the selector that must have the focus after closing. */
  open: () => string;
}
const viaMenu = (item: string) => (): string => {
  activate('#btnProjectMenu');
  activate(item);
  return '#btnProjectMenu';
};
const direct = (trigger: string) => (): string => {
  activate(trigger);
  return trigger;
};
const DIALOGS: DialogCase[] = [
  { name: 'settings', root: '#settingsModal', close: '#btnCloseSettingsModal', open: viaMenu('#btnOpenSettings') },
  { name: 'about', root: '#aboutModal', close: '#btnCloseAboutModal', open: viaMenu('#btnOpenAbout') },
  { name: 'lab sheet', root: '#printModal', close: '#btnClosePrintModal', open: viaMenu('#btnPrintStop') },
  { name: 'project charter', root: '#printModal', close: '#btnClosePrintModal', open: viaMenu('#btnProjectCharter') },
  { name: 'SVG library', root: '#svgModal', close: '#btnCloseModal', open: viaMenu('#btnSvgLibrary') },
  { name: 'component info', root: '#compInfoModal', close: '#btnCloseInfoModal', open: direct('.cat-info-btn[data-info="ds18b20"]') },
  { name: 'onboard info', root: '#compInfoModal', close: '#btnCloseInfoModal', open: direct('[data-ob-info="onboard_oled"]') },
  { name: 'technique guide', root: '#blockInfoModal', close: '#btnCloseBlockModal', open: direct('#btnToggleBlocksDrawer') }
];
const byName = (name: string): DialogCase => DIALOGS.find((d) => d.name === name)!;
async function opened(d: DialogCase): Promise<string> {
  const back = d.open();
  await vi.waitFor(() => expect(isOpen(d.root), d.name).toBe(true), { timeout: LAZY_LOAD_MS });
  return back;
}

beforeAll(() => {
  const noop = (): void => {};
  HTMLElement.prototype.checkVisibility = function (this: HTMLElement): boolean { return !this.closest(hiddenNow); };
  resetArchEnv('kcomp-v2');
  // The document listeners cannot be removed again, so the page is drawn and bound once.
  document.body.innerHTML = pageHtml;
  bindUIEvents({
    recomputeAndRender: drawPage, switchBoard: async () => {}, openPrintStopSheet: () => void openLabSheetLazy(), openProjectCharterLazy, openSvgLibrary,
    openAboutModal, openSettingsModal, closeSettingsModal, exportMasterSvg: noop, quickRotateComponent: noop,
    syncCarrierVisuals: noop, renderDockedComponentsAndWires: noop, resetViewFit: noop, applyViewBox: noop, setHoveredNet: noop,
    setHwHover: noop, flashTarget: noop
  } satisfies AppEventDeps);
  bindCodeBlocksEvents();
  // As main.ts does
  appBus.on('modal:openComponentInfo', ({ compId }) => openComponentInfo(compId));
  appBus.on('modal:openBlockInfo', ({ type }) => openBlockInfoLazy(type));
  appBus.on('modal:openBlocksOverview', () => openBlocksOverviewLazy());
  appBus.on('modal:openSettings', ({ section }) => openSettingsModal(section));
  appBus.on('workspace:recompute', drawPage);
});
afterAll(() => {
  delete (HTMLElement.prototype as Partial<HTMLElement>).checkVisibility;
});
beforeEach(() => {
  hiddenNow = HIDDEN.desktop;
  state.focusedId = null;
  drawPage();
  (active() as HTMLElement | null)?.blur();
});
afterEach(async () => {
  closeSheet();
  press('Escape');
  await settle();
  expect(inertCount(), 'the page is free again').toBe(0);
});

describe('#131 every dialog', () => {
  it('is covered by the cases below', () => {
    const inPage = Array.from(document.querySelectorAll('[aria-modal="true"]')).map((el) => `#${el.id}`);
    expect([...new Set(DIALOGS.map((d) => d.root))].sort()).toEqual(inPage.sort());
    for (const root of inPage) {
      const label = $(root).getAttribute('aria-labelledby');
      expect(label && document.getElementById(label)?.textContent?.trim(), `${root} has a name`).toBeTruthy();
    }
  });

  it.each(DIALOGS)('$name: the focus moves in and Tab stays in', async (d) => {
    await opened(d);
    const root = $(d.root);
    expect(root.contains(active()), 'focus inside').toBe(true);
    expect(root.closest('[inert]')).toBeNull();
    expect($('main').closest('[inert]'), 'the page is out of reach').not.toBeNull();

    const first = $(d.close).closest('.modal-head')!.querySelector<HTMLElement>('button')!;
    first.focus();
    expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    const last = active() as HTMLElement;
    expect(last).not.toBe(first);
    expect(root.contains(last), 'Shift+Tab goes round').toBe(true);
    expect(press('Tab').defaultPrevented).toBe(true);
    expect(active(), 'Tab goes round').toBe(first);
    last.blur();
    press('Tab');
    expect(active(), 'Tab from nowhere comes back in').toBe(first);
  }, LAZY_LOAD_MS);

  it.each(DIALOGS)('$name: close button, backdrop and Escape give the focus back', async (d) => {
    const ways: Array<[string, () => void]> = [
      ['close button', () => activate(d.close)],
      ['backdrop', () => $(d.root).click()],
      ['Escape', () => { press('Escape'); }]
    ];
    for (const [way, close] of ways) {
      const back = await opened(d);
      close();
      await vi.waitFor(() => expect(isOpen(d.root), way).toBe(false));
      expect(active(), way).toBe($(back));
      expect(inertCount(), way).toBe(0);
    }
  }, LAZY_LOAD_MS);

  it('a click inside is none on the backdrop', async () => {
    await opened(byName('about'));
    $('#aboutModalTitle').click();
    expect(isOpen('#aboutModal')).toBe(true);
  });
});

describe('#131 focus return', () => {
  it.each(['settings', 'project charter'])('%s from the ⋯ menu goes back to its button, the entry is hidden again', async (name) => {
    hiddenNow = HIDDEN.compact;
    const d = byName(name);
    $('#btnMobileMenu').click();
    activate(name === 'settings' ? '#btnOpenSettings' : '#btnProjectCharter');
    expect($('#topbarActions').classList.contains('open'), 'the menu closed').toBe(false);
    await vi.waitFor(() => expect(isOpen(d.root)).toBe(true), { timeout: LAZY_LOAD_MS });
    activate(d.close);
    expect(active()).toBe($('#btnMobileMenu'));
  }, LAZY_LOAD_MS);

  it('finds a trigger that was drawn again meanwhile', async () => {
    const d = byName('component info');
    const back = await opened(d);
    const old = $(back);
    renderCatalogList();
    expect(old.isConnected).toBe(false);
    activate(d.close);
    expect(active()).toBe($(back));
  });

  it('Escape with a selected module draws the page first', async () => {
    const back = await opened(byName('component info'));
    const old = $(back);
    state.focusedId = 'ds18b20_1';
    press('Escape');
    expect(state.focusedId).toBeNull();
    expect(old.isConnected).toBe(false);
    expect(active()).toBe($(back));
  });

  it('switching an onboard part from its info draws the strip first', async () => {
    const back = await opened(byName('onboard info'));
    const old = $(back);
    const was = state.onboard.onboard_oled;
    activate('#btnInfoAddComp');
    expect(state.onboard.onboard_oled).toBe(!was);
    expect(old.isConnected).toBe(false);
    expect(active()).toBe($(back));
  });

  it('goes on in the page when nobody had the focus (a finger on the drawing)', () => {
    openComponentInfo('ds18b20');
    activate('#btnCloseInfoModal');
    expect(active()).toBe($('main'));
    ($('main') as HTMLElement).blur();
    expect($('main').hasAttribute('tabindex')).toBe(false);
  });

  it('closing a dialog that is not open moves nothing', () => {
    const field = $('#searchInput');
    field.focus();
    closeDialog($('#aboutModal'));
    expect(active()).toBe(field);
  });

  it('remembers the trigger over the time a dialog needs to load', () => {
    activate('#btnProjectMenu');
    const fromTrigger = holdTrigger();
    (active() as HTMLElement).blur();
    fromTrigger(() => openAboutModal());
    activate('#btnCloseAboutModal');
    expect(active()).toBe($('#btnProjectMenu'));
  });
});

describe('#131 content that is drawn again', () => {
  it('settings: the same control has the focus afterwards', async () => {
    await opened(byName('settings'));
    const preset = '[data-settings-preset="beginner"]';
    const old = activate(preset);
    await settle();
    expect(old.isConnected).toBe(false);
    expect(active()).toBe($(preset));
    activate('[data-settings-preset="professional"]');
    await settle();
    expect(active()).toBe($('[data-settings-preset="professional"]'));
  });

  it('guide: filter keeps it, overview to detail and back start at the content, the trigger stays', async () => {
    const back = await opened(byName('technique guide'));
    activate('[data-pguide-group="tier"], [data-pguide-group]:not(.active)');
    await settle();
    expect(active()?.matches('[data-pguide-group]')).toBe(true);
    activate('[data-bguide-open]');
    await settle();
    expect(active()).toBe($('#blockModalBody'));
    activate('#btnBlockBackOverview');
    await settle();
    expect(active(), 'the button is hidden in the overview').toBe($('#blockModalBody'));
    press('Escape');
    await vi.waitFor(() => expect(isOpen('#blockInfoModal')).toBe(false));
    expect(active()).toBe($(back));
  }, LAZY_LOAD_MS);

  it('a field that was left on purpose does not get it back (the keyboard would pop up)', async () => {
    const card = $('#aboutModalBody');
    await opened(byName('about'));
    card.innerHTML = '<input id="field">';
    $('#field').focus();
    $('#field').blur();
    await settle();
    card.innerHTML = '<input id="field">';
    await settle();
    expect(active()).toBe(document.body);
  });
});

describe('#131 two layers', () => {
  it('only the upper dialog can be reached; closing goes back down, Escape closes both', async () => {
    const back = await opened(byName('about'));
    // The action of a toast is the one way to a second dialog; the toast is gone when that one closes.
    const toast = $('#statusToast');
    showToast('x', { actionLabel: 'Settings', onAction: () => appBus.emit('modal:openSettings', { section: 'display' }) });
    expect(toast.closest('[inert]'), 'the toast can still be reached').toBeNull();
    activate('.toast-action-btn');
    expect(toast.classList.contains('hidden')).toBe(true);
    expect($('#settingsModal').contains(active())).toBe(true);
    expect($('#aboutModal').hasAttribute('inert')).toBe(true);
    expect(Number($('#settingsModal').style.zIndex)).toBeGreaterThan(1200);
    activate('#btnCloseSettingsModal');
    expect($('#aboutModal').contains(active())).toBe(true);
    expect($('#aboutModal').hasAttribute('inert')).toBe(false);
    expect($('#settingsModal').style.zIndex).toBe('');

    appBus.emit('modal:openSettings', {});
    press('Escape');
    expect([isOpen('#aboutModal'), isOpen('#settingsModal')]).toEqual([false, false]);
    expect(active()).toBe($(back));
  });

  it('a dialog above a sheet: Escape closes the dialog, then the sheet', () => {
    const trigger = activate('#btnProjectMenu');
    const sheet = openSheet({ title: 'Sheet', closeLabel: 'Close', html: '<button id="inSheet">x</button>', trigger });
    openAboutModal();
    expect($('.sheet').hasAttribute('inert')).toBe(true);
    press('Escape');
    expect(isOpen('#aboutModal')).toBe(false);
    expect(sheet.body.isConnected).toBe(true);
    expect(active()).toBe($('#inSheet'));
    press('Escape');
    expect(sheet.body.isConnected).toBe(false);
    expect(active()).toBe(trigger);
  });

  it('opening an open dialog again keeps the focus and the first trigger', () => {
    activate('#btnProjectMenu');
    openAboutModal();
    const link = $('#btnCloseAboutModal');
    link.focus();
    openDialog($('#aboutModal'), $('#aboutModalBody'));
    expect(active()).toBe(link);
    link.click();
    expect(active()).toBe($('#btnProjectMenu'));
  });
});

describe('#131 flash info in the Device workspace', () => {
  const ROOT = '#devFlashInfoModal';
  beforeAll(async () => {
    initWorkspaceShell();
    await activateWorkspace('device');
    await vi.waitFor(() => $(ROOT), { timeout: LAZY_LOAD_MS });
    $('#btnDevUploadOpts').click();
  }, LAZY_LOAD_MS);

  it('takes the focus, shuts the view around it and gives the focus back', () => {
    for (const close of [() => activate('#btnDevFlashInfoClose'), () => $(ROOT).click(), () => press('Escape')]) {
      const trigger = activate('#btnDevFlashInfo');
      expect($(ROOT).contains(active())).toBe(true);
      expect($(ROOT).closest('[inert]')).toBeNull();
      expect(trigger.closest('[inert]')).not.toBeNull();
      expect($('.topbar').hasAttribute('inert')).toBe(true);
      $('#btnDevFlashInfoCloseX').focus();
      press('Tab', { shiftKey: true });
      expect($(ROOT).contains(active())).toBe(true);
      close();
      expect(isOpen(ROOT)).toBe(false);
      expect(active()).toBe(trigger);
      expect(inertCount()).toBe(0);
    }
  });

  it('frees the page when its workspace goes away', async () => {
    activate('#btnDevFlashInfo');
    expect(inertCount()).toBeGreaterThan(0);
    await activateWorkspace('hardware');
    expect(inertCount()).toBe(0);
  });
});

describe('#131 looks', () => {
  it('the AI drawer lies below sheets and dialogs, which shut it', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/extensions/ai-assistant/ai-assistant.css'), 'utf-8');
    const drawer = cssRules('ai-assistant.css', css).find((r) => r.selector === '.ai-drawer')!;
    const sheet = cascade().find((r) => r.file === '03-mobile.css' && r.selector === '.sheet' && !r.media.length)!;
    expect(Number(declarations(drawer)['z-index'])).toBeLessThan(Number(declarations(sheet)['z-index']));
  });
});
