// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Contracts for the external supply of a board: its inputs and the parts the current passes on the way to a rail
import type { CircuitNetDef, CircuitPartInstance } from './circuit';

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

/** One resettable fuse with the values of its data sheet. */
export interface FuseModel {
  readonly id: string;
  /** Current it carries all the time at 23 °C, and in a warm enclosure at 40 °C. */
  readonly holdMa: number;
  readonly warmHoldMa: number;
  /** Current at which it is sure to trip. */
  readonly tripMa: number;
  readonly ohm: number;
  readonly maxV: number;
}

/** What the current passes on its way: the parts in the lead, those on the board, and what switches a load (`load-switch`): a transistor, a relay or a button. */
export type SupplyStage =
  | PowerStage
  | { readonly kind: 'switch'; readonly ref: string }
  | { readonly kind: 'load-switch'; readonly ref: string }
  /** An LM317, a coil or a resistor: it lets the current pass, but which voltage is left behind it nobody calculates. */
  | { readonly kind: 'other'; readonly ref: string }
  | { readonly kind: 'fuse'; readonly ref: string; readonly ohm: number; readonly holdMa: number };

export interface SupplyVoltages {
  readonly fresh: number;
  /** With the lowest source voltage at which the rail still has its full voltage. */
  readonly limit: number;
  readonly empty: number;
}

/** The voltage behind one part of the way. The first station is the source itself. */
export interface SupplyStation extends SupplyVoltages {
  readonly ref: string;
  readonly kind: 'source' | 'fuse' | 'diode' | 'linear-regulator';
}

export interface HourRange {
  readonly from: number;
  readonly to: number;
}

export type SupplyCheckId = 'SUP-01' | 'SUP-02' | 'SUP-03' | 'SUP-04' | 'SUP-05' | 'SUP-06' | 'SUP-07' | 'SUP-08' | 'SUP-09';

/** `hint`: the supply works, but something is worth adding. It is shown in the card only, never as a warning. */
export interface SupplyFinding {
  readonly id: SupplyCheckId;
  readonly severity: 'error' | 'warning' | 'hint';
  /** The load it is about; without it the finding belongs to the board or to the source. */
  readonly load?: SupplyConsumer;
}

/** What a pin of a module needs that may get a supply of its own, as the data sheet of the part names it. */
export interface PinSupplySpec {
  /** The ground pin of the same load. */
  readonly groundPin: string;
  /** Lowest voltage at which it works, and the one from which on it has its full power (without it: `minV`). */
  readonly minV: number;
  readonly fullV?: number;
  /** Current per motor it still delivers between `minV` and `fullV`. */
  readonly reducedMa?: number;
  /** Highest voltage for continuous use, and the one it must never get. */
  readonly maxV: number;
  readonly peakV: number;
  /** Current at work, a part of `currentMa` of the module. A driver has none of its own: its motors decide. */
  readonly currentMa?: number;
  /** Current while it is blocked or starts. */
  readonly stallMa?: number;
  /** Only for a driver: how many motors it can feed from this pin. */
  readonly motorOutputs?: number;
  /** Data sheet with the date of the document or of reading. */
  readonly source: string;
}

/** A motor that hangs on a driver module and gets the voltage of its motor supply. */
export interface MotorSpec {
  readonly minV: number;
  readonly maxV: number;
  /** Current without load, and while the motor is blocked, both at `maxV`. */
  readonly idleMa: number;
  readonly stallMa: number;
  readonly source: string;
}

export interface MotorGroup extends MotorSpec {
  readonly compId: string;
  readonly count: number;
}

/** A module pin that hangs on a net of the circuit instead of a board pin. */
export interface SupplyLoad {
  readonly instanceId: string;
  readonly compId: string;
  readonly pinId: string;
  readonly netId: string;
  /** The nets of its ground pins; inside the module they are one point. */
  readonly groundNets: ReadonlyArray<string>;
  readonly needs: PinSupplySpec;
  readonly currentMa: number;
  readonly stallMa: number;
  readonly motors: MotorGroup | null;
}

/** A motor or a lamp at a connector of the circuit. The connector says how much it draws at most; which voltage it needs nobody knows. */
export interface ConnectorLoad {
  readonly partId: string;
  readonly ref: string;
  readonly currentMa: number;
  /** True when a switch, a transistor or a relay takes it off the source. */
  readonly isSwitched: boolean;
}

/** `weak`: does not work. `reduced`: works, but not with full power. `strong`: the part gets damaged. */
export type SupplyFit = 'ok' | 'weak' | 'reduced' | 'strong';

/** A load with the voltage that arrives at its pin. */
export interface SupplyConsumer extends SupplyLoad {
  readonly nominalV: number;
  /** With a fresh battery and without load: the highest voltage the pin can get. */
  readonly freshV: number;
  readonly fit: SupplyFit;
  /** True when the motors behind the driver get more than they are made for. */
  readonly motorsTooFast: boolean;
  /** True when there is a switch in its lead. */
  readonly isSwitched: boolean;
}

/** What a battery should have in its lead. */
export type LeadProtection = 'fuse' | 'switch';

/** A way on which another supply of the board (USB, an adapter) charges a battery, because no diode on it holds the current back. */
export interface ChargingWay {
  /** Reference designators of the parts on it: there can be another way with a diode beside it. */
  readonly over: ReadonlyArray<string>;
  /** The input of the board it comes from. Missing when it is a rail the board makes itself. */
  readonly input?: BoardPowerInput;
}

/** Everything the app says about one supply. Card, warnings and lab sheet read it and calculate nothing themselves. */
export interface SupplyReport {
  readonly source: SupplySource;
  /** The input of the board it feeds. Without it the source feeds only modules: a second supply. */
  readonly input?: BoardPowerInput;
  /** Servos and motors that get their current straight from this source. */
  readonly consumers: ReadonlyArray<SupplyConsumer>;
  readonly connectorLoads: ReadonlyArray<ConnectorLoad>;
  readonly stations: ReadonlyArray<SupplyStation>;
  readonly nominalV: number;
  /** Lowest voltage of the source at which the rail still has its full voltage, 0 when only loads at connectors hang on it. */
  readonly requiredV: number;
  /** Highest voltage at the board pin, and the value it must stay below. */
  readonly pinV: number;
  readonly pinLimitV: number | null;
  /** The most that flows from the source at the same time, including what the regulators need for themselves. */
  readonly loadMa: number;
  readonly ownMa: number;
  /** The weakest link: the fuse `loadLimitRef`, without it the source. `limitedMa` flows there, `loadLimitMa` is the most it can carry. */
  readonly limitedMa: number;
  readonly loadLimitMa: number;
  readonly loadLimitRef?: string;
  readonly loadMeasured: boolean;
  /** True when board and loads never draw all at the same time, because a switch or a transistor gives only one of them current. */
  readonly takesTurns: boolean;
  /** The relays, transistors and buttons on the way to the board, when there are any: it runs only while they let the current pass. */
  readonly switchedBy?: ReadonlyArray<string>;
  /** The most the servos and motors draw together while they start or are blocked. */
  readonly stallMa: number;
  /** Share of the capacity after which the rail loses its full voltage (0 to 1). */
  readonly cleanShare: number;
  /** Only for batteries, and only when something draws current. */
  readonly runtime: { readonly clean: HourRange; readonly total: HourRange } | null;
  /** A usual AA pack that has no problem here; only offered when this source does not fit. */
  readonly betterPack: string | null;
  /** The regulator that gets hottest, with a fresh source. */
  readonly heat: { readonly ref: string; readonly watts: number; readonly riseK: number } | null;
  /** Only for batteries: the way on which one gets charged from an input of the board (SUP-04). */
  readonly charging?: ChargingWay;
  /** Only for batteries: what is missing in the lead (SUP-08). */
  readonly missingInLead: ReadonlyArray<LeadProtection>;
  readonly findings: ReadonlyArray<SupplyFinding>;
}

/** `open`: no way to an input. `no-gnd`: plus arrives, minus does not. `reversed`: plus and minus are swapped. */
export type SupplyLeadState = 'connected' | 'open' | 'no-gnd' | 'reversed';

/** A voltage divider between a source and an analog pin, as it is in the circuit. */
export interface MonitorDivider {
  readonly pinId: string;
  /** Between source and pin, between pin and GND; several resistors in parallel count as one. */
  readonly r1Ohm: number;
  readonly r2Ohm: number;
  /** Volts at the source per volt at the pin. */
  readonly ratio: number;
  /** Lost in diodes between the source and the divider. */
  readonly dropV: number;
  readonly r1PartIds: ReadonlyArray<string>;
  /** All parts of the measurement, the capacitor at the pin included. */
  readonly partIds: ReadonlyArray<string>;
}

/** The battery measurement with everything the code needs. All values are calculated. */
export interface BatteryMonitor extends MonitorDivider {
  /** Voltage at the pin with a fresh battery, and the highest one the pin can measure. */
  readonly pinV: number;
  readonly limitV: number;
  /** Battery voltage below which the code warns: shortly before the rail loses its full voltage. */
  readonly warnV: number;
  /** Below this value there is no battery at the input, e.g. because the board runs on USB. */
  readonly presentV: number;
}

/** A way from plus to minus of a source on which nothing draws current. */
export interface SupplyShort {
  /** Reference designators of the parts on it, from plus to minus. None when both hang on the same net. */
  readonly refs: ReadonlyArray<string>;
  /** False when a switch, a button, a transistor or a relay on it can open it. */
  readonly isClosed: boolean;
}

/** The highest voltage that can arrive at a net of the board. */
export interface Arrival {
  readonly volts: number;
  /** The battery, adapter or regulator it comes from, or the rail of the board. */
  readonly from: { readonly part: CircuitPartInstance } | { readonly rail: CircuitNetDef };
  /** Reference designators of the parts on the way from there. None when the source itself hangs on the net. */
  readonly refs: ReadonlyArray<string>;
  /** The part that is wired to the net. */
  readonly via: CircuitPartInstance;
}

/** 5 V or 3.3 V of the board, when more can arrive there than it takes. */
export interface RaisedRail extends Arrival {
  readonly net: CircuitNetDef;
  /** The voltage has to stay below this value. */
  readonly limitV: number;
}

/** A rail the board makes itself and takes from nobody (3.3 V), where a source is wired all the same: past the regulator of the board. */
export interface SuppliedRail {
  readonly net: CircuitNetDef;
  /** The most a fresh source brings there. */
  readonly freshV: number;
  /** Only for batteries: as soon as the board runs on something else, its regulator charges the battery on this way (SUP-13). */
  readonly charging?: ChargingWay;
}

/** One source of the circuit and what became of it. */
export interface SupplyStatus {
  readonly partId: string;
  readonly refDes: string;
  readonly source: SupplySource;
  readonly state: SupplyLeadState;
  /** Reference designators of the parts in the lead. */
  readonly leadRefs: ReadonlyArray<string>;
  /** Present when the source feeds the board, a module or a load at a connector. */
  readonly report?: SupplyReport;
  /** Present when plus and minus are joined (`SUP-10`). While that is so all the time, nothing in the report comes true. */
  readonly short?: SupplyShort;
  /** The rails it brings too much voltage to (`SUP-12`), unless `SUP-03` in the report says so already. */
  readonly raises?: ReadonlyArray<RaisedRail>;
  /** The rail it feeds that is no input of the board. Without a diode that is a fault (`SUP-13`). How long it lasts nobody calculates. */
  readonly rail?: SuppliedRail;
  /** The connector it leads to instead, while nobody has said how much hangs there. */
  readonly waitsFor?: string;
  /**
   * The LM317, coils and resistors on its way to the board, to a rail or to a module. Which voltage is left behind them nobody calculates, so the
   * report says nothing about what hangs there, or there is none.
   */
  readonly unknownBehind?: ReadonlyArray<string>;
  /** Present when a divider leads from this battery to an analog pin. */
  readonly monitor?: BatteryMonitor;
}
