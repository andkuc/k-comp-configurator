// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for Shield PCB Editor v1b (Group, Ripup, Bi-Directional Name/Value Sync, Route/Via Options & Ruler/MARK)
import { afterEach, describe, expect, it } from 'vitest';
import { getBoardById } from '../boards';
import { addDiscretePart, createEmptyCircuit } from '../core/circuit';
import {
  build45PolylineUm,
  cmdAddRoute,
  computeRulerMetrics,
  findConnectedTracePathIds,
  selectGroupInRect
} from '../core/shield';
import type { DerivedWorkspace } from '../store/bus';
import { renderShieldOptionsBarHtml } from '../workspaces/views/shield/options-bar';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { getShieldSkillCapabilities } from '../workspaces/views/shield/skill-capabilities';
import { SHIELD_TOOLS } from '../workspaces/views/shield/tool-registry';
import { state } from './helpers/project-state';

const tMock = (key: string): string => key;

function makeDerived(boardId = 'kcomp-v2'): DerivedWorkspace {
  const board = getBoardById(boardId);
  if (!board) throw new Error(`Missing board ${boardId}`);
  return {
    board,
    dipStates: [],
    uartAssignments: {},
    warnings: [],
    sram: { used: 0, total: 2048, breakdown: [] },
    usbCurrent: { total: 40, base: 40, onboardMa: 0, extMa: 0, breakdown: [] },
    netlist: {
      boardId: board.id,
      logicVoltage: 5,
      carrierEnabled: false,
      nets: [],
      unconnectedPins: [],
      stats: { totalNets: 0, totalConnections: 0, powerNets: 0, i2cDevices: 0, uartChannels: 0 }
    }
  };
}

describe('Shield v1b — Ripup Graph Traversal, Pour Unpour & Undo/Redo', () => {
  afterEach(() => {
    state.circuit = null;
    state.shield = null;
  });

  it('removes single segment, connected path, full net, and unpours/repours copper zones with full Undo symmetry', () => {
    const board = getBoardById('kcomp-v2')!;
    const store = new ShieldSessionStore();
    store.hydrateForBoard(board);

    // Seed a 3-segment chain on F.Cu + 1 via + 1 B.Cu segment for NET_5V, plus 1 separate NET_GND trace
    store.execute(
      cmdAddRoute(
        [
          { id: 't1', netId: 'NET_5V', layer: 'F.Cu', x1Um: 10000, y1Um: 10000, x2Um: 15000, y2Um: 10000, widthUm: 400 },
          { id: 't2', netId: 'NET_5V', layer: 'F.Cu', x1Um: 15000, y1Um: 10000, x2Um: 20000, y2Um: 15000, widthUm: 400 },
          { id: 't3', netId: 'NET_5V', layer: 'F.Cu', x1Um: 20000, y1Um: 15000, x2Um: 25000, y2Um: 15000, widthUm: 400 },
          { id: 't4', netId: 'NET_5V', layer: 'B.Cu', x1Um: 25000, y1Um: 15000, x2Um: 30000, y2Um: 15000, widthUm: 400 },
          { id: 'tg', netId: 'NET_GND', layer: 'F.Cu', x1Um: 10000, y1Um: 25000, x2Um: 20000, y2Um: 25000, widthUm: 400 }
        ],
        [{ id: 'v1', netId: 'NET_5V', xUm: 25000, yUm: 15000, drillUm: 400, diameterUm: 800 }],
        'Seed Routes'
      )
    );

    // Path traversal from t2 finds t1, t2, t3 on F.Cu (stops at via v1 & does not include B.Cu t4 or NET_GND tg)
    const pathIds = findConnectedTracePathIds(store.doc!, 't2', store.cachedPads);
    expect(new Set(pathIds)).toEqual(new Set(['t1', 't2', 't3']));

    // 1. Segment ripup removes only t2, undo restores it
    expect(store.ripupAtPoint(17500, 12500, 'segment')).toBe(true);
    expect(store.doc!.traces.map((t) => t.id)).not.toContain('t2');
    expect(store.doc!.traces.map((t) => t.id)).toContain('t1');
    expect(store.undo()).toBe(true);
    expect(store.doc!.traces.map((t) => t.id)).toContain('t2');

    // 2. Path ripup removes t1+t2+t3, leaves t4+tg+v1
    expect(store.ripupAtPoint(17500, 12500, 'path')).toBe(true);
    expect(store.doc!.traces.map((t) => t.id)).toEqual(['t4', 'tg']);
    expect(store.undo()).toBe(true);
    expect(store.doc!.traces).toHaveLength(5);

    // 3. Net ripup removes all NET_5V traces + v1, leaves NET_GND tg
    expect(store.ripupAtPoint(17500, 12500, 'net')).toBe(true);
    expect(store.doc!.traces.map((t) => t.id)).toEqual(['tg']);
    expect(store.doc!.vias).toHaveLength(0);
    expect(store.undo()).toBe(true);
    expect(store.doc!.vias).toHaveLength(1);

    // 4. Copper Pour unpour keeps zone outline but drops computed islands; repour restores islands
    store.toggleGndPour('B.Cu');
    expect(store.doc!.zones.some((z) => z.layer === 'B.Cu')).toBe(true);
    const islandsBefore = store.pours?.islands.length ?? 0;
    expect(islandsBefore).toBeGreaterThan(0);

    expect(store.ripupAtPoint(5000, 5000, 'pour')).toBe(true);
    expect(store.doc!.zones.find((z) => z.layer === 'B.Cu')?.poured).toBe(false);
    expect(store.pours?.islands.length ?? 0).toBe(0);

    expect(store.repourAllZones()).toBe(true);
    expect(store.doc!.zones.find((z) => z.layer === 'B.Cu')?.poured).toBe(true);
    expect(store.pours?.islands.length ?? 0).toBe(islandsBefore);
  });
});

describe('Shield v1b — Group Selection, Multi-Object Edits & Lock/Sync Protection', () => {
  afterEach(() => {
    state.circuit = null;
    state.shield = null;
  });

  it('selects, moves, rotates, flips, and safely deletes groups while protecting locked & synced parts', () => {
    const board = getBoardById('kcomp-v2')!;
    const c0 = createEmptyCircuit(board.id);
    const { doc: c1 } = addDiscretePart(c0, 'resistor', { refDes: 'R1', params: { ohms: 1000 } });
    state.circuit = c1;

    const store = new ShieldSessionStore();
    store.hydrateForBoard(board);

    // Place a standalone mechanical testpoint near (30mm, 30mm)
    const tp = store.placeNewPart('TestPoint_1mm', 30000, 30000);
    expect(tp).not.toBeNull();
    const syncedR = store.doc!.parts.find((p) => p.refDes === 'R1')!;
    store.setPartCoords(syncedR.id, 35000, 30000);

    store.execute(
      cmdAddRoute(
        [{ id: 'gt1', netId: 'NET_5V', layer: 'F.Cu', x1Um: 30000, y1Um: 30000, x2Um: 35000, y2Um: 30000, widthUm: 400 }],
        [{ id: 'gv1', netId: 'NET_5V', xUm: 32500, yUm: 30000, drillUm: 400, diameterUm: 800 }]
      )
    );

    // Select bounding box covering both tp, syncedR, gt1, gv1 (locked headers excluded even if inside full board rect)
    const sel = store.selectGroupRect(0, 0, 120000, 120000, false);
    expect(sel.partIds).toContain(tp!.id);
    expect(sel.partIds).toContain(syncedR.id);
    expect(sel.partIds.every((id) => !store.doc!.parts.find((p) => p.id === id)?.locked)).toBe(true);
    expect(sel.traceIds).toContain('gt1');
    expect(sel.viaIds).toContain('gv1');

    // Move group +2540um X, +1270um Y and verify undo
    const origTpX = store.doc!.parts.find((p) => p.id === tp!.id)!.xUm;
    expect(store.moveGroup(2540, 1270)).toBe(true);
    expect(store.doc!.parts.find((p) => p.id === tp!.id)!.xUm).toBe(origTpX + 2540);
    expect(store.doc!.traces.find((t) => t.id === 'gt1')!.x1Um).toBe(32540);
    expect(store.doc!.vias.find((v) => v.id === 'gv1')!.yUm).toBe(31270);
    expect(store.undo()).toBe(true);
    expect(store.doc!.parts.find((p) => p.id === tp!.id)!.xUm).toBe(origTpX);

    // Rotate & Flip group
    expect(store.rotateGroup(90)).toBe(true);
    expect(store.doc!.parts.find((p) => p.id === tp!.id)!.rotationDeg).toBe(90);
    expect(store.flipGroup()).toBe(true);
    expect(store.doc!.parts.find((p) => p.id === tp!.id)!.side).toBe('bottom');
    expect(store.doc!.traces.find((t) => t.id === 'gt1')!.layer).toBe('B.Cu');

    // Delete group removes standalone tp, gt1, gv1, but MUST protect electrical-synced R1
    expect(store.deleteGroup()).toBe(true);
    expect(store.doc!.parts.some((p) => p.id === tp!.id)).toBe(false);
    expect(store.doc!.parts.some((p) => p.id === syncedR.id)).toBe(true);
    expect(store.doc!.traces).toHaveLength(0);
    expect(store.doc!.vias).toHaveLength(0);

    // Toggle selection helper check
    const toggled = selectGroupInRect(store.doc!, 0, 0, 120000, 120000, { partIds: [syncedR.id], traceIds: [], viaIds: [] }, 'toggle');
    expect(toggled.partIds).not.toContain(syncedR.id);
  });
});

describe('Shield v1b — Bi-Directional Name/Value Sync, Routing/Via Options & Ruler/MARK', () => {
  afterEach(() => {
    state.circuit = null;
    state.shield = null;
  });

  it('syncs Name and Value bi-directionally with state.circuit with full Undo/Redo and protects locked headers', () => {
    const board = getBoardById('kcomp-v2')!;
    const c0 = createEmptyCircuit(board.id);
    const { doc: c1, part: cp } = addDiscretePart(c0, 'resistor', { refDes: 'R1', params: { ohms: 220 } });
    state.circuit = c1;

    const store = new ShieldSessionStore();
    store.hydrateForBoard(board);
    const sp = store.doc!.parts.find((p) => p.sourceCircuitPartId === cp.id)!;
    const lockedHdr = store.doc!.parts.find((p) => p.locked)!;

    // Locked header cannot be renamed
    expect(store.updatePartMeta(lockedHdr.id, { refDes: 'HACK' })).toBe(false);
    expect(store.doc!.parts.find((p) => p.id === lockedHdr.id)!.refDes).toBe(lockedHdr.refDes);

    // Synced circuit part updates both Shield and Circuit symmetrically
    expect(store.updatePartMeta(sp.id, { refDes: 'R_LED', valueLabel: '4.7 kΩ' })).toBe(true);
    expect(store.doc!.parts.find((p) => p.id === sp.id)!.refDes).toBe('R_LED');
    expect(store.doc!.parts.find((p) => p.id === sp.id)!.valueLabel).toBe('4.7 kΩ');
    expect(state.circuit!.parts.find((p) => p.id === cp.id)!.refDes).toBe('R_LED');
    expect(state.circuit!.parts.find((p) => p.id === cp.id)!.valueLabel).toBe('4.7 kΩ');

    expect(store.undo()).toBe(true);
    expect(store.doc!.parts.find((p) => p.id === sp.id)!.refDes).toBe('R1');
    expect(state.circuit!.parts.find((p) => p.id === cp.id)!.refDes).toBe('R1');

    expect(store.redo()).toBe(true);
    expect(state.circuit!.parts.find((p) => p.id === cp.id)!.refDes).toBe('R_LED');
  });

  it('supports extended knee modes (45°, 90°, Free), custom Via params, Ruler metrics & 9 active tools in Options Bar', () => {
    // Knee modes
    expect(build45PolylineUm(0, 0, 10000, 4000, 'ortho-hv')).toEqual([
      { xUm: 0, yUm: 0 },
      { xUm: 10000, yUm: 0 },
      { xUm: 10000, yUm: 4000 }
    ]);
    expect(build45PolylineUm(0, 0, 10000, 4000, 'ortho-vh')).toEqual([
      { xUm: 0, yUm: 0 },
      { xUm: 0, yUm: 4000 },
      { xUm: 10000, yUm: 4000 }
    ]);
    expect(build45PolylineUm(0, 0, 10000, 4000, 'free')).toEqual([
      { xUm: 0, yUm: 0 },
      { xUm: 10000, yUm: 4000 }
    ]);

    // Ruler geometry
    const m = computeRulerMetrics(1000, 2000, 4000, 6000);
    expect(m.dxUm).toBe(3000);
    expect(m.dyUm).toBe(4000);
    expect(m.distUm).toBe(5000);
    expect(m.angleDeg).toBeCloseTo(53.1, 1);

    // All 15 tools active after v2
    expect(SHIELD_TOOLS.filter((t) => t.available)).toHaveLength(15);

    // Default Fab rules: 16 mil (406 um) trace width & sensible 20 mil / 40 mil (508 / 1016 um) default Via
    const derived = makeDerived('kcomp-v2');
    const store = new ShieldSessionStore();
    store.hydrateForBoard(derived.board);
    expect(store.doc!.rules.defaultTraceWidthUm).toBe(406);
    store.setToolMode('via');
    expect(store.dropViaAndFlipLayer(15000, 15000)).toBe(true);
    const defaultVia = store.doc!.vias[0];
    expect(defaultVia.drillUm).toBe(508);
    expect(defaultVia.diameterUm).toBe(1016);

    // Custom Via placement
    store.viaNetId = 'NET_5V';
    store.viaDrillUm = 500;
    store.viaDiameterUm = 1100;
    expect(store.dropViaAndFlipLayer(20000, 20000)).toBe(true);
    const v = store.doc!.vias[1];
    expect(v.netId).toBe('NET_5V');
    expect(v.drillUm).toBe(500);
    expect(v.diameterUm).toBe(1100);

    // Options bar rendering across v1b tools
    const pro = getShieldSkillCapabilities('professional');
    store.setToolMode('route');
    expect(renderShieldOptionsBarHtml(store, derived, pro, tMock)).toContain('data-opt-route-width');
    store.setToolMode('ripup');
    expect(renderShieldOptionsBarHtml(store, derived, pro, tMock)).toContain('data-opt-ripup-mode="path"');
    store.setToolMode('group');
    expect(renderShieldOptionsBarHtml(store, derived, pro, tMock)).toContain('data-opt-grp="rotate"');
    store.setToolMode('ruler');
    store.markOriginUm = { xUm: 10000, yUm: 10000 };
    expect(renderShieldOptionsBarHtml(store, derived, pro, tMock)).toContain('data-opt-clear-mark');
  });
});
