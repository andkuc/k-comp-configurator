// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for #157: Air Below a Plug-In Shield (Solder Joints, Leads, Wire Vias & Bottom-Side Parts)
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import {
  LAB_CNC_RULES,
  buildMechanicalAssemblyIR,
  collidingBodyIds,
  createPlacedPart,
  createRuleVia,
  createShieldFromBoard,
  runShieldPreflightCheck,
  solderJointGapUm
} from '../core/shield';
import type { AssemblyCollisionIssue, PlacedShieldPart, ShieldDocument } from '../types';
import { setHtml } from '../ui/markup';
import { renderShieldCheckHtml } from '../workspaces/views/shield/panels';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { state } from './helpers/project-state';

const KCOMP = BOARDS['kcomp-v2'];
/** The tallest capacitor of the K-Comp V2, 5.6 mm wide: its metal top ends right where the Shield begins. */
const C11 = { xUm: 20_003, yUm: 17_212 };
/** 0.25 mm lower than C11, and the Shield has no part of its own there. */
const C12 = { xUm: 16_828, yUm: 25_468 };

function withPart(footprintId: string, xUm: number, yUm: number, extra: Partial<PlacedShieldPart>, doc = createShieldFromBoard(KCOMP)): ShieldDocument {
  return { ...doc, parts: [...doc.parts, { ...createPlacedPart(doc, footprintId, xUm, yUm)!, ...extra }] };
}

/** Upright axial resistor: pin 1 at the given place, pin 2 10.16 mm further down. */
const withR1 = (xUm: number, yUm: number, extra: Partial<PlacedShieldPart> = {}): ShieldDocument =>
  withPart('R_Axial_RM10.16', xUm, yUm + 5_080, { id: 'r1', refDes: 'R1', xUm, yUm: yUm + 5_080, rotationDeg: 90, ...extra });

/** Findings of this check; the older ones for overlapping bodies carry no gap. */
const below = (doc: ShieldDocument, board = KCOMP): AssemblyCollisionIssue[] =>
  buildMechanicalAssemblyIR(board, doc).collisions.filter((c) => c.gapUm !== undefined);
const at = (doc: ShieldDocument, p: { xUm: number; yUm: number }): AssemblyCollisionIssue[] =>
  below(doc).filter((c) => c.xUm === p.xUm && c.yUm === p.yUm);

describe('#157 air around a solder joint', () => {
  // Side: from the axis of the joint to the body (negative: the axis goes through it). Depth: from the Shield down to it
  it.each([
    ['right above the middle of a part that touches the Shield', -2_800, 0, -900],
    ['above a part that ends 0.25 mm lower', -2_800, 250, -650],
    ['above a part 1 mm below: the lead ends 0.1 mm over it', -5_000, 1_000, 100],
    ['0.1 mm beside the solder, at the same height', 960, 0, 100],
    ['beside the solder with enough air', 1_360, 0, 500],
    ['beside the slope of the solder cone', 800, 600, 280]
  ])('%s', (_name, side, depth, gap) => {
    expect(Math.round(solderJointGapUm(side, depth))).toBe(gap);
  });

  it('grows steadily with the distance to the side and with the depth', () => {
    for (let side = -1_000; side <= 2_000; side += 50) {
      for (let depth = 0; depth <= 2_000; depth += 50) {
        const here = solderJointGapUm(side, depth);
        const label = `side ${side}, depth ${depth}`;
        expect(solderJointGapUm(side + 50, depth), label).toBeGreaterThanOrEqual(here - 1e-6);
        expect(solderJointGapUm(side, depth + 50), label).toBeGreaterThanOrEqual(here - 1e-6);
        // No jumps: 0.05 mm of way changes the air by 0.05 mm at most
        expect(solderJointGapUm(side + 50, depth) - here, label).toBeLessThanOrEqual(50 + 1e-6);
        expect(solderJointGapUm(side, depth + 50) - here, label).toBeLessThanOrEqual(50 + 1e-6);
      }
    }
  });
});

describe('#157 what hangs below the Shield', () => {
  it('reports a resistor above the tallest capacitor with place and missing room', () => {
    const [issue, ...rest] = at(withR1(C11.xUm, C11.yUm), C11);
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ severity: 'error', bodyAId: 'r1', gapUm: -900 });
    expect(issue.message).toBe(
      'R1.1: lead and solder need 0.90 mm more room above C11_S (47µ) on the board below. Move R1. Heights are model values.'
    );
  });

  it('turns into a warning beside the capacitor and disappears with enough air', () => {
    const beside = (xUm: number) => at(withR1(xUm, C11.yUm), { xUm, yUm: C11.yUm }).map((c) => [c.severity, c.gapUm]);
    expect(beside(23_600)).toEqual([['warning', 85]]);
    expect(beside(24_000)).toEqual([['warning', 419]]);
    expect(beside(24_200)).toEqual([]);
    expect(below(withR1(40_000, 25_000))).toEqual([]);
    expect(at(withR1(23_600, C11.yUm), { xUm: 23_600, yUm: C11.yUm })[0].message).toBe(
      'R1.1: lead and solder have only 0.08 mm of air to C11_S (47µ) on the board below. Move R1 or insulate the spot. Heights are model values.'
    );
  });

  it('says nothing about a Shield without parts of the user, on any board and outline', () => {
    for (const board of Object.values(BOARDS)) {
      const presets = board.mechanical?.shieldPresets?.map((p) => p.id) ?? [undefined];
      for (const preset of presets) expect(below(createShieldFromBoard(board, preset), board), `${board.id} ${preset}`).toEqual([]);
    }
  });

  it('leaves out what joins the two boards: a hole for a screw and a standoff between them', () => {
    // A plated hole has a through-hole pad like a part, but no lead in it
    expect(below(withR1(C11.xUm, C11.yUm, { role: 'mounting-hole' }))).toEqual([]);
    const doc = createShieldFromBoard(KCOMP);
    const standoff = createPlacedPart(doc, 'Standoff_Hex_FF_M3_L11mm', 45_000, 32_000, { side: 'bottom' })!;
    expect(standoff.standoff?.lengthMm).toBe(11);
    expect(below({ ...doc, parts: [...doc.parts, standoff] })).toEqual([]);
  });

  it('leaves a carrier, which lies below its base board, to the check of the room above its parts (#159)', () => {
    const esp = BOARDS['esp32-s3-devkit'];
    const carrier = createShieldFromBoard(esp);
    for (const side of ['top', 'bottom'] as const) {
      expect(below(withPart('R_Axial_RM10.16', 15_000, 30_000, { side }, carrier), esp)).toEqual([]);
    }
    const relay = (side: 'top' | 'bottom') => below(withPart('Relay_SPDT_SRD05V', 12_700, 34_500, { id: 'k1', side }, carrier), esp);
    expect(relay('top').map((c) => [c.bodyAId, c.gapUm])).toEqual([['k1', -4_200]]);
    expect(relay('bottom')).toEqual([]);
  });

  it('measures parts on the bottom side against the board below, without repeating an overlap that is known', () => {
    const relay = buildMechanicalAssemblyIR(KCOMP, withPart('Relay_SPDT_SRD05V', 45_000, 35_000, { id: 'k1', refDes: 'K1', side: 'bottom' }));
    const [toBoard, ...rest] = relay.collisions.filter((c) => c.gapUm !== undefined);
    expect(rest).toEqual([]);
    expect(toBoard).toMatchObject({ severity: 'error', bodyBId: 'base-board', gapUm: -4_200 });
    expect(toBoard.message).toContain('K1 on the bottom side needs 4.20 mm more room above the board below. Place K1 on top.');
    expect(relay.collisions.some((c) => c.gapUm === undefined && c.message.includes('ATmega328P'))).toBe(true);

    // A resistor on the bottom side overlaps C11, which the older check says
    const r1 = buildMechanicalAssemblyIR(KCOMP, withR1(C11.xUm, C11.yUm - 5_080, { side: 'bottom' })).collisions;
    expect(r1.some((c) => c.gapUm === undefined && c.message.includes('C11_S'))).toBe(true);
    expect(r1.filter((c) => c.gapUm !== undefined && c.message.includes('C11_S'))).toEqual([]);
    // Its leads point up: they are soldered on the top side, also with a pin right above C11
    expect(below(withR1(C11.xUm, C11.yUm, { side: 'bottom' })).filter((c) => c.message.includes('lead and solder'))).toEqual([]);
  });

  it('counts the wire in a via on a milled board, but not a plated via', () => {
    const bare = createShieldFromBoard(KCOMP);
    const doc = { ...bare, vias: [createRuleVia(bare, 'NET_GND', C12.xUm, C12.yUm)] };
    expect(below(doc)).toEqual([]);
    const [issue, ...rest] = below({ ...doc, rules: { ...LAB_CNC_RULES } });
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ severity: 'error', bodyAId: doc.vias[0].id, xUm: C12.xUm, yUm: C12.yUm });
    expect(issue.message).toMatch(/^Wire via \(GND\): lead and solder need 0\.\d\d mm more room above C12_S \(1µ\) on the board below\. Move the via\./);
  });
});

describe('#157 where the finding is shown', () => {
  it('the coach leads to the place, without a correction by one click', () => {
    const mechanics = (xUm: number) => runShieldPreflightCheck(withR1(xUm, C11.yUm), KCOMP).issues.filter((i) => i.category === 'mechanics');
    const [first] = mechanics(C11.xUm);
    expect(first).toMatchObject({
      code: 'MECH_LEAD_CLEARANCE',
      severity: 'error',
      title: 'No room below the Shield',
      partId: 'r1',
      ...C11
    });
    expect(first.fix).toBeUndefined();
    expect(mechanics(23_600)).toEqual([
      expect.objectContaining({ code: 'MECH_LEAD_CLEARANCE', severity: 'warning', title: 'Little air below the Shield', xUm: 23_600 })
    ]);
  });

  it('every finding about bodies names a place inside both of them, so the section view can cut there (#163)', () => {
    const doc = withPart('Relay_SPDT_SRD05V', 45_000, 35_000, { id: 'k1', refDes: 'K1', side: 'bottom' });
    const ir = buildMechanicalAssemblyIR(KCOMP, doc);
    const overlaps = ir.collisions.filter((c) => c.gapUm === undefined);
    expect(overlaps.length).toBeGreaterThan(0);
    for (const c of overlaps) {
      for (const id of [c.bodyAId, c.bodyBId]) {
        const { minX, minY, maxX, maxY } = ir.bodies.find((b) => b.id === id)!.aabbUm;
        expect([c.xUm! >= minX && c.xUm! <= maxX, c.yUm! >= minY && c.yUm! <= maxY], `${c.message}: ${id}`).toEqual([true, true]);
      }
    }
    // The coach passes the place on, also for a standoff of the wrong length, which has no overlap
    const standoff = createPlacedPart(doc, 'Standoff_Hex_FF_M3_L20mm', 60_000, 20_000, { side: 'bottom' })!;
    const issues = runShieldPreflightCheck({ ...doc, parts: [...doc.parts, standoff] }, KCOMP).issues.filter((i) => i.category === 'mechanics');
    expect(issues.some((i) => i.xUm === 60_000 && i.yUm === 20_000)).toBe(true);
    expect(issues.filter((i) => i.xUm === undefined || i.yUm === undefined)).toEqual([]);
  });

  it('only real overlaps are marked as colliding, a near miss is amber in the panel', () => {
    const marked = (xUm: number) => collidingBodyIds(buildMechanicalAssemblyIR(KCOMP, withR1(xUm, C11.yUm))).has('r1');
    expect([marked(C11.xUm), marked(23_600)]).toEqual([true, false]);

    state.shield = null;
    state.active = [];
    const store = new ShieldSessionStore();
    store.hydrateForBoard(KCOMP);
    const classesFor = (xUm: number): string[] => {
      store.assembly = buildMechanicalAssemblyIR(KCOMP, withR1(xUm, C11.yUm));
      const panel = document.createElement('div');
      setHtml(panel, renderShieldCheckHtml(store, (key: string) => key));
      return [...panel.querySelectorAll('.shield-check-err, .shield-check-warn')]
        .filter((el) => el.textContent?.includes('R1.1'))
        .map((el) => el.className);
    };
    expect(classesFor(C11.xUm)).toEqual(['shield-check-err']);
    expect(classesFor(23_600)).toEqual(['shield-check-warn']);
  });
});
