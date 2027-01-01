// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Wiring list of the lab sheet: where a module pin goes when it does not go to the board, and the wires of a second supply
import { sourceLabel } from '../../core/hardware';
import { t } from '../../i18n/index';
import { findSourceConnector } from '../../core/power';
import type { ActiveComponentInstance, BoardProfile, CircuitDocument, CircuitPartInstance, ComponentDef, ComponentPinSpec, SupplyStatus } from '../../types';

export interface WiringContext {
  readonly board: BoardProfile;
  readonly circuit: CircuitDocument | null;
  readonly supplies: ReadonlyArray<SupplyStatus>;
}

export interface SupplyWireRow {
  readonly item: string;
  readonly pin: string;
  readonly dest: string;
}

/** The motor supply of a driver is only a row when it is wired: without motors it stays empty. */
export const listWiredPins = (inst: ActiveComponentInstance, def: ComponentDef): ComponentPinSpec[] =>
  def.pins.filter((p) => p.tier !== 'supply' || inst.supplyNets?.[p.id]);

/** The motor terminals of a driver take the bare wires of the battery, not a jumper. */
export const listJumperPins = (def: ComponentDef): ComponentPinSpec[] => def.pins.filter((p) => p.tier !== 'supply');

/** True while a motor driver waits for its supply: only then the parts list needs the general line for it. */
export const needsMotorSupply = (active: ReadonlyArray<ActiveComponentInstance>, getDef: (id: string) => ComponentDef | null | undefined): boolean =>
  active.some((inst) => getDef(inst.compId)?.pins.some((p) => p.tier === 'supply' && p.supply && !inst.supplyNets?.[p.id]));

const SIGNS: Readonly<Record<string, string>> = { '-': '−' };
const pinText = (pinId: string): string => SIGNS[pinId] ?? pinId;

const pinOn = (part: CircuitPartInstance, netId: string | undefined): string | undefined =>
  netId ? Object.keys(part.pinNets).find((pin) => part.pinNets[pin] === netId) : undefined;

/** The end of the lead that is on a net: the battery itself, or the switch or fuse behind it. */
function leadEnd({ circuit }: WiringContext, { partId, leadRefs }: SupplyStatus, netId: string): string | null {
  const parts = (circuit?.parts ?? []).filter((p) => p.id === partId || leadRefs.includes(p.refDes));
  const end = parts.find((p) => p.id === partId && pinOn(p, netId)) ?? parts.find((p) => pinOn(p, netId));
  return end ? `${end.refDes} ${pinText(pinOn(end, netId)!)}` : null;
}

/** Where the wire of a module pin goes: to a board pin, or for a servo or motor with a supply of its own to that. */
export function pinDestination(inst: ActiveComponentInstance, pinId: string, ctx: WiringContext): string {
  const netId = inst.supplyNets?.[pinId];
  if (netId) {
    const feeding = ctx.supplies.flatMap((status) => (status.report?.consumers ?? []).filter((c) => c.instanceId === inst.instanceId)
      .map((load) => ({ status, isPlus: load.pinId === pinId, plusEnd: leadEnd(ctx, status, load.netId) })));
    // With two sources the one whose lead ends at the module. A source at the jack has a plug: a module at `VIN` gets its current over the board.
    const from = feeding.find(({ plusEnd }) => plusEnd) ?? feeding[0];
    const isPlugged = from?.status.report?.input?.connector === 'barrel-jack';
    const end = from && (from.isPlus ? from.plusEnd : isPlugged ? null : `${from.status.refDes} −`);
    return end ? `${end} (${sourceLabel(from.status.source)})` : (ctx.circuit?.nets.find((n) => n.id === netId)?.label ?? t('print.unassigned'));
  }
  const boardPin = inst.pinMap[pinId];
  return boardPin ? ctx.board.pins[boardPin]?.label || boardPin : t('print.unassigned');
}

/** The two wires of a battery or adapter for servos and motors. The one to the GND of the board is easily forgotten. */
export function listSupplyWires(ctx: WiringContext): SupplyWireRow[] {
  const { board, circuit, supplies } = ctx;
  return supplies.filter((s) => s.report && !s.report.input).flatMap((status): SupplyWireRow[] => {
    const source = circuit?.parts.find((p) => p.id === status.partId);
    if (!circuit || !source) return [];
    const item = `${status.refDes} (${sourceLabel(status.source)})`;
    const { '+': plus, '-': minus } = source.pinNets;
    const connector = findSourceConnector(circuit, source);
    const isLoad = (p: CircuitPartInstance): boolean => status.report?.connectorLoads.some((l) => l.partId === p.id) ?? false;
    const next = connector ?? [(p: CircuitPartInstance) => status.leadRefs.includes(p.refDes), isLoad]
      .flatMap((fits) => circuit.parts.filter((p) => p.id !== source.id && fits(p) && pinOn(p, plus)))[0];
    const gndPin = minus === 'NET_GND' ? circuit.nets.find((n) => n.id === minus)?.boardPinIds[0] : undefined;
    const minusTo = connector ? `${connector.refDes} ${pinText(pinOn(connector, minus) ?? '')}` : gndPin ? t('print.commonGnd', { pin: board.pins[gndPin]?.label || gndPin }) : null;
    return [
      ...(next ? [{ item, pin: '+', dest: `${next.refDes} ${pinText(pinOn(next, plus) ?? '')}` }] : []),
      ...(minusTo ? [{ item, pin: '−', dest: minusTo }] : [])
    ];
  });
}
