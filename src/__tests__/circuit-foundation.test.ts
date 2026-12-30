// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Unit Tests for 5-Category Standard Parts Catalog, 5-Band Resistor Color Code, Parametric Connectors & Hardware->Shield Live-Sync
import { afterEach, describe, expect, it } from 'vitest';
import { getBoardById } from '../boards';
import { CATALOG } from '../catalog';
import {
  addDiscretePart,
  assignPartPinNet,
  computeResistorColorBands,
  connectPartPins,
  CORE_DISCRETE_PARTS,
  createEmptyCircuit,
  formatResistanceOhm,
  mapLogicalPinsToFootprintPads,
  nextE24Ohm,
  parseResistanceOhm,
  removeCircuitPart,
  resolvePartPackageId,
  resolvePartPins,
  syncHardwareAndCircuitToShield,
  updateDiscretePartParams
} from '../core/circuit';
import {
  decodeDocumentFromHashPayload,
  encodeDocumentToHashPayload,
} from '../core/document';
import { readProject } from '../core/format/project-format';
import { projectFile } from './helpers/project-file';
import { createPlacedPart, getFootprintDef } from '../core/shield';
import {
  FOOTPRINT_SCHEMA_ID,
  PART_SCHEMA_ID,
  type ActiveComponentInstance,
  type CircuitDocument,
  type DiscretePartDef,
  type FootprintDef,
} from '../types';
import { state } from './helpers/project-state';

const KCOMP_V2 = getBoardById('kcomp-v2')!;

afterEach(() => {
  state.circuit = null;
  state.shield = null;
  state.active = [];
});

describe('5-Band Metal-Film Resistor Color Code & E24 Parser/Formatter', () => {
  it('parses standard and European shorthand resistance values accurately', () => {
    expect(parseResistanceOhm('330')).toBe(330);
    expect(parseResistanceOhm('330R')).toBe(330);
    expect(parseResistanceOhm('4.7k')).toBe(4700);
    expect(parseResistanceOhm('4k7')).toBe(4700);
    expect(parseResistanceOhm('10k Ω')).toBe(10000);
    expect(parseResistanceOhm('1M5')).toBe(1_500_000);
    expect(parseResistanceOhm('bad')).toBeNull();
    expect(parseResistanceOhm(-10)).toBeNull();
  });

  it('the next larger resistor of the E24 series', () => {
    for (const [ohm, next] of [[290, 300], [300, 300], [301, 330], [9_100.1, 10_000], [38_500, 39_000], [1, 1], [1e6, 1e6]]) expect(nextE24Ohm(ohm), String(ohm)).toBe(next);
  });

  it('computes accurate 5-band metal-film resistor colors with configurable tolerance (1% default)', () => {
    // 330 Ω 1% -> 3-3-0 x10^0 (Black) + Brown (±1%)
    const r330 = computeResistorColorBands(330);
    expect(r330.formatted).toBe('330 Ω 1%');
    expect(r330.bodyHex).toBe('#6cb4ee');
    expect(r330.bands.map((b) => b.name)).toEqual(['Orange', 'Orange', 'Black', 'Black', 'Brown (±1%)']);

    // 10 kΩ 0.5% -> 1-0-0 x10^2 (Red) + Green (±0.5%)
    const r10k = computeResistorColorBands(10000, 0.5);
    expect(r10k.formatted).toBe('10 kΩ 0.5%');
    expect(r10k.bands.map((b) => b.name)).toEqual(['Brown', 'Black', 'Black', 'Red', 'Green (±0.5%)']);

    // 4.7 kΩ 5% -> 4-7-0 x10^1 (Brown) + Gold (±5%), beige carbon-film body
    const r4k7 = computeResistorColorBands(4700, 5);
    expect(formatResistanceOhm(4700)).toBe('4.7 kΩ');
    expect(r4k7.bodyHex).toBe('#e7cfa0');
    expect(r4k7.bands.map((b) => b.name)).toEqual(['Yellow', 'Violet', 'Black', 'Brown', 'Gold (±5%)']);
  });
});

describe('6-Category Standard Parts Registry, Parametric Footprints & Custom Seam', () => {
  it('verifies all curated parts reference valid PCB footprints and excludes vertical resistors', () => {
    expect(CORE_DISCRETE_PARTS.length).toBe(27);
    expect(getFootprintDef('R_Axial_Vert_RM2.54')).toBeNull();
    for (const part of CORE_DISCRETE_PARTS) {
      expect(part.schema).toBe(PART_SCHEMA_ID);
      if (part.offBoard) {
        expect(part.supportedPackages, `${part.id} lies beside the board`).toEqual([]);
        continue;
      }
      expect(part.supportedPackages.includes(part.defaultPackageId)).toBe(true);
      for (const fpId of part.supportedPackages) {
        const fp = getFootprintDef(fpId);
        expect(fp, `Missing footprint "${fpId}" referenced by part "${part.id}"`).not.toBeNull();
      }
    }
  });

  it('synthesizes parametric PinHeader/PinSocket (N pins, male/female, vertical/90°), Screw Terminals, DIP & Relays', () => {
    let doc = createEmptyCircuit(KCOMP_V2.id);
    const hdr = addDiscretePart(doc, 'pin-header');
    doc = hdr.doc;
    doc = assignPartPinNet(doc, KCOMP_V2, hdr.part.id, '4', { kind: 'board-pin', boardPinId: 'D4' });
    doc = updateDiscretePartParams(doc, hdr.part.id, { pinCount: 6, gender: 'female', orientation: 'horizontal' });
    const updatedHdr = doc.parts.find((p) => p.id === hdr.part.id)!;
    const hdrFpId = resolvePartPackageId(updatedHdr);
    expect(hdrFpId).toBe('PinSocket_1x6_P2.54mm_Horizontal');
    expect(getFootprintDef(hdrFpId)?.pads.length).toBe(6);

    // Reducing pinCount from 6 to 2 prunes wire on pin 4 cleanly
    doc = updateDiscretePartParams(doc, hdr.part.id, { pinCount: 2 });
    const shrunkHdr = doc.parts.find((p) => p.id === hdr.part.id)!;
    expect(shrunkHdr.pinNets['4']).toBeUndefined();
    expect(resolvePartPackageId(shrunkHdr)).toBe('PinSocket_1x2_P2.54mm_Horizontal');

    // Screw terminal 5P
    const term = addDiscretePart(doc, 'terminal', { params: { pinCount: 5 } });
    expect(resolvePartPackageId(term.part)).toBe('Terminal_5.08mm_5P');
    expect(getFootprintDef('Terminal_5.08mm_5P')?.pads.length).toBe(5);

    // Relay model switching SPDT (5p) -> Finder 40.52 DPDT (8p)
    const rel = addDiscretePart(doc, 'relay');
    const relDef = CORE_DISCRETE_PARTS.find((p) => p.id === 'relay')!;
    expect(resolvePartPins(relDef, rel.part.params).length).toBe(5);
    const rel2Doc = updateDiscretePartParams(rel.doc, rel.part.id, { relayModel: 'finder4052' });
    const rel2 = rel2Doc.parts.find((p) => p.id === rel.part.id)!;
    expect(resolvePartPins(relDef, rel2.params).length).toBe(8);
    expect(resolvePartPackageId(rel2)).toBe('Relay_DPDT_Finder4052');
  });

  it('maps logical pins cleanly across packages (TO-220 MOSFET/Regulators, TO-92 BJT & tactile switch)', () => {
    const nmos = CORE_DISCRETE_PARTS.find((p) => p.id === 'nmos')!;
    expect(mapLogicalPinsToFootprintPads(nmos, 'MOSFET_TO220_Vert', { G: 'NET_D9', D: 'NET_LOAD', S: 'NET_GND' }))
      .toEqual({ G: 'NET_D9', D: 'NET_LOAD', S: 'NET_GND' });
    expect(mapLogicalPinsToFootprintPads(nmos, 'Transistor_TO92', { G: 'NET_D9', D: 'NET_LOAD', S: 'NET_GND' }))
      .toEqual({ '2': 'NET_D9', '3': 'NET_LOAD', '1': 'NET_GND' });

    const lm317 = CORE_DISCRETE_PARTS.find((p) => p.id === 'lm317')!;
    expect(mapLogicalPinsToFootprintPads(lm317, 'TO220_Regulator_Vert', { ADJ: 'NET_K1', OUT: 'NET_5V', IN: 'NET_VIN' }))
      .toEqual({ '1': 'NET_K1', '2': 'NET_5V', '3': 'NET_VIN' });

    const btn = CORE_DISCRETE_PARTS.find((p) => p.id === 'button')!;
    expect(mapLogicalPinsToFootprintPads(btn, 'SW_Tactile_6x6mm', { '1': 'NET_D2', '2': 'NET_GND' }))
      .toEqual({ '1': 'NET_D2', '2': 'NET_D2', '3': 'NET_GND', '4': 'NET_GND' });
  });

  it('supports project-embedded customParts & customFootprints cleanly', () => {
    const customFp: FootprintDef = {
      schema: FOOTPRINT_SCHEMA_ID,
      id: 'Custom_Hall_3P',
      name: 'Hall Sensor SIP-3',
      category: 'semiconductor',
      mountType: 'tht',
      refPrefix: 'U',
      pads: [
        { id: '1', kind: 'tht', shape: 'rect', xUm: -1270, yUm: 0, widthUm: 1500, heightUm: 1500, drillUm: 800, layers: ['F.Cu', 'B.Cu'], pin1: true },
        { id: '2', kind: 'tht', shape: 'circle', xUm: 0, yUm: 0, widthUm: 1500, heightUm: 1500, drillUm: 800, layers: ['F.Cu', 'B.Cu'] },
        { id: '3', kind: 'tht', shape: 'circle', xUm: 1270, yUm: 0, widthUm: 1500, heightUm: 1500, drillUm: 800, layers: ['F.Cu', 'B.Cu'] }
      ],
      courtyardUm: { xUm: -2500, yUm: -1500, widthUm: 5000, heightUm: 3000 },
      silkscreen: [{ kind: 'rect', xUm: -2000, yUm: -1000, widthUm: 4000, heightUm: 2000 }],
      electrical: { modelKind: 'ic-generic', defaultValueLabel: 'A3144' },
      body3d: [{ shape: 'box', xUm: -2000, yUm: -1000, zUm: 0, widthUm: 4000, depthUm: 2000, heightUm: 4000 }]
    };
    const customPart: DiscretePartDef = {
      schema: PART_SCHEMA_ID,
      id: 'hall-a3144',
      name: 'Hall Effect Sensor A3144',
      category: 'ic',
      refPrefix: 'U',
      modelKind: 'ic-generic',
      graphicKind: 'generic-ic',
      pins: [
        { id: '1', name: 'VCC', electricalRole: 'vcc' },
        { id: '2', name: 'GND', electricalRole: 'gnd' },
        { id: '3', name: 'OUT', electricalRole: 'out' }
      ],
      paramsSchema: [],
      defaultParams: {},
      defaultValueLabel: 'A3144',
      supportedPackages: ['Custom_Hall_3P'],
      defaultPackageId: 'Custom_Hall_3P'
    };

    let circuit: CircuitDocument = { ...createEmptyCircuit(KCOMP_V2.id), customParts: [customPart], customFootprints: [customFp] };
    const added = addDiscretePart(circuit, 'hall-a3144');
    circuit = assignPartPinNet(added.doc, KCOMP_V2, added.part.id, '3', { kind: 'board-pin', boardPinId: 'D4' });
    expect(resolvePartPackageId(added.part, circuit.customParts, circuit.customFootprints)).toBe('Custom_Hall_3P');

    const synced = syncHardwareAndCircuitToShield({
      board: KCOMP_V2,
      catalog: CATALOG,
      activeModules: [],
      circuit
    });
    expect(getFootprintDef('Custom_Hall_3P')?.name).toBe('Hall Sensor SIP-3');
    expect(synced.doc.parts.some((p) => p.footprintId === 'Custom_Hall_3P' && p.padNets['3'] === 'NET_D4')).toBe(true);
  });
});

describe('CircuitDocument Operations, Pin-to-Pin Wiring & Shield Live-Sync', () => {
  it('wires resistor + LED in series using board pins and pin-to-pin connection', () => {
    let doc = createEmptyCircuit(KCOMP_V2.id);
    const r = addDiscretePart(doc, 'resistor', { params: { resistanceOhm: 470 } });
    doc = r.doc;
    const led = addDiscretePart(doc, 'led', { params: { color: 'red' } });
    doc = led.doc;

    doc = assignPartPinNet(doc, KCOMP_V2, r.part.id, '1', { kind: 'board-pin', boardPinId: 'D8' });
    doc = assignPartPinNet(doc, KCOMP_V2, led.part.id, 'K', { kind: 'board-pin', boardPinId: 'GND' });
    const conn = connectPartPins(doc, r.part.id, '2', led.part.id, 'A');
    doc = conn.doc;

    expect(conn.netId).toBe('NET_K1');
    expect(doc.nets.find((n) => n.id === 'NET_K1')?.label).toBe('K1');

    doc = updateDiscretePartParams(doc, r.part.id, { resistanceOhm: 1000, tolerancePct: 0.5 });
    expect(doc.parts.find((p) => p.id === r.part.id)?.valueLabel).toBe('1 kΩ 0.5%');

    expect(removeCircuitPart(doc, 'nobody')).toBe(doc);
    doc = removeCircuitPart(doc, led.part.id);
    expect(doc.parts.map((p) => p.id)).toEqual([r.part.id]);
    doc = removeCircuitPart(doc, r.part.id);
    expect([doc.parts, doc.nets]).toEqual([[], []]);
  });

  it('a wire at a pin the part does not have is an error, taking one away is not (#241)', () => {
    const led = addDiscretePart(createEmptyCircuit(KCOMP_V2.id), 'led', { refDes: 'D1' });
    const r = addDiscretePart(led.doc, 'resistor', { refDes: 'R1' });
    const toPin = { kind: 'board-pin', boardPinId: 'D8' } as const;
    expect(() => assignPartPinNet(r.doc, KCOMP_V2, led.part.id, '1', toPin)).toThrow('D1 (led) has no pin "1"');
    expect(() => assignPartPinNet(r.doc, KCOMP_V2, r.part.id, String(undefined), toPin)).toThrow('R1 (resistor) has no pin "undefined"');
    expect(() => connectPartPins(r.doc, r.part.id, '2', led.part.id, '+')).toThrow('D1 (led) has no pin "+"');
    expect(() => addDiscretePart(r.doc, 'led', { refDes: 'D2', pinNets: { A: 'NET_D8', C: 'NET_GND' } })).toThrow('D2 (led) has no pin "C"');
    expect(assignPartPinNet(r.doc, KCOMP_V2, led.part.id, '1', { kind: 'none' }).parts).toEqual(r.doc.parts);
    // The pins of a header follow from its parameters.
    const header = addDiscretePart(r.doc, 'pin-header', { params: { pinCount: 6 } });
    expect(assignPartPinNet(header.doc, KCOMP_V2, header.part.id, '6', toPin).parts.at(-1)!.pinNets).toEqual({ '6': 'NET_D8' });
    expect(() => assignPartPinNet(header.doc, KCOMP_V2, header.part.id, '7', toPin)).toThrow('has no pin "7"');
  });

  it('syncs modules + discrete parts, preserves layout/packages/mechanical parts, and roundtrips #cfg=', async () => {
    const bmpInst: ActiveComponentInstance = {
      instanceId: 'inst_bmp1',
      compId: 'bmp280',
      i2cHeader: 'H2',
      pinMap: { VCC: '5V', GND: 'GND', SDA: 'A4', SCL: 'A5' },
      customPos: null,
      rotation: 0
    };

    let circuit = createEmptyCircuit(KCOMP_V2.id);
    const rAdd = addDiscretePart(circuit, 'resistor', { params: { resistanceOhm: 330 } });
    circuit = rAdd.doc;
    const ledAdd = addDiscretePart(circuit, 'led', { params: { color: 'green' } });
    circuit = ledAdd.doc;
    circuit = assignPartPinNet(circuit, KCOMP_V2, rAdd.part.id, '1', { kind: 'board-pin', boardPinId: 'D8' });
    circuit = assignPartPinNet(circuit, KCOMP_V2, ledAdd.part.id, 'K', { kind: 'board-pin', boardPinId: 'GND' });
    circuit = connectPartPins(circuit, rAdd.part.id, '2', ledAdd.part.id, 'A').doc;

    const sync1 = syncHardwareAndCircuitToShield({
      board: KCOMP_V2,
      catalog: CATALOG,
      activeModules: [bmpInst],
      circuit
    });
    expect(sync1.doc.parts.filter((p) => !p.locked)).toHaveLength(3);
    const modPart = sync1.doc.parts.find((p) => p.sourceModuleInstanceId === 'inst_bmp1')!;
    const resPart = sync1.doc.parts.find((p) => p.partDefId === 'resistor')!;
    expect(modPart.moduleBridgeMode).toBe('socket-on-shield');
    expect(resPart.footprintId).toBe('R_Axial_RM10.16');

    const m3 = { ...createPlacedPart(sync1.doc, 'MountingHole_M3', 10160, 10160)!, role: 'mounting-hole' as const };
    const movedShield = {
      ...sync1.doc,
      parts: [
        ...sync1.doc.parts.map((p) => {
          if (p.id === modPart.id) {
            return { ...p, xUm: 25400, yUm: 20320, rotationDeg: 90, moduleBridgeMode: 'cable-breakout' as const };
          }
          if (p.id === resPart.id) {
            return { ...p, xUm: 15240, yUm: 15240, footprintId: 'R_SMD_0805' };
          }
          return p;
        }),
        m3
      ],
      traces: [
        { id: 'tr_1', netId: 'NET_D8', layer: 'F.Cu' as const, x1Um: 0, y1Um: 0, x2Um: 5000, y2Um: 0, widthUm: 300 }
      ]
    };

    const updatedCircuit = updateDiscretePartParams(circuit, rAdd.part.id, { resistanceOhm: 620 });
    const sync2 = syncHardwareAndCircuitToShield({
      board: KCOMP_V2,
      catalog: CATALOG,
      activeModules: [bmpInst],
      circuit: updatedCircuit,
      existingShield: movedShield
    });

    const modAfter = sync2.doc.parts.find((p) => p.sourceModuleInstanceId === 'inst_bmp1')!;
    const resAfter = sync2.doc.parts.find((p) => p.sourceCircuitPartId === resPart.sourceCircuitPartId)!;
    expect(modAfter.xUm).toBe(25400);
    expect(modAfter.rotationDeg).toBe(90);
    expect(modAfter.moduleBridgeMode).toBe('cable-breakout');
    expect(resAfter.xUm).toBe(15240);
    expect(resAfter.footprintId).toBe('R_SMD_0805');
    expect(resAfter.valueLabel).toBe('620 Ω 1%');
    expect(sync2.doc.parts.some((p) => p.role === 'mounting-hole')).toBe(true);
    expect(sync2.doc.traces.length).toBe(1);

    const sync3 = syncHardwareAndCircuitToShield({
      board: KCOMP_V2,
      catalog: CATALOG,
      activeModules: [],
      circuit: updatedCircuit,
      existingShield: sync2.doc
    });
    expect(sync3.doc.parts).toEqual(sync2.doc.parts.filter((p) => p.id !== modPart.id));

    const validated = readProject(projectFile({ boardId: KCOMP_V2.id, circuit: updatedCircuit, shield: sync3.doc }));
    expect(validated.nodes[0].circuit?.parts.length).toBe(2);
    const encoded = await encodeDocumentToHashPayload(validated);
    const decoded = readProject(await decodeDocumentFromHashPayload(encoded));
    expect(decoded.nodes[0].circuit?.parts.length).toBe(2);
  });

  it('never duplicates regular TestPoint parts across repeated Hardware->Shield live syncs', () => {
    const circuit = addDiscretePart(createEmptyCircuit(KCOMP_V2.id), 'testpoint').doc;
    let currentShield = syncHardwareAndCircuitToShield({
      board: KCOMP_V2,
      catalog: CATALOG,
      activeModules: [],
      circuit
    }).doc;

    for (let i = 0; i < 4; i++) {
      currentShield = syncHardwareAndCircuitToShield({
        board: KCOMP_V2,
        catalog: CATALOG,
        activeModules: [],
        circuit,
        existingShield: currentShield
      }).doc;
    }

    const tps = currentShield.parts.filter((p) => p.footprintId === 'TestPoint_1mm');
    expect(tps.length).toBe(1);
  });
});
