// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #185 Fuses and connectors for the lead of a battery: the measures of the data sheets, and the whole lead on a Shield
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import { addDiscretePart, connectToShield, createEmptyCircuit, isOffBoardPart, resolvePartChoice, syncHardwareAndCircuitToShield } from '../core/circuit';
import { FUSE_MODELS } from '../core/power';
import { getFootprintDef, renderAutoSchematicSvg, runShieldDrc } from '../core/shield';
import { DC_JACK_FOOTPRINT_ID, fuseFootprintId, xhFootprintId } from '../core/shield/footprints-power';
import type { CircuitDocument, FootprintDef, ShieldDocument } from '../types';

const KCOMP = BOARDS['kcomp-v2'];
const ESP32 = BOARDS['esp32-s3-devkit'];
const mm = (um: number): number => um / 1000;

/** Width, depth and height of all bodies together, in mm. */
function sizeOf({ body3d = [] }: FootprintDef): number[] {
  const boxes = body3d.flatMap((b) => (b.shape === 'box' ? [b] : []));
  expect(boxes).toHaveLength(body3d.length);
  const span = (from: (b: (typeof boxes)[number]) => number, length: (b: (typeof boxes)[number]) => number): number =>
    mm(Math.max(...boxes.map((b) => from(b) + length(b))) - Math.min(...boxes.map(from)));
  return [span((b) => b.xUm, (b) => b.widthUm), span((b) => b.yUm, (b) => b.depthUm), span((b) => b.zUm, (b) => b.heightUm)];
}

describe('measures of the data sheets', () => {
  it('Bourns MF-R: width, thickness, height and pitch of the leads', () => {
    const measured = FUSE_MODELS.map((m) => {
      const def = getFootprintDef(fuseFootprintId(m.id))!;
      return [m.id, ...sizeOf(def), +mm(def.pads[1].xUm - def.pads[0].xUm).toFixed(2)];
    });
    expect(measured).toEqual([['MF-R050', 7.9, 3.1, 13.7, 5.1], ['MF-R090', 11.7, 3.1, 16.7, 5.1], ['MF-R110', 8.9, 3, 14, 5.1]]);
  });

  it('JST XH: body, height with the plug, pins 2.5 mm apart and 2.45 mm from the end', () => {
    for (const [pins, width] of [[2, 7.4], [3, 9.9], [4, 12.4]] as const) {
      const def = getFootprintDef(xhFootprintId(pins))!;
      expect(sizeOf(def), `${pins} pins`).toEqual([width, 5.75, 9.8]);
      const body = def.body3d![0] as Extract<NonNullable<FootprintDef['body3d']>[number], { shape: 'box' }>;
      expect([def.pads.length, mm(def.pads[0].xUm - body.xUm), mm(def.pads[1].xUm - def.pads[0].xUm), mm(def.pads[0].yUm - body.yUm)]).toEqual([pins, 2.45, 2.5, 2.35]);
    }
  });

  it('DC jack: body, terminals, opening in the middle, and holes that take the diagonal of a terminal', () => {
    const def = getFootprintDef(DC_JACK_FOOTPRINT_ID)!;
    expect(sizeOf(def)).toEqual([9, 14.2, 11]);
    expect(def.pads.map((p) => [p.id, mm(p.xUm), mm(p.yUm)])).toEqual([['+', 0, -6.8], ['-', 0, -0.6], ['3', 4.7, -3.8]]);
    for (const p of def.pads) expect(mm(p.drillUm!)).toBeGreaterThan(Math.hypot(1, 3));
    const port = def.enclosureFeatures![0];
    expect([port.accessFace, mm(port.zUm + port.heightUm / 2), port.xUm + port.widthUm / 2]).toEqual(['south', 6.5, 0]);
  });
});

describe('the lead of a battery beside the board, on the Shield', () => {
  const shieldOf = (circuit: CircuitDocument, board = KCOMP): ShieldDocument =>
    syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules: [], circuit }).doc;
  const wired = (choice: string, connector: Parameters<typeof connectToShield>[3], board = KCOMP): CircuitDocument => {
    const c = resolvePartChoice(choice);
    const { doc, part } = addDiscretePart(createEmptyCircuit(board.id), c.partDefId, { params: c.params });
    return connectToShield(doc, board, part.id, connector, 95);
  };
  const footprintIds = (doc: ShieldDocument): string[] => doc.parts.filter((p) => p.sourceCircuitPartId).map((p) => p.footprintId).sort();

  it.each([
    ['battery:8xAA', 'jst-xh', KCOMP, 'JST_XH_B2B-XH-A'],
    ['battery:8xAA', 'terminal', KCOMP, 'Terminal_5.08mm_2P'],
    ['battery:8xAA', 'dc-jack', KCOMP, 'DC_Jack_5.5x2.1mm_DCJ0202'],
    ['battery:3xAA', 'jst-xh', ESP32, 'JST_XH_B2B-XH-A']
  ] as const)('%s at %s: every part gets its place without a collision', (choice, connector, board, footprint) => {
    const circuit = wired(choice, connector, board);
    const shield = shieldOf(circuit, board);
    expect(footprintIds(shield)).toHaveLength(circuit.parts.filter((p) => !isOffBoardPart(p)).length);
    expect(footprintIds(shield)).toContain(footprint);
    // Without tracks yet, so nets that are not routed do not count.
    const found = runShieldDrc(shield, board).filter((i) => i.severity === 'error' && !/unrouted|not.?connected/i.test(`${i.code} ${i.title}`));
    expect(found.map((i) => `${i.code}: ${i.title}`)).toEqual([]);
    // The minus of the pack ends at the connector, and its plus only reaches the board behind fuse, switch and diode.
    const jack = shield.parts.find((p) => p.footprintId === footprint)!;
    const fuse = shield.parts.find((p) => p.footprintId.startsWith('Fuse_'))!;
    const [plus, minus] = connector === 'dc-jack' ? ['+', '-'] : ['1', '2'];
    expect(Object.values(fuse.padNets)).toContain(jack.padNets[plus]);
    expect(jack.padNets[minus]).toBe('NET_GND');
    expect(jack.padNets['3'] ?? '').toBe('');
  });

  it('the schematic draws all of them without a filter', () => {
    const svg = String(renderAutoSchematicSvg(shieldOf(wired('battery:8xAA', 'dc-jack')), KCOMP));
    for (const ref of ['J1', 'F1', 'SW1', 'D1']) expect(svg).toContain(ref);
    expect(svg).not.toContain('<filter');
  });
});
