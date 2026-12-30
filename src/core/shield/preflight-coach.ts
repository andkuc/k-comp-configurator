// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Didactic Pre-Flight Coach Orchestrator (Combines ERC, DRC, IPC-2221, Ratsnest, Copper Pours, 3D Assembly & Silkscreen Hints)
import type { BoardProfile, FabProfileId, MechanicalAssemblyIR, ShieldDocument } from '../../types';
import { buildMechanicalAssemblyIR } from './assembly-ir';
import { computeShieldCopperPours, type ComputedCopperPourReport } from './copper-pour';
import { analyzeIpc2221Traces, type Ipc2221Report } from './drc/ipc2221';
import { runShieldDrc } from './drc/drc';
import { runShieldErc } from './drc/erc';
import { checkBatteryHolders } from './drc/holder-checks';
import { checkSidePorts } from './drc/port-checks';
import { checkDisplacedZones, checkPourOverlaps } from './drc/pour-checks';
import { checkZoneReach } from './drc/pour-reach';
import { checkAutoSilkscreenOmissions } from './drc/silkscreen';
import type { ShieldDiagnosticIssue } from './drc/types';
import { checkUnplatedJoints } from './drc/unplated';
import { checkWireViaRoom } from './drc/via-room';
import { computeShieldConnectivity, type ConnectivityReport } from './routing/connectivity';

export type PreflightStatus = 'ready' | 'warnings' | 'blocked';

export interface PreflightCoachReport {
  readonly status: PreflightStatus;
  readonly profileId: FabProfileId;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly infoCount: number;
  readonly issues: ReadonlyArray<ShieldDiagnosticIssue>;
  readonly connectivity: ConnectivityReport;
  readonly ipc2221: Ipc2221Report;
  readonly pours: ComputedCopperPourReport;
  readonly assembly: MechanicalAssemblyIR;
  readonly coachSummary: string;
}

export interface PreflightOptions {
  readonly assembly?: MechanicalAssemblyIR | null;
  readonly pours?: ComputedCopperPourReport | null;
}

/**
 * Runs the complete DOM-free Shield PCB verification pipeline and translates raw CAD checks
 * into prioritized, plain-language student guidance with 1-click fixes.
 */
export function runShieldPreflightCheck(
  doc: ShieldDocument,
  board: BoardProfile,
  opts?: PreflightOptions
): PreflightCoachReport {
  const assembly = opts?.assembly ?? buildMechanicalAssemblyIR(board, doc);
  const pours = opts?.pours ?? computeShieldCopperPours(doc, board);
  const connectivity = computeShieldConnectivity(doc, pours.islands);
  // A joint on the covered side has its own finding, so it does not count as an unrouted jump as well
  const coveredAirwires = new Set(connectivity.coveredJoints.flatMap((j) => j.airwireIds));
  const ercIssues = runShieldErc(doc, {
    ...connectivity,
    airwires: connectivity.airwires.filter((a) => !coveredAirwires.has(a.id))
  });
  const drcIssues = [
    ...runShieldDrc(doc, board),
    ...checkUnplatedJoints(doc, board, connectivity, pours.islands),
    ...checkWireViaRoom(doc, assembly),
    ...checkPourOverlaps(doc, pours.islands),
    ...checkDisplacedZones(doc, pours),
    ...checkZoneReach(doc, board, pours)
  ];
  const ipc2221 = analyzeIpc2221Traces(doc, 10);

  // Below a plug-in Shield its own joints need room, on a carrier the parts below the board that stands on it
  const clearance = assembly.topology === 'top-shield' ? { code: 'MECH_LEAD_CLEARANCE', below: 'the Shield' } : { code: 'MECH_HEADROOM', below: `the ${board.shortName}` };
  const mechIssues: ShieldDiagnosticIssue[] = assembly.collisions.map((c, idx) => ({
    id: `mech_col_${idx}_${c.bodyAId}`,
    category: 'mechanics',
    severity: c.severity,
    explanation: c.message,
    partId: c.bodyAId,
    xUm: c.xUm,
    yUm: c.yUm,
    ...(c.gapUm !== undefined
      ? { code: clearance.code, title: `${c.severity === 'error' ? 'No room' : 'Little air'} below ${clearance.below}` }
      : { code: 'MECH_3D_COLLISION', title: '3D mechanical clearance collision' })
  }));

  const severityOrder: Readonly<Record<ShieldDiagnosticIssue['severity'], number>> = {
    error: 0,
    warning: 1,
    info: 2
  };

  // #79: labels omitted for space are `info` hints only, so they never change the export status
  const silkIssues = checkAutoSilkscreenOmissions(doc, board);

  const issues = [...ercIssues, ...drcIssues, ...ipc2221.issues, ...mechIssues, ...checkBatteryHolders(doc, assembly), ...checkSidePorts(doc, assembly), ...silkIssues].sort(
    (a, b) => severityOrder[a.severity] - severityOrder[b.severity]
  );

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;

  const status: PreflightStatus =
    errorCount > 0 ? 'blocked' : (warningCount > 0 ? 'warnings' : 'ready');

  const profileLabel = doc.rules.profileId === 'lab-cnc-mill' ? 'Lab CNC Mill' : 'Fab 2-Layer';
  let coachSummary: string;
  if (status === 'ready') {
    coachSummary =
      connectivity.totalRoutableNets === 0
        ? `Board outline & ${profileLabel} rules ready. Add a module or a circuit part in the Hardware workspace to start routing.`
        : `Ready for ${profileLabel}: ${connectivity.routedNetCount}/${connectivity.totalRoutableNets} nets routed, 0 DRC/ERC errors, IPC-2221 OK.`;
  } else if (status === 'warnings') {
    coachSummary = `${warningCount} warning(s) to review for ${profileLabel} (${connectivity.routedNetCount}/${connectivity.totalRoutableNets} nets routed).`;
  } else {
    coachSummary = `${errorCount} blocking issue(s) found for ${profileLabel} — use 1-click fixes or resolve open airwires before export.`;
  }

  return {
    status,
    profileId: doc.rules.profileId,
    errorCount,
    warningCount,
    infoCount,
    issues,
    connectivity,
    ipc2221,
    pours,
    assembly,
    coachSummary
  };
}
