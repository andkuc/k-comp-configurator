// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shared DOM-Free Mechanical, 3D Envelope & Enclosure Feature Contracts (Boards, Footprints, Modules & Shield PCB)

/** Integer micrometers (1_000 = 1.000 mm) used by Shield PCB & 3D assembly specs. */
export type IntUm = number;

export type ShieldMountingTopology = 'top-shield' | 'carrier-baseboard' | 'wing-carrier';

export type BoardConnectorKind = 'female-up' | 'male-down' | 'male-up' | 'solder-pads';

export type MechanicalKeepOutKind = 'copper' | 'height' | 'access' | 'all';

/** Lightweight 3D bounding primitive in board/component-local coordinates (Z=0 is PCB top surface). */
export type Body3dPrimitive =
  | {
      readonly shape: 'box';
      readonly xUm: IntUm;
      readonly yUm: IntUm;
      readonly zUm: IntUm;
      readonly widthUm: IntUm;
      readonly depthUm: IntUm;
      readonly heightUm: IntUm;
      readonly label?: string;
      readonly colorHex?: string;
      /** Optional board onboard peripheral ID; when set, this pluggable 3D body is shown only while active in Hardware. */
      readonly onboardId?: string;
      /** Real, so coach and section count it, but the 3D view leaves it out: artwork of the PCB is shown in its place. */
      readonly notIn3dView?: true;
    }
  | {
      readonly shape: 'cylinder';
      readonly xUm: IntUm;
      readonly yUm: IntUm;
      readonly zUm: IntUm;
      readonly diameterUm: IntUm;
      readonly heightUm: IntUm;
      readonly axis?: 'z' | 'x' | 'y';
      readonly sides?: number;
      readonly label?: string;
      readonly colorHex?: string;
      /** Optional board onboard peripheral ID; when set, this pluggable 3D body is shown only while active in Hardware. */
      readonly onboardId?: string;
      /** Real, so coach and section count it, but the 3D view leaves it out: artwork of the PCB is shown in its place. */
      readonly notIn3dView?: true;
    };

/** Semantic user/cable/sensor/RF access hint for clearance checks & future parametric 3D enclosures. */
export type EnclosureFeatureKind =
  | 'side-port'
  | 'top-window'
  | 'top-actuator'
  | 'acoustic'
  | 'sensor-exposure'
  | 'rf-keepout'
  | 'mount-boss';

export type EnclosureAccessFace = 'top' | 'bottom' | 'north' | 'south' | 'east' | 'west';

export interface EnclosureFeatureHint {
  readonly id: string;
  readonly kind: EnclosureFeatureKind;
  readonly accessFace: EnclosureAccessFace;
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly zUm: IntUm;
  readonly widthUm: IntUm;
  readonly heightUm: IntUm;
  readonly clearanceUm?: IntUm;
  readonly label?: string;
}

/** Optional mechanical geometry (in mm) for 2-layer plug-in shield PCB design, Gerber export & 3D assembly */
export interface MechanicalHoleSpec {
  id: string;
  xMm: number;
  yMm: number;
  drillMm: number;
  plated?: boolean;
  /** Optional screw-head / standoff keep-out diameter in mm (defaults to ~2x drillMm). */
  keepOutDiamMm?: number;
}

export interface MechanicalHeaderSpec {
  id: string;
  label: string;
  xMm: number;
  yMm: number;
  pitchMm: number;
  pinCount: number;
  rows?: 1 | 2;
  rowPitchMm?: number;
  orientationDeg: 0 | 90 | 180 | 270;
  boardConnectorKind?: BoardConnectorKind;
  matingStackHeightMm?: number;
  pins: string[];
}

export interface MechanicalKeepOutZone {
  id: string;
  reason: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  side?: 'top' | 'bottom' | 'both';
  kind?: MechanicalKeepOutKind;
  /** Height of the underlying board component above PCB top surface (in mm). */
  componentHeightMm?: number;
}

export interface ShieldOutlineCutoutPreset {
  id: string;
  reason?: string;
  polygonMm: ReadonlyArray<readonly [number, number]>;
}

export interface ShieldOutlinePreset {
  id: string;
  label: string;
  labelKey?: string;
  topology: ShieldMountingTopology;
  /** Closed polygon in base-board mm coordinates (origin top-left; negative coordinates allowed for wings). */
  outlinePolygonMm: ReadonlyArray<readonly [number, number]>;
  cutoutsMm?: ReadonlyArray<ShieldOutlineCutoutPreset>;
  cornerRadiusMm?: number;
  includeHeaderIds: ReadonlyArray<string>;
  includeMountingHoleIds?: ReadonlyArray<string>;
  /** Optional additional mounting holes belonging only to the carrier/shield outline (in base-board mm). */
  extraMountingHoles?: ReadonlyArray<MechanicalHoleSpec>;
}

export interface BoardMechanicalSpec {
  widthMm: number;
  heightMm: number;
  pcbThicknessMm?: number;
  cornerRadiusMm?: number;
  origin?: 'top-left' | 'bottom-left';
  /** Optional PCB face crop rectangle in `board.svg` viewBox coordinates for exact 1:1 3D texture alignment. */
  svgCropRect?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  /** Optional solder-mask hex color for 3D PCB rendering (e.g. `#580a82`). */
  pcbColorHex?: string;
  /** Defaults to headers.length > 0 when omitted. */
  supportsShield?: boolean;
  defaultShieldTopology?: ShieldMountingTopology;
  shieldPresets?: ReadonlyArray<ShieldOutlinePreset>;
  mountingHoles: MechanicalHoleSpec[];
  headers: MechanicalHeaderSpec[];
  keepOutZones?: MechanicalKeepOutZone[];
  baseBoardBody3d?: ReadonlyArray<Body3dPrimitive>;
  enclosureFeatures?: ReadonlyArray<EnclosureFeatureHint>;
}
