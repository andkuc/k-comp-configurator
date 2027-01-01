// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #194 #258 The second supply on the Shield, in the schematic and on the lab sheet: a net of its own up to the servo, never 5 V
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import {
  addDiscretePart, assignPartPinNet, connectModulesToShield, connectToJack, createEmptyCircuit, insertLeadParts, measureCircuit, resolvePartChoice,
  syncHardwareAndCircuitToShield, wireModuleSource
} from '../core/circuit';
import { connectModuleToSource, disconnectModuleFromSource } from '../core/hardware';
import {
  computeShieldConnectivity, getAutoSilkscreenLabels, getDefaultTraceWidthForNet, renderAutoSchematicSvg, resolveAllPads, runShieldErc
} from '../core/shield';
import { addComponent } from '../store/project';
import type { ActiveComponentInstance, PlacedShieldPart, ShieldDocument, ShieldNetDef } from '../types';
import { openPrintStopSheet } from '../ui/modals/labsheet';
import { battery, circuitOf, relay, terminal, type Placed } from './helpers/load-circuits';
import { resetArchEnv } from './helpers/test-env';
import { derive, state } from './helpers/project-state';

const GND_PIN: Readonly<Record<string, string>> = { 'kcomp-v2': 'PWR_GND1', 'esp32-s3-devkit': 'GND_L1' };
const BOTH = ['kcomp-v2', 'esp32-s3-devkit'] as const;

/** Modules on a motor battery (4 AA, or `choice`), if asked for behind a connector on the Shield, and beside the battery of the board. */
async function design(boardId: string, modules: string[], opts: { order?: ReadonlyArray<'board' | 'motor'>; choice?: string; connector?: 'jst-xh' | 'terminal' | 'dc-jack' } = {}): Promise<void> {
  resetArchEnv(boardId);
  for (const id of modules) await addComponent(id);
  const board = BOARDS[boardId];
  let doc = createEmptyCircuit(boardId);
  for (const kind of opts.order ?? ['motor']) {
    if (kind === 'board') {
      const added = addDiscretePart(doc, 'battery', { params: boardId === 'kcomp-v2' ? { cells: 8 } : { cells: 4, chemistry: 'nimh' } });
      if (boardId === 'kcomp-v2') doc = connectToJack(added.doc, board, added.part.id);
      else {
        const plus = assignPartPinNet(added.doc, board, added.part.id, '+', { kind: 'board-pin', boardPinId: '5V_L' });
        doc = insertLeadParts(assignPartPinNet(plus, board, added.part.id, '-', { kind: 'board-pin', boardPinId: 'GND_L1' }), board, added.part.id, ['diode']);
      }
      continue;
    }
    const c = resolvePartChoice(opts.choice ?? 'battery:4xAA');
    const added = addDiscretePart(doc, c.partDefId, { params: c.params });
    const wired = wireModuleSource(added.doc, board, { partId: added.part.id, gndPinId: GND_PIN[boardId] })!;
    state.active.forEach((inst) => connectModuleToSource(inst, wired));
    doc = opts.connector ? connectModulesToShield(wired.doc, board, wired.partId, opts.connector, derive().supplyLoads) : wired.doc;
  }
  state.circuit = doc;
}

const shieldOf = (includeOffBoard = false, existingShield: ShieldDocument | null = null): ShieldDocument =>
  syncHardwareAndCircuitToShield({ board: BOARDS[state.boardId], catalog: CATALOG, activeModules: state.active, circuit: state.circuit, includeOffBoard, existingShield }).doc;
const moduleOf = (doc: ShieldDocument, compId: string): PlacedShieldPart => doc.parts.find((p) => p.sourceModuleCompId === compId)!;
/** The net of a module pin, looked up by the name of its pad. */
const netAt = (doc: ShieldDocument, compId: string, padName: string): ShieldNetDef | undefined => {
  const pad = resolveAllPads(doc).find((p) => p.partId === moduleOf(doc, compId).id && p.padName === padName);
  return doc.nets.find((n) => n.id === pad?.netId);
};

describe('the net of a servo with its own battery on the Shield', () => {
  it.each(BOTH)('carries 6 V and the current of a blocked servo, and is never 5V (%s)', async (boardId) => {
    await design(boardId, ['sg90-180']);
    const doc = shieldOf();
    expect(netAt(doc, 'sg90-180', '5V')).toMatchObject({ label: 'VMOT', kind: 'power', scope: 'shield-internal', boardPinIds: [], nominalVoltageV: 6, maxCurrentMa: 600, ownSupply: true });
    expect(netAt(doc, 'sg90-180', 'GND')!.id).toBe('NET_GND');
    // The battery itself stays beside the Shield.
    expect(doc.parts.some((p) => p.partDefId === 'battery')).toBe(false);
  });

  it.each(['jst-xh', 'terminal', 'dc-jack'] as const)('with a %s the way goes connector, switch, servo', async (connector) => {
    await design('kcomp-v2', ['sg90-180'], { connector });
    const doc = shieldOf();
    const [plug, sw] = ['J', 'SW'].map((prefix) => doc.parts.find((p) => p.partDefId && p.refDes.startsWith(prefix))!);
    const servoNet = netAt(doc, 'sg90-180', '5V')!;
    // Both nets of the way know what they carry: the one at the connector and the one behind the switch.
    const supplied = doc.nets.filter((n) => n.ownSupply);
    expect(supplied.map((n) => [n.nominalVoltageV, n.maxCurrentMa])).toEqual([[6, 600], [6, 600]]);
    const plugNet = supplied.find((n) => n !== servoNet)!;
    expect(supplied).toContain(servoNet);
    expect(Object.values(plug.padNets).sort()).toEqual([plugNet.id, 'NET_GND'].sort());
    expect(Object.values(sw.padNets)).toEqual(expect.arrayContaining([plugNet.id, servoNet.id]));
    expect(Object.values(sw.padNets)).not.toContain('NET_5V');
    // The multimeter knows the voltage of the battery, also behind the switch.
    const { nets } = measureCircuit(BOARDS['kcomp-v2'], state.circuit!);
    expect([nets.get(plugNet.id)!.voltageV, +nets.get(servoNet.id)!.voltageV.toFixed(1)]).toEqual([6, 6]);
  });

  it('a motor at a terminal on the same battery comes on top of the servo (#234)', async () => {
    await design('kcomp-v2', ['sg90-180'], { connector: 'jst-xh' });
    const servoNet = netAt(shieldOf(), 'sg90-180', '5V')!.id;
    state.circuit = addDiscretePart(state.circuit!, 'terminal', { params: { loadMa: 1500 }, pinNets: { '1': servoNet, '2': 'NET_GND' } }).doc;
    expect(shieldOf().nets.filter((n) => n.ownSupply).map((n) => n.maxCurrentMa)).toEqual([2100, 2100]);
  });

  it('no two parts have the same name: the plug of the servo gives way to the connector of the lab sheet', async () => {
    const names = (doc: ShieldDocument): string[] => doc.parts.filter((p) => p.refDes.startsWith('J') && p.role !== 'base-header').map((p) => `${p.valueLabel}:${p.refDes}`).sort();
    await design('kcomp-v2', ['sg90-180']);
    const doc = shieldOf();
    expect(names(doc)).toEqual(['Servo SG90 (180°):J1']);
    const source = state.circuit!.parts[0];
    state.circuit = connectModulesToShield(state.circuit!, BOARDS['kcomp-v2'], source.id, 'terminal', derive().supplyLoads);
    const next = shieldOf(false, doc);
    expect(new Set(names(next).map((n) => n.split(':')[1])).size).toBe(2);
    expect(next.parts.find((p) => p.sourceCircuitPartId && p.refDes === 'J1')?.partDefId).toBe('terminal');
    // Same place as before, and a second sync changes nothing any more.
    expect([moduleOf(next, 'sg90-180').refDes, moduleOf(next, 'sg90-180').xUm]).toEqual(['J2', moduleOf(doc, 'sg90-180').xUm]);
    expect(shieldOf(false, next).parts).toEqual(next.parts);
    expect(names(shieldOf())).toEqual(names(next));
  });

  it.each([['kcomp-v2', ['board', 'motor']], ['kcomp-v2', ['motor', 'board']], ['esp32-s3-devkit', ['board', 'motor']], ['esp32-s3-devkit', ['motor', 'board']]] as const)(
    'two batteries on %s, added as %j: the one of the board changes nothing', async (boardId, order) => {
      await design(boardId, ['sg90-180'], { order });
      const doc = shieldOf();
      expect(doc.nets.filter((n) => n.ownSupply).map((n) => [n.label, n.nominalVoltageV])).toEqual([['VMOT', 6]]);
      expect(netAt(doc, 'sg90-180', '5V')!.label).toBe('VMOT');
    });

  it('back on the board it is 5V again, and the Shield keeps the place of the servo', async () => {
    await design('kcomp-v2', ['sg90-180']);
    const doc = shieldOf();
    disconnectModuleFromSource(state, state.active[0]);
    const next = shieldOf(false, doc);
    expect(netAt(next, 'sg90-180', '5V')!.id).toBe('NET_5V');
    expect(moduleOf(next, 'sg90-180')).toMatchObject({ id: moduleOf(doc, 'sg90-180').id, xUm: moduleOf(doc, 'sg90-180').xUm });
  });

  it('prints the name of the net beside the plug, because "5V" would be wrong there', async () => {
    const printed = (doc: ShieldDocument): string[] =>
      getAutoSilkscreenLabels(doc, BOARDS['kcomp-v2']).filter((l) => l.kind === 'pin' && l.partId === moduleOf(doc, 'sg90-180').id).map((l) => l.text);
    await design('kcomp-v2', ['sg90-180'], { order: [] });
    expect(printed(shieldOf())).toContain('5V');
    await design('kcomp-v2', ['sg90-180']);
    expect(printed(shieldOf())).toContain('VMOT');
    expect(printed(shieldOf())).not.toContain('5V');
  });
});

describe('the motor supply of a driver on the Shield', () => {
  it('without a battery everything is as before: two empty pads and no finding', async () => {
    await design('kcomp-v2', ['tb6612fng'], { order: [] });
    const doc = shieldOf();
    expect(Object.keys(moduleOf(doc, 'tb6612fng').padNets).sort()).toEqual(['3V3', 'D1', 'D2', 'GND', 'RST']);
    expect(JSON.stringify(runShieldErc(doc, computeShieldConnectivity(doc)))).not.toMatch(/M_VM|M_GND/);
  });

  it.each(BOTH)('with one VM and GND are wired, and the traces are wide enough for blocked motors (%s)', async (boardId) => {
    await design(boardId, ['tb6612fng', 'dc-motor', 'dc-motor'], { connector: 'terminal' });
    const doc = shieldOf();
    expect(moduleOf(doc, 'tb6612fng').padNets).toMatchObject({ M_GND: 'NET_GND', GND: 'NET_GND' });
    const vm = netAt(doc, 'tb6612fng', 'M_VM')!;
    // Two blocked TT motors, 1.5 A each at 6 V (measured by Adafruit).
    expect(vm).toMatchObject({ label: 'VMOT', kind: 'power', nominalVoltageV: 6, maxCurrentMa: 3000 });
    // IPC-2221, outer layer, 35 µm copper, 10 K warmer: 3 A need about 1.4 mm.
    expect(getDefaultTraceWidthForNet(doc, vm.id)).toBeGreaterThan(1300);
    expect(getDefaultTraceWidthForNet(doc, vm.id)).toBeLessThan(1500);
    const open = runShieldErc(doc, computeShieldConnectivity(doc)).filter((i) => i.netId === vm.id).map((i) => i.code);
    expect(open).toEqual(['ERC_UNROUTED_NET']);
  });
});

describe('every net that carries the current of a module, and its voltage (#258)', () => {
  const moduleAt = (compId: string, supplyNets: Record<string, string>, pinMap: Record<string, string>): ActiveComponentInstance =>
    ({ instanceId: `inst_${JSON.stringify(supplyNets)}`, compId, pinMap, supplyNets: Object.fromEntries(Object.entries(supplyNets).map(([pin, net]) => [pin, `NET_${net}`])) }) as unknown as ActiveComponentInstance;
  const servo = (plus: string): ActiveComponentInstance => moduleAt('sg90-180', { '5V': plus }, { PWM: 'D9', GND: 'PWR_GND1' });
  /** `VM 6V 600`: the net, its voltage when it is the plus wire of a supply of its own, and its current. */
  const netsOf = (placed: ReadonlyArray<Placed>, ...activeModules: ActiveComponentInstance[]): string[] =>
    syncHardwareAndCircuitToShield({ board: BOARDS['kcomp-v2'], catalog: CATALOG, activeModules, circuit: circuitOf(...placed), includeOffBoard: true, existingShield: null }).doc.nets
      .filter((n) => n.ownSupply || n.maxCurrentMa !== undefined)
      .map((n) => [n.label, ...(n.ownSupply ? [`${n.nominalVoltageV}V`] : []), n.maxCurrentMa].join(' ').trim()).sort();

  const slide = (first: string, middle: string, second: string): Placed => ['switch', { '1': first, '2': middle, '3': second }];
  const fuse = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }];
  const [six, nine] = [battery('A', 'GND', { cells: 4 }), battery('B', 'GND', { cells: 6 })];

  it.each([
    ['two batteries at a slide switch: the middle has the higher voltage and carries the servo once', [six, nine, slide('A', 'COM', 'B')], 'COM', ['A 6V 600', 'B 9V 600', 'COM 9V 600']],
    ['two ways from one battery', [nine, fuse('B', 'P'), ['lm78xx', { IN: 'B', OUT: 'Q', GND: 'GND' }], slide('P', 'VM', 'Q')], 'VM', ['B 9V 600', 'P 9V 600', 'Q 5V 600', 'VM 9V 600']],
    ['a fuse in the minus wire', [battery('A', 'BACK'), fuse('BACK', 'GND')], 'A', ['A 6V 600', 'BACK 600']],
    ['behind a relay', [six, relay('A', 'OUT')], 'OUT', ['A 6V 600', 'OUT 6V 600']],
    ['behind an LM317, where nobody knows the voltage', [nine, ['lm317', { IN: 'B', OUT: 'OUT', ADJ: 'ADJ' }]], 'OUT', ['B 600', 'OUT 600']],
    ['a power supply at a connector', [terminal({ '1': 'IN', '2': 'GND' }), fuse('IN', 'VM')], 'VM', ['IN 600', 'VM 600']],
    ['over VIN of the board, which passes the current on', [six, fuse('A', 'VIN'), fuse('VIN', 'F')], 'F', ['A 6V 600', 'F 6V 600', 'VIN 600']],
    ['5V of the board, behind a fuse', [fuse('5V', 'F')], 'F', ['F 600']]
  ] satisfies ReadonlyArray<[string, Placed[], string, string[]]>)('%s', (_, placed, plus, expected) => {
    expect(netsOf(placed, servo(plus))).toEqual(expected);
    expect(netsOf([...placed].reverse(), servo(plus))).toEqual(expected);
  });

  it('two servos add up, and a lamp comes on top where it hangs', () => {
    expect(netsOf([six, slide('A', 'VM', 'X'), terminal({ '1': 'A', '2': 'GND' }, 100)], servo('VM'), servo('VM'))).toEqual(['A 6V 1300', 'VM 6V 1200']);
  });

  it('a driver without a motor has a supply, but draws nothing', () => {
    expect(netsOf([six], moduleAt('tb6612fng', { M_VM: 'A', M_GND: 'GND' }, { GND: 'I2C1_GND' }))).toEqual(['A 6V']);
  });

  it('home over a wire of its own to the minus of the battery', () => {
    expect(netsOf([battery('A', 'BACK')], moduleAt('sg90-180', { '5V': 'A', GND: 'BACK' }, { PWM: 'D9' }))).toEqual(['A 6V 600', 'BACK 600']);
  });
});

describe('schematic', () => {
  it.each(BOTH)('draws battery and servo, with the net in the colour of a supply and 6 V on it (%s)', async (boardId) => {
    await design(boardId, ['sg90-180']);
    const doc = shieldOf(true);
    const board = BOARDS[boardId];
    const meter = measureCircuit(board, state.circuit!);
    const svg = new DOMParser().parseFromString(String(renderAutoSchematicSvg(doc, board, { lightTheme: true, meter })), 'image/svg+xml');
    const labels = [...svg.querySelectorAll('text')].filter((el) => el.textContent!.includes('VMOT'));
    expect(labels).toHaveLength(2);
    for (const el of labels) {
      expect(el.textContent).toContain('6.00V');
      expect(el.getAttribute('fill')).toBe('#dc2626');
    }
  });
});

describe('lab sheet', () => {
  const sheet = (): HTMLElement => {
    document.body.innerHTML = '<div id="printModal" class="hidden"><div id="printSheet"></div></div>';
    openPrintStopSheet();
    return document.getElementById('printSheet')!;
  };
  const rowsWith = (el: HTMLElement, text: string): string[] =>
    [...el.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent!.trim()).filter(Boolean).join(' | ')).filter((row) => row.includes(text));

  beforeEach(() => resetArchEnv('kcomp-v2'));

  it.each(BOTH)('names the real battery instead of the general line, and every wire of it (%s)', async (boardId) => {
    await design(boardId, ['tb6612fng'], { order: [] });
    const before = sheet();
    expect(rowsWith(before, 'External Motor Power Supply')).toHaveLength(1);
    expect(rowsWith(before, '4.5–13.5 V')).toHaveLength(1);
    expect(rowsWith(before, 'M_VM')).toEqual([]);
    const jumpers = before.querySelector('.print-jumper-bar')!.textContent;

    await design(boardId, ['tb6612fng']);
    const after = sheet();
    expect(rowsWith(after, 'External Motor Power Supply')).toEqual([]);
    expect(rowsWith(after, 'AA').some((row) => row.startsWith('4× |') && row.includes('BT1 ('))).toBe(true);
    expect(rowsWith(after, '| M_VM |').map((row) => row.split(' | ').at(-1))).toEqual(['BT1 + (4× AA)']);
    expect(rowsWith(after, '| M_GND |').map((row) => row.split(' | ').at(-1))).toEqual(['BT1 − (4× AA)']);
    expect(rowsWith(after, 'common ground')).toEqual([expect.stringMatching(/^BT1 \(4× AA\) \| − \| (POWER )?GND .* · common ground$/)]);
    // The battery brings its own wires.
    expect(after.querySelector('.print-jumper-bar')!.textContent).toBe(jumpers);
  });

  it('a servo behind a switch goes to the switch, and the battery goes there too', async () => {
    await design('kcomp-v2', ['sg90-180']);
    const id = state.circuit!.parts[0].id;
    state.circuit = insertLeadParts(state.circuit!, BOARDS['kcomp-v2'], id, ['switch'], 0, derive().supplyLoads);
    const el = sheet();
    expect(rowsWith(el, '| 5V |').map((row) => row.split(' | ').at(-1))).toEqual([expect.stringMatching(/^SW1 \d \(4× AA\)$/)]);
    expect(rowsWith(el, '| + |')).toEqual([expect.stringMatching(/^BT1 \(4× AA\) \| \+ \| SW1 \d$/)]);
    expect(el.textContent).not.toContain('UNASSIGNED');
  });

  it('with a connector on the Shield both wires of the battery end in it', async () => {
    await design('kcomp-v2', ['sg90-180'], { connector: 'jst-xh' });
    expect(rowsWith(sheet(), 'BT1 (4× AA) |')).toEqual(['BT1 (4× AA) | + | J1 1', 'BT1 (4× AA) | − | J1 2']);
  });

  it('the battery of the board is listed as before', async () => {
    await design('kcomp-v2', ['sg90-180'], { order: ['board'] });
    const el = sheet();
    expect(rowsWith(el, 'BT1 (')).toEqual([]);
    expect(rowsWith(el, '| 5V |').map((row) => row.split(' | ').at(-1))).toEqual([BOARDS['kcomp-v2'].pins.PWR_5V.label]);
  });
});
