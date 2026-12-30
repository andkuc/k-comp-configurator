// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Second supply for servos and motors: which source suits a module, and how module pins follow the circuit (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance, SupplyLoad, SupplySource, SupplyStatus } from '../../types';
import { getCellModel } from './cells';
import { isShieldConnector } from './connectors';
import { FUSE_PART_ID } from './fuse';
import { isSourcePart } from './source';
import { listModuleLoads, listSupplyPins, type ModuleInstance, type ModuleLookup } from './module-loads';
import { computeSupplyReport, MOTOR_PACK } from './supply-report';

/** What the app proposes for a servo or a motor driver. */
export const PROPOSED_SOURCE: SupplySource = { kind: 'battery', cell: getCellModel('AA', 'alkaline'), cells: MOTOR_PACK };

/** The load a pin would be on `netId`, whether it hangs there already or not. */
export function loadAt(active: ReadonlyArray<ModuleInstance>, getDef: ModuleLookup, instanceId: string, pinId: string, netId: string): SupplyLoad | null {
  const tried = active.map((i) => (i.instanceId === instanceId ? { ...i, supplyNets: { ...i.supplyNets, [pinId]: netId } } : i));
  return listModuleLoads(tried, getDef).find((l) => l.instanceId === instanceId && l.pinId === pinId) ?? null;
}

function hasRightVoltage(source: SupplySource, load: SupplyLoad): boolean {
  const report = computeSupplyReport({ sourceRef: '', source, lead: [], loads: [{ load, stages: [] }], boardMa: 0, measuredMa: 0, modulesOnInput: false });
  return report.consumers.every((c) => c.fit === 'ok' && !c.motorsTooFast);
}

/** What lies in a lead: the current goes in at one pin and out at the other. */
const IN_LEAD: ReadonlySet<string> = new Set(['switch', FUSE_PART_ID, 'diode']);

/** The nets of one wire of a source, from its pin through switch, fuse and diode to the far end. */
function netsOfWire(circuit: CircuitDocument, source: CircuitPartInstance, pinId: '+' | '-'): string[] {
  const nets: string[] = [];
  for (let net: string | undefined = source.pinNets[pinId]; net && !nets.includes(net); ) {
    nets.push(net);
    const here: string = net;
    net = circuit.parts
      .filter((p) => IN_LEAD.has(p.partDefId) && Object.values(p.pinNets).includes(here))
      .flatMap((p) => Object.values(p.pinNets))
      .find((n) => n && !nets.includes(n));
  }
  return nets;
}

/** The far end of one wire of a source: there a module joins it, behind the switch. */
export const endOfWire = (circuit: CircuitDocument, source: CircuitPartInstance, pinId: '+' | '-'): string | undefined =>
  netsOfWire(circuit, source, pinId).at(-1);

/** Feeds nothing: its plus wire is open, or ends behind a switch or at a connector. */
function isIdle(circuit: CircuitDocument, { partId, report }: SupplyStatus): boolean {
  const source = circuit.parts.find((p) => p.id === partId);
  if (!source || report) return false;
  const nets = netsOfWire(circuit, source, '+');
  const others = circuit.parts.filter((p) => p.id !== partId && Object.values(p.pinNets).some((n) => nets.includes(n)));
  return others.every((p) => IN_LEAD.has(p.partDefId) || isShieldConnector(p.partDefId)) && nets.every((n) => circuit.nets.find((x) => x.id === n)?.scope !== 'board');
}

/** The source a module can join: one that feeds other modules already, or one that feeds nothing yet. Its voltage has to fit. */
export function pickOwnSupply(circuit: CircuitDocument | null | undefined, supplies: ReadonlyArray<SupplyStatus>, load: SupplyLoad): SupplyStatus | null {
  const fitting = supplies.filter((s) => hasRightVoltage(s.source, load));
  return fitting.find((s) => s.report && !s.report.input && s.report.consumers.length > 0) ?? (circuit ? fitting.find((s) => isIdle(circuit, s)) : undefined) ?? null;
}

/** Nets on which the plus wire of a source arrives, through whatever lies in between. */
function netsWithSource(circuit: CircuitDocument): Set<string> {
  const reached = new Set(circuit.parts.filter(isSourcePart).flatMap((p) => p.pinNets['+'] ?? []));
  for (let size = -1; size !== reached.size; ) {
    size = reached.size;
    for (const part of circuit.parts) {
      if (isSourcePart(part)) continue;
      const nets = Object.values(part.pinNets).filter((n) => n && n !== 'NET_GND');
      if (nets.some((n) => reached.has(n))) nets.forEach((n) => reached.add(n));
    }
  }
  return reached;
}

export interface SupplyNetMove {
  readonly instanceId: string;
  readonly pinId: string;
  /** `null`: the net is gone, or no source is left on it. */
  readonly netId: string | null;
}

/** Where the pins on one net went: the net of the parts that were on it, as long as it is the same for all of them. */
function followNet(prev: CircuitDocument, next: CircuitDocument, netId: string): string | null {
  const now = new Set<string | undefined>();
  for (const part of prev.parts) {
    const kept = next.parts.find((p) => p.id === part.id);
    if (kept) for (const [pinId, net] of Object.entries(part.pinNets)) if (net === netId) now.add(kept.pinNets[pinId]);
  }
  const [only] = now;
  return now.size === 1 && only ? only : null;
}

/**
 * The circuit knows nothing about modules, so after every change of it the module pins have to follow: a net got another
 * name, or it is gone together with its battery.
 */
export function followSupplyNets(
  prev: CircuitDocument | null,
  next: CircuitDocument | null,
  active: ReadonlyArray<ModuleInstance>,
  getDef: ModuleLookup
): SupplyNetMove[] {
  const live = next ? netsWithSource(next) : new Set<string>();
  const wasLive = prev ? netsWithSource(prev) : new Set<string>();
  return active.flatMap((inst) => {
    const plusPins = new Set(listSupplyPins(getDef(inst.compId)).map((p) => p.id));
    const nets = Object.entries(inst.supplyNets ?? {}).map(([pinId, netId]) => {
      const stays = next?.nets.some((n) => n.id === netId);
      const now = stays ? netId : prev && next ? followNet(prev, next, netId) : null;
      const isDead = now !== null && plusPins.has(pinId) && wasLive.has(netId) && !live.has(now);
      return { instanceId: inst.instanceId, pinId, was: netId, netId: isDead ? null : now };
    });
    // Without its plus wire the ground wire to the battery has no use either.
    const isReleased = nets.some((m) => plusPins.has(m.pinId) && m.netId === null);
    return nets.map((m) => (isReleased ? { ...m, netId: null } : m)).filter((m) => m.netId !== m.was).map(({ was: _was, ...move }) => move);
  });
}
