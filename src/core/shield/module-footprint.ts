// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Exact Physical Breakout Module Footprints — Flat (Straight Header) & Upright (90° Header) Mounting (100% DOM-Free)
import {
  FOOTPRINT_SCHEMA_ID,
  type Body3dPrimitive,
  type ComponentDef,
  type FootprintDef,
  type FootprintPadDef,
  type IntUm,
  type ModulePhysicalGeometrySpec,
  type PlacedShieldPart
} from '../../types';
import { getCachedFootprintDef, getFootprintDef, registerDynamicFootprint } from './footprints';
import { mmToUm } from './model';
import { moduleMountModes } from './mount-modes';
import { RIGHT_ANGLE_PIN_HEADER_MM, headerSeriesForPitch, type HeaderSeries } from './pin-headers';

/** Distance from the vertical leg row of a 90° pin header to the back face of the upright module PCB (mm). */
export const UPRIGHT_HEADER_BACK_GAP_MM = RIGHT_ANGLE_PIN_HEADER_MM.rowOffset;
/** Half cross-section of the 90° header plastic body / female socket around the leg row (mm). */
const UPRIGHT_HEADER_HALF_BODY_MM = RIGHT_ANGLE_PIN_HEADER_MM.body / 2;

/** What an upright module stands on: a 90° pin header behind the PCB, or straight leads in the PCB mid-plane. */
export type UprightLeads = 'right-angle' | 'straight';

/** Upright module geometry in the footprint frame (mm): Z=0 is the Shield top, the module faces north (-Y). */
export interface UprightModuleLayout {
  readonly leads: UprightLeads;
  /** Female socket height under the pin row (0 when soldered directly onto the Shield). */
  readonly socketMm: number;
  /** Height of the module PCB bottom edge above the Shield top surface. */
  readonly pcbBottomMm: number;
  /** Height of the header holes (where the 90° pins bend into the PCB / the leads enter it) above the Shield top. */
  readonly pinRowZMm: number;
  /** Z range of the 90° header insulator resting on the socket (or the Shield); null for straight leads. */
  readonly insulatorZMm: readonly [number, number] | null;
  /** Footprint-local Y of the PCB back face (towards the vertical leg row at Y=0). */
  readonly backFaceYMm: number;
  /** Footprint-local Y of the PCB front face (component side, facing north = -Y). */
  readonly frontFaceYMm: number;
}

/** True when the breakout stands upright on a 90° pin header instead of lying flat on a straight header. */
export function isUprightModule(phys: ModulePhysicalGeometrySpec | undefined): boolean {
  return phys?.mountStyle === 'upright';
}

/** Socket + male header family of a module from `headerPitchMm` (2.54 mm without physical data or the field). */
export function moduleHeaderSeries(phys: ModulePhysicalGeometrySpec | undefined): HeaderSeries {
  return headerSeriesForPitch(phys?.headerPitchMm);
}

/**
 * Female socket height under a module: `standoffHeightMm` (default: socket of the header family, 8.5 mm at 2.54 mm,
 * 4.3 mm at 2.0 mm), 0 when soldered directly onto the Shield.
 */
export function moduleSocketHeightMm(phys: ModulePhysicalGeometrySpec | undefined, isDirectSolder: boolean): number {
  return isDirectSolder ? 0 : (phys?.standoffHeightMm ?? moduleHeaderSeries(phys).socket.height);
}

/** Height that a placed module loses when it is soldered in without its socket; 0 when it has none. */
export function mountedSocketUm(part: PlacedShieldPart): IntUm {
  if (part.role !== 'module-bridge' || part.moduleBridgeMode !== 'socket-on-shield') return 0;
  return mmToUm(moduleSocketHeightMm(getFootprintDef(part.footprintId)?.moduleGeometry, false));
}

/**
 * Upright layout: the header row is the first physical pin's `yMm`. A 90° header rests its insulator on the socket
 * (insulator 2.54 + 1.50 mm up to the hole); straight leads put the PCB bottom edge directly on the socket.
 */
export function computeUprightModuleLayout(phys: ModulePhysicalGeometrySpec, isDirectSolder: boolean): UprightModuleLayout {
  const thickMm = phys.thicknessMm || 1.6;
  const rowYMm = phys.pins?.[0]?.yMm ?? phys.heightMm / 2;
  const rowAboveEdgeMm = phys.heightMm / 2 - rowYMm;
  const socketMm = moduleSocketHeightMm(phys, isDirectSolder);
  if (phys.uprightLeads === 'straight') {
    return {
      leads: 'straight',
      socketMm,
      pcbBottomMm: socketMm,
      pinRowZMm: socketMm + rowAboveEdgeMm,
      insulatorZMm: null,
      backFaceYMm: thickMm / 2,
      frontFaceYMm: -thickMm / 2
    };
  }
  const ra = RIGHT_ANGLE_PIN_HEADER_MM;
  const pinRowZMm = socketMm + ra.insulator + ra.holeToInsulator;
  return {
    leads: 'right-angle',
    socketMm,
    pcbBottomMm: pinRowZMm - rowAboveEdgeMm,
    pinRowZMm,
    insulatorZMm: [socketMm, socketMm + ra.insulator],
    backFaceYMm: -UPRIGHT_HEADER_BACK_GAP_MM,
    frontFaceYMm: -UPRIGHT_HEADER_BACK_GAP_MM - thickMm
  };
}

/**
 * Module PCB bottom above the Shield top (mm), derived from the socket height: flat = socket + male-header insulator
 * of the header family (2.54 mm: 11.04 mm on the 8.5 mm socket, 2.54 mm direct solder; 2.0 mm: 6.3 mm on the 4.3 mm
 * socket, 2.0 mm direct solder); upright = `computeUprightModuleLayout` (2.54 mm only).
 */
export function modulePcbBottomMm(phys: ModulePhysicalGeometrySpec | undefined, isDirectSolder: boolean): number {
  if (phys && isUprightModule(phys)) return computeUprightModuleLayout(phys, isDirectSolder).pcbBottomMm;
  return moduleSocketHeightMm(phys, isDirectSolder) + moduleHeaderSeries(phys).male.insulator;
}

/**
 * Height of what stands on the PCB of a module without a pin table (µm), like the case of a servo: the part of
 * `maxHeightMm` above that PCB, the same on a socket and soldered in. 0 where the data has no height or ends below the
 * PCB. A module with a pin table has its bodies in `topBodies3d`.
 */
export function moduleTopBlockUm(phys: ModulePhysicalGeometrySpec | undefined): IntUm {
  if (!phys || phys.pins?.length) return 0;
  return Math.max(0, mmToUm(phys.maxHeightMm - modulePcbBottomMm(phys, false) - (phys.thicknessMm || 1.6)));
}

/**
 * Maps a module-local top body (X/Y on the module PCB, Z=0 on its top face) onto the upright module
 * standing on its 90° header (footprint frame, µm, Z=0 on the Shield top). Facing north mirrors module X.
 */
export function uprightBodyToFootprintFrame(
  prim: Body3dPrimitive,
  phys: ModulePhysicalGeometrySpec,
  layout: UprightModuleLayout
): Body3dPrimitive {
  const midZ = mmToUm(layout.pcbBottomMm + phys.heightMm / 2);
  const front = mmToUm(layout.frontFaceYMm);
  const meta = { ...(prim.label ? { label: prim.label } : {}), ...(prim.colorHex ? { colorHex: prim.colorHex } : {}) };
  if (prim.shape === 'box') {
    return {
      shape: 'box',
      xUm: -(prim.xUm + prim.widthUm),
      yUm: front - prim.zUm - prim.heightUm,
      zUm: midZ - (prim.yUm + prim.depthUm),
      widthUm: prim.widthUm,
      depthUm: prim.heightUm,
      heightUm: prim.depthUm,
      ...meta
    };
  }
  const r = Math.round(prim.diameterUm / 2);
  const cyl = { shape: 'cylinder' as const, diameterUm: prim.diameterUm, heightUm: prim.heightUm, ...(prim.sides ? { sides: prim.sides } : {}), ...meta };
  if (prim.axis === 'x') {
    return { ...cyl, axis: 'x', xUm: -prim.xUm, yUm: front - prim.zUm - r, zUm: midZ - prim.yUm - r };
  }
  if (prim.axis === 'y') {
    // A cylinder lying along the module Y axis stands vertical on the upright module
    return { ...cyl, axis: 'z', xUm: -prim.xUm, yUm: front - prim.zUm - r, zUm: midZ - prim.yUm - Math.round(prim.heightUm / 2) };
  }
  // Default Z-axis bodies (sensor cans, transducers) point horizontally out of the front face (north)
  return { ...cyl, axis: 'y', xUm: -prim.xUm, yUm: front - prim.zUm - Math.round(prim.heightUm / 2), zUm: midZ - prim.yUm - r };
}

function primitiveExtentXY(p: Body3dPrimitive): { minX: IntUm; maxX: IntUm; minY: IntUm; maxY: IntUm } {
  if (p.shape === 'box') return { minX: p.xUm, maxX: p.xUm + p.widthUm, minY: p.yUm, maxY: p.yUm + p.depthUm };
  const r = Math.round(p.diameterUm / 2);
  const half = Math.round(p.heightUm / 2);
  const hx = p.axis === 'x' ? half : r;
  const hy = p.axis === 'y' ? half : r;
  return { minX: p.xUm - hx, maxX: p.xUm + hx, minY: p.yUm - hy, maxY: p.yUm + hy };
}

/**
 * True for a breakout module footprint on the Shield (`ModSock_` socket / `ModSolder_` direct solder, synced from
 * the catalog). Its pad spacing comes from the module data, so the DRC checks it inside the part too.
 */
export function isModuleBreakoutFootprintId(footprintId: string): boolean {
  return footprintId.startsWith('ModSock_') || footprintId.startsWith('ModSolder_');
}

/**
 * PCB of a flat module at its height on the header, and on it what the module data gives: the measured bodies, or a block for
 * the rest of the height. Footprint frame, Z = 0 on the Shield. Coach, section and 3D view all take the module from here.
 */
function flatModuleBodies(def: ComponentDef, isDirectSolder: boolean, widthUm: IntUm, depthUm: IntUm, centreXUm: IntUm): Body3dPrimitive[] {
  const phys = def.shieldBridge?.physicalMm;
  const pcbBottomUm = mmToUm(modulePcbBottomMm(phys, isDirectSolder));
  const thickUm = mmToUm(phys?.thicknessMm ?? 1.6);
  const topUm = pcbBottomUm + thickUm;
  const blockUm = moduleTopBlockUm(phys);
  const pcb = {
    shape: 'box',
    xUm: centreXUm - Math.round(widthUm / 2),
    yUm: -Math.round(depthUm / 2),
    zUm: pcbBottomUm,
    widthUm,
    depthUm,
    heightUm: thickUm,
    label: def.name,
    colorHex: phys?.pcbColorHex || '#0ea5e9'
  } as const;
  return [
    pcb,
    ...(phys?.topBodies3d ?? []).map((b) => ({ ...b, xUm: centreXUm + b.xUm, zUm: topUm + b.zUm })),
    ...(blockUm > 0 ? [{ ...pcb, zUm: topUm, heightUm: blockUm }] : [])
  ];
}

/**
 * Breakout footprint of a module without a pin table: its pins in one row of 2.54 mm from the origin on, its PCB above the
 * middle of that row. Without any measures the PCB is a little larger than the row.
 */
export function ensurePinRowModuleFootprint(def: ComponentDef, pinNames: ReadonlyArray<string>, isDirectSolder: boolean): FootprintDef {
  const fpId = `${isDirectSolder ? 'ModSolder' : 'ModSock'}_${def.id}_${pinNames.length}p`;
  const cached = getCachedFootprintDef(fpId);
  if (cached) return cached;

  const pitchUm = 2540;
  const pads: FootprintPadDef[] = pinNames.map((name, i) => ({
    id: String(i + 1),
    name,
    kind: 'tht',
    shape: i === 0 ? 'rect' : 'circle',
    xUm: i * pitchUm,
    yUm: 0,
    widthUm: 1750,
    heightUm: 1750,
    drillUm: 1000,
    layers: ['F.Cu', 'B.Cu'],
    ...(i === 0 ? { pin1: true } : {}),
    electricalRole: name === 'GND' ? 'gnd' : (name === 'VCC' || name === 'VIN' ? 'vcc' : 'io')
  }));

  const phys = def.shieldBridge?.physicalMm;
  const physW = phys ? mmToUm(phys.widthMm) : Math.max(1, pinNames.length) * pitchUm + 1200;
  const physH = phys ? mmToUm(phys.heightMm) : 4000;
  const centreXUm = Math.round(((pinNames.length - 1) * pitchUm) / 2);
  const x0 = centreXUm - Math.round(physW / 2);
  const y0 = -Math.round(physH / 2);

  return registerDynamicFootprint({
    schema: FOOTPRINT_SCHEMA_ID,
    id: fpId,
    name: `${def.name} ${isDirectSolder ? 'Direct Solder' : 'Breakout Socket'} (${pinNames.length}p)`,
    category: 'connector',
    mountType: 'tht',
    refPrefix: 'M',
    pads,
    courtyardUm: { xUm: x0 - 400, yUm: y0 - 400, widthUm: physW + 800, heightUm: physH + 800 },
    silkscreen: [{ kind: 'rect', xUm: x0, yUm: y0, widthUm: physW, heightUm: physH }],
    electrical: { modelKind: 'connector', defaultValueLabel: def.name },
    body3d: flatModuleBodies(def, isDirectSolder, physW, physH, centreXUm),
    ...(phys ? { moduleGeometry: phys } : {}),
    mountModes: moduleMountModes(def),
    ...(def.shieldBridge?.enclosureFeatures ? { enclosureFeatures: def.shieldBridge.enclosureFeatures } : {})
  });
}

/**
 * Exact physical breakout footprint from `shieldBridge.physicalMm` (all physical pads incl. NC pins,
 * module PCB + top bodies as 3D envelope). Upright modules collapse their header row onto Y=0.
 * Pad copper and default drill come from the header family (2.54 mm: 1.75 / 1.0 mm, 2.0 mm: 1.50 / 0.90 mm);
 * a pin's `drillMm` overrides the drill.
 */
export function ensurePhysicalModuleFootprint(
  def: ComponentDef,
  phys: ModulePhysicalGeometrySpec,
  isDirectSolder: boolean
): FootprintDef {
  const pins = phys.pins || [];
  const fpId = `${isDirectSolder ? 'ModSolder' : 'ModSock'}_${def.id}_${pins.length}p`;
  const cached = getCachedFootprintDef(fpId);
  if (cached) return cached;

  const upright = isUprightModule(phys);
  const pad = moduleHeaderSeries(phys).pad;
  const padUm = mmToUm(pad.size);
  const pads: FootprintPadDef[] = pins.map((p, idx) => ({
    id: p.id,
    name: p.id,
    kind: 'tht',
    shape: p.pin1 || idx === 0 ? 'rect' : 'circle',
    xUm: mmToUm(upright ? -p.xMm : p.xMm),
    yUm: upright ? 0 : mmToUm(p.yMm),
    widthUm: padUm,
    heightUm: padUm,
    drillUm: mmToUm(p.drillMm ?? pad.drill),
    layers: ['F.Cu', 'B.Cu'],
    ...(p.pin1 || idx === 0 ? { pin1: true } : {}),
    electricalRole: p.role || (p.id === 'GND' ? 'gnd' : (p.id === 'VCC' || p.id === 'VIN' || p.id === '3V3' ? 'vcc' : 'io'))
  }));

  const physW = mmToUm(phys.widthMm);
  const physH = mmToUm(phys.heightMm);
  const thickUm = mmToUm(phys.thicknessMm ?? 1.6);
  const x0 = -Math.round(physW / 2);

  let body3d: Body3dPrimitive[];
  let silkscreen: FootprintDef['silkscreen'][number][];
  let envelope: { minX: IntUm; maxX: IntUm; minY: IntUm; maxY: IntUm };
  if (upright) {
    const layout = computeUprightModuleLayout(phys, isDirectSolder);
    const frontUm = mmToUm(layout.frontFaceYMm);
    const pcbBody = { label: def.name, colorHex: phys.pcbColorHex || '#0ea5e9' };
    body3d = [
      { shape: 'box', xUm: x0, yUm: frontUm, zUm: mmToUm(layout.pcbBottomMm), widthUm: physW, depthUm: thickUm, heightUm: physH, ...pcbBody },
      ...(phys.topBodies3d || []).map((b) => uprightBodyToFootprintFrame(b, phys, layout))
    ];
    const ext = body3d.map(primitiveExtentXY);
    const halfBodyUm = mmToUm(UPRIGHT_HEADER_HALF_BODY_MM);
    envelope = {
      minX: Math.min(x0, ...ext.map((e) => e.minX)),
      maxX: Math.max(x0 + physW, ...ext.map((e) => e.maxX)),
      minY: Math.min(...ext.map((e) => e.minY)),
      // Socket / header bar behind the row, or bodies wrapping a straight-lead carrier (WH148 rear cover)
      maxY: Math.max(halfBodyUm, ...ext.map((e) => e.maxY))
    };
    silkscreen = [
      { kind: 'rect', xUm: x0, yUm: frontUm, widthUm: physW, heightUm: thickUm },
      { kind: 'rect', xUm: envelope.minX, yUm: envelope.minY, widthUm: envelope.maxX - envelope.minX, heightUm: envelope.maxY - envelope.minY }
    ];
  } else {
    const y0 = -Math.round(physH / 2);
    body3d = flatModuleBodies(def, isDirectSolder, physW, physH, 0);
    envelope = { minX: x0, maxX: x0 + physW, minY: y0, maxY: y0 + physH };
    silkscreen = [
      { kind: 'rect', xUm: x0, yUm: y0, widthUm: physW, heightUm: physH },
      ...(phys.mountingHoles || []).map((mh) => ({
        kind: 'circle' as const,
        cxUm: mmToUm(mh.xMm),
        cyUm: mmToUm(mh.yMm),
        rUm: Math.round(mmToUm(mh.drillMm) / 2)
      }))
    ];
  }

  return registerDynamicFootprint({
    schema: FOOTPRINT_SCHEMA_ID,
    id: fpId,
    name: `${def.name} ${isDirectSolder ? 'Direct Solder' : 'Socket'} (${pins.length}p${upright ? ', upright 90° header' : ''})`,
    category: 'connector',
    mountType: 'tht',
    refPrefix: 'M',
    pads,
    courtyardUm: {
      xUm: envelope.minX - 400,
      yUm: envelope.minY - 400,
      widthUm: envelope.maxX - envelope.minX + 800,
      heightUm: envelope.maxY - envelope.minY + 800
    },
    silkscreen,
    electrical: { modelKind: 'connector', defaultValueLabel: def.name },
    body3d,
    moduleGeometry: phys,
    mountModes: moduleMountModes(def),
    ...(def.shieldBridge?.enclosureFeatures ? { enclosureFeatures: def.shieldBridge.enclosureFeatures } : {})
  });
}
