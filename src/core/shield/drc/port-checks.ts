// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Hint for Connectors With an Opening at the Side: What Stands in Front of It (#192, 100% DOM-Free)
import type { MechanicalAssemblyIR, ShieldDocument } from '../../../types';
import { t } from '../../../i18n';
import { groupOf, overlapBodyOf } from '../body-overlap';
import { findInFrontOfPort, getPortDirection, PORT_ROOM_UM, type PortObstacle } from '../port-room';
import { buildShieldSolids, type ShieldSolid } from '../section/solids';
import type { ShieldDiagnosticIssue } from './types';

/** A potentiometer of the base board alone consists of many bodies. */
const MAX_NAMES = 3;

/** Bodies and plastic on both boards, each with the name of its part. */
function collectObstacles(solids: ReadonlyArray<ShieldSolid>): PortObstacle[] {
  const byOwner = new Map<string, ShieldSolid[]>();
  for (const o of solids) {
    if (o.kind === 'body' || o.kind === 'module-board' || o.kind === 'housing') byOwner.set(o.ownerId, [...(byOwner.get(o.ownerId) ?? []), o]);
  }
  return [...byOwner].map(([ownerId, own]) => ({ ownerId, label: own[0].refDes ?? own[0].label ?? ownerId, bodies: groupOf(own.map(overlapBodyOf)) }));
}

/** A hint only: the circuit works, but a plug or a wire may not get in. `assembly` belongs to the same document. */
export function checkSidePorts(doc: ShieldDocument, assembly: MechanicalAssemblyIR): ShieldDiagnosticIssue[] {
  const connectors = doc.parts.filter((p) => getPortDirection(p) !== null);
  if (connectors.length === 0) return [];
  const obstacles = collectObstacles(buildShieldSolids({ assembly, doc, pours: [] }).solids);
  return connectors.flatMap((part): ShieldDiagnosticIssue[] => {
    const inFront = findInFrontOfPort(part, assembly, obstacles);
    if (inFront.length === 0) return [];
    const names = [...new Set(inFront.map((o) => o.label))];
    const what = [...names.slice(0, MAX_NAMES), ...(names.length > MAX_NAMES ? ['…'] : [])].join(', ');
    return [{
      id: `mech_port_${part.id}`,
      code: 'MECH_PORT_BLOCKED',
      category: 'mechanics',
      severity: 'info',
      title: t('shield.portBlocked', { ref: part.refDes }),
      explanation: t('shield.portBlockedWhy', { ref: part.refDes, what, mm: PORT_ROOM_UM / 1000 }),
      partId: part.id,
      xUm: part.xUm,
      yUm: part.yUm
    }];
  });
}
