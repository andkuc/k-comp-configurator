// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Canonical DOM-Free Contracts for Electrical Discrete Circuits (kcomp-circuit/1) & Extensible Part Definitions (kcomp-part/1)
import type { PadElectricalRole } from './module-geometry';
import type { ElectricalModelKind, FootprintDef } from './shield';

export const CIRCUIT_SCHEMA_ID = 'kcomp-circuit/1' as const;
export const PART_SCHEMA_ID = 'kcomp-part/1' as const;

export type DiscretePartCategory = 'passive' | 'semiconductor' | 'electromech' | 'connector' | 'ic' | 'power';

export type DiscreteGraphicKind =
  | 'resistor-axial'
  | 'led'
  | 'rgb-led'
  | 'capacitor-ceramic'
  | 'capacitor-elec'
  | 'inductor'
  | 'button'
  | 'switch'
  | 'buzzer'
  | 'relay'
  | 'diode'
  | 'fuse'
  | 'bjt-npn'
  | 'bjt-pnp'
  | 'nmos'
  | 'potentiometer'
  | 'regulator'
  | 'opamp-quad'
  | 'pin-header'
  | 'terminal'
  | 'testpoint'
  | 'generic-ic'
  | 'jst-xh'
  | 'dc-jack'
  | 'battery'
  | 'dc-adapter';

export interface DiscretePartPinDef {
  readonly id: string;
  readonly name: string;
  readonly electricalRole: PadElectricalRole;
}

export interface DiscretePartParamOption {
  readonly value: string;
  readonly label: string;
  /** Translation of `label`; parts of a project bring only their own text. */
  readonly labelKey?: string;
}

export interface DiscretePartParamSpec {
  readonly key: string;
  readonly label: string;
  readonly labelKey?: string;
  readonly kind: 'ohm' | 'number' | 'select' | 'boolean';
  readonly unit?: string;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly options?: ReadonlyArray<DiscretePartParamOption>;
  readonly defaultValue: number | string | boolean;
  /** 0 means "calculated by the app": the field is shown empty, and emptying it goes back to that. */
  readonly zeroIsAuto?: boolean;
  /** The field is offered from this level on. A value that differs from the default is always shown. */
  readonly minLevel?: 'intermediate' | 'professional';
  /** The field has no meaning while another parameter has this value. */
  readonly hiddenWhen?: { readonly key: string; readonly equals: string };
  /**
   * The field is offered only in this place, or once it holds a value of its own: `lead` is the way from a battery or adapter to
   * what it feeds, `load` a connector where neither of the two plugs in.
   */
  readonly onlyAt?: 'lead' | 'load';
}

/**
 * Pure electrical & didactic part definition separated cleanly from physical PCB footprints.
 * Enables zero-core-edit expansion and project-embedded custom parts (`CircuitDocument.customParts`).
 */
export interface DiscretePartDef {
  readonly schema: typeof PART_SCHEMA_ID;
  readonly id: string;
  readonly name: string;
  readonly nameKey?: string;
  readonly category: DiscretePartCategory;
  readonly refPrefix: string;
  readonly modelKind: ElectricalModelKind;
  readonly graphicKind: DiscreteGraphicKind;
  readonly polarized?: boolean;
  /** Lies beside the board and has no footprint, unless its parameters mount it on the Shield (`isOffBoardPart`). */
  readonly offBoard?: boolean;
  readonly pins: ReadonlyArray<DiscretePartPinDef>;
  readonly paramsSchema: ReadonlyArray<DiscretePartParamSpec>;
  readonly defaultParams: Readonly<Record<string, number | string | boolean>>;
  readonly defaultValueLabel: string;
  /** Compatible physical footprint IDs (`FootprintDef.id`), ordered with recommended default first. */
  readonly supportedPackages: ReadonlyArray<string>;
  readonly defaultPackageId: string;
  /** Optional per-package mapping from logical `DiscretePartPinDef.id` to physical `FootprintPadDef.id`. */
  readonly pinPadMaps?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

export interface CircuitPartInstance {
  readonly id: string;
  readonly refDes: string;
  readonly partDefId: string;
  readonly valueLabel: string;
  readonly params: Readonly<Record<string, number | string | boolean>>;
  /** Maps logical pin ID (`DiscretePartPinDef.id`) to canonical net ID (e.g. `NET_D8`, `NET_GND`, `NET_NODE_1`). */
  readonly pinNets: Readonly<Record<string, string>>;
  /** Physical footprint package chosen by user (primarily edited in Shield PCB Inspector). */
  readonly preferredPackageId?: string;
  /** Optional 2D position on the Hardware Workbench SVG canvas. */
  readonly workbenchPos?: { readonly x: number; readonly y: number } | null;
  /** Optional clockwise rotation on the Hardware Workbench SVG canvas (0 | 90 | 180 | 270). */
  readonly rotation?: number;
}

export interface PartPin {
  readonly partId: string;
  readonly pinId: string;
}

/** A wire of the circuit is its two ends. Which ones there are follows from the nets (`listCircuitWires()`). */
export type CircuitWire =
  | { readonly kind: 'board'; readonly from: PartPin; readonly boardPinId: string }
  | { readonly kind: 'internal'; readonly from: PartPin; readonly to: PartPin };

/** The way somebody gave a wire by hand: its corners on the canvas. It belongs to this wire alone and goes with it. */
export interface LaidWire {
  readonly wire: CircuitWire;
  readonly corners: ReadonlyArray<{ readonly x: number; readonly y: number }>;
}

export interface CircuitNetDef {
  readonly id: string;
  readonly label: string;
  readonly kind: 'power' | 'gnd' | 'i2c' | 'uart' | 'reset' | 'signal';
  readonly scope: 'board' | 'circuit-internal';
  readonly boardPinIds: ReadonlyArray<string>;
  readonly nominalVoltageV?: number;
}

/**
 * Single Source of Truth for discrete electrical circuits authored in the Hardware Workspace.
 * Netlist, supplies, schematic, virtual multimeter and Shield all follow from it.
 */
export interface CircuitDocument {
  readonly schema: typeof CIRCUIT_SCHEMA_ID;
  readonly boardId: string;
  readonly parts: ReadonlyArray<CircuitPartInstance>;
  readonly nets: ReadonlyArray<CircuitNetDef>;
  /** Long-term self-service seam: project-embedded custom electrical part definitions (100% portable). */
  readonly customParts?: ReadonlyArray<DiscretePartDef>;
  /** Long-term self-service seam: project-embedded custom PCB footprints (e.g. parametric or .kicad_mod). */
  readonly customFootprints?: ReadonlyArray<FootprintDef>;
  /** All other wires find their way themselves. */
  readonly laidWires?: ReadonlyArray<LaidWire>;
}
