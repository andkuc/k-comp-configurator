// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #166: a New Module or Circuit Part Gets a Free Place on the Shield, Never the One of a Part That Is There Already
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import { addDiscretePart, createEmptyCircuit, syncHardwareAndCircuitToShield } from '../core/circuit';
import { createPlacementArea, findCollisionFreeSpot, findLastRoom, type PlacedOn, type PlacementArea, type PlacementBoxUm } from '../core/circuit/shield-placement';
import { createShieldFromBoard, getFootprintDef, getOutlineBoundsUm, getPartCourtyardBoundsUm, mmToUm, registerDynamicFootprint, rebuildShieldOutlineFromRect, resolveEffectiveOutline } from '../core/shield';
import type { ActiveComponentInstance, BoardProfile, CircuitDocument, CircuitPartInstance, PlacedShieldPart, PointUm, ShieldDocument } from '../types';
import { makeRandom } from './helpers/section-oracle';
import { ESP32, KCOMP, withPart } from './helpers/section-scenes';

const SHIELDS = [
  ['kcomp-v2', 'compact-header'],
  ['kcomp-v2', 'full-cutout'],
  ['esp32-s3-devkit', 'wing-carrier-70x76'],
  ['esp32-s3-devkit', 'compact-carrier-35x72']
] as const;

const modules = (...ids: string[]): ActiveComponentInstance[] =>
  ids.map((compId, i) => ({ instanceId: `m${i}_${compId}`, compId, i2cHeader: null, pinMap: {}, customPos: null, rotation: 0 }));
type Params = CircuitPartInstance['params'];
const circuitOf = (board: BoardProfile, ...parts: Array<string | [string, Params]>): CircuitDocument =>
  parts.reduce<CircuitDocument>((doc, p) => (typeof p === 'string' ? addDiscretePart(doc, p).doc : addDiscretePart(doc, p[0], { params: p[1] }).doc), createEmptyCircuit(board.id));
const sync = (board: BoardProfile, existingShield: ShieldDocument, activeModules: ActiveComponentInstance[], circuit: CircuitDocument | null = null): ShieldDocument =>
  syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules, circuit, existingShield }).doc;

const boxOf = (p: PlacedShieldPart): PlacementBoxUm => getPartCourtyardBoundsUm(p);
const overlap = (a: PlacementBoxUm, b: PlacementBoxUm): boolean => a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
/** What a part covers: names, for messages that say something. */
const coveredBy = (doc: ShieldDocument, part: PlacedShieldPart): string[] =>
  doc.parts.filter((p) => p !== part && overlap(boxOf(p), boxOf(part))).map((p) => p.refDes);
const partOf = (doc: ShieldDocument, match: Partial<PlacedShieldPart>): PlacedShieldPart =>
  doc.parts.find((p) => Object.entries(match).every(([k, v]) => p[k as keyof PlacedShieldPart] === v))!;
const moveTo = (doc: ShieldDocument, id: string, at: PointUm): ShieldDocument => ({ ...doc, parts: doc.parts.map((p) => (p.id === id ? { ...p, ...at } : p)) });
/** Every part of `before` that is still there, unchanged, down to the last field. */
function expectNothingMoved(before: ShieldDocument, after: ShieldDocument): void {
  const byId = new Map(after.parts.map((p) => [p.id, p]));
  for (const p of before.parts) expect(byId.get(p.id), p.refDes).toEqual(p);
}

const NINE_VOLT: Params = { cellType: '9V', holderPreset: 'rapid-18-0590', holderMount: 'screwed' };
const THREE_AA: Params = { cellType: 'AA', cells: 3, holderPreset: 'rs-pro-1854646', holderMount: 'screwed' };
/** Room for a battery holder beside everything else: the Shield as large as the editor allows, to the right and downwards. */
function largeShield(board: BoardProfile, preset: string): ShieldDocument {
  const doc = createShieldFromBoard(board, preset);
  const { minX, minY, maxX, maxY } = getOutlineBoundsUm(doc.outline.polygon);
  return rebuildShieldOutlineFromRect(doc, board, { minX, minY, maxX: maxX + 100_000, maxY: maxY + 100_000 });
}

describe.each(SHIELDS)('#166 a new part on %s, %s', (boardId, preset) => {
  const board = BOARDS[boardId];
  const bare = (): ShieldDocument => createShieldFromBoard(board, preset);

  it('a new module goes beside a circuit part that got the first free spot', () => {
    const circuit = circuitOf(board, 'dip-ic');
    const before = sync(board, bare(), [], circuit);
    const after = sync(board, before, modules('bmp280'), circuit);
    expect(coveredBy(after, partOf(after, { role: 'module-bridge' }))).toEqual([]);
    expectNothingMoved(before, after);
  });

  it('and beside one that was moved by hand to where the module would go', () => {
    const circuit = circuitOf(board, 'dip-ic');
    const spot = partOf(sync(board, bare(), modules('bmp280')), { role: 'module-bridge' });
    const placed = sync(board, bare(), [], circuit);
    const before = moveTo(placed, partOf(placed, { role: 'discrete' }).id, { xUm: spot.xUm, yUm: spot.yUm });
    const after = sync(board, before, modules('bmp280'), circuit);
    expect(coveredBy(after, partOf(after, { role: 'module-bridge' }))).toEqual([]);
    expectNothingMoved(before, after);
  });

  it('and beside one that is only on the Shield, in a project without a circuit', () => {
    const { xUm, yUm } = partOf(sync(board, bare(), modules('bmp280')), { role: 'module-bridge' });
    const before = withPart(bare(), 'DIP8_Socket', { xUm, yUm }, { id: 'u1', refDes: 'U1' });
    const after = sync(board, before, modules('bmp280'));
    expect(coveredBy(after, partOf(after, { role: 'module-bridge' }))).toEqual([]);
    expectNothingMoved(before, after);
  });

  it.each([['9 V', NINE_VOLT], ['3 AA', THREE_AA]] as const)('new modules go beside a battery holder (%s) that lies where they would go', (_, params) => {
    const holder = circuitOf(board, ['battery', params]);
    const start = largeShield(board, preset);
    const active = modules('bmp280', 'ds18b20', 'aht10');
    const { xUm, yUm } = partOf(sync(board, start, active), { sourceModuleCompId: 'bmp280' });
    const alone = sync(board, start, [], holder);
    const before = moveTo(alone, partOf(alone, { partDefId: 'battery' }).id, { xUm, yUm });
    const after = sync(board, before, active, holder);
    const added = after.parts.filter((p) => p.role === 'module-bridge');
    expect(added.map((p) => coveredBy(after, p))).toEqual([[], [], []]);
    expectNothingMoved(before, after);
  });

  it('a new battery holder goes beside a module that is where the holder would go', () => {
    const holder = circuitOf(board, ['battery', NINE_VOLT]);
    const start = largeShield(board, preset);
    const { xUm, yUm } = partOf(sync(board, start, [], holder), { partDefId: 'battery' });
    const alone = sync(board, start, modules('bmp280'));
    const before = moveTo(alone, partOf(alone, { role: 'module-bridge' }).id, { xUm, yUm });
    const after = sync(board, before, modules('bmp280'), holder);
    expect(coveredBy(after, partOf(after, { partDefId: 'battery' }))).toEqual([]);
    expectNothingMoved(before, after);
  });

  it('the place of a part that goes in the same step is free again', () => {
    const { xUm, yUm } = partOf(sync(board, bare(), modules('bmp280')), { role: 'module-bridge' });
    const relay = sync(board, bare(), [], circuitOf(board, 'dip-ic'));
    const before = moveTo(relay, partOf(relay, { role: 'discrete' }).id, { xUm, yUm });
    const after = sync(board, before, modules('bmp280'), circuitOf(board));
    expect(after.parts.some((p) => p.role === 'discrete')).toBe(false);
    expect(partOf(after, { role: 'module-bridge' })).toMatchObject({ xUm, yUm, rotationDeg: 0 });
  });

  /** Is there room anywhere, tried in steps of half a millimetre? */
  function hasRoom(area: PlacementArea, part: PlacedShieldPart, others: ReadonlyArray<PlacementBoxUm>): boolean {
    const grow = (b: PlacementBoxUm, by: number): PlacementBoxUm => ({ minX: b.minX - by, minY: b.minY - by, maxX: b.maxX + by, maxY: b.maxY + by });
    const [blocked, { bounds }] = [[...others.map((o) => grow(o, 600)), ...area.keepOuts.map((k) => grow(k, 400))], area];
    return [0, 90].some((rotationDeg) => {
      const b = boxOf({ ...part, xUm: 0, yUm: 0, rotationDeg });
      const [w, h] = [b.maxX - b.minX, b.maxY - b.minY];
      for (let minY = bounds.minY + 1_000; minY + h <= bounds.maxY - 1_000; minY += 500) {
        for (let minX = bounds.minX + 1_000; minX + w <= bounds.maxX - 1_000; minX += 500) {
          const at = { minX, minY, maxX: minX + w, maxY: minY + h };
          if (!blocked.some((o) => overlap(at, o)) && area.fitsMaterial(grow(at, 1_000))) return true;
        }
      }
      return false;
    });
  }

  it('random projects: a new part covers another one only where no room is left, and nothing moves', { timeout: 30_000 }, () => {
    const rnd = makeRandom(166);
    const pick = <T,>(list: ReadonlyArray<T>): T => list[Math.floor(rnd() * list.length)];
    const MODULES = ['bmp280', 'ds18b20', 'hc-sr04', 'potentiometer', 'ld2450', 'rf433-tx', 'mq135', 'aht10'];
    const PARTS = ['resistor', 'led', 'relay', 'dip-ic', 'button', 'capacitor-electrolytic'];
    const seen = { free: 0, full: 0 };
    for (let run = 0; run < 25; run++) {
      const ids = Array.from({ length: Math.floor(rnd() * 3) }, () => pick(MODULES));
      let circuit = circuitOf(board, pick(PARTS), pick(PARTS));
      const start = sync(board, bare(), modules(...ids), circuit);
      const { minX, minY, maxX, maxY } = getOutlineBoundsUm(start.outline.polygon);
      const between = (from: number, to: number): number => Math.round(from + rnd() * (to - from));
      // Some of them somewhere else, as if moved by hand
      const before = { ...start, parts: start.parts.map((p) => (p.role === 'discrete' && rnd() < 0.5 ? { ...p, xUm: between(minX, maxX), yUm: between(minY, maxY) } : p)) };
      if (rnd() < 0.5) circuit = addDiscretePart(circuit, pick(PARTS)).doc;
      const active = modules(...ids, pick(MODULES));
      const after = sync(board, before, active, circuit);
      expectNothingMoved(before, after);
      expect(sync(board, after, active, circuit), 'opened again').toEqual(after);

      const old = new Set(before.parts.map((p) => p.id));
      const taken = after.parts.filter((p) => old.has(p.id)).map(boxOf);
      const zones = (board.mechanical?.keepOutZones ?? []).filter((z) => z.kind !== 'access');
      const area = createPlacementArea(
        resolveEffectiveOutline(after).outline,
        zones.map((z) => ({ minX: mmToUm(z.xMm), minY: mmToUm(z.yMm), maxX: mmToUm(z.xMm + z.widthMm), maxY: mmToUm(z.yMm + z.heightMm) }))
      );
      for (const p of after.parts.filter((q) => !old.has(q.id))) {
        const covers = taken.some((o) => overlap(o, boxOf(p)));
        if (covers) expect(hasRoom(area, p, taken), `run ${run}: ${p.valueLabel}`).toBe(false);
        seen[covers ? 'full' : 'free']++;
        taken.push(boxOf(p));
      }
    }
    expect(seen.free, JSON.stringify(seen)).toBeGreaterThan(5);
  });
});

describe('#166 the last room on a full board', () => {
  const square = (sizeUm: number): PointUm[] => [{ xUm: 0, yUm: 0 }, { xUm: sizeUm, yUm: 0 }, { xUm: sizeUm, yUm: sizeUm }, { xUm: 0, yUm: sizeUm }];
  const on: PlacedOn = { board: KCOMP, doc: createShieldFromBoard(KCOMP), area: createPlacementArea({ polygon: square(40_000), cutouts: [] }, []) };
  /** A part with a courtyard of this size whose middle is somewhere else. */
  function partOfSize(widthUm: number, heightUm: number): PlacedShieldPart {
    const id = `Test_Room_${widthUm}x${heightUm}`;
    registerDynamicFootprint({ ...getFootprintDef('DIP8_Socket')!, id, courtyardUm: { xUm: -1_000, yUm: -2_000, widthUm, heightUm } });
    return withPart(on.doc, id, { xUm: 0, yUm: 0 }).parts.at(-1)!;
  }
  const strip = (minX: number, minY: number, maxX: number, maxY: number): PlacementBoxUm => ({ minX, minY, maxX, maxY });

  it('turns a part only where it does not fit straight', () => {
    const long = partOfSize(30_000, 8_000);
    expect(findLastRoom(long, [], on)!.rotationDeg).toBe(0);
    // Only the right third is free
    const placed = findLastRoom(long, [strip(0, 0, 25_000, 40_000)], on)!;
    expect(placed.rotationDeg).toBe(90);
    const box = boxOf(placed);
    expect([box.maxX - box.minX, box.maxY - box.minY]).toEqual([8_000, 30_000]);
    expect(box.minX).toBeGreaterThanOrEqual(25_600);
    expect(box.maxX).toBeLessThanOrEqual(36_500);
  });

  it('finds a gap between the grid steps, first with the usual distance to the edge and then with less', () => {
    const part = partOfSize(8_000, 8_000);
    // A gap of 9.21 mm: 0.6 mm to both sides and 0.01 mm to spare
    const between = findLastRoom(part, [strip(0, 0, 13_333, 40_000), strip(22_543, 0, 40_000, 40_000)], on)!;
    expect([between.rotationDeg, boxOf(between)]).toEqual([0, strip(13_933, 3_500, 21_933, 11_500)]);
    // Only 10 mm along the lower edge are free
    const atTheEdge = findLastRoom(part, [strip(0, 0, 40_000, 30_000)], on)!;
    expect([atTheEdge.rotationDeg, boxOf(atTheEdge)]).toEqual([0, strip(1_000, 30_600, 9_000, 38_600)]);
    expect(findLastRoom(part, [strip(0, 0, 40_000, 30_401)], on)).toBeNull();
  });

  it('without any room it is the place near the middle, as before', () => {
    const everywhere = [{ minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 }];
    const part = partOfSize(8_000, 8_000);
    expect(findLastRoom(part, everywhere, on)).toBeNull();
    expect(findCollisionFreeSpot(on.area, getFootprintDef(part.footprintId)!, everywhere, 1)).toEqual({ xUm: 20_320, yUm: 20_320 });
  });

  it('a turned module beside the DevKit looks away from it, as one that is too tall for the room below', () => {
    const start = createShieldFromBoard(ESP32);
    const radars = sync(ESP32, start, modules('ld2450', 'ld2450')).parts.filter((p) => p.role === 'module-bridge');
    expect(radars.map((p) => [p.rotationDeg, boxOf(p).maxX < 0, boxOf(p).minX > 25_400])).toEqual([[270, true, false], [90, false, true]]);
  });

  it('the first parts on an empty Shield stay where they always went', () => {
    const placesOf = (board: BoardProfile): Array<[string, number, number, number]> =>
      sync(board, createShieldFromBoard(board), modules('bmp280', 'ds18b20'), circuitOf(board, 'dip-ic', 'resistor'))
        .parts.filter((p) => p.role === 'module-bridge' || p.role === 'discrete')
        .map((p) => [p.refDes, p.xUm, p.yUm, p.rotationDeg]);
    expect(placesOf(KCOMP)).toEqual([['M1', 45_720, 20_320, 0], ['J1', 33_020, 15_240, 0], ['U1', 33_020, 30_480, 0], ['R1', 45_720, 33_020, 0]]);
    expect(placesOf(ESP32)).toEqual([['M1', -7_620, 10_160, 0], ['J4', 30_480, 3_810, 0], ['U1', 33_020, 12_700, 0], ['R1', 10_160, 12_700, 0]]);
  });
});
