// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Contracts for the external supply of a board: its inputs and the parts the current passes on the way to a rail

/** One part between a supply input and the rail it feeds, in the order the current passes them. */
export type PowerStage =
  | { readonly kind: 'diode'; readonly ref: string; readonly dropV: number }
  | {
      readonly kind: 'linear-regulator';
      readonly ref: string;
      readonly outV: number;
      readonly dropoutV: number;
      /** Current the regulator needs for itself, also when nothing else runs. */
      readonly quiescentMa?: number;
      /** Temperature rise per watt without a heat sink (junction to air). */
      readonly rthKPerW?: number;
    }
  | { readonly kind: 'selector'; readonly ref: string; readonly position: string };

export type PowerInputConnector = 'barrel-jack' | 'pin-header';

/** Plug that fits a DC jack. */
export interface PowerPlug {
  readonly outerMm: number;
  readonly innerMm: number;
  /** Which contact is plus. */
  readonly plus: 'center' | 'outer';
}

export interface BoardPowerInput {
  readonly id: string;
  /** Board pins the source is wired to. */
  readonly plusPin: string;
  readonly minusPin: string;
  readonly connector: PowerInputConnector;
  readonly plug?: PowerPlug;
  readonly stages: ReadonlyArray<PowerStage>;
  /** Capability of the rail behind the last stage (e.g. `5V`). */
  readonly feeds: string;
  /** Lowest voltage at which the board still works as specified. Without it the stages and the rail decide. */
  readonly minV?: number;
  /** The voltage at the pin must stay below this value. */
  readonly maxV?: number;
  /** The same limit as soon as a module hangs on this pin, because the module gets the voltage of the source. */
  readonly moduleMaxV?: number;
  /** Part that sets `maxV`, as printed on it. */
  readonly limitedBy?: string;
}

export type CellSize = 'AA' | 'AAA' | '9V';
export type CellChemistry = 'alkaline' | 'nimh';

/** One kind of cell with the values of its data sheet. A 9 V block counts as one cell. */
export interface CellModel {
  readonly size: CellSize;
  readonly chemistry: CellChemistry;
  readonly nominalV: number;
  /** A new or freshly charged cell without load. */
  readonly freshV: number;
  /** Voltage at which the cell counts as empty; the capacity is given down to this value. */
  readonly emptyV: number;
  readonly weightG: number;
  readonly milliohm: number;
  /** Voltage at the constant current `curveMa` against the used share of the capacity, from full (0) to empty (1). */
  readonly curveMa: number;
  readonly curve: ReadonlyArray<readonly [usedShare: number, volts: number]>;
  /** Capacity at a constant current, from the smallest to the largest current. */
  readonly capacity: ReadonlyArray<readonly [ma: number, mah: number]>;
  /** Largest current it can deliver for a longer time without losing most of its capacity. */
  readonly maxLoadMa: number;
}

export type SupplySource =
  | { readonly kind: 'battery'; readonly cell: CellModel; readonly cells: number }
  | { readonly kind: 'adapter'; readonly volts: number; readonly maxMa: number };

/** What the current passes on its way: the parts in the lead and those on the board. */
export type SupplyStage = PowerStage | { readonly kind: 'switch'; readonly ref: string };

export interface SupplyVoltages {
  readonly fresh: number;
  /** With the lowest source voltage at which the rail still has its full voltage. */
  readonly limit: number;
  readonly empty: number;
}

/** The voltage behind one part of the way. The first station is the source itself. */
export interface SupplyStation extends SupplyVoltages {
  readonly ref: string;
  readonly kind: 'source' | 'diode' | 'linear-regulator';
}

export interface HourRange {
  readonly from: number;
  readonly to: number;
}

export type SupplyCheckId = 'SUP-01' | 'SUP-02' | 'SUP-03' | 'SUP-04' | 'SUP-05' | 'SUP-06';

export interface SupplyFinding {
  readonly id: SupplyCheckId;
  readonly severity: 'error' | 'warning';
}

/** Everything the app says about one supply. Card, warnings and lab sheet read it and calculate nothing themselves. */
export interface SupplyReport {
  readonly source: SupplySource;
  readonly input: BoardPowerInput;
  readonly stations: ReadonlyArray<SupplyStation>;
  readonly nominalV: number;
  /** Lowest voltage of the source at which the rail still has its full voltage. */
  readonly requiredV: number;
  /** Highest voltage at the board pin, and the value it must stay below. */
  readonly pinV: number;
  readonly pinLimitV: number | null;
  /** Current from the source, including what the regulators need for themselves. */
  readonly loadMa: number;
  readonly ownMa: number;
  readonly loadLimitMa: number;
  readonly loadMeasured: boolean;
  /** Share of the capacity after which the rail loses its full voltage (0 to 1). */
  readonly cleanShare: number;
  /** Only for batteries. */
  readonly runtime: { readonly clean: HourRange; readonly total: HourRange } | null;
  /** The smallest usual AA pack that has no problem here; only offered when this source is too weak. */
  readonly betterPack: string | null;
  /** The regulator that gets hottest, with a fresh source. */
  readonly heat: { readonly ref: string; readonly watts: number; readonly riseK: number } | null;
  readonly findings: ReadonlyArray<SupplyFinding>;
}

/** `open`: no way to an input. `no-gnd`: plus arrives, minus does not. `reversed`: plus and minus are swapped. */
export type SupplyLeadState = 'connected' | 'open' | 'no-gnd' | 'reversed';

/** One source of the circuit and what became of it. */
export interface SupplyStatus {
  readonly partId: string;
  readonly refDes: string;
  readonly source: SupplySource;
  readonly state: SupplyLeadState;
  /** Reference designators of the parts in the lead. */
  readonly leadRefs: ReadonlyArray<string>;
  /** Present when the source is connected to an input of the board. */
  readonly report?: SupplyReport;
}
