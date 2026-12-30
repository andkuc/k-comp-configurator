// @vitest-environment node
// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #222: the Shield is a layout. Its electrical parts come from the circuit and the modules, only mechanical ones are its own.
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog';
import { createEmptyCircuit, syncHardwareAndCircuitToShield } from '../core/circuit';
import { createShieldFromBoard } from '../core/shield';
import type { CircuitDocument, ShieldDocument } from '../types';
import { circuitOf, ESP32, KCOMP, placedAt, withPart } from './helpers/section-scenes';

const sync = (circuit: CircuitDocument | null, existingShield: ShieldDocument, includeOffBoard = false): ShieldDocument =>
  syncHardwareAndCircuitToShield({ board: KCOMP, catalog: CATALOG, activeModules: [], circuit, existingShield, includeOffBoard }).doc;
const names = (doc: ShieldDocument): string[] => doc.parts.filter((p) => p.role !== 'base-header' && !p.locked).map((p) => p.refDes);

const bare = createShieldFromBoard(KCOMP);
const RESISTOR = circuitOf(KCOMP, { r1: ['resistor'] });
/** What the palette of the Shield offers: a standoff, a hole, a jumper and a test point. */
const OWN = ['Standoff_Hex_FF_M3_L11mm', 'MountingHole_M3', 'Jumper_Wire_RM10.16mm', 'TestPoint_1mm']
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
    expect(names(OWN)).toHaveLength(4);
  });

  it('a part of the circuit takes the place of nothing that only has its ID', () => {
    const placed = placedAt(sync(RESISTOR, bare), { r1: { xUm: 40_000, yUm: 25_000 } });
    expect(sync(RESISTOR, placed).parts).toEqual(placed.parts);
    const { sourceCircuitPartId: _source, ...orphan } = placed.parts.find((p) => p.id === 'r1')!;
    const next = sync(RESISTOR, { ...bare, parts: [...bare.parts, orphan] });
    expect(next.parts).toEqual(sync(RESISTOR, bare).parts);
  });
});
