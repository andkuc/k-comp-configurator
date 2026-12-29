// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Parts and footprints a project brings along (`kcomp-part/1`, `kcomp-footprint/1`), field by field
import {
  FOOTPRINT_SCHEMA_ID,
  PART_SCHEMA_ID,
  type Body3dPrimitive,
  type CopperLayerId,
  type DiscretePartDef,
  type DiscretePartParamOption,
  type DiscretePartParamSpec,
  type DiscretePartPinDef,
  type ElectricalModelKind,
  type EnclosureFeatureHint,
  type FootprintDef,
  type FootprintPadDef,
  type FootprintSilkPrimitive,
  type ModulePhysicalGeometrySpec,
  type ModulePhysicalHoleSpec,
  type ModulePhysicalPinSpec,
  type PadElectricalRole,
  type ShieldModuleMountMode
} from '../../types';
import { choice, color, exactly, flag, id, list, number, numberChoice, object, optional, record, text, value, variants, type Shape } from './shape';

const PAD_ROLE = choice<PadElectricalRole>({
  passive: true, anode: true, cathode: true, gate: true, drain: true, source: true, base: true, collector: true, emitter: true,
  vcc: true, gnd: true, in: true, out: true, io: true, wiper: true, nc: true, mech: true
});

const MODEL_KIND = choice<ElectricalModelKind>({
  resistor: true, capacitor: true, inductor: true, potentiometer: true, led: true, diode: true, zener: true, nmos: true, pmos: true,
  npn: true, pnp: true, 'switch-momentary': true, 'switch-spdt': true, fuse: true, buzzer: true, relay: true, regulator: true,
  opamp: true, connector: true, 'ic-generic': true, jumper: true, testpoint: true, source: true, mechanical: true
});

export const COPPER_LAYER = choice<CopperLayerId>({ 'F.Cu': true, 'B.Cu': true });
export const MOUNT_MODE = choice<ShieldModuleMountMode>({ 'socket-on-shield': true, 'solder-on-shield': true, 'cable-breakout': true });

type Box = Extract<Body3dPrimitive, { readonly shape: 'box' }>;
type Cylinder = Extract<Body3dPrimitive, { readonly shape: 'cylinder' }>;

const BODY = variants<Body3dPrimitive, 'shape'>('shape', {
  box: object<Box>({
    shape: exactly('box'),
    xUm: number(),
    yUm: number(),
    zUm: number(),
    widthUm: number(),
    depthUm: number(),
    heightUm: number(),
    label: optional(text()),
    colorHex: optional(color()),
    onboardId: optional(id()),
    notIn3dView: optional(exactly(true))
  }),
  cylinder: object<Cylinder>({
    shape: exactly('cylinder'),
    xUm: number(),
    yUm: number(),
    zUm: number(),
    diameterUm: number(),
    heightUm: number(),
    axis: optional(choice({ x: true, y: true, z: true })),
    sides: optional(number()),
    label: optional(text()),
    colorHex: optional(color()),
    onboardId: optional(id()),
    notIn3dView: optional(exactly(true))
  })
});

const FEATURE = object<EnclosureFeatureHint>({
  id: id(),
  kind: choice({
    'side-port': true, 'top-window': true, 'top-actuator': true, acoustic: true, 'sensor-exposure': true, 'rf-keepout': true, 'mount-boss': true
  }),
  accessFace: choice({ top: true, bottom: true, north: true, south: true, east: true, west: true }),
  xUm: number(),
  yUm: number(),
  zUm: number(),
  widthUm: number(),
  heightUm: number(),
  clearanceUm: optional(number()),
  label: optional(text())
});

const MODULE_GEOMETRY = object<ModulePhysicalGeometrySpec>({
  widthMm: number(),
  heightMm: number(),
  thicknessMm: number(),
  maxHeightMm: number(),
  standoffHeightMm: optional(number()),
  headerPitchMm: optional(numberChoice({ 2.54: true, 2: true })),
  pcbColorHex: optional(color()),
  svgCropRect: optional(object<NonNullable<ModulePhysicalGeometrySpec['svgCropRect']>>({ x: number(), y: number(), w: number(), h: number() })),
  mountStyle: optional(choice({ flat: true, upright: true })),
  uprightLeads: optional(choice({ 'right-angle': true, straight: true })),
  pins: optional(list(object<ModulePhysicalPinSpec>({
    id: id(),
    xMm: number(),
    yMm: number(),
    drillMm: optional(number()),
    pin1: optional(flag()),
    role: optional(PAD_ROLE)
  }))),
  mountingHoles: optional(list(object<ModulePhysicalHoleSpec>({ xMm: number(), yMm: number(), drillMm: number() }))),
  topBodies3d: optional(list(BODY))
});

const PAD = object<FootprintPadDef>({
  id: id(),
  name: optional(text()),
  kind: choice({ tht: true, smd: true, npth: true }),
  shape: choice({ circle: true, rect: true, roundrect: true, oval: true }),
  xUm: number(),
  yUm: number(),
  widthUm: number(),
  heightUm: number(),
  drillUm: optional(number()),
  slotLengthUm: optional(number()),
  cornerRatio: optional(number()),
  layers: list(COPPER_LAYER),
  pin1: optional(flag()),
  electricalRole: optional(PAD_ROLE)
});

type Silk<K extends FootprintSilkPrimitive['kind']> = Extract<FootprintSilkPrimitive, { readonly kind: K }>;

const SILK = variants<FootprintSilkPrimitive, 'kind'>('kind', {
  line: object<Silk<'line'>>({ kind: exactly('line'), x1Um: number(), y1Um: number(), x2Um: number(), y2Um: number(), widthUm: optional(number()) }),
  rect: object<Silk<'rect'>>({ kind: exactly('rect'), xUm: number(), yUm: number(), widthUm: number(), heightUm: number(), widthStrokeUm: optional(number()) }),
  circle: object<Silk<'circle'>>({ kind: exactly('circle'), cxUm: number(), cyUm: number(), rUm: number(), widthStrokeUm: optional(number()) })
});

export const FOOTPRINT_FORMAT: Shape<FootprintDef> = object<FootprintDef>({
  schema: exactly(FOOTPRINT_SCHEMA_ID),
  id: id(),
  name: text(),
  category: choice({ passive: true, semiconductor: true, ic: true, electromech: true, connector: true, mechanical: true }),
  mountType: choice({ tht: true, smd: true, mechanical: true }),
  refPrefix: id(),
  minSkillLevel: optional(choice({ beginner: true, intermediate: true, professional: true })),
  pads: list(PAD),
  courtyardUm: object<FootprintDef['courtyardUm']>({ xUm: number(), yUm: number(), widthUm: number(), heightUm: number() }),
  silkscreen: list(SILK),
  electrical: object<FootprintDef['electrical']>({
    modelKind: MODEL_KIND,
    polarized: optional(flag()),
    defaultValueLabel: optional(text()),
    defaults: optional(record(value()))
  }),
  body3d: list(BODY),
  openLeads: optional(exactly(true)),
  fillsEnvelope: optional(exactly(true)),
  moduleGeometry: optional(MODULE_GEOMETRY),
  mountModes: optional(list(MOUNT_MODE)),
  enclosureFeatures: optional(list(FEATURE))
});

const PARAM = object<DiscretePartParamSpec>({
  key: id(),
  label: text(),
  labelKey: optional(id()),
  kind: choice({ ohm: true, number: true, select: true, boolean: true }),
  unit: optional(text()),
  min: optional(number()),
  max: optional(number()),
  step: optional(number()),
  options: optional(list(object<DiscretePartParamOption>({ value: text(), label: text(), labelKey: optional(id()) }))),
  defaultValue: value(),
  zeroIsAuto: optional(flag()),
  minLevel: optional(choice({ intermediate: true, professional: true })),
  hiddenWhen: optional(object<NonNullable<DiscretePartParamSpec['hiddenWhen']>>({ key: id(), equals: text() })),
  onlyInLead: optional(flag())
});

export const PART_FORMAT: Shape<DiscretePartDef> = object<DiscretePartDef>({
  schema: exactly(PART_SCHEMA_ID),
  id: id(),
  name: text(),
  nameKey: optional(id()),
  category: choice({ passive: true, semiconductor: true, electromech: true, connector: true, ic: true, power: true }),
  refPrefix: id(),
  modelKind: MODEL_KIND,
  graphicKind: choice({
    'resistor-axial': true, led: true, 'rgb-led': true, 'capacitor-ceramic': true, 'capacitor-elec': true, inductor: true, button: true,
    switch: true, buzzer: true, relay: true, diode: true, fuse: true, 'bjt-npn': true, 'bjt-pnp': true, nmos: true, potentiometer: true,
    regulator: true, 'opamp-quad': true, 'pin-header': true, terminal: true, testpoint: true, 'generic-ic': true, 'jst-xh': true,
    'dc-jack': true, battery: true, 'dc-adapter': true
  }),
  polarized: optional(flag()),
  offBoard: optional(flag()),
  pins: list(object<DiscretePartPinDef>({ id: id(), name: text(), electricalRole: PAD_ROLE })),
  paramsSchema: list(PARAM),
  defaultParams: record(value()),
  defaultValueLabel: text(),
  supportedPackages: list(id()),
  defaultPackageId: id(),
  pinPadMaps: optional(record(record(id())))
});
