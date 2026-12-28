// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Diagnostic, IPC-2221 & Pre-Flight Coach Contracts for Shield PCB Editor
import type { CopperLayerId, IntUm } from '../../../types';

export type ShieldIssueSeverity = 'error' | 'warning' | 'info';

export type ShieldIssueCategory = 'erc' | 'drc' | 'ipc2221' | 'connectivity' | 'mechanics' | 'silkscreen';

export type ShieldCoachQuickFix =
  | {
      readonly kind: 'widen-net';
      readonly netId: string;
      readonly targetWidthUm: IntUm;
      readonly label: string;
    }
  | {
      readonly kind: 'normalize-traces';
      readonly minWidthUm: IntUm;
      readonly label: string;
    }
  | {
      readonly kind: 'normalize-vias';
      readonly label: string;
    }
  | {
      readonly kind: 'enable-gnd-pour';
      readonly layer: CopperLayerId;
      readonly label: string;
    }
  | {
      readonly kind: 'sync-pour-rules';
      readonly zoneId: string;
      readonly label: string;
    }
  | {
      /** Puts a zone before those of other nets that leave it without copper. */
      readonly kind: 'raise-zone';
      readonly zoneId: string;
      readonly priority: number;
      readonly label: string;
    }
  | {
      /** Less clearance around a zone, so that its copper gets to a pin between others (#203). */
      readonly kind: 'set-zone-clearance';
      readonly zoneId: string;
      readonly clearanceUm: IntUm;
      readonly label: string;
    }
  | {
      /** Lets the A* assist close one airwire. */
      readonly kind: 'route-airwire';
      readonly airwireId: string;
      readonly label: string;
    }
  | {
      /** Takes a via that has no room off the board and connects its net another way. */
      readonly kind: 'reroute-via';
      readonly viaId: string;
      readonly label: string;
    }
  | {
      /** Moves traces from the top to the bottom copper and the other way round. */
      readonly kind: 'swap-trace-layers';
      readonly traceIds: ReadonlyArray<string>;
      readonly label: string;
    }
  | {
      /** Standoffs in all holes shared with the base board. */
      readonly kind: 'equip-standoffs';
      readonly label: string;
    }
  | {
      /** Opens the measuring card of a battery holder; nothing changes until something is typed in. */
      readonly kind: 'measure-holder';
      readonly partId: string;
      readonly label: string;
    };

export interface ShieldDiagnosticIssue {
  readonly id: string;
  readonly code: string;
  readonly category: ShieldIssueCategory;
  readonly severity: ShieldIssueSeverity;
  readonly title: string;
  readonly explanation: string;
  readonly xUm?: IntUm;
  readonly yUm?: IntUm;
  readonly layer?: CopperLayerId;
  readonly netId?: string;
  readonly partId?: string;
  readonly traceId?: string;
  readonly viaId?: string;
  readonly fix?: ShieldCoachQuickFix;
}
