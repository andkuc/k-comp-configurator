// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Integration Tests for Paket 2: Opt-In Hardware Discrete Circuit UI, Live Resistor Color Bands, Pin-to-Pin Wiring & Schematic+Multimeter
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setActiveBoard } from '../boards';
import { addDiscretePart, assignPartPinNet, createEmptyCircuit } from '../core/circuit';
import { boardToMaster } from '../core/routing';
import { deriveWorkspace, settingsStore, uiSessionStore } from '../store';
import { appBus } from '../store/bus';
import { syncHardwareCircuitUi } from '../ui/circuit-bridge';
import { closeDialog, keepFocus, openDialog } from '../ui/layout/dialog';
import { bindGlobalShortcuts } from '../ui/shortcuts';
import { bindPlacementSession } from '../ui/workbench/placement/session';
import { state } from './helpers/project-state';
import { canvasSelection } from '../store/canvas-selection';

function mountMinimalHardwareDom(): void {
  document.body.innerHTML = `
    <aside class="sidebar">
      <div id="catalogSourceSwitch" class="hidden">
        <button data-cat-src="modules" class="active">Modules</button>
        <button data-cat-src="circuit">Discrete</button>
      </div>
      <div id="modulesCatalogBody"></div>
      <div id="circuitCatalogPanel" class="hidden"></div>
    </aside>
    <div class="canvas-wrapper">
      <svg id="masterSvg" viewBox="0 0 1320 690">
        <g id="circuitWiresLayer"></g>
        <g id="circuitLayer"></g>
        <g id="pinFlagsLayer"></g>
        <g id="dragOverlayLayer"></g>
      </svg>
      <div id="hwStageModeSwitch" class="hidden">
        <button data-hw-stage="workbench" class="active">Workbench</button>
        <button data-hw-stage="schematic">Schematic</button>
      </div>
      <div id="hwSchematicOverlay" class="hidden"></div>
      <div id="circuitWireBanner" class="hidden"></div>
    </div>
    <aside class="inspector">
      <div id="circuitInspectorSlot" class="hidden"></div>
    </aside>
  `;
}

// `document` outlives each test, so the keys are bound once.
beforeAll(() => bindGlobalShortcuts({ closeInfoModal: () => {}, closeSettingsModal: () => {}, setHoveredNet: () => {}, setHwHover: () => {} }));

let unsubscribe = (): void => {};
beforeEach(() => {
  unsubscribe = appBus.on('workspace:recompute', () => { void syncHardwareCircuitUi(deriveWorkspace()); });
  setActiveBoard('kcomp-v2');
  state.active = [];
  state.circuit = null;
  state.shield = null;
  mountMinimalHardwareDom();
});

afterEach(() => {
  unsubscribe();
  settingsStore.applyPreset('beginner');
  state.circuit = null;
  state.shield = null;
  state.active = [];
  document.body.innerHTML = '';
});

describe('Paket 2: Opt-In Hardware Discrete Circuit UI & Schematic+Multimeter', () => {
  it('stays completely hidden in Beginner mode (0 UI clutter)', () => {
    settingsStore.applyPreset('beginner');
    syncHardwareCircuitUi(deriveWorkspace());

    expect(document.getElementById('catalogSourceSwitch')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('hwStageModeSwitch')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('circuitInspectorSlot')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('circuitLayer')?.innerHTML).toBe('');
  });

  it('lazy-loads Discrete Circuit UI in Professional mode, renders live 4-band resistor SVG, wires pin-to-pin & opens Auto-Schematic', async () => {
    settingsStore.applyPreset('professional');
    await syncHardwareCircuitUi(deriveWorkspace());

    expect(document.getElementById('catalogSourceSwitch')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('hwStageModeSwitch')?.classList.contains('hidden')).toBe(false);

    // Switch left catalog to Discrete Circuit -> zero patterns, 6 categories, 25 standard parts and the sources
    document.querySelector<HTMLElement>('[data-cat-src="circuit"]')?.click();
    const pal = document.getElementById('circuitCatalogPanel')!;
    expect(pal.classList.contains('hidden')).toBe(false);
    expect(pal.querySelectorAll('[data-hw-add-pattern]').length).toBe(0);
    const added = [...pal.querySelectorAll<HTMLElement>('[data-hw-add-part]')].map((b) => b.dataset.hwAddPart!);
    expect(added.filter((id) => !/^(battery:|dc-adapter)/.test(id)).length).toBe(25);
    expect(new Set(added).size).toBe(added.length);
    expect(pal.querySelectorAll('[data-circuit-cat]').length).toBe(7);

    // Place a Resistor and an LED (Shift+click = immediate add at the default grid position, #71)
    const unbindPlacement = bindPlacementSession();
    const quickClick = (sel: string) => pal.querySelector<HTMLElement>(sel)?.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    quickClick('[data-hw-add-part="resistor"]');
    syncHardwareCircuitUi(deriveWorkspace());
    quickClick('[data-hw-add-part="led"]');
    syncHardwareCircuitUi(deriveWorkspace());
    unbindPlacement();

    expect(state.circuit?.parts.length).toBe(2);
    const circuitLayer = document.getElementById('circuitLayer')!;
    expect(circuitLayer.querySelectorAll('[data-circuit-card]').length).toBe(2);

    // Select R1 and change value to 4k7 -> verify live 4-band colors (Yellow #eab308, Violet #7c3aed, Red #dc2626)
    const r1 = state.circuit!.parts.find((p) => p.partDefId === 'resistor')!;
    const d1 = state.circuit!.parts.find((p) => p.partDefId === 'led')!;
    document.querySelector<HTMLElement>(`[data-select-cpart="${r1.id}"]`)?.click();
    const ohmInput = document.querySelector<HTMLInputElement>(`[data-part-ohm="${r1.id}"]`)!;
    ohmInput.value = '4k7';
    ohmInput.dispatchEvent(new Event('change'));
    syncHardwareCircuitUi(deriveWorkspace());

    expect(state.circuit!.parts.find((p) => p.id === r1.id)?.valueLabel).toBe('4.7 kΩ 1%');
    expect(circuitLayer.innerHTML).toContain('#eab308');
    expect(circuitLayer.innerHTML).toContain('#7c3aed');
    expect(circuitLayer.innerHTML).toContain('#6cb4ee');

    // Pin-to-pin canvas wiring: click R1 Pin 2 -> shows live rubberband + green drop rings on #dragOverlayLayer
    circuitLayer.querySelector(`[data-circuit-pin="${r1.id}"][data-pin-id="2"]`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(document.getElementById('circuitWireBanner')?.classList.contains('hidden')).toBe(false);
    document.getElementById('masterSvg')?.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 200, clientY: 200 }));
    expect(document.getElementById('dragOverlayLayer')?.querySelectorAll('.pin-drop-target, .pin-drop-snap').length).toBeGreaterThan(5);
    circuitLayer.querySelector(`[data-circuit-pin="${d1.id}"][data-pin-id="A"]`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    syncHardwareCircuitUi(deriveWorkspace());

    expect(state.circuit!.nets.some((n) => n.id === 'NET_K1')).toBe(true);
    expect(document.getElementById('circuitWiresLayer')?.innerHTML).toContain('K1');

    // Hovering a discrete wire activates global #masterSvg.net-hovering & highlights all wire/pin elements on NET_K1
    const wireLayer = document.getElementById('circuitWiresLayer')!;
    const wireHit = wireLayer.querySelector('[data-circuit-wire] path[stroke="transparent"]')!;
    wireHit.dispatchEvent(new MouseEvent('pointerenter', { bubbles: true }));
    expect(document.getElementById('masterSvg')?.classList.contains('net-hovering')).toBe(true);
    expect(wireLayer.querySelector('[data-net-id="NET_K1"]')?.classList.contains('net-active')).toBe(true);
    expect(circuitLayer.querySelectorAll('[data-net-id="NET_K1"].net-active').length).toBe(2);
    wireHit.dispatchEvent(new MouseEvent('pointerleave', { bubbles: true }));
    expect(document.getElementById('masterSvg')?.classList.contains('net-hovering')).toBe(false);

    // Right-click on frameless resistor rotates it by +90° cleanly (it starts standing at 90°, #72 follow-up)
    const r1Card = circuitLayer.querySelector(`[data-circuit-card="${r1.id}"]`)!;
    const r1Before = state.circuit!.parts.find((p) => p.id === r1.id)?.rotation || 0;
    r1Card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await syncHardwareCircuitUi(deriveWorkspace());
    expect(state.circuit!.parts.find((p) => p.id === r1.id)?.rotation || 0).toBe((r1Before + 90) % 360);

    // Click Manhattan wire to select it -> shows inline delete button -> click deletes NET_K1 cleanly
    const wireHitAfter = wireLayer.querySelector('[data-circuit-wire] path[stroke="transparent"]')!;
    wireHitAfter.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const delBtn = wireLayer.querySelector('[data-del-circuit-wire]');
    expect(delBtn).not.toBeNull();
    delBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await syncHardwareCircuitUi(deriveWorkspace());
    expect(state.circuit!.nets.some((n) => n.id === 'NET_K1')).toBe(false);

    // Switch stage to Schematic & Virtual DC Multimeter overlay
    document.querySelector<HTMLElement>('[data-hw-stage="schematic"]')?.click();
    const overlay = document.getElementById('hwSchematicOverlay')!;
    expect(overlay.classList.contains('hidden')).toBe(false);
    expect(overlay.innerHTML).toContain('shield-schem-svg');
    expect(overlay.innerHTML).toContain('shield-meter-bar');
  });

  /** R1 and D1 with one wire between them. */
  async function mountWiredPair(): Promise<void> {
    settingsStore.applyPreset('beginner'); // the controller outlives a test: back to the workbench view
    await syncHardwareCircuitUi(deriveWorkspace());
    settingsStore.applyPreset('professional');
    canvasSelection.set(null);
    const part = (id: string, partDefId: string, x: number, pinNets: Record<string, string>) => ({
      id, refDes: id.toUpperCase(), partDefId, valueLabel: '', params: {}, pinNets, workbenchPos: { x, y: 300 }, rotation: 0
    });
    state.circuit = {
      schema: 'kcomp-circuit/1', boardId: 'kcomp-v2', patterns: [],
      parts: [part('r1', 'resistor', 1000, { '2': 'NET_K1' }), part('d1', 'led', 1100, { A: 'NET_K1' })],
      nets: [{ id: 'NET_K1', label: 'K1', kind: 'signal', scope: 'circuit-internal', boardPinIds: [] }]
    } as unknown as NonNullable<typeof state.circuit>;
    await syncHardwareCircuitUi(deriveWorkspace());
  }
  const press = (key: string): void => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); };
  const rotation = (): number => state.circuit!.parts.find((p) => p.id === 'r1')!.rotation || 0;
  const wired = (): boolean => state.circuit!.nets.some((n) => n.id === 'NET_K1');
  const selectPart = (): void => document.querySelector<HTMLElement>('[data-select-cpart="r1"]')!.click();
  const selectWire = (): void => {
    document.querySelector('[data-circuit-wire] path[stroke="transparent"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  };

  it('R and Delete act on the selected part or wire only while Hardware is open (#130)', async () => {
    await mountWiredPair();
    selectPart();
    try {
      uiSessionStore.patch({ activeWorkspace: 'shield' });
      press('r');
      expect(rotation()).toBe(0);
      uiSessionStore.patch({ activeWorkspace: 'hardware' });
      press('r');
      expect(rotation()).toBe(90);

      await syncHardwareCircuitUi(deriveWorkspace());
      selectWire();
      uiSessionStore.patch({ activeWorkspace: 'shield' });
      press('Delete');
      expect(wired()).toBe(true);
      uiSessionStore.patch({ activeWorkspace: 'hardware' });
      press('Delete');
      expect(wired()).toBe(false);
    } finally {
      uiSessionStore.patch({ activeWorkspace: 'hardware' });
    }
  });

  it('a value that is taken over on leaving its field: the new field has the focus, caret at the end (#134)', async () => {
    await mountWiredPair();
    selectPart();
    const OHM = '[data-part-ohm="r1"]';
    const old = document.querySelector<HTMLInputElement>(OHM)!;
    old.focus();
    old.value = '4k7';
    // jsdom sends no `change` on blur, and no recompute is bound here
    old.addEventListener('blur', () => { old.dispatchEvent(new Event('change', { bubbles: true })); void syncHardwareCircuitUi(deriveWorkspace()); }, { once: true });
    keepFocus(() => old.blur());
    expect(state.circuit!.parts.find((p) => p.id === 'r1')!.params.resistanceOhm).toBe(4700);
    const now = document.querySelector<HTMLInputElement>(OHM)!;
    expect([old.isConnected, document.activeElement === now]).toEqual([false, true]);
    expect([now.selectionStart, now.selectionEnd]).toEqual([now.value.length, now.value.length]);
  });

  it('R, Delete and Backspace leave the part or wire behind an open dialog alone, Escape still clears the selection (#133)', async () => {
    await mountWiredPair();
    const dialog = document.createElement('div');
    dialog.className = 'hidden';
    document.body.append(dialog);

    selectPart();
    openDialog(dialog);
    press('r');
    expect(rotation()).toBe(0);
    closeDialog(dialog);
    press('r');
    expect(rotation()).toBe(90);

    await syncHardwareCircuitUi(deriveWorkspace());
    selectWire();
    openDialog(dialog);
    for (const key of ['Delete', 'Backspace']) press(key);
    expect(wired()).toBe(true);
    press('Escape');
    closeDialog(dialog);
    press('Delete');
    expect(wired(), 'no wire is selected any more').toBe(true);
    selectWire();
    press('Delete');
    expect(wired()).toBe(false);
  });

  it('draws the wires of a part at the DC jack to the jack, and the GND wire of another part to the header', async () => {
    const board = setActiveBoard('kcomp-v2');
    settingsStore.applyPreset('professional');
    const ids: string[] = [];
    let doc = createEmptyCircuit(board.id);
    for (const pins of [['D8', 'PWR_GND1'], ['DCJ_PLUS', 'DCJ_MINUS']]) {
      const added = addDiscretePart(doc, 'resistor');
      ids.push(added.part.id);
      doc = added.doc;
      pins.forEach((boardPinId, i) => {
        doc = assignPartPinNet(doc, board, added.part.id, String(i + 1), { kind: 'board-pin', boardPinId });
      });
    }
    state.circuit = doc;
    await syncHardwareCircuitUi(deriveWorkspace());

    const endOf = (partId: string, pin: string): string | null | undefined => {
      const dot = document.querySelector(`[data-circuit-wire="bwire::${partId}::${pin}"] .drag-dot`);
      return dot && `${dot.getAttribute('cx')},${dot.getAttribute('cy')}`;
    };
    const at = (pinId: string): string => {
      const pt = boardToMaster(board.pins[pinId].x, board.pins[pinId].y);
      return `${pt.x},${pt.y}`;
    };
    expect(endOf(ids[0], '2')).toBe(at('PWR_GND1'));
    expect(endOf(ids[1], '1')).toBe(at('DCJ_PLUS'));
    expect(endOf(ids[1], '2')).toBe(at('DCJ_MINUS'));

    document.querySelector<HTMLElement>(`[data-select-cpart="${ids[1]}"]`)?.click();
    const chosen = Array.from(document.querySelectorAll<HTMLSelectElement>(`[data-pin-net-part="${ids[1]}"]`)).map((s) => s.selectedOptions[0]?.textContent);
    expect(chosen).toEqual(['DC IN', 'GND']);
  });
});
