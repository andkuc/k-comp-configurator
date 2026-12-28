// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #206 The KiCad file, read as KiCad reads it: pads and spokes of turned parts, and zones that KiCad fills again
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import {
  computeShieldCopperPours,
  createDefaultGndZone,
  createPlacedPart,
  createShieldFromBoard,
  generateShieldKicadPcb,
  listPlaceableFootprints,
  resolveAllPads
} from '../core/shield';
import { makePadShapePath64, makeThermalSpokesPaths64 } from '../core/shield/pour-paths';
import type { ResolvedPad } from '../core/shield/routing/geom';
import type { MountingSide, PlacedShieldPart, PointUm, ShieldCopperZone, ShieldDocument } from '../types';

const KCOMP = BOARDS['kcomp-v2'];
const bare = createShieldFromBoard(KCOMP);
const GND = 'NET_GND';

interface KicadPad {
  readonly ref: string;
  readonly id: string;
  readonly shape: string;
  readonly at: PointUm;
  readonly corners: PointUm[];
  /** Direction of the spokes on the board, 0 to 90°. */
  readonly spokeDeg: number;
}

/** Turns a point as KiCad does: against the clock on the screen, with y pointing down. */
function turn(xUm: number, yUm: number, deg: number): PointUm {
  const [sin, cos] = [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)];
  return { xUm: yUm * sin + xUm * cos, yUm: yUm * cos - xUm * sin };
}

const um = (mm: string): number => Number(mm) * 1000;

/** The place of a pad turns with its part, but its own angle in the file already is the one on the board. */
function readPads(doc: ShieldDocument): KicadPad[] {
  const [minX, minY] = [Math.min(...doc.outline.polygon.map((p) => p.xUm)), Math.min(...doc.outline.polygon.map((p) => p.yUm))];
  return generateShieldKicadPcb(doc, KCOMP).split('  (footprint ').slice(1).flatMap((text) => {
    const [, x, y, partDeg] = text.match(/^    \(at ([-\d.]+) ([-\d.]+)(?: ([-\d.]+))?\)$/m)!;
    const ref = text.match(/"Reference" "([^"]*)"/)![1];
    return [...text.matchAll(/\(pad "([^"]*)" \w+ (\w+) \(at ([-\d.]+) ([-\d.]+)(?: ([-\d.]+))?\) \(size ([\d.]+) ([\d.]+)\)(.*)/g)].map((m): KicadPad => {
      const move = turn(um(m[3]), um(m[4]), Number(partDeg ?? 0));
      const at = { xUm: um(x) + move.xUm - 50_000 + minX, yUm: um(y) + move.yUm - 50_000 + minY };
      const deg = Number(m[5] ?? 0);
      const [w, h] = [um(m[6]) / 2, um(m[7]) / 2];
      const ownSpokes = m[8].match(/\(thermal_bridge_angle ([-\d.]+)\)/);
      return {
        ref,
        id: m[1],
        shape: m[2],
        at,
        corners: [[-w, -h], [w, -h], [w, h], [-w, h]].map(([a, b]) => turn(a, b, deg)).map((p) => ({ xUm: at.xUm + p.xUm, yUm: at.yUm + p.yUm })),
        // Without a value KiCad takes 45° for round pads and 90° for the others, counted from the pad
        spokeDeg: (deg + (ownSpokes ? Number(ownSpokes[1]) : m[2] === 'circle' ? 45 : 90)) % 90
      };
    });
  });
}

const far = (a: PointUm, b: PointUm): number => Math.hypot(a.xUm - b.xUm, a.yUm - b.yUm);

/** Largest distance from a corner of our pad to the nearest corner of KiCad's. */
const cornerError = (own: ResolvedPad, theirs: KicadPad): number =>
  Math.max(...makePadShapePath64(own).map((p) => Math.min(...theirs.corners.map((c) => far({ xUm: p.x, yUm: p.y }, c)))));

function ownSpokeDeg(pad: ResolvedPad): number {
  const [a, b] = makeThermalSpokesPaths64({ ...pad, widthUm: 4000, heightUm: 4000 }, 300, 250)[0]; // a long side, seen on the screen
  return (((Math.atan2(a.y - b.y, b.x - a.x) * 180) / Math.PI) % 90 + 90) % 90;
}

const LIBRARY = listPlaceableFootprints().map((f) => f.id);

function boardWithTurned(rotationDeg: number, side: MountingSide): ShieldDocument {
  const parts = LIBRARY.map((id, i): PlacedShieldPart => ({
    ...createPlacedPart(bare, id, 20_000 + (i % 6) * 60_000, 20_000 + Math.floor(i / 6) * 60_000, { side, rotationDeg })!,
    id: `p${i}`,
    refDes: `T${i}`
  }));
  return { ...bare, parts };
}

describe('#206 pads of turned parts', () => {
  const cases = [0, 30, 45, 90, 180, 270].flatMap((deg) => (['top', 'bottom'] as const).map((side) => [deg, side] as const));

  it.each(cases)('every footprint of the library, turned by %i° (%s)', (deg, side) => {
    const doc = boardWithTurned(deg, side);
    const theirs = new Map(readPads(doc).map((p) => [`${p.ref}.${p.id}`, p]));
    const own = resolveAllPads(doc);
    expect(own.length).toBeGreaterThan(80);
    const wrong = own.flatMap((pad) => {
      const pcb = theirs.get(`${pad.refDes}.${pad.padId}`)!;
      const name = `${LIBRARY[Number(pad.refDes.slice(1))]}.${pad.padId}`;
      const isRound = pad.shape === 'circle' || pad.shape === 'oval';
      const spokeOff = Math.abs(((pcb.spokeDeg - ownSpokeDeg(pad) + 135) % 90) - 45);
      return [
        ...(far(pcb.at, pad) > 2 ? [`${name} place`] : []),
        ...(!isRound && cornerError(pad, pcb) > 3 ? [`${name} shape`] : []),
        ...(pad.kind !== 'npth' && spokeOff > 0.1 ? [`${name} spokes`] : [])
      ];
    });
    expect(wrong).toEqual([]);
  });

  it('a part that is not turned has no angles in its pads', () => {
    const file = generateShieldKicadPcb(boardWithTurned(0, 'top'), KCOMP);
    expect(file.match(/\(pad "[^"]*" \w+ \w+ \(at [-\d.]+ [-\d.]+\)/g)!.length).toBe(file.match(/\(pad /g)!.length);
  });

  it('name and value of a part on the bottom are mirrored, as KiCad expects it there', () => {
    const texts = (side: MountingSide): string[] => generateShieldKicadPcb(boardWithTurned(90, side), KCOMP).match(/\(property .*/g)!;
    expect(texts('bottom').length).toBe(2 * LIBRARY.length);
    expect(texts('bottom').every((l) => l.includes('(layer "B.Fab")') && l.endsWith('(justify mirror)))'))).toBe(true);
    expect(texts('top').some((l) => l.includes('mirror'))).toBe(false);
  });
});

describe('#206 zones that KiCad fills again', () => {
  const POUR = createDefaultGndZone(bare, 'F.Cu');
  const PIN = resolveAllPads(bare).find((p) => p.netId === 'NET_5V')!;
  const rect = (x0: number, y0: number, x1: number, y1: number): PointUm[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([dx, dy]) => ({ xUm: PIN.xUm + dx, yUm: PIN.yUm + dy }));
  /** On the pin, and beside it without any connection. */
  const ON_PIN = rect(-2_500, -9_000, 2_500, 2_500);
  const ALONE = rect(-2_500, -14_000, 2_500, -8_000);
  const area = (polygon: PointUm[], patch: Partial<ShieldCopperZone> = {}): ShieldCopperZone => ({ ...POUR, id: 'z5', netId: 'NET_5V', polygon, ...patch });
  const zonesIn = (file: string): Array<{ net: string; priority: number; keeps: boolean; fills: number }> =>
    file.split('  (zone\n').slice(1).map((z) => ({
      net: z.match(/\(net_name "(\w+)"\)/)![1],
      priority: Number(z.match(/\(priority (\d+)\)/)![1]),
      keeps: z.includes('(fill yes (island_removal_mode 1) '),
      fills: z.split('(filled_polygon').length - 1
    }));
  const zonesOf = (...zones: ShieldCopperZone[]): ReturnType<typeof zonesIn> => zonesIn(generateShieldKicadPcb({ ...bare, zones }, KCOMP));

  it('dead copper stays only where it was meant to stay', () => {
    expect(zonesOf(POUR, area(ON_PIN, { removeDeadCopper: false }))).toEqual([
      { net: GND, priority: 0, keeps: false, fills: 1 },
      { net: 'NET_5V', priority: 1, keeps: true, fills: 1 }
    ]);
    expect(zonesOf(POUR, area(ALONE, { removeDeadCopper: false }))[1]).toMatchObject({ net: 'NET_5V', keeps: true, fills: 1 });
  });

  it.each([
    ['all dead copper', area(ALONE)],
    ['cleared', area(ON_PIN, { poured: false })]
  ])('an area without copper is not in the file, or KiCad would fill it: %s', (_, zone) => {
    expect(zonesOf(POUR, zone)).toEqual([{ net: GND, priority: 0, keeps: false, fills: 1 }]);
  });

  it('an area that is one piece with another one stays, although the fill is written there', () => {
    const [first, second, ...more] = zonesOf(area(ON_PIN), area(rect(-2_500, -14_000, 2_500, -5_000), { id: 'z6' }));
    expect(more).toEqual([]);
    expect(first.fills + second.fills).toBe(1);
  });

  it('the pours of the editor give the same file', () => {
    const doc = { ...bare, zones: [POUR, area(ALONE), area(ON_PIN, { id: 'z6', removeDeadCopper: false })] };
    expect(generateShieldKicadPcb(doc, KCOMP, computeShieldCopperPours(doc, KCOMP))).toBe(generateShieldKicadPcb(doc, KCOMP));
  });
});
