// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A design that uses every field a project file has (#211). It works, so all views, reports and exports have something to show.
import { boardOf, boardSupportsExternalModules } from '../../boards';
import { CATALOG } from '../../catalog';
import { addDiscretePart, createEmptyCircuit, resolveBoardPinNetDef, syncHardwareAndCircuitToShield } from '../../core/circuit';
import {
  createDefaultGndZone, createPlacedPart, createRuleVia, createShieldFromBoard, instantiateCircuitPattern, makeDefaultStandoffParams
} from '../../core/shield';
import {
  addCodeBlock, addComponent, serializeProjectDocument, setCircuit, setInstanceI2CAddress, setProjectName, setWirePath
} from '../../store/project';
import {
  FOOTPRINT_SCHEMA_ID, PART_SCHEMA_ID, PATTERN_IDS,
  type CircuitDocument, type DiscretePartDef, type FootprintDef, type ProjectDocument, type ProjectNode, type ShieldDocument, type ShieldGraphicItem
} from '../../types';
import { startFresh } from '../design-record/record';
import { state } from './project-state';

const BODIES: FootprintDef['body3d'] = [
  { shape: 'box', xUm: -2000, yUm: -1000, zUm: 0, widthUm: 4000, depthUm: 2000, heightUm: 4000, label: 'Body', colorHex: '#222222', onboardId: 'body', notIn3dView: true },
  { shape: 'cylinder', xUm: 0, yUm: 0, zUm: 0, diameterUm: 1000, heightUm: 2000, axis: 'z', sides: 12, label: 'Pole', colorHex: '#999', onboardId: 'pole', notIn3dView: true }
];
const SQUARE = [{ xUm: 0, yUm: 0 }, { xUm: 4000, yUm: 0 }, { xUm: 4000, yUm: 4000 }, { xUm: 0, yUm: 4000 }];
const at = <T extends object>(part: T, xUm: number, yUm: number): T => ({ ...part, xUm, yUm });

const pad = (id: string, xUm: number): FootprintDef['pads'][number] => ({
  id, name: `Pad ${id}`, kind: 'tht', shape: 'oval', xUm, yUm: 0, widthUm: 1500, heightUm: 2000, drillUm: 800, slotLengthUm: 1200, cornerRatio: 0.2,
  layers: ['F.Cu', 'B.Cu'], pin1: id === '1', electricalRole: 'io'
});

const FOOTPRINT: FootprintDef = {
  schema: FOOTPRINT_SCHEMA_ID,
  id: 'Own_SIP3',
  name: 'Own footprint SIP-3',
  category: 'semiconductor',
  mountType: 'tht',
  refPrefix: 'U',
  minSkillLevel: 'beginner',
  pads: [pad('1', -2540), pad('2', 0), pad('3', 2540)],
  courtyardUm: { xUm: -4000, yUm: -1500, widthUm: 8000, heightUm: 3000 },
  silkscreen: [
    { kind: 'rect', xUm: -2000, yUm: -1000, widthUm: 4000, heightUm: 2000, widthStrokeUm: 150 },
    { kind: 'line', x1Um: -2000, y1Um: 0, x2Um: 2000, y2Um: 0, widthUm: 150 },
    { kind: 'circle', cxUm: 0, cyUm: 0, rUm: 500, widthStrokeUm: 150 }
  ],
  electrical: { modelKind: 'ic-generic', polarized: true, defaultValueLabel: 'A3144', defaults: { gain: 'high' } },
  body3d: BODIES,
  openLeads: true,
  fillsEnvelope: true,
  moduleGeometry: {
    widthMm: 8, heightMm: 3, thicknessMm: 1.6, maxHeightMm: 5, standoffHeightMm: 2, headerPitchMm: 2.54, pcbColorHex: '#0f291e',
    svgCropRect: { x: 0, y: 0, w: 10, h: 10 }, mountStyle: 'upright', uprightLeads: 'straight',
    pins: [{ id: '1', xMm: 1, yMm: 1, drillMm: 0.8, pin1: true, role: 'io' }],
    mountingHoles: [{ xMm: 2, yMm: 2, drillMm: 2 }],
    topBodies3d: BODIES
  },
  mountModes: ['socket-on-shield'],
  enclosureFeatures: [{
    id: 'sensor', kind: 'sensor-exposure', accessFace: 'top', xUm: 0, yUm: 0, zUm: 4000, widthUm: 2000, heightUm: 2000, clearanceUm: 500, label: 'Sensor'
  }]
};

const PART: DiscretePartDef = {
  schema: PART_SCHEMA_ID,
  id: 'own-hall',
  name: 'Own Hall sensor',
  nameKey: 'own.hall.name',
  category: 'ic',
  refPrefix: 'U',
  modelKind: 'ic-generic',
  graphicKind: 'generic-ic',
  polarized: true,
  offBoard: false,
  pins: [
    { id: '1', name: 'VCC', electricalRole: 'vcc' },
    { id: '2', name: 'GND', electricalRole: 'gnd' },
    { id: '3', name: 'OUT', electricalRole: 'out' }
  ],
  paramsSchema: [
    { key: 'gain', label: 'Gain', labelKey: 'own.gain', kind: 'select', options: [{ value: 'high', label: 'High', labelKey: 'own.high' }], defaultValue: 'high' },
    { key: 'limit', label: 'Limit', kind: 'number', unit: 'mT', min: 1, max: 9, step: 1, defaultValue: 5, zeroIsAuto: true, minLevel: 'intermediate', onlyInLead: false, hiddenWhen: { key: 'gain', equals: 'low' } },
    { key: 'pull', label: 'Pull', kind: 'ohm', defaultValue: 10000 },
    { key: 'latch', label: 'Latch', kind: 'boolean', defaultValue: true }
  ],
  defaultParams: { gain: 'high', limit: 5, pull: 10000, latch: true },
  defaultValueLabel: 'A3144',
  supportedPackages: ['Own_SIP3'],
  defaultPackageId: 'Own_SIP3',
  pinPadMaps: { Own_SIP3: { '1': '1', '2': '2', '3': '3' } }
};

/** Every graphic, each with only the fields it uses, but on the whole with all there are. */
const GRAPHICS: ReadonlyArray<ShieldGraphicItem> = [
  { id: 'gfx_text', kind: 'text', layer: 'F.SilkS', xUm: 20000, yUm: 20000, rotationDeg: 90, text: 'Station', heightUm: 1500, align: 'center', mirror: false, strokeWidthUm: 150 },
  { id: 'gfx_arc', kind: 'arc', layer: 'F.SilkS', xUm: 24000, yUm: 20000, radiusUm: 1000, startAngleDeg: 0, endAngleDeg: 90, ccw: true, strokeWidthUm: 150 },
  { id: 'gfx_circle', kind: 'circle', layer: 'B.SilkS', xUm: 28000, yUm: 20000, radiusUm: 1000, filled: false, strokeWidthUm: 150 },
  { id: 'gfx_wire', kind: 'wire', layer: 'F.Cu', xUm: 32000, yUm: 20000, points: SQUARE.slice(0, 2), closed: false, netId: 'NET_GND', strokeWidthUm: 300 },
  { id: 'gfx_line', kind: 'line', layer: 'F.SilkS', xUm: 32000, yUm: 24000, points: SQUARE.slice(0, 2), strokeWidthUm: 150 },
  { id: 'gfx_poly', kind: 'polygon', layer: 'F.SilkS', xUm: 20000, yUm: 26000, points: SQUARE, closed: true, filled: true },
  { id: 'gfx_rect', kind: 'rect', layer: 'F.SilkS', xUm: 26000, yUm: 26000, widthUm: 3000, heightUm: 2000, strokeWidthUm: 150 },
  { id: 'gfx_qr', kind: 'qr-project', layer: 'F.SilkS', xUm: 34000, yUm: 30000, sizeUm: 12000, label: 'QR code' },
  {
    id: 'gfx_svg', kind: 'svg-vector', layer: 'F.SilkS', xUm: 20000, yUm: 34000, presetId: 'own', label: 'Drawing', widthUm: 4000, heightUm: 4000,
    paths: [{ points: SQUARE, closed: true, filled: false, strokeWidthUm: 150 }]
  }
];

const MODULE_EXTRAS: Readonly<Record<string, Partial<ProjectNode['modules'][number]>>> = {
  'joystick-2axis': {
    rotation: 90,
    position: { x: 500, y: 80, w: 100, h: 80 },
    attachments: {
      GND: { kind: 'carrier-rail', railId: 'top', holeIndex: 1 },
      VCC: { kind: 'board-breadboard', forceRail: true },
      VRX: { kind: 'carrier-row', holeIndex: 1 },
      VRY: { kind: 'board-pin' }
    }
  },
  'sg90-180': { supplyNets: { '5V': 'NET_VBAT' } }
};

function fullCircuit(boardId: string, pinId: string): CircuitDocument {
  const signal = resolveBoardPinNetDef(boardOf({ boardId }), pinId).id;
  let doc: CircuitDocument = { ...createEmptyCircuit(boardId), customParts: [PART], customFootprints: [FOOTPRINT] };
  const add = (partDefId: string, opts: Parameters<typeof addDiscretePart>[2]): void => { doc = addDiscretePart(doc, partDefId, opts).doc; };
  add('own-hall', { pinNets: { '1': 'NET_5V', '2': 'NET_GND', '3': signal }, preferredPackageId: 'Own_SIP3', workbenchPos: { x: 700, y: 80 }, rotation: 90 });
  add('resistor', { pinNets: { '1': signal, '2': 'NET_LED' }, workbenchPos: { x: 760, y: 160 } });
  add('led', { pinNets: { A: 'NET_LED', K: 'NET_GND' }, workbenchPos: { x: 820, y: 160 } });
  add('battery', { pinNets: { '+': 'NET_VBAT', '-': 'NET_GND' }, workbenchPos: { x: 760, y: 260 } });
  const [own, resistor] = doc.parts;
  return {
    ...doc,
    parts: doc.parts.map((p) => (p === own ? { ...p, patternInstanceId: 'pat_own', wireWaypoints: { '3': [{ x: 690, y: 120 }] } } : p)),
    patterns: [{ id: 'pat_own', patternId: 'status-led', label: 'Status', boundBoardPins: { ctrl: pinId }, params: { color: 'green' }, partIds: [own.id, resistor.id] }],
    nets: [
      ...['NET_5V', 'NET_GND', signal].map((id) => ({ id, label: id.slice(4), kind: id === signal ? 'signal' : id === 'NET_GND' ? 'gnd' : 'power', scope: 'board', boardPinIds: id === signal ? [pinId] : [] }) as const),
      { id: 'NET_LED', label: 'LED anode', kind: 'signal', scope: 'circuit-internal', boardPinIds: [], maxCurrentMa: 20 },
      { id: 'NET_VBAT', label: 'Battery', kind: 'power', scope: 'circuit-internal', boardPinIds: [], maxCurrentMa: 500, nominalVoltageV: 6 }
    ]
  };
}

function fullShield(boardId: string, pinId: string): ShieldDocument {
  const board = boardOf({ boardId });
  const synced = syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules: state.active, circuit: state.circuit, existingShield: createShieldFromBoard(board) }).doc;
  const bundle = instantiateCircuitPattern({ doc: synced, board, patternId: 'status-led', label: 'Alarm', boardPinId: pinId, originXUm: 30000, originYUm: 45000 });
  const standoff = createPlacedPart(synced, 'TestPoint_1mm', 12000, 40000)!;
  const signal = resolveBoardPinNetDef(board, pinId).id;
  const zone = createDefaultGndZone(synced, 'B.Cu');
  return {
    ...synced,
    rules: { ...synced.rules, defaultViaDrillUm: 300, defaultViaDiameterUm: 700 },
    outline: {
      ...synced.outline,
      mode: 'parametric',
      cutouts: [...synced.outline.cutouts, { id: 'cut_own', reason: 'Room for the plug', polygon: SQUARE.map((p) => at(p, p.xUm + 50000, p.yUm + 20000)) }],
      baseRectUm: { minX: 0, minY: 0, maxX: 60000, maxY: 50000 },
      ignoredCutoutZoneIds: ['zone_own'],
      autoCutoutKeepOuts: false
    },
    nets: [
      ...synced.nets.map((n) => (n.id === 'NET_GND' ? { ...n, traceWidthOverrideUm: 600 } : n)),
      ...bundle.newNets,
      { id: 'NET_EXTRA', label: 'Extra supply', kind: 'power', scope: 'shield-internal', boardPinIds: [], ownSupply: 'source', maxCurrentMa: 100, nominalVoltageV: 9 }
    ],
    parts: [
      ...synced.parts,
      ...bundle.parts,
      { ...standoff, id: 'part_standoff', refDes: 'H9', footprintId: 'Standoff_M3x11_Hex_FF', role: 'standoff', valueLabel: 'Standoff', locked: false, standoff: { ...makeDefaultStandoffParams(11), flipStud: false } }
    ],
    patterns: [...synced.patterns, bundle.instance],
    traces: [{ id: 'tr_1', netId: signal, layer: 'F.Cu', x1Um: 30000, y1Um: 45000, x2Um: 34000, y2Um: 45000, widthUm: 300 }],
    vias: [{ ...createRuleVia(synced, 'NET_GND', 38000, 40000), id: 'via_1' }],
    zones: [zone, { ...zone, id: 'zone_own', netId: signal, layer: 'F.Cu', priority: 1, poured: true, polygon: SQUARE.map((p) => at(p, p.xUm + 40000, p.yUm + 30000)) }],
    graphics: [...synced.graphics, ...GRAPHICS],
    silkscreenOptions: { showNames: true, showValues: true, showPinLabels: true }
  };
}

/** The project file of such a design. It is built with the actions of the app, so the project that is open now gets lost. */
export async function fullProject(boardId = 'kcomp-v2'): Promise<ProjectDocument> {
  startFresh(boardId);
  if (boardSupportsExternalModules(boardOf(state))) {
    await addComponent('bmp280');
    await addComponent('joystick-2axis');
    await addComponent('sg90-180');
    const [sensor, joystick] = state.active;
    setInstanceI2CAddress(sensor.instanceId, '0x77');
    setWirePath(joystick.instanceId, Object.keys(joystick.pinMap)[0], [{ x: 600, y: 200 }]);
  }
  const taken = new Set(state.active.flatMap((inst) => Object.values(inst.pinMap)));
  const [free] = Object.entries(boardOf(state).pins).find(([id, pin]) => pin.caps.includes('PWM') && !pin.blocked && !pin.strapping && !taken.has(id))!;
  setCircuit(fullCircuit(boardId, free));
  for (const type of PATTERN_IDS) addCodeBlock(type);
  setProjectName('Weather station');
  const doc = serializeProjectDocument();
  const node = doc.nodes[0];
  return {
    ...doc,
    nodes: [{
      ...node,
      onboardVariants: { onboard_oled: 'paged' },
      modules: node.modules.map((m) => ({ ...m, ...MODULE_EXTRAS[m.compId] })),
      shield: fullShield(boardId, free)
    }],
    links: [{ id: 'link_1', fromNodeId: node.id, toNodeId: 'node_1', bus: 'uart', label: 'Serial line' }],
    proposal: {
      schoolYear: '2026/27', className: '3A', teamName: 'Team One', date: '2026-12-29', student1: 'First', student2: 'Second', slogan: 'Always dry',
      userStories: 'As a gardener', functionalScope: 'Measures', boardMods: 'None', workPackages: [{ goal: 'Sensor', hours: '4', who: 'First' }], includeGrading: true
    },
    meta: { generator: 'K-Comp Configurator', author: 'Somebody', source: 'Lesson' }
  };
}
