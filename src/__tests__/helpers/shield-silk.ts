// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shared Vitest fixture for the automatic silkscreen suites (#75, #76): kcomp-v2 sample shield and fab-safety checks.
import { expect } from 'vitest';
import { BOARDS } from '../../boards';
import {
  ShieldCommandStack,
  cmdAddPatternBundle,
  createShieldFromBoard,
  getAutoSilkscreenLabelBoundsUm,
  instantiateCircuitPattern,
  pointInBoardUm,
  resolveAllPads,
  resolveEffectiveOutline,
  type AutoSilkscreenLabel,
  type RectBoundsUm,
  type ResolvedPad
} from '../../core/shield';
import type { BoardProfile, ShieldDocument } from '../../types';

/** kcomp-v2 shield with an N-MOSFET low-side stage (incl. a 2P screw terminal) on D10 and a status LED on D8. */
export function buildKcompSample(): { board: BoardProfile; doc: ShieldDocument } {
  const board = BOARDS['kcomp-v2'];
  let doc = createShieldFromBoard(board);
  const stack = new ShieldCommandStack();
  const mos = instantiateCircuitPattern({ doc, board, patternId: 'nmos-lowside', label: 'fanCtrl', boardPinId: 'D10', originXUm: 25400, originYUm: 25400 });
  doc = stack.execute({ doc }, cmdAddPatternBundle(mos.instance, mos.parts, mos.newNets)).doc;
  const led = instantiateCircuitPattern({ doc, board, patternId: 'status-led', label: 'runLed', boardPinId: 'D8', originXUm: 45720, originYUm: 25400 });
  doc = stack.execute({ doc }, cmdAddPatternBundle(led.instance, led.parts, led.newNets)).doc;
  return { board, doc };
}

export function texts(labels: ReadonlyArray<AutoSilkscreenLabel>, kind?: AutoSilkscreenLabel['kind']): string[] {
  return labels.filter((l) => !kind || l.kind === kind).map((l) => l.text);
}

export function overlaps(a: RectBoundsUm, b: RectBoundsUm): boolean {
  return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
}

function padAndDrillRects(p: ResolvedPad): RectBoundsUm[] {
  const swap = ((p.rotationDeg % 180) + 180) % 180 === 90;
  const hw = (p.shape === 'circle' ? Math.max(p.widthUm, p.heightUm) : swap ? p.heightUm : p.widthUm) / 2;
  const hh = (p.shape === 'circle' ? Math.max(p.widthUm, p.heightUm) : swap ? p.widthUm : p.heightUm) / 2;
  const hd = p.drillUm / 2;
  return [
    { minX: p.xUm - hw, minY: p.yUm - hh, maxX: p.xUm + hw, maxY: p.yUm + hh },
    { minX: p.xUm - hd, minY: p.yUm - hd, maxX: p.xUm + hd, maxY: p.yUm + hd }
  ];
}

/** Every label inside the board, clear of copper pads / drills on its layer and of every other label on it. */
export function expectFabSafe(doc: ShieldDocument, labels: ReadonlyArray<AutoSilkscreenLabel>): void {
  const outline = resolveEffectiveOutline(doc).outline;
  const pads = resolveAllPads(doc);
  const rects = labels.map(getAutoSilkscreenLabelBoundsUm);
  labels.forEach((label, i) => {
    const b = rects[i];
    for (const [x, y] of [[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]]) {
      expect(pointInBoardUm(x, y, outline), `${label.id} corner outside the board`).toBe(true);
    }
    for (const pad of pads) {
      const onLayer = pad.kind !== 'smd' || pad.layers.includes(label.layer === 'F.SilkS' ? 'F.Cu' : 'B.Cu');
      if (!onLayer) continue;
      for (const r of padAndDrillRects(pad)) {
        expect(overlaps(b, r), `${label.id} "${label.text}" overlaps pad ${pad.key}`).toBe(false);
      }
    }
    rects.forEach((other, j) => {
      if (j > i && labels[j].layer === label.layer) {
        expect(overlaps(b, other), `${label.id} overlaps ${labels[j].id}`).toBe(false);
      }
    });
  });
}
