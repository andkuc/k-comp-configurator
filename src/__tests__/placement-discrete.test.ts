// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #71 Click-to-Place for discrete parts: repeat mode (next reference designator, parameters of the last part,
// one undo step per part, undo / redo keep the mode open), end gestures and cancel without a trace.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardGeometry, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { addDiscretePart, createEmptyCircuit, getDiscretePartDef } from '../core/circuit';
import { GRID_SNAP } from '../core/constants';
import { buildProjectExportDocument, captureSnapshot, performRedo, performUndo, pushUndoState } from '../core/persistence';
import { getActiveOnboardDefs, state } from '../core/state';
import { initI18n, t } from '../i18n';
import { deriveWorkspace, projectStore, settingsStore } from '../store';
import { appBus } from '../store/bus';
import { syncHardwareCircuitUi } from '../ui/circuit-bridge';
import { CIRCUIT_PART_H, CIRCUIT_PART_W } from '../ui/circuit/part-svg';
import { getStartRotation } from '../ui/circuit/placement-host';
import { bindGlobalShortcuts } from '../ui/shortcuts';
import { bindViewportAndDragEvents } from '../ui/workbench/events';
import {
  bindPlacementSession,
  cancelPlacement,
  getPlacementSnapshot,
  isPlacementActive,
  movePlacement,
  placeGhost,
  requestPlacement
} from '../ui/workbench/placement/session';

function resetWorkbench(): void {
  initI18n();
  setActiveBoard('kcomp-v2');
  state.boardId = 'kcomp-v2';
  state.codeProfile = 'board-driver-cpp';
  state.catalog = CATALOG;
  state.active = [];
  state.placedEntries = [];
  state.breadboardRails = [];
  state.codeBlocks = [];
  state.circuit = null;
  state.shield = null;
  state.powerRailMode = 'smart';
  state.focusedId = null;
  state.nextInst = 1;
  state.snapToGrid = true;
  state.undoStack = [];
  state.redoStack = [];
  state.onboardVariants = {};
  state.onboard = {};
  for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
  state.svgCache.clear();
  for (const comp of CATALOG.components) {
    state.svgCache.set(comp.svgFile, document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  }
  projectStore.reset();
}

function loadAppShell(): void {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
  document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '');
}

/** Free canvas spots right of the board (never blocked), `n` grid rows apart. */
function spot(n: number): { x: number; y: number } {
  const g = getBoardGeometry();
  return { x: g.right + 300, y: g.top + 60 + n * 120 };
}

const snapped = (v: number, half: number): number => Math.round((v - half) / GRID_SNAP) * GRID_SNAP;
const parts = () => state.circuit?.parts || [];
const layer = (): Element => document.getElementById('placementLayer')!;
const hint = (): HTMLElement => document.getElementById('placementHint')!;
const doneBtn = (): HTMLButtonElement => document.getElementById('btnPlacementCancel') as HTMLButtonElement;
const palette = (defId: string): HTMLElement => document.querySelector<HTMLElement>(`#circuitCatalogPanel [data-hw-add-part="${defId}"]`)!;
const selectedChip = (): string | null => document.querySelector<HTMLElement>('#circuitInspectorSlot [data-select-cpart].active')?.dataset.selectCpart || null;
const key = (k: string, extra: KeyboardEventInit = {}): void => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...extra }));
};

let shortcutsBound = false;
/** The global shortcuts listen on `document`, which outlives each test: bind them once per file. */
function bindShortcutsOnce(): void {
  if (shortcutsBound) return;
  shortcutsBound = true;
  bindGlobalShortcuts({
    closeInfoModal: () => {}, closeSettingsModal: () => {}, setHoveredNet: () => {}, setHwHover: () => {},
    recomputeAndRender: () => {}, quickRotateComponent: () => {}
  });
}

async function startRepeat(defId = 'resistor'): Promise<void> {
  palette(defId).click();
  await vi.waitFor(() => expect(getPlacementSnapshot()?.id).toBe(defId));
}

describe('#71 addDiscretePart() rotation option', () => {
  it('stores 90° steps and leaves 0 out', () => {
    const doc = createEmptyCircuit('kcomp-v2');
    expect(addDiscretePart(doc, 'resistor', { rotation: 450 }).part.rotation).toBe(90);
    expect(addDiscretePart(doc, 'resistor', { rotation: -90 }).part.rotation).toBe(270);
    expect('rotation' in addDiscretePart(doc, 'resistor', { rotation: 0 }).part).toBe(false);
  });
});

describe('#71 project snapshot keeps the discrete circuit', () => {
  it('serializes state.circuit into the active node (undo / redo, save, share link, auto-save)', () => {
    resetWorkbench();
    state.circuit = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'resistor', { workbenchPos: { x: 1200, y: 160 } }).doc;
    const doc = buildProjectExportDocument();
    expect(doc.nodes[0].circuit?.parts.map((p) => p.refDes)).toEqual(['R1']);
    expect(JSON.parse(captureSnapshot()).nodes[0].circuit.parts[0].workbenchPos).toEqual({ x: 1200, y: 160 });
  });
});

describe('#71 placement session (discrete parts, repeat mode)', () => {
  const offs: Array<() => void> = [];

  beforeEach(async () => {
    resetWorkbench();
    loadAppShell();
    settingsStore.applyPreset('professional');
    offs.push(bindPlacementSession());
    // As in the app: every committed change takes an undo snapshot and re-renders the (lazy) circuit UI.
    offs.push(appBus.on('history:push', () => pushUndoState()));
    offs.push(appBus.on('workspace:recompute', () => { void syncHardwareCircuitUi(deriveWorkspace()); }));
    await syncHardwareCircuitUi(deriveWorkspace());
    document.querySelector<HTMLElement>('[data-cat-src="circuit"]')!.click();
  });

  afterEach(() => {
    cancelPlacement();
    while (offs.length) offs.pop()!();
    settingsStore.applyPreset('beginner');
    state.circuit = null;
    vi.restoreAllMocks();
  });

  it('starts from the palette without touching the design: frameless ghost, no preview wires, R1 in the hint', async () => {
    await startRepeat();
    const snap = getPlacementSnapshot()!;
    expect(snap.kind).toBe('discrete');
    expect(snap.label).toBe('R1');
    expect(state.circuit).toBeNull();
    expect(state.undoStack).toHaveLength(0);

    const ghost = layer().querySelector('[data-placement-kind="discrete"]')!;
    expect(ghost.querySelector('[data-ghost="part"]')?.textContent).toContain('R1');
    expect(layer().querySelector('[data-ghost="wire"], [data-ghost="slot"]')).toBeNull();
    expect(hint().textContent).toContain(t('placement.hintRepeat', { name: 'R1', count: 0 }));
    expect(doneBtn().textContent).toBe(`✕ ${t('placement.done')}`);
    expect(palette('resistor').classList.contains('is-placing')).toBe(true);
    expect(palette('resistor').getAttribute('aria-pressed')).toBe('true');
  });

  it('places several parts in a row: one undo step each, the designator counts up and the mode stays open', async () => {
    await startRepeat();
    expect(placeGhost(spot(0))).toBe('placed');
    expect(placeGhost(spot(1))).toBe('placed');
    expect(isPlacementActive()).toBe(true);

    expect(parts().map((p) => p.refDes)).toEqual(['R1', 'R2']);
    expect(parts()[0].workbenchPos).toEqual({ x: snapped(spot(0).x, CIRCUIT_PART_W / 2), y: snapped(spot(0).y, CIRCUIT_PART_H / 2) });
    expect(parts()[1].workbenchPos!.y - parts()[0].workbenchPos!.y).toBe(120);
    expect(state.undoStack).toHaveLength(2);

    expect(getPlacementSnapshot()!.label).toBe('R3');
    // The pointer still rests on R2, so the next ghost is flagged as overlapping it (allowed, amber).
    expect(getPlacementSnapshot()!.placement.overlaps).toBe(true);
    expect(hint().textContent).toContain(t('placement.hintRepeatOverlap', { name: 'R3', count: 2 }));
    expect(layer().querySelector('[data-ghost="part"]')?.textContent).toContain('R3');
    // Each new part is selected right away, so its value can be changed in the inspector before the next click.
    expect(selectedChip()).toBe(parts()[1].id);
    // The palette is re-rendered after each commit and keeps its highlight.
    expect(palette('resistor').classList.contains('is-placing')).toBe(true);
  });

  it('keeps the hint while the pointer is off the canvas, so ✕ Done does not move away under it', async () => {
    await startRepeat();
    placeGhost(spot(0));
    expect(hint().dataset.tone).toBe('overlap');
    const text = hint().textContent;
    movePlacement(null);
    expect(layer().querySelector('[data-placement-kind]')!.getAttribute('visibility')).toBe('hidden');
    expect(hint().dataset.tone).toBe('overlap');
    expect(hint().textContent).toBe(text);
    movePlacement(spot(3));
    expect(hint().dataset.tone).toBe('free');
  });

  it('copies the parameters of the last placed part, including a value changed in the inspector meanwhile', async () => {
    await startRepeat();
    placeGhost(spot(0));
    const r1 = parts()[0];
    const ohm = document.querySelector<HTMLInputElement>(`[data-part-ohm="${r1.id}"]`)!;
    ohm.value = '220';
    ohm.dispatchEvent(new Event('change'));
    expect(isPlacementActive()).toBe(true);
    expect(layer().querySelector('[data-ghost="part"]')?.textContent).toContain('220 Ω');

    placeGhost(spot(1));
    expect(parts()[1].params.resistanceOhm).toBe(220);
    expect(parts()[1].valueLabel).toBe(parts()[0].valueLabel);
    // 2 parts + 1 value change = 3 undo steps
    expect(state.undoStack).toHaveLength(3);
  });

  it('R rotates only the ghost (label stays upright); the placed part keeps the rotation of its ghost', async () => {
    bindShortcutsOnce();
    // The resistor starts standing (90°, #72 follow-up); R turns the ghost on to 180°.
    await startRepeat();
    placeGhost(spot(0));
    key('r');
    expect(getPlacementSnapshot()!.rotation).toBe(180);
    // The selected R1 must not turn with it (the circuit controller's own R shortcut stays silent).
    expect(parts()[0].rotation || 0).toBe(90);
    const outline = layer().querySelector('[data-ghost="outline"]')!;
    expect(outline.getAttribute('transform')).toBe(`rotate(180, ${(CIRCUIT_PART_W / 2).toFixed(1)}, ${(CIRCUIT_PART_H / 2).toFixed(1)})`);
    expect(layer().querySelector('[data-placement-kind]')!.getAttribute('transform')).not.toContain('rotate');
    expect(layer().querySelector('[data-ghost="part"]')!.innerHTML).toContain('rotate(180,');

    placeGhost(spot(1));
    expect(parts()[1].rotation).toBe(180);
  });

  it('undo / redo remove and restore the last part while the mode stays open', async () => {
    await startRepeat();
    placeGhost(spot(0));
    placeGhost(spot(1));
    await performUndo();
    expect(isPlacementActive()).toBe(true);
    expect(parts().map((p) => p.refDes)).toEqual(['R1']);
    expect(getPlacementSnapshot()!.label).toBe('R2');
    expect(hint().textContent).toContain(t('placement.hintRepeat', { name: 'R2', count: 1 }));

    await performRedo();
    expect(isPlacementActive()).toBe(true);
    expect(parts().map((p) => p.refDes)).toEqual(['R1', 'R2']);
    expect(getPlacementSnapshot()!.label).toBe('R3');
    // The inspector shows the part whose parameters the next one copies again (the restore had selected R1).
    expect(selectedChip()).toBe(parts()[1].id);

    await performUndo();
    placeGhost(spot(2));
    expect(parts().map((p) => p.refDes)).toEqual(['R1', 'R2']);
    expect(state.redoStack).toHaveLength(0);
    expect(isPlacementActive()).toBe(true);
  });

  it('single module placement is still cancelled by undo (§7)', async () => {
    await startRepeat();
    placeGhost(spot(0));
    cancelPlacement();
    await requestPlacement({ id: 'bmp280' });
    expect(getPlacementSnapshot()?.kind).toBe('module');
    await performUndo();
    expect(isPlacementActive()).toBe(false);
  });

  it('ends with Esc, ✕ Done and the same palette item; parts stay and the last one is selected', async () => {
    bindShortcutsOnce();
    const endings: Array<() => void> = [
      () => key('Escape'),
      () => doneBtn().click(),
      () => palette('resistor').click()
    ];
    for (const [i, end] of endings.entries()) {
      await startRepeat();
      placeGhost(spot(i));
      const last = parts()[parts().length - 1];
      // Select an older part in between: ending the mode selects the last placed one again.
      if (parts().length > 1) {
        document.querySelector<HTMLElement>(`[data-select-cpart="${parts()[0].id}"]`)!.click();
        expect(selectedChip()).toBe(parts()[0].id);
      }
      end();
      expect(isPlacementActive()).toBe(false);
      expect(parts()).toHaveLength(i + 1);
      expect(selectedChip()).toBe(last.id);
      expect(layer().innerHTML).toBe('');
      expect(hint().classList.contains('hidden')).toBe(true);
      expect(palette('resistor').classList.contains('is-placing')).toBe(false);
    }
    expect(state.undoStack).toHaveLength(3);
  });

  it('right-click rotates the ghost by 90° (Shift: back), keeps the mode open and swallows the context menu', async () => {
    bindViewportAndDragEvents();
    const svg = document.getElementById('masterSvg')!;
    const rightDown = (shiftKey = false): void => {
      svg.dispatchEvent(new MouseEvent('pointerdown', { button: 2, shiftKey, bubbles: true, cancelable: true }));
    };
    await startRepeat('relay'); // starts at 0°
    rightDown();
    expect(getPlacementSnapshot()?.rotation).toBe(90);
    rightDown();
    expect(getPlacementSnapshot()?.rotation).toBe(180);
    rightDown(true);
    expect(getPlacementSnapshot()?.rotation).toBe(90);
    const menu = new MouseEvent('contextmenu', { button: 2, bubbles: true, cancelable: true });
    svg.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    expect(isPlacementActive()).toBe(true);
    expect(parts()).toHaveLength(0);
    placeGhost(spot(0));
    expect(parts()[0].rotation).toBe(90);
    // The next ghost keeps the rotation (several parts in a row turned the same way).
    expect(getPlacementSnapshot()?.rotation).toBe(90);
  });

  it('new parts start turned per kind (pin 1 on top: C–B–E, + on top); relay / DIP IC at 0°; also with Shift+click', async () => {
    // C, B, E are drawn left to right: at 90° (clockwise) they read top to bottom.
    expect(getDiscretePartDef('npn')!.pins.map((p) => p.id)).toEqual(['C', 'B', 'E']);
    for (const defId of ['resistor', 'capacitor-ceramic', 'capacitor-electrolytic', 'inductor', 'npn', 'pnp', 'pin-header', 'terminal']) {
      expect(getStartRotation(getDiscretePartDef(defId)!), defId).toBe(90);
    }
    for (const defId of ['relay', 'lm324', 'dip-ic', 'testpoint']) {
      expect(getStartRotation(getDiscretePartDef(defId)!), defId).toBe(0);
    }
    await startRepeat('npn');
    expect(getPlacementSnapshot()?.rotation).toBe(90);
    placeGhost(spot(0));
    expect(parts()[0].rotation).toBe(90);
    expect(getPlacementSnapshot()?.rotation).toBe(90);
    // Switching starts the other part at its own rotation.
    await startRepeat('relay');
    expect(getPlacementSnapshot()?.rotation).toBe(0);
    cancelPlacement();
    palette('pin-header').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    await vi.waitFor(() => expect(parts().map((p) => p.partDefId)).toContain('pin-header'));
    expect(parts().find((p) => p.partDefId === 'pin-header')?.rotation).toBe(90);
  });

  it('cancels without a trace when nothing was placed', async () => {
    bindShortcutsOnce();
    await startRepeat();
    key('Escape');
    expect(isPlacementActive()).toBe(false);
    expect(state.circuit).toBeNull();
    expect(state.undoStack).toHaveLength(0);
    expect(layer().innerHTML).toBe('');
  });

  it('switches to another palette part (mode stays on) or to single module placement', async () => {
    await startRepeat();
    placeGhost(spot(0));
    palette('led').click();
    await vi.waitFor(() => expect(getPlacementSnapshot()?.id).toBe('led'));
    expect(getPlacementSnapshot()!.label).toBe('D1');
    expect(palette('resistor').classList.contains('is-placing')).toBe(false);
    expect(palette('led').classList.contains('is-placing')).toBe(true);
    placeGhost(spot(1));
    expect(isPlacementActive()).toBe(true);
    // Parameters are only copied within one part type: the LED starts from its defaults.
    expect(parts().map((p) => p.refDes)).toEqual(['R1', 'D1']);

    appBus.emit('placement:request', { id: 'bmp280' });
    await vi.waitFor(() => expect(getPlacementSnapshot()?.kind).toBe('module'));
    expect(palette('led').classList.contains('is-placing')).toBe(false);
    placeGhost(null);
    expect(isPlacementActive()).toBe(false);
  });

  it('board switch, workspace switch and project load end the mode; Shift+click adds immediately', async () => {
    await startRepeat();
    placeGhost(spot(0));
    appBus.emit('design:replaced');
    expect(isPlacementActive()).toBe(false);
    expect(parts()).toHaveLength(1);

    await startRepeat();
    appBus.emit('workspace:changed', { workspaceId: 'software', previousId: 'hardware' });
    expect(isPlacementActive()).toBe(false);

    palette('capacitor-ceramic').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    await vi.waitFor(() => expect(parts()).toHaveLength(2));
    expect(isPlacementActive()).toBe(false);
    expect(parts()[1].refDes).toBe('C1');
    expect(parts()[1].workbenchPos).toBeUndefined();
  });
});
