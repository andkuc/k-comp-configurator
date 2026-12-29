// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which pin of the board a module pin may have, and which one it gets when nobody chooses. Nothing here changes a design.
import { boardOf } from '../../boards';
import type {
  BoardPowerPinPriority, BoardProfile, ComponentDef, ComponentPinSpec, Design, PendingPinEntry, SuitableBoardPin
} from '../../types';
import { AVR_TIMER1_RF433_IDS, AVR_TIMER1_SERVO_IDS, isAnalogWritePwmConsumer } from './avr-timer-users';
import { getCompDef, isPinOpen, isWifiRadioActive, moduleSupports3v3, moduleSupportsDualPower } from './catalog-queries';
import { createCircuitPinLookup, isFreePin } from './circuit-pins';
import { getExternalPinClaims, getOnboardPinUsage, getPinUsageCounts, getUsedI2CHeaders, type ModulePinRef } from './pin-usage';

/** Pins that serve any number of modules. */
type SupplyRole = keyof BoardPowerPinPriority;

const CAP_OF_SUPPLY: Readonly<Record<SupplyRole, string>> = { GND: 'GND', POWER_5V: '5V', POWER_3V3: '3V3', RESET: 'RESET' };

export function isSupplyRole(role: string | undefined): role is SupplyRole {
  return role !== undefined && Object.hasOwn(CAP_OF_SUPPLY, role);
}

export interface SharedPinOptions {
  /** The pin when the board has none for this role. */
  readonly fallback?: string | null;
  /** The module pin it is for. */
  readonly pin?: ModulePinRef;
  /** An I2C header that a module is about to take, so it lends nothing. */
  readonly reservedHeader?: string;
}

/** 5 V and GND of the I2C headers nobody uses, the first header last: it is the one the next I2C module takes. */
function listLentHeaderPins(design: Design, role: SupplyRole, { pin, reservedHeader }: SharedPinOptions): string[] {
  const { i2cHeaderOrder, i2cHeaders } = boardOf(design);
  const headerPin = role === 'GND' ? 'GND' : role === 'POWER_5V' ? 'VCC' : null;
  if (!headerPin) return [];
  const used = getUsedI2CHeaders(design, pin?.instanceId);
  const [first, ...others] = i2cHeaderOrder.filter((key) => i2cHeaders[key]?.supportsBreadboardHub);
  return [...others, first].flatMap((key) => (key && key !== reservedHeader && !used.has(key) ? [i2cHeaders[key][headerPin]] : []));
}

/** The pins of the board for a supply role, the preferred ones first. */
export function getSharedPinCandidates(design: Design, role: string, opts: SharedPinOptions = {}): string[] {
  if (!isSupplyRole(role)) return [];
  const { pins, powerPinPriority } = boardOf(design);
  const lendsHeaders = role === 'GND' || role === 'POWER_5V';
  const withCap = Object.entries(pins)
    .filter(([id, pin]) => pin.caps.includes(CAP_OF_SUPPLY[role]) && !(lendsHeaders && pin.headerId) && id !== 'EXT_GND')
    .map(([id]) => id);
  const wanted = [...(powerPinPriority[role] ?? []), ...withCap, ...listLentHeaderPins(design, role, opts)];
  return [...new Set(wanted)].filter((id) => pins[id] && !pins[id].blocked);
}

/** The pin everything of this role meets on, e.g. for the rails of the breadboard. */
export function getPrimarySharedPinForRole(design: Design, role: string, fallback: string | null = null): string | null {
  const board = boardOf(design);
  const [preferred] = isSupplyRole(role) ? board.powerPinPriority[role] ?? [] : [];
  return preferred && board.pins[preferred] ? preferred : getSharedPinCandidates(design, role)[0] ?? fallback;
}

/** A supply pin for one more wire: a free one, otherwise one that is a rail already. */
export function pickBestSharedPin(design: Design, role: string, opts: SharedPinOptions = {}): string | null {
  const board = boardOf(design);
  const { fallback = null } = opts;
  const candidates = getSharedPinCandidates(design, role, opts);
  if (!candidates.length) return fallback;
  const counts = getPinUsageCounts(design, opts.pin);
  const railWith = (wires: number): string | undefined => candidates.find((id) => !board.pins[id].headerId && (counts[id] || 0) >= wires);
  const orFirst = (id: string | null | undefined): string => (id && candidates.includes(id) ? id : candidates[0]);

  if (design.powerRailMode === 'rail' && board.breadboard && isSupplyRole(role)) {
    return railWith(1) ?? orFirst(getPrimarySharedPinForRole(design, role, fallback));
  }
  return candidates.find((id) => !counts[id]) ?? railWith(2) ?? orFirst((isSupplyRole(role) && board.powerPinPriority[role]?.[0]) || fallback);
}

/** The module pin that a board pin is looked for. */
export interface PinRequest {
  readonly spec: ComponentPinSpec;
  /** Its module: the voltage it takes and the timers it needs count, too. `null` for a part of the circuit. */
  readonly def: ComponentDef | null;
  /** The module, if it is on the canvas already. */
  readonly instanceId?: string;
}

const pinOf = ({ spec, instanceId }: PinRequest): ModulePinRef | undefined => (instanceId ? { instanceId, compPinId: spec.id } : undefined);

/** What a board pin has to be able to do. */
function listWantedCaps(board: BoardProfile, { spec, def }: PinRequest): string[] {
  const role = spec.role ?? '';
  const caps = new Set(spec.allowedTypes);
  if (!caps.size) {
    if (isSupplyRole(role)) caps.add(CAP_OF_SUPPLY[role]);
    else if (role === 'I2C_GND') caps.add('GND');
    else if (role === 'I2C_SDA' || role === 'I2C_SCL') caps.add(role);
    else if (role === 'I2C_VCC') {
      if (board.electrical.logicVoltage < 5 && (!def || moduleSupports3v3(def))) caps.add('3V3');
      caps.add('5V');
    }
  }
  // By hand a module for both voltages may go to either of them, on any board
  if (['POWER_5V', 'POWER_3V3', 'I2C_VCC'].includes(role) && moduleSupportsDualPower(def)) caps.add('3V3').add('5V');
  return [...caps];
}

/** PWM pins of an AVR whose timer is taken by a servo, a 433 MHz module or the buzzer: analogWrite() does nothing there. */
function listPinsOfBusyTimers(design: Design, board: BoardProfile, { spec, def, instanceId }: PinRequest): Set<string> {
  const timerPins = board.mcu.family === 'avr' && spec.role === 'PWM' ? board.mcuResources?.timerPwmPins : undefined;
  if (!timerPins || (def && !isAnalogWritePwmConsumer(def.id))) return new Set();
  const isTimer1Taken = design.active.some((i) =>
    i.instanceId !== instanceId && (AVR_TIMER1_SERVO_IDS.has(i.compId) || AVR_TIMER1_RF433_IDS.has(i.compId)));
  return new Set([
    ...(isTimer1Taken ? timerPins.timer1 ?? [] : []),
    ...(design.onboard.onboard_buzzer ? timerPins.timer2 ?? [] : [])
  ]);
}

type PinOrder = (a: SuitableBoardPin, b: SuitableBoardPin) => number;

const last = (isWorse: (pin: SuitableBoardPin) => boolean): PinOrder => (a, b) => Number(isWorse(a)) - Number(isWorse(b));
const byRank = (rankOf: (pin: SuitableBoardPin) => number): PinOrder => (a, b) => rankOf(a) - rankOf(b);

/** The best pin first. The first reason that tells two pins apart decides. */
function createPinOrder(design: Design, board: BoardProfile, request: PinRequest, wantsAnalog: boolean): PinOrder {
  const busyTimers = listPinsOfBusyTimers(design, board, request);
  const preferred = request.spec.preferred ?? [];
  // ADC2 does not measure while Wi-Fi is on
  const adcRank: Readonly<Record<string, number>> = { ADC1: 0, ADC2: isWifiRadioActive(design) ? 3 : 1 };
  const reasons: PinOrder[] = [
    last((p) => !isFreePin(p)),
    last((p) => Boolean(p.takenBy)),
    last((p) => busyTimers.has(p.id)),
    ...(board.capabilities.hasPinMux
      ? [
          last((p) => Boolean(p.isDefaultI2c)),
          last((p) => Boolean(p.strapping)),
          ...(wantsAnalog ? [byRank((p) => adcRank[p.adcChannel ?? ''] ?? 2)] : [])
        ]
      : []),
    (a, b) => (a.shared && b.shared ? Number(a.usageCount > 0) - Number(b.usageCount > 0) : 0),
    byRank((p) => (preferred.includes(p.id) ? preferred.indexOf(p.id) : preferred.length)),
    (a, b) => a.id.localeCompare(b.id, undefined, { numeric: true })
  ];
  return (a, b) => {
    for (const reason of reasons) {
      const order = reason(a, b);
      if (order !== 0) return order;
    }
    return 0;
  };
}

/** The pins of the board that suit a module pin, the best first, also those that are taken. */
export function getSuitableBoardPins(design: Design, request: PinRequest): SuitableBoardPin[] {
  const board = boardOf(design);
  const caps = listWantedCaps(board, request);
  const claims = getExternalPinClaims(design, pinOf(request));
  const onboard = getOnboardPinUsage(design);
  const counts = getPinUsageCounts(design, pinOf(request));
  const usedHeaders = getUsedI2CHeaders(design, request.instanceId);
  const circuitPartsOn = createCircuitPinLookup(board, design.circuit, caps);
  const isForBus = caps.includes('I2C_SDA') || caps.includes('I2C_SCL');

  return Object.entries(board.pins)
    .filter(([, pin]) => {
      if (pin.blocked) return false;
      if (caps.some((cap) => pin.caps.includes(cap))) return true;
      // A header without a module lends its supply pins
      const lent = pin.headerRole === 'GND' ? 'GND' : pin.headerRole === 'VCC' ? '5V' : null;
      return Boolean(lent && pin.headerId && !usedHeaders.has(pin.headerId) && caps.includes(lent));
    })
    .map(([id, pin]): SuitableBoardPin => ({
      id,
      label: pin.label,
      takenBy: claims[id] ?? null,
      onboardBy: pin.shared ? null : onboard[id] ?? null,
      circuitBy: circuitPartsOn(id),
      dip: pin.dip || null,
      shared: Boolean(pin.shared),
      usageCount: counts[id] || 0,
      strapping: Boolean(pin.strapping),
      adcChannel: pin.adcChannel || null,
      isDefaultI2c: !isForBus && pin.group === 'i2c'
    }))
    .sort(createPinOrder(design, board, request, caps.includes('ANALOG')));
}

/**
 * The board pin a module pin gets when nobody chooses. The same rule for a module that is added and for a pin that lost its
 * place later, so a servo that comes back from its battery sits where a new one would. `null`: there is no free pin.
 */
export function pickModulePin(design: Design, request: PinRequest & { readonly def: ComponentDef }): string | null {
  const board = boardOf(design);
  const { spec, def } = request;
  if (spec.fixedPin && board.pins[spec.fixedPin]) return spec.fixedPin;
  const takes3v3 = spec.role === 'POWER_5V' && board.electrical.logicVoltage < 5 && moduleSupports3v3(def);
  const role = takes3v3 ? 'POWER_3V3' : spec.role;
  if (isSupplyRole(role)) return pickBestSharedPin(design, role, { fallback: spec.defaultPin, pin: pinOf(request) });
  if (spec.defaultPin && board.pins[spec.defaultPin]) return spec.defaultPin;
  if (!spec.selectable) return null;
  return getSuitableBoardPins(design, request).find(isFreePin)?.id ?? null;
}

/** The header the next I2C module sits on: an empty one that lends nothing, then any empty one, then the last. */
export function pickDefaultI2CHeader(design: Design): string | null {
  const { i2cHeaderOrder: order } = boardOf(design);
  const used = getUsedI2CHeaders(design);
  const counts = getPinUsageCounts(design);
  const empty = order.filter((key) => !used.has(key));
  return empty.find((key) => !counts[`${key}_VCC`] && !counts[`${key}_GND`]) ?? empty[0] ?? order.at(-1) ?? null;
}

/** The module pins that need a wire and have none, with the pins that a part of the board could give up for them. */
export function getPendingPins(design: Design): PendingPinEntry[] {
  return design.active.flatMap((inst) => {
    const def = getCompDef(inst.compId);
    if (!def) return [];
    return def.pins.filter((spec) => isPinOpen(inst, spec)).map((spec) => ({
      instanceId: inst.instanceId,
      compId: def.id,
      pinId: spec.id,
      allowedTypes: spec.allowedTypes ?? ['IO'],
      eligibleOnboard: getSuitableBoardPins(design, { spec, def, instanceId: inst.instanceId }).filter(
        ({ takenBy, circuitBy, onboardBy }) => !takenBy && !circuitBy && onboardBy && !onboardBy.lockedBySlot && !onboardBy.hardwired
      )
    }));
  });
}
