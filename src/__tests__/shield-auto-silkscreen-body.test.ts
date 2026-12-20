// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #76 Connector Pin Labels Outside the Part Body: Screw Terminals, 90° Headers, Unchanged Headers & Module Sockets
// #78 Pin Labels for Every Connector Footprint (I2C Socket), None for Wire Jumpers & Test Points
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import {
  buildAutoSilkscreenLabels,
  buildJumperFootprintId,
  buildModuleGraduationCommand,
  cmdAddPatternBundle,
  cmdPlacePart,
  createPlacedPart,
  createShieldFromBoard,
  getAutoSilkscreenLabelBoundsUm,
  getFootprintDef,
  instantiateCircuitPattern,
  resolveAllPads,
  transformLocalToWorldUm,
  type AutoSilkscreenLabel,
  type RectBoundsUm,
  type ResolvedPad
} from '../core/shield';
import type { BoardProfile, PlacedShieldPart, ShieldDocument } from '../types';
import { buildKcompSample, expectFabSafe, texts } from './helpers/shield-silk';

/** World bounds of the part's silkscreen body rectangle, stroke included (parts at 90° steps). */
function silkBodyWorld(part: PlacedShieldPart): RectBoundsUm {
  const r = getFootprintDef(part.footprintId)!.silkscreen[0];
  if (r.kind !== 'rect') throw new Error(`${part.footprintId}: expected a rect body`);
  const hs = (r.widthStrokeUm ?? 150) / 2;
  const a = transformLocalToWorldUm(r.xUm - hs, r.yUm - hs, part);
  const b = transformLocalToWorldUm(r.xUm + r.widthUm + hs, r.yUm + r.heightUm + hs, part);
  return { minX: Math.min(a.xUm, b.xUm), minY: Math.min(a.yUm, b.yUm), maxX: Math.max(a.xUm, b.xUm), maxY: Math.max(a.yUm, b.yUm) };
}

/** Signed gap between two rectangles (> 0: apart). */
function rectGapUm(a: RectBoundsUm, b: RectBoundsUm): number {
  return Math.max(b.minX - a.maxX, a.minX - b.maxX, b.minY - a.maxY, a.minY - b.maxY);
}

/** Distance from the label's own pad centre to the label's near edge. */
function padGapUm(label: AutoSilkscreenLabel, pads: ReadonlyArray<ResolvedPad>): number {
  const padId = label.id.slice(label.id.lastIndexOf(':') + 1);
  const pad = pads.find((p) => p.partId === label.partId && p.padId === padId)!;
  const pt = { minX: pad.xUm, minY: pad.yUm, maxX: pad.xUm, maxY: pad.yUm };
  return rectGapUm(getAutoSilkscreenLabelBoundsUm(label), pt);
}

describe('#76 connector pin labels outside the part body', () => {
  /** Sample plus a rotated 3P terminal, a mirrored bottom terminal, a vertical pin header and a BMP280 module socket. */
  function buildConnectorSample(): { board: BoardProfile; doc: ShieldDocument } {
    const sample = buildKcompSample();
    let doc = sample.doc;
    const add = (fpId: string, x: number, y: number, opts: { side?: 'top' | 'bottom'; rotationDeg?: number }, padNets: Record<string, string>): void => {
      const part = createPlacedPart(doc, fpId, x, y, opts);
      expect(part, fpId).not.toBeNull();
      doc = cmdPlacePart({ ...part!, padNets }).apply(doc);
    };
    add('Terminal_5.08mm_3P', 60960, 40640, { rotationDeg: 90 }, { '1': 'NET_5V', '2': 'NET_GND', '3': 'NET_D9' });
    add('Terminal_5.08mm_2P', 20320, 45720, { side: 'bottom', rotationDeg: 270 }, { '1': 'NET_5V', '2': 'NET_GND' });
    add('PinHeader_1x3_P2.54mm_Vertical', 50800, 48260, {}, { '1': 'NET_5V', '2': 'NET_GND', '3': 'NET_D9' });
    const bmp = CATALOG.components.find((c) => c.id === 'bmp280')!;
    const inst = { instanceId: 'bmp', compId: 'bmp280', i2cHeader: null, pinMap: { VCC: 'PWR_5V', GND: 'PWR_GND1', SCL: 'TOP_SCL', SDA: 'TOP_SDA' }, customPos: null, rotation: 0 };
    doc = buildModuleGraduationCommand(doc, sample.board, inst, bmp, 'socket-on-shield', 30480, 40640)!.apply(doc);
    return { board: sample.board, doc };
  }

  it('screw-terminal pin labels clear the body by the gap, stay on the board and none is dropped (any rotation, both sides)', () => {
    const { board, doc } = buildConnectorSample();
    const labels = buildAutoSilkscreenLabels(doc, board);
    const pads = resolveAllPads(doc);
    const terminals = doc.parts.filter((p) => p.footprintId.startsWith('Terminal_'));
    expect(terminals.map((t) => `${t.footprintId}@${t.rotationDeg}/${t.side}`)).toEqual(['Terminal_5.08mm_2P@0/top', 'Terminal_5.08mm_3P@90/top', 'Terminal_5.08mm_2P@270/bottom']);
    for (const t of terminals) {
      const own = labels.filter((l) => l.partId === t.id && l.kind === 'pin');
      expect(own.map((l) => l.id).sort(), t.refDes).toEqual(Object.keys(t.padNets).map((id) => `${t.id}:pin:${id}`).sort());
      const body = silkBodyWorld(t);
      for (const l of own) {
        const gap = rectGapUm(getAutoSilkscreenLabelBoundsUm(l), body);
        expect(gap, `${l.id} "${l.text}" vs. body`).toBeGreaterThanOrEqual(199);
        expect(gap, `${l.id} "${l.text}" vs. body`).toBeLessThanOrEqual(202);
        expect(padGapUm(l, pads)).toBeGreaterThan(1900);
        expect(l.layer).toBe(t.side === 'bottom' ? 'B.SilkS' : 'F.SilkS');
        expect(l.mirror).toBe(t.side === 'bottom');
      }
    }
    expect(texts(labels.filter((l) => l.partId === terminals[0].id))).toEqual(expect.arrayContaining(['LOAD', 'D']));
    expect(texts(labels.filter((l) => l.partId === terminals[1].id))).toContain('D9'); // #77: NET_D9 is "~D9 (PWM)"
    expect(texts(labels, 'pin').filter((t) => /[(~]/.test(t))).toEqual([]);
    expectFabSafe(doc, labels);
    expect(buildAutoSilkscreenLabels(doc, board)).toEqual(labels);
  });

  it('pin-header, base-header and module-bridge labels keep the 1.9 mm rule; module sockets keep them inside their outline', () => {
    const { board, doc } = buildConnectorSample();
    const labels = buildAutoSilkscreenLabels(doc, board);
    const pads = resolveAllPads(doc);
    const partById = new Map(doc.parts.map((p) => [p.id, p]));
    const fixed = labels.filter((l) => l.kind === 'pin' && !partById.get(l.partId)!.footprintId.startsWith('Terminal_'));
    const kinds = new Set(fixed.map((l) => partById.get(l.partId)!).map((p) => (p.role === 'discrete' ? p.footprintId.split('_')[0] : p.role)));
    expect([...kinds].sort()).toEqual(['PinHeader', 'base-header', 'module-bridge']);
    for (const l of fixed) {
      const gap = padGapUm(l, pads);
      expect(gap, `${l.id} "${l.text}"`).toBeGreaterThanOrEqual(1899);
      expect(gap, `${l.id} "${l.text}"`).toBeLessThanOrEqual(1901);
    }
    const mod = doc.parts.find((p) => p.role === 'module-bridge')!;
    const modBody = silkBodyWorld(mod);
    const modLabels = fixed.filter((l) => l.partId === mod.id);
    expect(modLabels.length).toBeGreaterThan(0);
    for (const l of modLabels) {
      const r = getAutoSilkscreenLabelBoundsUm(l);
      expect(r.minX >= modBody.minX && r.maxX <= modBody.maxX && r.minY >= modBody.minY && r.maxY <= modBody.maxY, l.id).toBe(true);
    }
  });

  it('90° headers keep labels next to the pads on the short body side; past the body only when there is no room', () => {
    const board = BOARDS['kcomp-v2'];
    let doc = createShieldFromBoard(board);
    // Board x 14.5..68.5 mm, centre x 41.5 mm; the header row runs along y, its body (housing + pins) along local +y
    const cases = [
      { x: 62000, y: 30480, rot: 270, padGap: 1900, side: -1 }, // pins out over the right edge: labels inward, as in #75
      { x: 50800, y: 45720, rot: 90, padGap: 1900, side: 1 }, // body toward the centre: labels behind the pads, not under a mated plug
      { x: 66500, y: 22860, rot: 90, padGap: 6505, side: -1 } // body inward, no room behind the pads: fallback just past the body
    ];
    const ids = cases.map(({ x, y, rot }) => {
      const part = createPlacedPart(doc, 'PinHeader_1x3_P2.54mm_Horizontal', x, y, { rotationDeg: rot })!;
      doc = cmdPlacePart({ ...part, padNets: { '1': 'NET_5V', '2': 'NET_GND', '3': 'NET_D9' } }).apply(doc);
      return part.id;
    });
    const labels = buildAutoSilkscreenLabels(doc, board);
    const pads = resolveAllPads(doc);
    cases.forEach((c, i) => {
      const part = doc.parts.find((p) => p.id === ids[i])!;
      const body = silkBodyWorld(part);
      const own = labels.filter((l) => l.partId === part.id && l.kind === 'pin');
      expect(own, `case ${i}`).toHaveLength(3);
      for (const l of own) {
        const r = getAutoSilkscreenLabelBoundsUm(l);
        const gap = padGapUm(l, pads);
        expect(gap, `case ${i} ${l.text}`).toBeGreaterThanOrEqual(c.padGap - 1);
        expect(gap, `case ${i} ${l.text}`).toBeLessThanOrEqual(c.padGap + 1);
        expect(Math.sign((r.minX + r.maxX) / 2 - part.xUm), `case ${i} ${l.text} side`).toBe(c.side);
        expect(rectGapUm(r, body), `case ${i} ${l.text} vs. body`).toBeGreaterThanOrEqual(199);
      }
    });
    expectFabSafe(doc, labels);
  });
});

describe('#78 pin labels for every connector footprint', () => {
  it('the I2C tap socket prints VCC/GND/SCL/SDA 1.9 mm from its pads; wire jumpers and test points stay unlabelled', () => {
    const board = BOARDS['kcomp-v2'];
    let doc = createShieldFromBoard(board);
    const tap = instantiateCircuitPattern({ doc, board, patternId: 'i2c-bus-tap', label: 'tap', originXUm: 40640, originYUm: 33020 });
    doc = cmdAddPatternBundle(tap.instance, tap.parts, tap.newNets).apply(doc);
    const add = (fpId: string, x: number, y: number, padNets: Record<string, string>): string => {
      const part = createPlacedPart(doc, fpId, x, y)!;
      doc = cmdPlacePart({ ...part, padNets }).apply(doc);
      return part.id;
    };
    const jumperId = add(buildJumperFootprintId(7.62), 30480, 45720, { '1': 'NET_5V', '2': 'NET_5V' });
    const tpId = add('TestPoint_1mm', 50800, 45720, { '1': 'NET_GND' });
    const labels = buildAutoSilkscreenLabels(doc, board);
    const pads = resolveAllPads(doc);
    const socket = doc.parts.find((p) => p.footprintId === 'I2C_Socket_4P_2.54mm')!;
    const own = labels.filter((l) => l.partId === socket.id && l.kind === 'pin');
    expect(own.map((l) => l.text)).toEqual(['VCC', 'GND', 'SCL', 'SDA']);
    for (const l of own) {
      expect(padGapUm(l, pads), l.text).toBeGreaterThanOrEqual(1899);
      expect(padGapUm(l, pads), l.text).toBeLessThanOrEqual(1901);
      expect(rectGapUm(getAutoSilkscreenLabelBoundsUm(l), silkBodyWorld(socket))).toBeGreaterThan(0);
    }
    for (const id of [jumperId, tpId]) {
      expect(labels.filter((l) => l.partId === id && l.kind === 'pin'), id).toEqual([]);
      expect(labels.some((l) => l.partId === id && l.kind === 'refdes'), id).toBe(true);
    }
    expectFabSafe(doc, labels);
  });
});
