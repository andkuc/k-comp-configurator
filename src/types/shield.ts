// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Canonical DOM-Free Contracts for 2-Layer Plug-In Shield PCB Editor (kcomp-shield/1) & 3D Assembly IR (kcomp-assembly/1)
import type {
  Body3dPrimitive,
  EnclosureFeatureHint,
  IntUm,
  ShieldMountingTopology
} from './mechanical';
import type { ModulePhysicalGeometrySpec, PadElectricalRole } from './module-geometry';

export const SHIELD_SCHEMA_ID = 'kcomp-shield/1' as const;
export const FOOTPRINT_SCHEMA_ID = 'kcomp-footprint/1' as const;
export const ASSEMBLY_IR_SCHEMA_ID = 'kcomp-assembly/1' as const;

export type CopperLayerId = 'F.Cu' | 'B.Cu';
export type ShieldLayerId = 'F.Cu' | 'B.Cu' | 'F.SilkS' | 'B.SilkS' | 'Edge.Cuts';
export type MountingSide = 'top' | 'bottom';
export type PadShape = 'circle' | 'rect' | 'roundrect' | 'oval';
export type PadKind = 'tht' | 'smd' | 'npth';
export type FabProfileId = 'fab-standard-2layer' | 'lab-cnc-mill' | 'custom';

export type ElectricalModelKind =
  | 'resistor'
  | 'capacitor'
  | 'inductor'
  | 'potentiometer'
  | 'led'
  | 'diode'
  | 'zener'
  | 'nmos'
  | 'pmos'
  | 'npn'
  | 'pnp'
  | 'switch-momentary'
  | 'switch-spdt'
  | 'fuse'
  | 'buzzer'
  | 'relay'
  | 'regulator'
  | 'opamp'
  | 'connector'
  | 'ic-generic'
  | 'jumper'
  | 'testpoint'
  | 'source'
  | 'mechanical';

export interface PointUm {
  readonly xUm: IntUm;
  readonly yUm: IntUm;
}

export interface FootprintPadDef {
  readonly id: string;
  readonly name?: string;
  readonly kind: PadKind;
  readonly shape: PadShape;
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly widthUm: IntUm;
  readonly heightUm: IntUm;
  readonly drillUm?: IntUm;
  readonly slotLengthUm?: IntUm;
  readonly cornerRatio?: number;
  readonly layers: ReadonlyArray<CopperLayerId>;
  readonly pin1?: boolean;
  readonly electricalRole?: PadElectricalRole;
}

export type FootprintSilkPrimitive =
  | { readonly kind: 'line'; readonly x1Um: IntUm; readonly y1Um: IntUm; readonly x2Um: IntUm; readonly y2Um: IntUm; readonly widthUm?: IntUm }
  | { readonly kind: 'rect'; readonly xUm: IntUm; readonly yUm: IntUm; readonly widthUm: IntUm; readonly heightUm: IntUm; readonly widthStrokeUm?: IntUm }
  | { readonly kind: 'circle'; readonly cxUm: IntUm; readonly cyUm: IntUm; readonly rUm: IntUm; readonly widthStrokeUm?: IntUm };

export interface FootprintElectricalDefaults {
  readonly modelKind: ElectricalModelKind;
  readonly polarized?: boolean;
  readonly defaultValueLabel?: string;
  readonly defaults?: Readonly<Record<string, number | string | boolean>>;
}

export interface FootprintDef {
  readonly schema: typeof FOOTPRINT_SCHEMA_ID;
  readonly id: string;
  readonly name: string;
  readonly category: 'passive' | 'semiconductor' | 'ic' | 'electromech' | 'connector' | 'mechanical';
  readonly mountType: 'tht' | 'smd' | 'mechanical';
  readonly refPrefix: string;
  readonly minSkillLevel?: 'beginner' | 'intermediate' | 'professional';
  readonly pads: ReadonlyArray<FootprintPadDef>;
  readonly courtyardUm: { readonly xUm: IntUm; readonly yUm: IntUm; readonly widthUm: IntUm; readonly heightUm: IntUm };
  readonly silkscreen: ReadonlyArray<FootprintSilkPrimitive>;
  readonly electrical: FootprintElectricalDefaults;
  readonly body3d: ReadonlyArray<Body3dPrimitive>;
  /**
   * The leads stand bare between board and body (axial parts, LEDs, TO-92, TO-220, wire jumpers), so their pads can be
   * soldered on the part's side too. Without it the part covers its pads there (headers, sockets, terminals, cans).
   */
  readonly openLeads?: true;
  /**
   * The room between the bodies belongs to the part, although nothing is drawn there: the walls of a battery holder, the plug
   * on lying pins. Without it another part may stand between them.
   */
  readonly fillsEnvelope?: true;
  /** Measures of the breakout module this footprint was made from: its header, pins and board height follow from them. */
  readonly moduleGeometry?: ModulePhysicalGeometrySpec;
  /** All mount modes of the module this footprint was made from. */
  readonly mountModes?: ReadonlyArray<ShieldModuleMountMode>;
  readonly enclosureFeatures?: ReadonlyArray<EnclosureFeatureHint>;
}

export interface ShieldDesignRules {
  readonly profileId: FabProfileId;
  readonly minTraceWidthUm: IntUm;
  readonly defaultTraceWidthUm: IntUm;
  readonly powerTraceWidthUm: IntUm;
  readonly minClearanceUm: IntUm;
  readonly minEdgeClearanceUm: IntUm;
  readonly minViaDrillUm: IntUm;
  readonly minViaDiameterUm: IntUm;
  readonly defaultViaDrillUm?: IntUm;
  readonly defaultViaDiameterUm?: IntUm;
  readonly minAnnularRingUm: IntUm;
  readonly minDrillToDrillUm: IntUm;
  readonly copperWeightOz: 1 | 2;
}

export interface ShieldOutlineRectUm {
  readonly minX: IntUm;
  readonly minY: IntUm;
  readonly maxX: IntUm;
  readonly maxY: IntUm;
}

export type ShieldOutlineMode = 'parametric' | 'custom-edge-cuts';

export interface ShieldBoardOutline {
  readonly presetId: string;
  readonly mode?: ShieldOutlineMode;
  readonly topology: ShieldMountingTopology;
  readonly thicknessUm: IntUm;
  /** Corner fillet radius (0..6 mm). Applied by `resolveEffectiveOutline` in parametric mode; `polygon` stays sharp. */
  readonly cornerRadiusUm: IntUm;
  readonly polygon: ReadonlyArray<PointUm>;
  readonly cutouts: ReadonlyArray<{
    readonly id: string;
    readonly reason?: string;
    readonly polygon: ReadonlyArray<PointUm>;
  }>;
  readonly baseRectUm?: ShieldOutlineRectUm;
  readonly ignoredCutoutZoneIds?: ReadonlyArray<string>;
  readonly autoCutoutKeepOuts?: boolean;
}

export type ShieldModuleMountMode = 'socket-on-shield' | 'solder-on-shield' | 'cable-breakout';

export type MetricThreadSize = 'M2' | 'M2.5' | 'M3' | 'M4' | 'M5';
export type StandoffForm = 'hex' | 'round';
export type StandoffThreadGender = 'ff' | 'mf' | 'mm' | 'through';
export type StandoffMaterial = 'brass' | 'nylon-black' | 'nylon-white' | 'steel';

export interface ShieldStandoffParams {
  readonly thread: MetricThreadSize;
  readonly form: StandoffForm;
  readonly gender: StandoffThreadGender;
  readonly lengthMm: number;
  readonly material: StandoffMaterial;
  readonly flipStud?: boolean;
  readonly includeFasteners?: boolean;
}

export interface PlacedShieldPart {
  readonly id: string;
  readonly refDes: string;
  readonly footprintId: string;
  readonly valueLabel: string;
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly rotationDeg: number;
  readonly side: MountingSide;
  readonly locked?: boolean;
  readonly role?: 'base-header' | 'mounting-hole' | 'standoff' | 'jumper' | 'module-bridge' | 'discrete' | 'testpoint';
  readonly baseHeaderId?: string;
  readonly sourceModuleCompId?: string;
  readonly sourceModuleInstanceId?: string;
  readonly moduleBridgeMode?: ShieldModuleMountMode;
  readonly sourceCircuitPartId?: string;
  readonly partDefId?: string;
  readonly patternInstanceId?: string;
  readonly padNets: Readonly<Record<string, string>>;
  readonly electricalParams?: Readonly<Record<string, number | string | boolean>>;
  readonly standoff?: ShieldStandoffParams;
}

export interface CircuitPatternInstance {
  readonly id: string;
  readonly patternId: string;
  readonly label: string;
  readonly boundBoardPins: Readonly<Record<string, string>>;
  readonly params: Readonly<Record<string, number | string | boolean>>;
  readonly partIds: ReadonlyArray<string>;
}

export interface ShieldNetDef {
  readonly id: string;
  readonly label: string;
  readonly kind: 'power' | 'gnd' | 'i2c' | 'uart' | 'reset' | 'signal';
  readonly scope: 'board' | 'shield-internal';
  readonly boardPinIds: ReadonlyArray<string>;
  readonly maxCurrentMa?: number;
  readonly nominalVoltageV?: number;
  /**
   * Only for the plus wire of a second supply for servos and motors: `source` is the net the battery or the adapter
   * itself is on, `lead` one behind a switch or a fuse. Worked out anew at every sync.
   */
  readonly ownSupply?: 'source' | 'lead';
  readonly traceWidthOverrideUm?: IntUm;
}

export interface ShieldTraceSegment {
  readonly id: string;
  readonly netId: string;
  readonly layer: CopperLayerId;
  readonly x1Um: IntUm;
  readonly y1Um: IntUm;
  readonly x2Um: IntUm;
  readonly y2Um: IntUm;
  readonly widthUm: IntUm;
}

export interface ShieldVia {
  readonly id: string;
  readonly netId: string;
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly drillUm: IntUm;
  readonly diameterUm: IntUm;
}

export interface ShieldCopperZone {
  readonly id: string;
  readonly netId: string;
  readonly layer: CopperLayerId;
  readonly priority: number;
  readonly clearanceUm: IntUm;
  readonly thermalRelief: boolean;
  readonly thermalSpokeWidthUm: IntUm;
  readonly thermalGapUm: IntUm;
  readonly removeDeadCopper: boolean;
  readonly poured?: boolean;
  /** Shape drawn by hand. Without one the zone is a board pour: it always reaches to the edge of the board (`getZonePolygonUm`, #180). */
  readonly polygon?: ReadonlyArray<PointUm>;
}

export type ShieldGraphicKind =
  | 'wire'
  | 'arc'
  | 'circle'
  | 'polygon'
  | 'text'
  | 'svg-vector'
  | 'qr-project'
  | 'line'
  | 'rect';

export type ShieldTextAlign = 'left' | 'center' | 'right';

export interface ShieldVectorSubpath {
  readonly points: ReadonlyArray<PointUm>;
  readonly closed: boolean;
  readonly filled: boolean;
  readonly strokeWidthUm?: IntUm;
}

export interface ShieldGraphicItem {
  readonly id: string;
  readonly layer: ShieldLayerId;
  readonly kind: ShieldGraphicKind;
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly rotationDeg?: number;
  readonly strokeWidthUm?: IntUm;
  readonly filled?: boolean;
  readonly closed?: boolean;
  /** Optional net binding when placed on F.Cu / B.Cu (undefined = floating copper checked by DRC against all nets). */
  readonly netId?: string;
  /** World-space vertices for `wire` & `polygon` (and legacy `line`). */
  readonly points?: ReadonlyArray<PointUm>;
  /** Radius in micrometers for `circle` & `arc` (center = xUm, yUm). */
  readonly radiusUm?: IntUm;
  /** Arc angles in degrees (0° = +X, positive = CW in screen Y-down coordinates). */
  readonly startAngleDeg?: number;
  readonly endAngleDeg?: number;
  readonly ccw?: boolean;
  /** Text payload (for `text` & `qr-project`). */
  readonly text?: string;
  readonly heightUm?: IntUm;
  readonly align?: ShieldTextAlign;
  readonly mirror?: boolean;
  /** Square size for `qr-project` or bounding width/height for `svg-vector` / `rect`. */
  readonly sizeUm?: IntUm;
  readonly widthUm?: IntUm;
  /** Local flattened vector geometry in `IntUm` (relative to xUm, yUm) for `svg-vector`. */
  readonly presetId?: string;
  readonly label?: string;
  readonly paths?: ReadonlyArray<ShieldVectorSubpath>;
}

/** Automatic silkscreen label switches (#75); a missing flag means `true` (labels are on by default). */
export interface ShieldSilkscreenOptions {
  readonly showNames?: boolean;
  readonly showValues?: boolean;
  readonly showPinLabels?: boolean;
}

export interface ShieldDocument {
  readonly schema: typeof SHIELD_SCHEMA_ID;
  readonly boardId: string;
  readonly rules: ShieldDesignRules;
  readonly outline: ShieldBoardOutline;
  readonly nets: ReadonlyArray<ShieldNetDef>;
  readonly parts: ReadonlyArray<PlacedShieldPart>;
  readonly patterns: ReadonlyArray<CircuitPatternInstance>;
  readonly traces: ReadonlyArray<ShieldTraceSegment>;
  readonly vias: ReadonlyArray<ShieldVia>;
  readonly zones: ReadonlyArray<ShieldCopperZone>;
  readonly graphics: ReadonlyArray<ShieldGraphicItem>;
  readonly silkscreenOptions?: ShieldSilkscreenOptions;
}

export type ShieldLogicalSignalKind =
  | 'digital-input'
  | 'digital-output'
  | 'pwm-output'
  | 'pwm-power-stage'
  | 'analog-input'
  | 'scaled-analog-input'
  | 'i2c-bus-tap'
  | 'uart-bus-tap'
  | 'power-input';

export interface ShieldLogicalSignal {
  readonly id: string;
  readonly label: string;
  readonly boardPinId: string;
  readonly kind: ShieldLogicalSignalKind;
  readonly activeLow?: boolean;
  readonly pullMode?: 'none' | 'internal-pullup' | 'external-pullup' | 'external-pulldown';
  readonly dividerRatio?: number;
  readonly unit?: string;
  readonly maxInputV?: number;
  readonly inductiveLoad?: boolean;
  readonly estimatedCurrentMa: number;
  readonly sourcePatternId?: string;
  readonly partIds: ReadonlyArray<string>;
}

export interface ShieldSummary {
  readonly boardId: string;
  readonly partCount: number;
  readonly discretePartCount: number;
  readonly traceCount: number;
  readonly viaCount: number;
  readonly internalNetCount: number;
  readonly claimedBoardPinIds: ReadonlyArray<string>;
  readonly logicalSignals: ReadonlyArray<ShieldLogicalSignal>;
  readonly estimatedCurrentMa: number;
}

export interface Aabb3dUm {
  readonly minX: IntUm;
  readonly minY: IntUm;
  readonly minZ: IntUm;
  readonly maxX: IntUm;
  readonly maxY: IntUm;
  readonly maxZ: IntUm;
}

export interface AssemblyBoardLayer {
  readonly id: 'base-board' | 'shield-pcb';
  readonly zBottomUm: IntUm;
  readonly thicknessUm: IntUm;
  /** Informational: the fillet radius is already flattened into `outlinePolygon` & `cutouts`. */
  readonly cornerRadiusUm: IntUm;
  readonly outlinePolygon: ReadonlyArray<PointUm>;
  readonly cutouts: ReadonlyArray<ReadonlyArray<PointUm>>;
  readonly mountingHoles: ReadonlyArray<{
    readonly id: string;
    readonly xUm: IntUm;
    readonly yUm: IntUm;
    readonly drillUm: IntUm;
    readonly keepOutDiamUm: IntUm;
  }>;
}

/**
 * A body in the frame of the assembly. One that is turned to an odd angle is given as it was before the last part of the turn:
 * `turnDeg` (between 0 and 90) goes around its own middle, from x towards y. Read it with `primitiveAabbUm` or `overlapBodyOf`.
 */
export type PlacedBody3d = Body3dPrimitive & { readonly turnDeg?: number };

export interface AssemblySolidBody {
  readonly id: string;
  readonly owner: 'base-board' | 'shield-part' | 'shield-module';
  readonly refDes?: string;
  readonly label: string;
  readonly colorHex?: string;
  readonly primitives: ReadonlyArray<PlacedBody3d>;
  readonly aabbUm: Aabb3dUm;
}

export interface AssemblyCollisionIssue {
  readonly severity: 'error' | 'warning';
  readonly bodyAId: string;
  readonly bodyBId: string;
  readonly overlapVolumeUm3: number;
  readonly message: string;
  /** Air between the two, negative for an overlap; set by the checks of the room between the two boards. */
  readonly gapUm?: IntUm;
  /** Where they meet, for the views that show it. */
  readonly xUm?: IntUm;
  readonly yUm?: IntUm;
}

export interface WorldEnclosureFeature extends EnclosureFeatureHint {
  readonly ownerId: string;
  readonly worldXUm: IntUm;
  readonly worldYUm: IntUm;
  readonly worldZUm: IntUm;
}

export interface MechanicalAssemblyIR {
  readonly schema: typeof ASSEMBLY_IR_SCHEMA_ID;
  readonly boardId: string;
  readonly topology: ShieldMountingTopology;
  readonly stackHeightUm: IntUm;
  readonly layers: ReadonlyArray<AssemblyBoardLayer>;
  readonly bodies: ReadonlyArray<AssemblySolidBody>;
  readonly enclosureFeatures: ReadonlyArray<WorldEnclosureFeature>;
  readonly overallBoundsUm: Aabb3dUm;
  readonly collisions: ReadonlyArray<AssemblyCollisionIssue>;
}
