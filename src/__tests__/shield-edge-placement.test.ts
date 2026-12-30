// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #192: Connectors With an Opening at the Side Go to the Edge, and the Coach Says What Stands in Front of One
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import { addDiscretePart, createEmptyCircuit, syncHardwareAndCircuitToShield } from '../core/circuit';
import { createPlacementArea, placeNewParts } from '../core/circuit/shield-placement';
import {
  CORE_FOOTPRINTS,
  createShieldFromBoard,
  getFootprintDef,
  getOutlineBoundsUm,
  getPartCourtyardBoundsUm,
  getPortDirection,
  PORT_ROOM_UM,
  rebuildShieldOutlineFromRect,
  resolveEffectiveOutline,
  runShieldPreflightCheck,
  type ShieldDiagnosticIssue
} from '../core/shield';
import { EXTRA_FOOTPRINTS } from '../core/shield/footprints-extra';
import { POWER_FOOTPRINTS } from '../core/shield/footprints-power';
import { pointInBoardUm } from '../core/shield/routing/geom';
import type { ActiveComponentInstance, BoardProfile, CircuitDocument, CircuitPartInstance, PlacedShieldPart, ShieldDocument, ShieldTraceSegment } from '../types';
import { ESP32, KCOMP, withPart } from './helpers/section-scenes';

type Params = CircuitPartInstance['params'];
type PartSpec = readonly [partDefId: string, params?: Params];
const CONNECTORS: ReadonlyArray<readonly [name: string, spec: PartSpec]> = [
  ['a DC jack', ['dc-jack']],
  ['a screw terminal 2P', ['terminal', { pinCount: 2 }]],
  ['a screw terminal 4P', ['terminal', { pinCount: 4 }]],
  ['an angled pin header', ['pin-header', { pinCount: 6, gender: 'male', orientation: 'horizontal' }]],
  ['an angled socket', ['pin-header', { pinCount: 4, gender: 'female', orientation: 'horizontal' }]]
];
const SHIELDS = [
  ['kcomp-v2', 'compact-header'],
  ['kcomp-v2', 'full-cutout'],
  ['esp32-s3-devkit', 'wing-carrier-70x76'],
  ['esp32-s3-devkit', 'compact-carrier-35x72']
] as const;

const circuitOf = (board: BoardProfile, ...parts: ReadonlyArray<PartSpec>): CircuitDocument =>
  parts.reduce<CircuitDocument>((doc, [id, params]) => addDiscretePart(doc, id, params ? { params } : {}).doc, createEmptyCircuit(board.id));
const sync = (board: BoardProfile, existingShield: ShieldDocument, circuit: CircuitDocument | null, activeModules: ActiveComponentInstance[] = []): ShieldDocument =>
  syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules, circuit, existingShield }).doc;
const discretes = (doc: ShieldDocument): PlacedShieldPart[] => doc.parts.filter((p) => p.role === 'discrete');
const boxOf = (p: PlacedShieldPart): ReturnType<typeof getPartCourtyardBoundsUm> => getPartCourtyardBoundsUm(p);
const covered = (doc: ShieldDocument, part: PlacedShieldPart): string[] => {
  const a = boxOf(part);
  return doc.parts.filter((p) => p !== part).filter((p) => {
    const b = boxOf(p);
    return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
  }).map((p) => p.refDes);
};
const issuesOf = (doc: ShieldDocument, board: BoardProfile, code: string): ShieldDiagnosticIssue[] =>
  runShieldPreflightCheck(doc, board).issues.filter((i) => i.code === code);

const resolveBounds = (doc: ShieldDocument): ReturnType<typeof getOutlineBoundsUm> => getOutlineBoundsUm(resolveEffectiveOutline(doc).outline.polygon);

/** How far the Shield still goes on in front of a connector, measured in steps along three lines from its courtyard. */
function pcbInFront(doc: ShieldDocument, part: PlacedShieldPart): number {
  const { outline } = resolveEffectiveOutline(doc);
  const out = getPortDirection(part)!;
  const b = boxOf(part);
  const [halfX, halfY] = [(b.maxX - b.minX) / 2, (b.maxY - b.minY) / 2];
  const middle = { xUm: b.minX + halfX, yUm: b.minY + halfY };
  let farthest = 0;
  for (const aside of [-0.95, 0, 0.95]) {
    for (let d = 0; d <= 150_000; d += 100) {
      const at = {
        xUm: middle.xUm + (out.xUm ? out.xUm * (halfX + d) : aside * halfX),
        yUm: middle.yUm + (out.yUm ? out.yUm * (halfY + d) : aside * halfY)
      };
      if (pointInBoardUm(at.xUm, at.yUm, outline)) farthest = Math.max(farthest, d);
    }
  }
  return farthest;
}

describe('#192 the side with the opening', () => {
  it('is the same for all connectors: that of the pads in front, as they are drawn', () => {
    const ids = [
      ...[...CORE_FOOTPRINTS, ...EXTRA_FOOTPRINTS, ...POWER_FOOTPRINTS].map((f) => f.id),
      ...[2, 3, 4, 5, 6].map((n) => `Terminal_5.08mm_${n}P`),
      'PinHeader_1x4_P2.54mm_Horizontal',
      'PinSocket_1x4_P2.54mm_Horizontal'
    ];
    const faces = ids.flatMap((id) => (getFootprintDef(id)!.enclosureFeatures ?? []).filter((f) => f.kind === 'side-port').map((f) => `${id} ${f.accessFace}`));
    expect(faces.length).toBeGreaterThanOrEqual(8);
    expect(faces.filter((f) => !f.endsWith(' south'))).toEqual([]);
  });

  it('turns with the part and is mirrored on the bottom side', () => {
    const part = withPart(createShieldFromBoard(KCOMP), 'Terminal_5.08mm_2P', { xUm: 0, yUm: 0 }).parts.at(-1)!;
    const at = (rotationDeg: number, side: PlacedShieldPart['side'] = 'top'): number[] => {
      const { xUm, yUm } = getPortDirection({ ...part, rotationDeg, side })!;
      return [xUm + 0, yUm + 0];
    };
    expect([at(0), at(90), at(180), at(270)]).toEqual([[0, 1], [-1, 0], [0, -1], [1, 0]]);
    expect(at(0, 'bottom')).toEqual([0, 1]);
    expect(getPortDirection({ ...part, footprintId: 'JST_XH_B2B-XH-A' })).toBeNull();
  });
});

const modules = (...ids: string[]): ActiveComponentInstance[] =>
  ids.map((compId, i) => ({ instanceId: `m${i}_${compId}`, compId, i2cHeader: null, pinMap: {}, customPos: null, rotation: 0 }));
const addParts = (doc: CircuitDocument, ...parts: ReadonlyArray<PartSpec>): CircuitDocument =>
  parts.reduce<CircuitDocument>((d, [id, params]) => addDiscretePart(d, id, params ? { params } : {}).doc, doc);

describe.each(SHIELDS)('#192 a new connector on %s, %s', (boardId, preset) => {
  const board = BOARDS[boardId];
  const bare = createShieldFromBoard(board, preset);
  // The board for the ESP32 is hardly wider than the ESP32 itself, see the tests for it below
  const isNarrow = preset === 'compact-carrier-35x72';

  it.each(CONNECTORS.filter(([name]) => !isNarrow || !/jack|4P/.test(name)))('%s goes to an edge with the opening outwards', (_, spec) => {
    const doc = sync(board, bare, circuitOf(board, spec));
    const [connector] = discretes(doc);
    expect(pcbInFront(doc, connector)).toBeLessThanOrEqual(1_000);
    expect(covered(doc, connector)).toEqual([]);
    for (const code of ['MECH_PORT_BLOCKED', 'MECH_HEADROOM', 'MECH_3D_COLLISION', 'DRC_EDGE_CLEARANCE']) expect(issuesOf(doc, board, code), code).toEqual([]);
  });

  it.each(isNarrow ? [] : [preset])('several of them on %s stand side by side, and nothing that is there already moves', () => {
    const first = circuitOf(board, ['resistor'], ['terminal', { pinCount: 2 }]);
    const before = sync(board, bare, first);
    const after = sync(board, before, addParts(first, ['terminal', { pinCount: 3 }], ['pin-header', { pinCount: 4, orientation: 'horizontal' }]));
    expect(after.parts.slice(0, before.parts.length)).toEqual(before.parts);
    const connectors = discretes(after).filter((q) => getPortDirection(q));
    expect(connectors).toHaveLength(3);
    for (const p of connectors) {
      expect(pcbInFront(after, p), p.refDes).toBeLessThanOrEqual(1_000);
      expect(covered(after, p), p.refDes).toEqual([]);
    }
  });
});

describe('#192 connectors and other parts', () => {
  it('a connector gets its edge even when modules that come with it are first in the list', () => {
    const doc = sync(KCOMP, createShieldFromBoard(KCOMP), circuitOf(KCOMP, ['dc-jack']), modules('aht10', 'mq135'));
    expect(doc.parts.findIndex((p) => p.role === 'discrete')).toBe(doc.parts.length - 1);
    expect(pcbInFront(doc, discretes(doc)[0])).toBeLessThanOrEqual(1_000);
    for (const p of doc.parts) expect(covered(doc, p), p.refDes).toEqual([]);
  });

  it('a part without an opening at the side stays where it would have been', () => {
    const doc = sync(KCOMP, createShieldFromBoard(KCOMP), circuitOf(KCOMP, ['jst-xh']));
    expect(discretes(doc)[0]).toMatchObject({ rotationDeg: 0 });
    expect(pcbInFront(doc, { ...discretes(doc)[0], footprintId: 'Terminal_5.08mm_2P' })).toBeGreaterThan(20_000);
  });

  it('the order of the list counts when a connector at its edge leaves no room for another part', () => {
    const [w, h] = [41_000, 26_000];
    const area = createPlacementArea({ polygon: [{ xUm: 0, yUm: 0 }, { xUm: w, yUm: 0 }, { xUm: w, yUm: h }, { xUm: 0, yUm: h }], cutouts: [] }, []);
    const doc = { ...createShieldFromBoard(KCOMP), parts: [] };
    const [relay, terminal] = ['Relay_SPDT_SRD05V', 'Terminal_5.08mm_2P'].map((id) => withPart(doc, id, { xUm: 0, yUm: 0 }, { id }).parts[0]);
    const place = (...parts: PlacedShieldPart[]): PlacedShieldPart[] => placeNewParts(parts, new Set(parts), { board: KCOMP, doc, area });
    const placed = place(relay, terminal);
    expect(covered({ ...doc, parts: placed }, placed[0])).toEqual([]);
    expect(place(terminal)[0].xUm, 'its place when it goes first').not.toBe(placed[1].xUm);
  });
});

describe('#192 the carrier with wings', () => {
  const bare = createShieldFromBoard(ESP32, 'wing-carrier-70x76');
  /** The DevKit lies over the Shield from x = 0 to its width. */
  const isBesideDevKit = (p: PlacedShieldPart): boolean => boxOf(p).maxX <= 0 || boxOf(p).minX >= ESP32.mechanical!.widthMm * 1000;

  it('a connector stands at an edge beside the DevKit, although it would fit below', () => {
    const doc = sync(ESP32, bare, circuitOf(ESP32, ['pin-header', { pinCount: 6, orientation: 'horizontal' }]));
    expect(discretes(doc).map(isBesideDevKit)).toEqual([true]);
  });

  it('a DC jack stays beside the DevKit even when only the edges below it are free, because it is too tall for there', () => {
    const { polygon } = resolveEffectiveOutline(bare).outline;
    const { minX, minY, maxX, maxY } = getOutlineBoundsUm(polygon);
    const [left, right] = [{ minX, minY, maxX: minX + 2_000, maxY }, { minX: maxX - 2_000, minY, maxX, maxY }];
    const wings = [{ from: minX, to: 0 }, { from: 25_400, to: maxX }];
    const blocked = [left, right, ...wings.flatMap(({ from, to }) => [{ minX: from, maxX: to, minY, maxY: minY + 2_000 }, { minX: from, maxX: to, minY: maxY - 2_000, maxY }])];
    const doc = { ...bare, parts: [] };
    const jack = withPart(doc, 'DC_Jack_5.5x2.1mm_DCJ0202', { xUm: 0, yUm: 0 }).parts[0];
    const placed = placeNewParts([jack], new Set([jack]), { board: ESP32, doc, area: createPlacementArea({ polygon, cutouts: [] }, blocked) })[0];
    expect(isBesideDevKit(placed)).toBe(true);
  });
});

describe('#192 the narrow carrier of the ESP32', () => {
  const bare = createShieldFromBoard(ESP32, 'compact-carrier-35x72');

  it('a DC jack is too tall for it, but at least its opening looks over the edge', () => {
    const doc = sync(ESP32, bare, circuitOf(ESP32, ['dc-jack']));
    expect(pcbInFront(doc, discretes(doc)[0])).toBeLessThanOrEqual(1_000);
    expect(issuesOf(doc, ESP32, 'MECH_HEADROOM')).toHaveLength(1);
    expect(issuesOf(doc, ESP32, 'MECH_PORT_BLOCKED')).toEqual([]);
  });

  it('a screw terminal 4P fits at no edge, so it gets a place like any other part, and the coach says what is in front', () => {
    const doc = sync(ESP32, bare, circuitOf(ESP32, ['terminal', { pinCount: 4 }]));
    const [terminal] = discretes(doc);
    expect(terminal).toMatchObject({ xUm: 10_160, yUm: 20_320, rotationDeg: 90 });
    expect(covered(doc, terminal)).toEqual([]);
    expect(issuesOf(doc, ESP32, 'MECH_PORT_BLOCKED')).toMatchObject([{ partId: terminal.id, severity: 'info' }]);
  });
});

describe('#192 the edge and the traces', () => {
  const bare = createShieldFromBoard(KCOMP);
  const spec: PartSpec = ['terminal', { pinCount: 2 }];
  const usual = discretes(sync(KCOMP, bare, circuitOf(KCOMP, spec)))[0];
  /** Upright through the middle of a connector at the left or right edge. */
  const upright = (id: string, xUm: number, y1Um: number, y2Um: number): ShieldTraceSegment => ({ id, netId: 'NET_D9', layer: 'B.Cu', x1Um: xUm, x2Um: xUm, y1Um, y2Um, widthUm: 600 });

  it('goes to a part of the edge without copper', () => {
    const doc = sync(KCOMP, { ...bare, traces: [upright('t', usual.xUm, usual.yUm - 3_000, usual.yUm + 3_000)] }, circuitOf(KCOMP, spec));
    const [terminal] = discretes(doc);
    expect([terminal.xUm, terminal.yUm]).not.toEqual([usual.xUm, usual.yUm]);
    expect(issuesOf(doc, KCOMP, 'DRC_CLEARANCE')).toEqual([]);
    expect(pcbInFront(doc, terminal)).toBeLessThanOrEqual(1_000);
  });

  it('goes to the edge all the same when there is copper everywhere along it', () => {
    const { minX, maxX, minY, maxY } = resolveBounds(bare);
    const traces = [usual.xUm, minX + maxX - usual.xUm].map((xUm, i) => upright(`t${i}`, xUm, minY + 8_000, maxY - 8_000));
    const doc = sync(KCOMP, { ...bare, traces }, circuitOf(KCOMP, spec));
    expect(pcbInFront(doc, discretes(doc)[0])).toBeLessThanOrEqual(1_000);
    expect(issuesOf(doc, KCOMP, 'DRC_CLEARANCE')).not.toEqual([]);
  });
});

describe('#192 the hint of the coach', () => {
  const at = { xUm: 40_000, yUm: 25_000 };
  const withTerminal = (doc: ShieldDocument): ShieldDocument => withPart(doc, 'Terminal_5.08mm_2P', at, { id: 'x1', refDes: 'X1' });
  const terminal = withTerminal(createShieldFromBoard(KCOMP));
  /** The body of the terminal ends 3.8 mm in front of its middle, that of the buzzer 6 mm around its own. */
  const buzzerAway = (dxUm: number, gapUm: number, extra: Partial<PlacedShieldPart> = {}): ShieldDocument =>
    withPart(terminal, 'Buzzer_12mm', { xUm: at.xUm + dxUm, yUm: at.yUm + 3_800 + gapUm + 6_000 }, { id: 'bz', refDes: 'BZ7', ...extra });
  const hints = (doc: ShieldDocument, board = KCOMP): ShieldDiagnosticIssue[] => issuesOf(doc, board, 'MECH_PORT_BLOCKED');

  it('names what stands in front of the opening, and nothing else', () => {
    expect(hints(terminal)).toEqual([]);
    const [hint, ...more] = hints(buzzerAway(0, 10_000));
    expect(more).toEqual([]);
    expect(hint).toMatchObject({ partId: 'x1', severity: 'info', category: 'mechanics', xUm: at.xUm, yUm: at.yUm });
    expect(hint.title).toContain('X1');
    expect(hint.explanation).toContain('BZ7');
    expect(hint.explanation).toContain('20 mm');
  });

  it('looks 20 mm far, as wide as the opening, on the side of the part', () => {
    expect(hints(buzzerAway(0, PORT_ROOM_UM - 500))).toHaveLength(1);
    expect(hints(buzzerAway(0, PORT_ROOM_UM + 500))).toEqual([]);
    expect(hints(buzzerAway(5_080 + 6_000 - 500, 5_000))).toHaveLength(1);
    expect(hints(buzzerAway(5_080 + 6_000 + 500, 5_000))).toEqual([]);
    expect(hints(buzzerAway(0, 10_000, { side: 'bottom' }))).toEqual([]);
  });

  it('passes over parts that are flatter than a plug or the hole for a wire', () => {
    const withLow = (footprintId: string): ShieldDocument => withPart(terminal, footprintId, { xUm: at.xUm, yUm: at.yUm + 10_000 }, { id: 'low' });
    expect(hints(withLow('C_SMD_0805'))).toEqual([]);
    expect(hints(withLow('R_Axial_RM10.16'))).toHaveLength(1);
  });

  it('turns with the connector', () => {
    const turned = (rotationDeg: number): ShieldDocument => {
      const doc = buzzerAway(0, 5_000);
      return { ...doc, parts: doc.parts.map((p) => (p.id === 'x1' ? { ...p, rotationDeg } : p)) };
    };
    expect([0, 90, 180, 270].map((deg) => hints(turned(deg)).length)).toEqual([1, 0, 0, 0]);
    expect(hints(turned(30))).toHaveLength(1);
  });

  it('counts a module on its socket and a part of the base board', () => {
    const module = withTerminal(sync(KCOMP, createShieldFromBoard(KCOMP), null, modules('bmp280')));
    const inFront = { ...module, parts: module.parts.map((p) => (p.sourceModuleInstanceId ? { ...p, xUm: at.xUm, yUm: at.yUm + 14_000 } : p)) };
    expect(hints(inFront).map((h) => h.partId)).toEqual(['x1']);

    // The potentiometer of the K-Comp V2 is higher than the Shield and stands south of it
    const { minX, maxX, minY } = resolveBounds(terminal);
    const large = rebuildShieldOutlineFromRect(terminal, KCOMP, { minX, maxX, minY, maxY: 86_000 });
    const before = { ...large, parts: large.parts.map((p) => (p.id === 'x1' ? { ...p, xUm: 56_500, yUm: 81_000 } : p)) };
    expect(hints(before).map((h) => h.explanation)).toEqual([expect.stringContaining('Potentiometer')]);
  });

  it('is only a hint: it changes neither the number of errors and warnings nor the status', () => {
    const report = (doc: ShieldDocument): object => {
      const { status, errorCount, warningCount } = runShieldPreflightCheck(doc, KCOMP);
      return { status, errorCount, warningCount };
    };
    expect(hints(buzzerAway(0, PORT_ROOM_UM - 500))).toHaveLength(1);
    expect(report(buzzerAway(0, PORT_ROOM_UM - 500))).toEqual(report(buzzerAway(0, PORT_ROOM_UM + 500)));
  });

  it('is in the way of a new connector too: it looks for an edge with nothing of the base board in front', () => {
    const bare = createShieldFromBoard(KCOMP);
    const { minX, maxX, minY } = resolveBounds(bare);
    const large = rebuildShieldOutlineFromRect(bare, KCOMP, { minX, maxX, minY, maxY: 86_000 });
    const doc = sync(KCOMP, large, circuitOf(KCOMP, ['dc-jack'], ['terminal']));
    expect(discretes(doc)).toHaveLength(2);
    expect(hints(doc)).toEqual([]);
    for (const p of discretes(doc)) expect(pcbInFront(doc, p), p.refDes).toBeLessThanOrEqual(1_000);
  });
});
