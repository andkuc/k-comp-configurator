// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #204: A copper area is picked with a click or a finger, changed in its card and deleted, each time as one undo step.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardById } from '../boards';
import { cmdSetZonePoured, cmdUpsertCopperZone, computeShieldCopperPours, createDefaultGndZone, getDesignRulesPreset } from '../core/shield';
import { state } from '../core/state';
import { deriveWorkspace, settingsStore } from '../store';
import type { DerivedWorkspace } from '../store/bus';
import type { CopperLayerId, IntUm, PointUm, ShieldCopperZone } from '../types';
import { closeSheet } from '../ui/layout/sheet';
import type { WorkspaceModule } from '../workspaces/types';
import { createShieldWorkspaceModule } from '../workspaces/views/shield/index';
import type { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import type { CanvasPoint } from '../workspaces/views/shield/touch-hits';
import { selectedItemActions, type ShieldTargetHost } from '../workspaces/views/shield/touch-targets';
import { createShieldTouchEnv, pointer, type ShieldTouchEnv } from './helpers/shield-touch-env';

const rect = (x0: IntUm, y0: IntUm, x1: IntUm, y1: IntUm): PointUm[] =>
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([xUm, yUm]) => ({ xUm, yUm }));
/** Free board, no pin inside. */
const FREE = rect(20_000, 25_000, 32_000, 37_000);
const IN_FREE = { xUm: 26_000, yUm: 31_000 };
/** Copper of the board pour beside it. */
const BESIDE = { xUm: 38_000, yUm: 31_000 };

describe('#204 picking an area', () => {
  let env: ShieldTouchEnv;
  let store: ShieldSessionStore;
  const { bootComplete } = state;

  const add = (id: string, polygon: PointUm[], more: Partial<ShieldCopperZone> = {}): void =>
    store.execute(cmdUpsertCopperZone(null, { ...createDefaultGndZone(store.doc!, 'F.Cu'), id, netId: 'NET_5V', removeDeadCopper: false, polygon, ...more }));
  const addPour = (layer: CopperLayerId): void => store.execute(cmdUpsertCopperZone(null, createDefaultGndZone(store.doc!, layer)));
  const at = (p: PointUm, dxPx = 0): CanvasPoint => {
    const px = env.px(p.xUm, p.yUm);
    return { x: px.x + dxPx, y: px.y };
  };
  const click = (p: PointUm, dxPx = 0): string | null => {
    for (const type of ['pointerdown', 'pointerup']) pointer(env.cv, type, at(p, dxPx), 'mouse');
    return store.selectedZoneId;
  };
  const undoSteps = (): number => {
    let n = 0;
    while (store.undo()) n++;
    return n;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
    state.shield = null;
    state.bootComplete = true;
    env = createShieldTouchEnv();
    store = env.store;
    store.setToolMode('select');
  });
  afterEach(() => {
    closeSheet();
    store.dispose();
    state.shield = null;
    state.bootComplete = bootComplete;
    vi.useRealTimers();
  });

  it('a click into its copper, on its edge, and beside the board for none', () => {
    addPour('F.Cu');
    add('z5', FREE);
    expect(click(IN_FREE)).toBe('z5');
    expect(click(BESIDE)).toBe('zone_gnd_top');
    const edge = { xUm: 32_000, yUm: 31_000 };
    expect(click(edge)).toBe('z5');
    expect(click(edge, 4)).toBe('z5'); // already the copper of the other area
    expect(click(edge, 9)).toBe('zone_gnd_top');
    expect(click({ xUm: -9_000, yUm: 31_000 })).toBeNull();
  });

  it('parts, traces, vias and graphics come before it', () => {
    add('z5', FREE);
    const part = store.placeNewPart('TestPoint_1mm', 23_000, 28_000)!;
    store.setToolMode('wire');
    const wire = store.commitWireTool([{ xUm: 22_000, yUm: 35_000 }, { xUm: 30_000, yUm: 35_000 }])!;
    store.setToolMode('select');
    const trace = { id: 't1', netId: 'NET_5V', layer: 'F.Cu' as const, x1Um: 27_000, y1Um: 28_000, x2Um: 30_000, y2Um: 28_000, widthUm: 600 };
    store.doc = { ...store.doc!, traces: [trace] };
    const picked = (p: PointUm): Array<string | null> => {
      click(p);
      return [store.selectedPartId, store.selectedTraceId, store.selectedGraphicId, store.selectedZoneId];
    };
    expect(picked({ xUm: part.xUm, yUm: part.yUm })).toEqual([part.id, null, null, null]);
    expect(picked(IN_FREE)).toEqual([null, null, null, 'z5']);
    expect(picked({ xUm: 28_500, yUm: 28_000 })).toEqual([null, 't1', null, null]);
    expect(picked({ xUm: 26_000, yUm: 35_000 })).toEqual([null, null, wire.id, null]);
    // One thing at a time: Delete took the graphic that was selected before the part
    click({ xUm: part.xUm, yUm: part.yUm });
    store.deleteSelected();
    expect(store.doc!.parts.some((p) => p.id === part.id)).toBe(false);
    expect(store.doc!.graphics.some((g) => g.id === wire.id)).toBe(true);
    expect(store.doc!.zones).toHaveLength(1);
  });

  it('of areas of one net that are one piece the smaller one, of two layers the upper one', () => {
    addPour('F.Cu');
    addPour('B.Cu');
    add('gnd', FREE, { netId: 'NET_GND' });
    add('small', rect(24_000, 29_000, 28_000, 33_000), { netId: 'NET_GND' });
    expect(click(IN_FREE)).toBe('small');
    expect(click({ xUm: 22_000, yUm: 31_000 })).toBe('gnd');
    store.activeLayer = 'F.Cu';
    expect(click(BESIDE)).toBe('zone_gnd_top');
    store.activeLayer = 'B.Cu';
    expect(click(BESIDE)).toBe('zone_gnd_bot');
  });

  it('only what can be seen', () => {
    add('z5', FREE);
    addPour('B.Cu');
    store.activeLayer = 'F.Cu';
    store.setLayerVisible('F.Cu', false);
    expect(click(IN_FREE)).toBe('zone_gnd_bot');
    store.setLayerVisible('F.Cu', true);
    expect(click(IN_FREE)).toBe('z5');
    store.showCopperPours = false;
    expect(click(IN_FREE)).toBeNull();
    store.showCopperPours = true;
    store.canvasStyle = 'preview';
    expect(click(IN_FREE)).toBeNull();
  });

  it('an area without copper can still be picked, and the report names it', () => {
    addPour('F.Cu');
    add('dead', FREE, { removeDeadCopper: true });
    expect(store.pours!.emptyZoneIds).toEqual(['dead']);
    // The board pour has taken the room, so it is the edge
    expect(click({ xUm: 20_000, yUm: 31_000 })).toBe('dead');
    store.execute(cmdSetZonePoured('zone_gnd_top', true, false));
    expect(click(IN_FREE)).toBe('dead');
  });

  it('a newly drawn area is selected at once, and only that', () => {
    const part = store.placeNewPart('TestPoint_1mm', 45_000, 31_000)!;
    expect(store.selectedPartId).toBe(part.id);
    store.setToolMode('polygon');
    Object.assign(store.drawConfig, { layer: 'F.Cu', zoneNetId: 'NET_5V' });
    const zone = store.commitPolygonTool(FREE)!;
    expect([store.selectedPartId, store.selectedZoneId, store.toolMode]).toEqual([null, zone.id, 'polygon']);
    store.deleteSelected();
    expect([store.doc!.zones.length, store.selectedZoneId]).toEqual([0, null]);
  });

  it('undo and another design leave no selection behind', () => {
    add('z5', FREE);
    click(IN_FREE);
    store.undo();
    expect(store.selectedZoneId).toBeNull();
    store.redo();
    click(IN_FREE);
    store.deleteZone('z5');
    store.undo();
    expect(store.doc!.zones.map((z) => z.id)).toEqual(['z5']);
    click(IN_FREE);
    state.shield = { ...store.doc!, zones: [] };
    store.hydrateForBoard(getBoardById('kcomp-v2')!);
    expect(store.selectedZoneId).toBeNull();
  });

  it('changes are one step each, stay within the rules, and nothing changed is no step', () => {
    add('a', FREE, { netId: 'NET_GND' });
    add('b', FREE);
    store.commands.clear();
    const { minClearanceUm } = store.doc!.rules;
    expect(store.updateZone('a', { clearanceUm: 10 })).toBe(true);
    expect(store.updateZone('a', { clearanceUm: minClearanceUm })).toBe(false);
    expect(store.updateZone('a', { priority: 44 })).toBe(true);
    expect(store.updateZone('nope', { priority: 1 })).toBe(false);
    const [a, b] = store.doc!.zones;
    // It keeps its place in the list: with the same rank and size the first one gets the copper
    expect([a.id, b.id]).toEqual(['a', 'b']);
    expect(a).toMatchObject({ clearanceUm: minClearanceUm, priority: 9, polygon: FREE });
    expect(undoSteps()).toBe(2);
    expect(store.doc!.zones[0]).toMatchObject({ clearanceUm: 250, priority: 0 });
  });

  describe('with a finger', () => {
    const HOST = (): ShieldTargetHost => ({
      store, t: (key) => key, refreshPanels: () => {}, drawCanvas: () => {}, zoomTo: () => {}, openSheet: env.host.openSheet, isOutlineArmed: () => false, armOutline: () => {}
    });
    const labels = (): string[] => [...document.querySelectorAll('.sheet-item-lbl')].map((e) => e.textContent ?? '');

    it('a tap picks it, the next one opens properties and remove', () => {
      add('z5', FREE);
      env.tap(at(IN_FREE));
      expect(store.selectedZoneId).toBe('z5');
      vi.advanceTimersByTime(1000);
      env.tap(at(IN_FREE));
      expect(labels()).toEqual(['shield.zoomToSelection', 'action.properties', 'action.remove']);
      const actions = selectedItemActions(HOST())!;
      expect(actions.title).toBe('+5V · shield.layerFCu');
      actions.actions.find((a) => a.label === 'action.properties')!.run();
      expect(env.host.openSheet).toHaveBeenCalledWith('properties');
      actions.actions.find((a) => a.label === 'action.remove')!.run();
      expect([store.doc!.zones.length, store.selectedZoneId]).toEqual([0, null]);
    });

    it('it stays where it is, two quick taps fit the view, and a group knows no areas', () => {
      add('z5', FREE);
      env.tap(at(IN_FREE));
      vi.advanceTimersByTime(1000);
      const panBefore = store.viewport.panXUm;
      env.drag(at(IN_FREE), at(IN_FREE, 60));
      expect(store.viewport.panXUm).not.toBe(panBefore);
      expect(store.doc!.zones[0].polygon).toEqual(FREE);

      store.clearSelection();
      vi.advanceTimersByTime(1000);
      env.tap(at(IN_FREE));
      env.tap(at(IN_FREE));
      expect(env.host.fitCanvas).toHaveBeenCalledTimes(1);
      expect(store.selectedZoneId).toBeNull();

      const part = store.placeNewPart('TestPoint_1mm', 45_000, 31_000)!;
      store.setToolMode('group');
      vi.advanceTimersByTime(1000);
      env.tap(env.px(part.xUm, part.yUm));
      expect(store.groupSelection.partIds).toEqual([part.id]);
      vi.advanceTimersByTime(1000);
      env.tap(at(IN_FREE)); // still empty board, as before
      expect(store.groupSelection.partIds).toEqual([]);
    });
  });
});

describe('#204 the card of an area', () => {
  const q = <T extends HTMLElement = HTMLInputElement>(sel: string): T => {
    const el = document.querySelector<T>(sel);
    if (!el) throw new Error(`missing ${sel}`);
    return el;
  };
  const CARD = '[data-selected-zone-card]';
  const project = (): DerivedWorkspace => ({ ...deriveWorkspace(), board: getBoardById('kcomp-v2')! });
  let mod: WorkspaceModule;
  let areaId: string;
  const zone = (): ShieldCopperZone | undefined => state.shield!.zones.find((z) => z.id === areaId);
  const change = (sel: string, value: string | boolean): void => {
    const el = q(sel);
    if (typeof value === 'boolean') el.checked = value;
    else el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const key = (name: string): void => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  };
  const undo = (): void => { mod.history!.undo(); };

  function open(preset: 'beginner' | 'intermediate' | 'professional'): void {
    settingsStore.applyPreset(preset, false);
    const host = document.createElement('div');
    document.body.appendChild(host);
    mod = createShieldWorkspaceModule();
    mod.mount(host, {
      getDerived: project, getActiveNodeId: () => 'main', switchWorkspace: async (id) => id, openHardwareCodeTab: () => {}, setSection: () => {}, t: (k) => k
    });
    mod.onViewportChange!({ size: 'expanded' });
    document.querySelector<HTMLElement>('[data-shield-cli-autotype].active')?.click();
  }
  /** Beside the canvas the areas are a list, for whoever has no mouse. */
  const pick = (id: string): void => {
    document.querySelector<HTMLElement>('[data-shield-phase="route"]')!.click();
    q<HTMLElement>(`[data-select-zone="${id}"]`).click();
  };

  beforeEach(() => {
    document.body.innerHTML = '';
    state.shield = null;
    for (const [prop, value] of [['clientWidth', 800], ['clientHeight', 600]] as const) {
      Object.defineProperty(HTMLCanvasElement.prototype, prop, { configurable: true, get: () => value });
    }
    settingsStore.applyPreset('professional', false);
    // The project comes with an area and a board pour
    const env = createShieldTouchEnv();
    const doc = env.store.doc!;
    areaId = 'z5';
    state.shield = { ...doc, zones: [createDefaultGndZone(doc, 'B.Cu'), { ...createDefaultGndZone(doc, 'F.Cu'), id: areaId, netId: 'NET_5V', polygon: FREE, removeDeadCopper: false }] };
    env.store.dispose();
    document.body.innerHTML = '';
  });
  afterEach(() => {
    closeSheet();
    mod.unmount();
    settingsStore.applyPreset('beginner', false);
    state.shield = null;
    for (const prop of ['clientWidth', 'clientHeight']) delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>)[prop];
  });

  it('shows and changes net, clearance, rank, thermal reliefs and dead copper, each as one step', () => {
    open('professional');
    pick(areaId);
    expect([q('[data-zone-net]').value, q('[data-zone-clr]').value, q('[data-zone-rank]').value]).toEqual(['NET_5V', '9.8', '0']);
    const before = zone()!;
    const steps: Array<[string, string | boolean, Partial<ShieldCopperZone>]> = [
      ['[data-zone-net]', 'NET_3V3', { netId: 'NET_3V3' }],
      ['[data-zone-clr]', '40', { clearanceUm: 1016 }],
      ['[data-zone-rank]', '3', { priority: 3 }],
      ['[data-zone-thermal]', false, { thermalRelief: false }],
      ['[data-zone-dead]', true, { removeDeadCopper: true }]
    ];
    for (const [sel, value, expected] of steps) {
      change(sel, value);
      expect(zone()).toEqual({ ...before, ...expected });
      expect(document.querySelector(CARD)).not.toBeNull();
      undo();
      expect(zone()).toEqual(before);
      expect(document.querySelector(CARD)).not.toBeNull(); // still selected, to try the next value
    }
  });

  it('a field takes no nonsense: empty, 0 and half a number show the stored value again, too little becomes the least', () => {
    open('professional');
    pick(areaId);
    for (const bad of ['', '0', '-4']) {
      change('[data-zone-clr]', bad);
      expect([zone()!.clearanceUm, q('[data-zone-clr]').value]).toEqual([250, '9.8']);
    }
    change('[data-zone-rank]', '');
    expect([zone()!.priority, q('[data-zone-rank]').value]).toEqual([0, '0']);
    change('[data-zone-clr]', '1');
    const least = getDesignRulesPreset('fab-standard-2layer').minClearanceUm;
    expect([zone()!.clearanceUm, Number(q('[data-zone-clr]').value)]).toEqual([least, Number((least / 25.4).toFixed(1))]);
  });

  it('delete: with its button, and with the key; undo brings it back', () => {
    open('professional');
    pick(areaId);
    q<HTMLElement>('[data-zone-delete]').click();
    expect([zone(), document.querySelector(CARD)]).toEqual([undefined, null]);
    undo();
    expect(zone()).toBeDefined();
    pick(areaId);
    document.body.focus();
    key('Delete');
    expect(zone()).toBeUndefined();
  });

  it('works with the keyboard alone: the button of the list keeps the focus, and shows what is selected', () => {
    open('professional');
    document.querySelector<HTMLElement>('[data-shield-phase="route"]')!.click();
    const list = [...document.querySelectorAll<HTMLElement>('[data-select-zone]')];
    expect(list.map((b) => b.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['GND shield.layerBCu', '+5V shield.layerFCu']);
    list[1].click(); // Enter
    expect(q<HTMLElement>(`[data-select-zone="${areaId}"]`).classList.contains('active')).toBe(true);
    const fields = [...document.querySelectorAll<HTMLElement>(`${CARD} :is(input, select, button)`)];
    expect(fields).toHaveLength(6);
    expect(fields.every((f) => f.tabIndex === 0)).toBe(true);
  });

  it('the pour of the board has no net to choose, and its ✕ takes it off the board', () => {
    open('professional');
    pick('zone_gnd_bot');
    expect(document.querySelector('[data-zone-net]')).toBeNull();
    expect(q<HTMLElement>(CARD).textContent).toContain('shield.zoneBoard');
    change('[data-zone-clr]', '20');
    expect(state.shield!.zones.find((z) => z.id === 'zone_gnd_bot')!.clearanceUm).toBe(508);
    q<HTMLElement>('[data-zone-delete]').click();
    expect(state.shield!.zones.map((z) => z.id)).toEqual([areaId]);
  });

  it('says when there is no copper, and shows Beginners only what they know, in mm', () => {
    state.shield = { ...state.shield!, zones: state.shield!.zones.map((z) => (z.id === areaId ? { ...z, removeDeadCopper: true } : z)) };
    open('beginner');
    pick(areaId);
    expect(document.querySelector('[data-zone-empty]')).not.toBeNull();
    expect(q('[data-zone-clr]').value).toBe('0.25');
    expect([...document.querySelectorAll(`${CARD} :is(input, select)`)]).toHaveLength(2);
  });
});

describe('#204 the report of the pours', () => {
  it('names every area without copper, whatever the reason', () => {
    const env = createShieldTouchEnv();
    const board = getBoardById('kcomp-v2')!;
    const doc = env.store.doc!;
    const zone = (id: string, polygon: PointUm[] | undefined, more: Partial<ShieldCopperZone> = {}): ShieldCopperZone => ({ ...createDefaultGndZone(doc, 'F.Cu'), id, ...(polygon ? { polygon } : {}), ...more });
    const { emptyZoneIds } = computeShieldCopperPours({
      ...doc,
      zones: [
        zone('board', undefined),
        zone('dead', FREE, { netId: 'NET_5V' }),
        zone('first', rect(8_000, 40_000, 20_000, 50_000), { netId: 'NET_3V3', removeDeadCopper: false, priority: 2 }),
        zone('displaced', rect(9_000, 41_000, 19_000, 49_000), { netId: 'NET_5V', removeDeadCopper: false }),
        zone('sister', rect(24_000, 40_000, 30_000, 46_000)),
        zone('outside', rect(200_000, 0, 210_000, 10_000), { removeDeadCopper: false }),
        zone('unpoured', rect(34_000, 25_000, 36_000, 27_000), { poured: false })
      ]
    }, board);
    expect([...emptyZoneIds].sort()).toEqual(['dead', 'displaced', 'outside']);
    env.store.dispose();
  });
});
