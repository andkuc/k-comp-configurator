// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #96 Shield workspace below the desktop width: sections of the bottom nav, bar, sheets, touch overlay and the way back to
// 2D after a lost graphics context. The real module in jsdom, sizes from innerWidth.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardById } from '../boards';
import { settingsStore } from '../store';
import { appBus } from '../store/bus';
import { closeSheet } from '../ui/layout/sheet';
import type { WorkspaceContext, WorkspaceModule } from '../workspaces/types';
import { createShieldWorkspaceModule } from '../workspaces/views/shield/index';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { element, valueAt } from './helpers/css-cascade';
import { pointer } from './helpers/shield-touch-env';
import { WINDOW_H, installVisualViewport } from './helpers/visual-viewport';
import { derive, state } from './helpers/project-state';
import { until } from './helpers/waiting';

const viewer = vi.hoisted(() => ({ lost: null as null | (() => void), dispose: vi.fn() }));
vi.mock('../workspaces/views/shield/viewer3d/index', () => ({
  createShield3DViewer: (_slot: HTMLElement, onContextLost: () => void) => {
    viewer.lost = onContextLost;
    return { update() {}, setExplode() {}, setBoards() {}, setCameraPreset() {}, resize() {}, dispose: viewer.dispose };
  }
}));

const originalWidth = window.innerWidth;
const setWidth = (value: number): void => { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value }); };
const q = <T extends HTMLElement = HTMLElement>(sel: string): T | null => document.querySelector<T>(sel);
const click = (sel: string): void => {
  const el = q(sel);
  if (!el) throw new Error(`missing ${sel}`);
  el.click();
};

let mod: WorkspaceModule;
let host: HTMLElement;
let sections: string[];

function open(width: number, section = 'board'): void {
  setWidth(width);
  host = document.createElement('div');
  document.body.appendChild(host);
  mod = createShieldWorkspaceModule();
  sections = [];
  const board = getBoardById('kcomp-v2')!;
  const ctx: WorkspaceContext = {
    getDerived: () => ({ ...derive(), board }),
    getActiveNodeId: () => 'main',
    switchWorkspace: async (id) => id,
    openHardwareCodeTab: () => {},
    setSection: (id) => { sections.push(id); },
    t: (key) => key
  };
  mod.mount(host, ctx);
  mod.onViewportChange!({ size: width < 600 ? 'compact' : width < 1024 ? 'medium' : 'expanded' });
  if (width < 1024) mod.onSectionChange!(section);
}
function placeAt(footprintId: string, at: { x: number; y: number }): void {
  click('[data-toggle-bom]');
  click(`.sheet [data-place-fp="${footprintId}"]`);
  pointer(canvas(), 'pointerdown', at);
  pointer(canvas(), 'pointerup', at);
}
const canvas = (): HTMLCanvasElement => q<HTMLCanvasElement>('.shield-canvas')!;
const view = (): string | undefined => q('.shield-canvas-wrap')!.dataset.shieldView;

beforeEach(() => {
  document.body.innerHTML = '';
  state.shield = null;
  settingsStore.applyPreset('professional');
  for (const [prop, value] of [['clientWidth', 390], ['clientHeight', 600]] as const) {
    Object.defineProperty(HTMLCanvasElement.prototype, prop, { configurable: true, get: () => value });
  }
});
afterEach(() => {
  closeSheet();
  mod.unmount();
  settingsStore.applyPreset('beginner');
  state.shield = null;
  viewer.lost = null;
});
afterAll(() => {
  setWidth(originalWidth);
  delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientWidth;
  delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientHeight;
});

describe('#96 Shield below the desktop width', () => {
  it('has a bar with its own undo, tool, fit, grid and view; the desktop has none of it', () => {
    open(390);
    const labels = [...document.querySelectorAll('.shield-mobile-bar button')].map((b) => b.getAttribute('aria-label') ?? b.getAttribute('title'));
    expect(labels).toEqual(['toast.undo', 'toast.redo', 'shield.optionsBarLabel', 'shield.fit', expect.stringContaining('shield.gridDialogTitle'), 'shield.viewSheetTitle']);
    expect(q<HTMLButtonElement>('[data-mobile-act="undo"]')!.disabled).toBe(true);
    mod.unmount();
    host.remove();

    open(1440);
    expect(q('.shield-mobile-bar')).toBeNull();
    expect(q('[data-shield-touch-slot]')!.childElementCount).toBe(0);
    pointer(canvas(), 'pointerdown', { x: 8, y: 8 }, 'mouse');
    pointer(canvas(), 'pointerup', { x: 8, y: 8 }, 'mouse');
    expect(q('[data-shield-touch-slot]')!.childElementCount).toBe(0);
  });

  it('opens options, grid, view and parts as sheets; the rail button leaves the desktop column alone', () => {
    open(390);
    for (const [btn, sheet] of [
      ['[data-shield-sheet="options"]', 'options'], ['[data-shield-sheet="grid"]', 'grid'], ['[data-shield-sheet="view"]', 'view'], ['[data-toggle-bom]', 'parts']
    ]) {
      click(btn);
      const content = q(`.sheet [data-shield-sheet-content="${sheet}"]`)!;
      // One column over the whole width; the two columns of `.shield-sheet-grid` are for the buttons inside "view" (#168)
      expect(valueAt(element(`div.sheet div.${[...content.classList].join('.')}`), 'grid-template-columns', 390), sheet).toBeNull();
      expect(content.classList.contains('shield-sheet'), sheet).toBe(true);
      expect(q('[data-shield-popover-slot]')!.innerHTML, sheet).toBe('');
      closeSheet();
      expect(q('.sheet'), sheet).toBeNull();
    }
    expect(q('.shield-body')!.classList.contains('is-bom-collapsed')).toBe(false);
  });

  it('keeps an open sheet up to date with what is changed in it', () => {
    open(390);
    click('[data-shield-sheet="grid"]');
    const unit = (id: string) => q(`.sheet [data-grid-unit="${id}"]`)!;
    const other = unit('mm').classList.contains('btn-primary') ? 'mil' : 'mm';
    unit(other).click();
    expect(unit(other).classList.contains('btn-primary')).toBe(true);
    expect(q('.sheet')).not.toBeNull();
  });

  it('places a part from the sheet: aim, lift, and it is selected with bar and nudge pad', () => {
    open(390);
    click('[data-toggle-bom]');
    click('.sheet [data-place-fp="MountingHole_M3"]');
    expect(q('.sheet'), 'the sheet makes way for the canvas').toBeNull();
    expect(q('.shield-touch-bar')).not.toBeNull();
    pointer(canvas(), 'pointerdown', { x: 240, y: 330 });
    pointer(canvas(), 'pointermove', { x: 200, y: 330 });
    expect(q('.shield-aim')).not.toBeNull();
    pointer(canvas(), 'pointerup', { x: 200, y: 330 });
    expect(q('.shield-aim')).toBeNull();
    const hole = state.shield!.parts.at(-1)!;
    expect(hole.footprintId).toBe('MountingHole_M3');
    expect(q('.shield-touch-text strong')!.textContent).toBe(hole.refDes);
    expect(q('.shield-grip')).not.toBeNull();

    pointer(q('[data-nudge="1,0"]')!, 'pointerdown', { x: 0, y: 0 });
    expect(state.shield!.parts.at(-1)!.xUm, 'preview only').toBe(hole.xUm);
    pointer(q('[data-nudge="1,0"]')!, 'pointerup', { x: 0, y: 0 });
    expect(state.shield!.parts.at(-1)!.xUm).toBeGreaterThan(hole.xUm);
    click('[data-mobile-act="undo"]');
    expect(state.shield!.parts.at(-1)!.xUm).toBe(hole.xUm);
    click('[data-mobile-act="undo"]');
    expect(q<HTMLButtonElement>('[data-mobile-act="undo"]')!.disabled).toBe(true);
    expect(q('.shield-nudge-pad')).toBeNull();
  });

  it('shows the coach in the section "check" without changing the phase, and an issue leads to the board', () => {
    open(390);
    for (let i = 0; i < 2; i++) placeAt('Jumper_Wire_RM10.16mm', { x: 200, y: 300 }); // one on top of the other
    mod.onSectionChange!('check');
    expect(q('[data-shield-phase="place"]')!.getAttribute('aria-selected')).toBe('true');
    sections = [];
    click('.shield-inspector [data-coach-focus]');
    expect(sections).toEqual(['board']);
    mod.onSectionChange!('phases');
    expect(q('.shield-inspector [data-coach-focus]')).toBeNull();
  });

  it('a tool chosen in the phases shows the board on phones; beside a pane it stays', () => {
    open(390, 'phases');
    click('[data-shield-phase="route"]');
    sections = [];
    click('.shield-header-bar [data-tool-mode="route"]');
    expect(sections).toEqual(['board']);
    mod.unmount();
    host.remove();

    open(768, 'phases');
    click('[data-shield-phase="route"]');
    sections = [];
    click('.shield-header-bar [data-tool-mode="route"]');
    expect(sections).toEqual([]);
  });

  it('keeps the command line closed at the start and opens it from the view sheet', () => {
    open(390);
    expect(q('[data-shield-cli-input]')).toBeNull();
    click('[data-shield-sheet="view"]');
    click('.sheet [data-sheet-cli]');
    expect(q('.sheet')).toBeNull();
    expect(document.activeElement).toBe(q('[data-shield-cli-input]'));
  });

  it('keeps the drawing where it is while the keyboard is open, and fits it for a turned device (#97)', () => {
    let resized = (): void => {};
    vi.stubGlobal('ResizeObserver', class { constructor(fn: () => void) { resized = fn; } observe(): void {} disconnect(): void {} });
    const vv = installVisualViewport();
    const size = (width: number, height: number): void => {
      for (const [prop, value] of [['clientWidth', width], ['clientHeight', height]] as const) {
        Object.defineProperty(HTMLCanvasElement.prototype, prop, { configurable: true, get: () => value });
      }
      resized();
    };
    const fit = vi.spyOn(ShieldSessionStore.prototype, 'fitToCanvas');
    try {
      open(390);
      fit.mockClear();
      vv.change({ height: 500 });
      size(390, 660); // the nav makes room
      vv.change({ height: WINDOW_H });
      size(390, 600);
      expect(fit).not.toHaveBeenCalled();
      vv.change({ height: 500 });
      size(844, 200); // turned while typing
      expect(fit).toHaveBeenCalledTimes(1);
      vv.change({ height: WINDOW_H });
      size(844, 300); // without a keyboard another height is a new layout
      expect(fit).toHaveBeenCalledTimes(2);
    } finally {
      fit.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('types into the command line without autocorrection, with a "go" key (#97)', () => {
    open(390);
    click('[data-shield-sheet="view"]');
    click('.sheet [data-sheet-cli]');
    const line = q<HTMLInputElement>('[data-shield-cli-slot] [data-shield-cli-input]')!;
    expect(['autocapitalize', 'autocorrect', 'enterkeyhint'].map((a) => line.getAttribute(a))).toEqual(['off', 'off', 'go']);
  });

  it('puts the Name field into the options sheet, with the focus in it', () => {
    open(390);
    placeAt('Jumper_Wire_RM10.16mm', { x: 200, y: 300 });
    click('[data-tool-mode="name"]');
    pointer(canvas(), 'pointerdown', { x: 200, y: 300 });
    pointer(canvas(), 'pointerup', { x: 200, y: 300 });
    const field = q<HTMLInputElement>('.sheet [data-opt-meta-input]');
    expect(field).not.toBeNull();
    expect(document.activeElement).toBe(field);
    field!.value = 'JP9';
    click('.sheet [data-opt-meta-apply]');
    expect(q('.sheet')).toBeNull();
    expect(state.shield!.parts.at(-1)!.refDes).toBe('JP9');
  });
});

describe('#96 3D section and a lost graphics context', () => {
  const toasts: string[] = [];
  let off: () => void;
  beforeEach(() => { toasts.length = 0; off = appBus.on('ui:toast', ({ msg }) => { toasts.push(msg); }); });
  afterEach(() => off());

  it('the section is the 3D view, and whatever leaves 3D reports the board', async () => {
    open(390);
    mod.onSectionChange!('3d');
    await until(() => expect(viewer.lost).not.toBeNull());
    expect(view()).toBe('3d');
    sections = [];
    click('[data-tool-mode="select"]');
    expect(view()).toBe('2d');
    expect(sections).toEqual(['board']);
  });

  for (const width of [390, 1440]) {
    it(`goes back to 2D with a message at ${width} px, and 3D can be opened again`, async () => {
      open(width);
      const open3d = (): void => { if (width < 1024) mod.onSectionChange!('3d'); else click('[data-view-mode="3d"]'); };
      open3d();
      await until(() => expect(viewer.lost).not.toBeNull());
      viewer.dispose.mockClear();
      viewer.lost!();
      expect(viewer.dispose).toHaveBeenCalledTimes(1);
      expect(view()).toBe('2d');
      expect(canvas().classList.contains('hidden')).toBe(false);
      expect(toasts).toEqual(['shield.webglLost']);
      viewer.lost = null;
      open3d();
      await until(() => expect(viewer.lost).not.toBeNull());
      expect(view()).toBe('3d');
    });
  }
});
