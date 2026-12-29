// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Bill of Materials (BOM) & Pick-and-Place (CPL) CSV Exporters (JLCPCB / Lab Ready)
import type { ShieldDocument } from '../../../types';
import { getFootprintDef } from '../footprints';
import { deriveStandoffFasteners, formatStandoffLabel } from '../standoffs';
import { createFabFrame, toFabCoordsUm, toFabRotationDeg } from './coords';

export interface ShieldBomRow {
  readonly comment: string;
  readonly designators: ReadonlyArray<string>;
  readonly footprintId: string;
  readonly footprintName: string;
  readonly quantity: number;
  readonly mountType: 'tht' | 'smd' | 'mechanical';
  readonly side: 'top' | 'bottom' | 'mixed';
  readonly role: string;
}

export interface ShieldCplRow {
  readonly designator: string;
  readonly value: string;
  readonly packageName: string;
  readonly midXMm: string;
  readonly midYMm: string;
  readonly rotationDeg: number;
  readonly layer: 'top' | 'bottom';
}

function csvCell(raw: string | number): string {
  const s = String(raw);
  if (/[",\r\n]/.test(s)) return `"${s.replaceAll('"', '""')}"`;
  return s;
}

/**
 * Text a person wrote. A spreadsheet takes a cell that begins with `=`, `+`, `-` or `@` for a formula and works it out (#211), with an
 * apostrophe in front it stays text. The same after a semicolon: there a German spreadsheet starts a new cell.
 */
function csvText(raw: string): string {
  return csvCell(raw.replace(/(^|[;\t\r\n])(?= *[=+\-@])/g, "$1'"));
}

export function buildShieldBomRows(doc: ShieldDocument): ShieldBomRow[] {
  const groups = new Map<
    string,
    {
      comment: string;
      designators: string[];
      footprintId: string;
      footprintName: string;
      mountType: 'tht' | 'smd' | 'mechanical';
      sides: Set<'top' | 'bottom'>;
      role: string;
    }
  >();

  const fastenerTotals = new Map<string, { comment: string; footprintId: string; designators: string[]; qty: number }>();

  for (const part of doc.parts) {
    if (part.role === 'mounting-hole' && !part.standoff) continue;
    const fp = getFootprintDef(part.footprintId);
    const comment = part.standoff
      ? formatStandoffLabel(part.standoff)
      : (part.valueLabel || fp?.name || part.footprintId).trim();
    const key = `${part.footprintId}::${comment}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        comment,
        designators: [],
        footprintId: part.footprintId,
        footprintName: part.standoff ? comment : (fp?.name || part.footprintId),
        mountType: part.standoff ? 'mechanical' : (fp?.mountType || 'tht'),
        sides: new Set<'top' | 'bottom'>(),
        role: part.standoff ? 'standoff' : (part.role || 'discrete')
      };
      groups.set(key, g);
    }
    g.designators.push(part.refDes);
    g.sides.add(part.side);

    if (part.standoff) {
      const pcbThickMm = (doc.outline.thicknessUm || 1600) / 1000;
      for (const f of deriveStandoffFasteners(part.standoff, pcbThickMm)) {
        const cur = fastenerTotals.get(f.footprintId);
        if (cur) {
          cur.qty += f.quantity;
          cur.designators.push(part.refDes);
        } else {
          fastenerTotals.set(f.footprintId, {
            comment: f.comment,
            footprintId: f.footprintId,
            designators: [part.refDes],
            qty: f.quantity
          });
        }
      }
    }
  }

  const baseRows: ShieldBomRow[] = Array.from(groups.values())
    .map((g) => {
      const sortedDes = [...g.designators].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      const side: ShieldBomRow['side'] = g.sides.size > 1 ? 'mixed' : (g.sides.has('bottom') ? 'bottom' : 'top');
      return {
        comment: g.comment,
        designators: sortedDes,
        footprintId: g.footprintId,
        footprintName: g.footprintName,
        quantity: sortedDes.length,
        mountType: g.mountType,
        side,
        role: g.role
      };
    })
    .sort((a, b) => a.designators[0].localeCompare(b.designators[0], undefined, { numeric: true }));

  const fastenerRows: ShieldBomRow[] = Array.from(fastenerTotals.values())
    .sort((a, b) => a.comment.localeCompare(b.comment))
    .map((f) => ({
      comment: f.comment,
      designators: [...f.designators].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
      footprintId: f.footprintId,
      footprintName: f.comment,
      quantity: f.qty,
      mountType: 'mechanical',
      side: 'mixed',
      role: 'fastener'
    }));

  return [...baseRows, ...fastenerRows];
}

export function generateShieldBomCsv(doc: ShieldDocument): string {
  const rows = buildShieldBomRows(doc);
  const lines = ['Comment,Designator,Footprint,Quantity,MountType,Side'];
  for (const r of rows) {
    lines.push(
      [
        csvText(r.comment),
        csvText(r.designators.join(' ')),
        csvCell(r.footprintId),
        csvCell(r.quantity),
        csvCell(r.mountType.toUpperCase()),
        csvCell(r.side)
      ].join(',')
    );
  }
  return `${lines.join('\n')}\n`;
}

export function buildShieldCplRows(doc: ShieldDocument): ShieldCplRow[] {
  const frame = createFabFrame(doc);
  const rows: ShieldCplRow[] = [];

  for (const part of doc.parts) {
    if (part.role === 'mounting-hole' || part.role === 'standoff') continue;
    const fab = toFabCoordsUm(part.xUm, part.yUm, frame);
    rows.push({
      designator: part.refDes,
      value: part.valueLabel || part.footprintId,
      packageName: part.footprintId,
      midXMm: `${(fab.xUm / 1000).toFixed(3)}mm`,
      midYMm: `${(fab.yUm / 1000).toFixed(3)}mm`,
      rotationDeg: toFabRotationDeg(part.rotationDeg),
      layer: part.side
    });
  }

  return rows.sort((a, b) => a.designator.localeCompare(b.designator, undefined, { numeric: true }));
}

export function generateShieldCplCsv(doc: ShieldDocument): string {
  const rows = buildShieldCplRows(doc);
  const lines = ['Designator,Val,Package,Mid X,Mid Y,Rotation,Layer'];
  for (const r of rows) {
    lines.push(
      [
        csvText(r.designator),
        csvText(r.value),
        csvCell(r.packageName),
        csvCell(r.midXMm),
        csvCell(r.midYMm),
        csvCell(r.rotationDeg),
        csvCell(r.layer)
      ].join(',')
    );
  }
  return `${lines.join('\n')}\n`;
}
