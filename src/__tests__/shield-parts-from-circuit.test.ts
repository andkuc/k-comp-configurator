// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #222: the Shield is a layout. Its electrical parts come from the circuit and the modules, only mechanical ones are its own.
// #240: that includes the test point, which only the Hardware view can wire.
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog';
import { createEmptyCircuit, syncHardwareAndCircuitToShield } from '../core/circuit';
import { createPlacedPart, createShieldFromBoard, isMechanicalRole, listPartsFromHardware } from '../core/shield';
import type { CircuitDocument, ShieldDocument } from '../types';
import { renderShieldPaletteHtml } from '../workspaces/views/shield/panels';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { circuitOf, ESP32, KCOMP, placedAt, withPart } from './helpers/section-scenes';

const sync = (circuit: CircuitDocument | null, existingShield: ShieldDocument, includeOffBoard = false): ShieldDocument =>
  syncHardwareAndCircuitToShield({ board: KCOMP, catalog: CATALOG, activeModules: [], circuit, existingShield, includeOffBoard }).doc;
const names = (doc: ShieldDocument): string[] => doc.parts.filter((p) => p.role !== 'base-header' && !p.locked).map((p) => p.refDes);

const bare = createShieldFromBoard(KCOMP);
const RESISTOR = circuitOf(KCOMP, { r1: ['resistor'] });
/** What the palette of the Shield offers: a standoff, a hole and a jumper. */
const OFFERED = ['Standoff_Hex_FF_M3_L11mm', 'MountingHole_M3', 'Jumper_Wire_RM10.16mm'];
const OWN = OFFERED
  .reduce((doc, id, i) => withPart(doc, id, { xUm: 20_000 + 10_000 * i, yUm: 40_000 }, { id: `own${i}` }), bare);

describe('#222 electrical parts on the Shield come only from the circuit', () => {
  it.each<[string, CircuitDocument | null]>([
    ['no circuit', null],
    ['an empty circuit', createEmptyCircuit(KCOMP.id)],
    ['a circuit with only a battery', circuitOf(KCOMP, { bt1: ['battery'] })],
    ['the circuit of another board', circuitOf(ESP32, { r1: ['resistor'] })]
  ])('%s: what the circuit does not have goes, the mechanical parts stay as they are', (_, circuit) => {
    const orphan = withPart(OWN, 'R_Axial_RM10.16', { xUm: 40_000, yUm: 25_000 }, { id: 'r9', refDes: 'R9' });
    const left = withPart(orphan, 'R_Axial_RM10.16', { xUm: 40_000, yUm: 30_000 }, { id: 'r1', refDes: 'R1', partDefId: 'resistor', sourceCircuitPartId: 'r1' });
    for (const includeOffBoard of [false, true]) {
      const own = sync(circuit, left, includeOffBoard).parts.filter((p) => p.partDefId !== 'battery');
      expect(own).toEqual(sync(null, OWN).parts);
    }
    expect(names(sync(circuit, left))).toEqual(names(OWN));
    expect(names(OWN)).toHaveLength(OFFERED.length);
  });

  it('a part of the circuit takes the place of nothing that only has its ID', () => {
    const placed = placedAt(sync(RESISTOR, bare), { r1: { xUm: 40_000, yUm: 25_000 } });
    expect(sync(RESISTOR, placed).parts).toEqual(placed.parts);
    const { sourceCircuitPartId: _source, ...orphan } = placed.parts.find((p) => p.id === 'r1')!;
    const next = sync(RESISTOR, { ...bare, parts: [...bare.parts, orphan] });
    expect(next.parts).toEqual(sync(RESISTOR, bare).parts);
  });
});

describe('#240 a test point comes only from the Hardware view', () => {
  /** The parts list of the Shield, and what it offers besides. */
  function palette(doc: ShieldDocument): { offered: string[]; listed: string[] } {
    const store = new ShieldSessionStore();
    store.doc = doc;
    const page = String(renderShieldPaletteHtml(store, (key) => key));
    const all = (attr: string): string[] => [...page.matchAll(new RegExp(`${attr}="([^"]+)"`, 'g'))].map((m) => m[1]);
    return { offered: all('data-place-fp'), listed: all('data-select-shield-part') };
  }

  it('the Shield offers nothing that would need a net from there', () => {
    const { offered } = palette(bare);
    expect(offered).toEqual(OFFERED);
    for (const id of offered) expect(isMechanicalRole(createPlacedPart(bare, id, 0, 0)!.role), id).toBe(true);
  });

  it('one that the circuit does not have goes, one of the circuit has its net and stands in the parts list', () => {
    const left = withPart(bare, 'TestPoint_1mm', { xUm: 40_000, yUm: 25_000 }, { id: 'left' });
    expect(sync(null, left).parts).toEqual(bare.parts);

    const doc = sync(circuitOf(KCOMP, { r1: ['resistor'], tp1: ['testpoint', { pinNets: { '1': 'NET_GND' } }] }), left);
    expect(doc.parts.find((p) => p.id === 'tp1')?.padNets).toEqual({ '1': 'NET_GND' });
    expect(listPartsFromHardware(doc).map((p) => p.id)).toEqual(['r1', 'tp1']);
    expect(palette(doc).listed).toEqual(['r1', 'tp1']);
  });
});
