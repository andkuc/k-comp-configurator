// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Excellon Drill File Exporter (Separate PTH & NPTH, Metric TZ, Aligned to Gerber RS-274X)
import type { IntUm, ShieldDocument } from '../../../types';
import { resolveAllPads } from '../routing/geom';
import { createFabFrame, toFabCoordsUm } from './coords';

export interface ExcellonDrillSet {
  readonly pth: string;
  readonly npth: string;
  readonly pthHoleCount: number;
  readonly npthHoleCount: number;
}

interface DrillHole {
  readonly drillUm: IntUm;
  readonly fabXUm: IntUm;
  readonly fabYUm: IntUm;
}

function buildExcellonFile(holes: ReadonlyArray<DrillHole>, kind: 'PTH' | 'NPTH'): string {
  const byDiam = new Map<IntUm, DrillHole[]>();
  for (const h of holes) {
    const key = Math.max(100, Math.round(h.drillUm));
    let arr = byDiam.get(key);
    if (!arr) {
      arr = [];
      byDiam.set(key, arr);
    }
    arr.push(h);
  }

  const sortedDiams = Array.from(byDiam.keys()).sort((a, b) => a - b);
  const lines: string[] = [
    'M48',
    `;DRILL file {K-Comp Configurator Shield PCB — ${kind}}`,
    `;FORMAT={-:-/ absolute / metric / decimal}`,
    `;@TF.FileFunction,${kind === 'PTH' ? 'Plated,1,2,PTH' : 'NonPlated,1,2,NPTH'}`,
    'FMAT,2',
    'METRIC,TZ'
  ];

  sortedDiams.forEach((dUm, idx) => {
    lines.push(`T${idx + 1}C${(dUm / 1000).toFixed(3)}`);
  });

  lines.push('%', 'G90', 'G05');

  sortedDiams.forEach((dUm, idx) => {
    lines.push(`T${idx + 1}`);
    const list = byDiam.get(dUm) || [];
    for (const h of list) {
      lines.push(`X${(h.fabXUm / 1000).toFixed(3)}Y${(h.fabYUm / 1000).toFixed(3)}`);
    }
  });

  lines.push('T0', 'M30');
  return `${lines.join('\n')}\n`;
}

/**
 * Generates separate plated (PTH: THT component pads + vias) and non-plated (NPTH: mounting holes)
 * Excellon drill files aligned 1:1 with the Cartesian Gerber RS-274X coordinate origin.
 */
export function generateShieldExcellon(doc: ShieldDocument): ExcellonDrillSet {
  const frame = createFabFrame(doc);
  const pads = resolveAllPads(doc);

  const pth: DrillHole[] = [];
  const npth: DrillHole[] = [];

  for (const pad of pads) {
    if (!pad.drillUm || pad.drillUm <= 0) continue;
    const pos = toFabCoordsUm(pad.xUm, pad.yUm, frame);
    const hole: DrillHole = { drillUm: pad.drillUm, fabXUm: pos.xUm, fabYUm: pos.yUm };
    if (pad.kind === 'npth') npth.push(hole);
    else pth.push(hole);
  }

  for (const v of doc.vias) {
    const pos = toFabCoordsUm(v.xUm, v.yUm, frame);
    pth.push({ drillUm: v.drillUm, fabXUm: pos.xUm, fabYUm: pos.yUm });
  }

  return {
    pth: buildExcellonFile(pth, 'PTH'),
    npth: buildExcellonFile(npth, 'NPTH'),
    pthHoleCount: pth.length,
    npthHoleCount: npth.length
  };
}
