// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Baseboard body → render-only detail parts (label-based classification, plain-primitive fallback, collision tint)
import type { Body3dPrimitive, MechanicalAssemblyIR } from '../../../../types';
import {
  type DetailCtx,
  type DetailPart,
  PartSink,
  cylGeoForSides,
  labelRef,
  normHex
} from './base-detail-kit';
import {
  buildBentHeader,
  buildBreadboard,
  buildBuzzer,
  buildDipIc,
  buildDipSwitch,
  buildHeader,
  buildRfModuleCan,
  buildScrewHead,
  buildSteppedCap,
  buildTactileBase,
  buildTo220Tab,
  buildTransducer,
  buildUsbC
} from './base-detail-mechanics';
import {
  buildCapTop,
  buildCeramicCap,
  buildCrystal,
  buildElectrolytic,
  buildGlassDiode,
  buildLed,
  buildRadialDisc,
  buildResistor,
  buildTo92
} from './base-detail-passives';

type DetailBuilder = (ctx: DetailCtx) => PartSink | null;

/** First matching rule wins; a builder returning `null` (unexpected shape/size) falls back to the plain primitive. */
const DETAIL_RULES: ReadonlyArray<readonly [RegExp, DetailBuilder]> = [
  [/\bresistor$/i, buildResistor],
  [/\b1n41\d\d\b.*diode$|glass diode$/i, buildGlassDiode],
  [/ceramic cap$/i, buildCeramicCap],
  [/electrolytic cap$/i, buildElectrolytic],
  [/cap metal top$/i, buildCapTop],
  [/\bled\b/i, buildLed],
  [/polyfuse/i, buildRadialDisc],
  [/\bto-92$/i, buildTo92],
  [/crystal/i, buildCrystal],
  [/heatsink tab$/i, buildTo220Tab],
  [/bent \d+-pin header$/i, buildBentHeader],
  [/dip switch/i, buildDipSwitch],
  [/\bdip-\d+$/i, (ctx) => buildDipIc(ctx, Number(ctx.label.match(/dip-(\d+)$/i)?.[1] || 0))],
  [/socket$/i, (ctx) => buildHeader(ctx, false)],
  [/header$/i, (ctx) => buildHeader(ctx, true)],
  [/button base$/i, buildTactileBase],
  [/button cap$/i, (ctx) => buildSteppedCap(ctx, 0.6, 0.84)],
  [/thumb cap$/i, (ctx) => buildSteppedCap(ctx, 0.8, 0.9)],
  [/breadboard/i, buildBreadboard],
  [/buzzer/i, buildBuzzer],
  [/\bscrew m\d/i, buildScrewHead],
  [/transducer/i, buildTransducer],
  [/shield can$/i, buildRfModuleCan],
  [/\busb-c\b/i, (ctx) => buildUsbC(ctx, /\bdual\b/i.test(ctx.label) ? 2 : 1)]
];

const METAL_LABEL_RE = /usb|esp32|rf|shield|spacer|nut|tab|heatsink|crystal|transducer|shaft|metal|lever|pin|shell|stud/i;

/** Finish of the plain primitive (same metal/nylon heuristics as before the detail models). */
export function fallbackMaterial(label: string, colorHex: string | undefined): string {
  const hex = normHex(colorHex);
  if (/nylon/i.test(label)) return `matte:${hex}`;
  if (METAL_LABEL_RE.test(label)) return `metal:${hex}`;
  if (/glass/i.test(label)) return `gloss:${hex}`;
  return `plastic:${hex}`;
}

/** The primitive itself as one part (unknown bodies, unexpected shapes, collision highlight). */
function fallbackParts(ctx: DetailCtx, mat: string): DetailPart[] {
  const s = new PartSink(ctx);
  const b = ctx.b;
  const p = ctx.prim;
  if (p.shape === 'box') s.box(mat, b.x0, b.x1, b.y0, b.y1, b.z0, b.z1);
  else s.add(cylGeoForSides(p.sides, p.diameterUm / 1000), mat, [b.x0, b.y0, b.z0], [b.x1, b.y1, b.z1], { axis: p.axis ?? 'z' });
  return s.parts;
}

export function detailPartsForBody(ctx: DetailCtx, isHit: boolean): DetailPart[] {
  if (isHit) return fallbackParts(ctx, 'hit:#ef4444');
  for (const [re, build] of DETAIL_RULES) {
    if (!re.test(ctx.label)) continue;
    const sink = build(ctx);
    if (sink && sink.parts.length > 0) return sink.parts;
    break;
  }
  return fallbackParts(ctx, fallbackMaterial(ctx.label, ctx.prim.colorHex));
}

/**
 * Expands every base-board body of the assembly into render-only detail parts (board mm). Pure: the assembly is
 * only read, so keep-outs and collisions keep working on the unchanged primitives (`base_body_<idx>`).
 */
export function buildBaseboardDetailParts(
  assembly: MechanicalAssemblyIR,
  collidingBodyIds: ReadonlySet<string>
): DetailPart[] {
  const baseBodies = assembly.bodies.filter((b) => b.owner === 'base-board');
  const byRef = new Map<string, Body3dPrimitive[]>();
  for (const body of baseBodies) {
    for (const prim of body.primitives) {
      const ref = labelRef(prim.label || body.label);
      const list = byRef.get(ref);
      if (list) list.push(prim);
      else byRef.set(ref, [prim]);
    }
  }
  const baseLayer = assembly.layers.find((l) => l.id === 'base-board');
  let board: DetailCtx['board'] = null;
  if (baseLayer && baseLayer.outlinePolygon.length > 0) {
    const xs = baseLayer.outlinePolygon.map((p) => p.xUm / 1000);
    const ys = baseLayer.outlinePolygon.map((p) => p.yUm / 1000);
    board = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  }

  const out: DetailPart[] = [];
  for (const body of baseBodies) {
    const a = body.aabbUm;
    const b = { x0: a.minX / 1000, x1: a.maxX / 1000, y0: a.minY / 1000, y1: a.maxY / 1000, z0: a.minZ / 1000, z1: a.maxZ / 1000 };
    for (const prim of body.primitives) {
      const label = prim.label || body.label || '';
      const ref = labelRef(label);
      const ctx: DetailCtx = {
        bodyId: body.id,
        label,
        prim,
        b,
        siblings: (byRef.get(ref) || []).filter((q) => q !== prim),
        board
      };
      out.push(...detailPartsForBody(ctx, collidingBodyIds.has(body.id)));
    }
  }
  return out;
}
