// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Second supply for servos and motors: which source suits a module, and how module pins follow the circuit (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitPartInstance, SupplyLoad, SupplySource, SupplyStatus } from '../../types';
import { findInputAt, FIXED_RAIL_IDS, listInputsBehind } from '../board-nets';
import { getCellModel } from './cells';
import { followWire, type WirePoint } from './lead-wire';
import { isSourcePart } from './source';
import { listModuleLoads, listSupplyPins, type ModuleInstance, type ModuleLookup } from './module-loads';
import { computeSupplyReport, MOTOR_PACK } from './supply-report';

const GND = 'NET_GND';

/** What the app proposes for a servo or a motor driver. */
export const PROPOSED_SOURCE: SupplySource = { kind: 'battery', cell: getCellModel('AA', 'alkaline'), cells: MOTOR_PACK };

/** The load a pin would be on `netId`, whether it hangs there already or not. */
export function loadAt(active: ReadonlyArray<ModuleInstance>, getDef: ModuleLookup, instanceId: string, pinId: string, netId: string): SupplyLoad | null {
  const tried = active.map((i) => (i.instanceId === instanceId ? { ...i, supplyNets: { ...i.supplyNets, [pinId]: netId } } : i));
  return listModuleLoads(tried, getDef).find((l) => l.instanceId === instanceId && l.pinId === pinId) ?? null;
}

/** Where a module can join a source, and the way up to there. No net: the plus wire of the source is still open. */
type Place = Pick<WirePoint, 'way'> & { readonly net?: string };

/** The far end of the minus wire, behind its switch and its fuse: there a module and the ground of the board join it. */
export function endOfMinusWire(circuit: CircuitDocument, source: CircuitPartInstance): string | undefined {
  const nets = followWire(circuit, '-', source.pinNets['-']).points.map(({ net }) => net);
  return nets.includes(GND) ? GND : nets.at(-1);
}

/** Beside the modules a source feeds already. One that feeds the board, too, takes no more of them. */
function placesBesideModules(circuit: CircuitDocument, source: CircuitPartInstance, { report }: SupplyStatus): Place[] {
  return report && !report.input ? followWire(circuit, '+', source.pinNets['+']).points.filter(({ net }) => report.consumers.some((c) => c.netId === net)) : [];
}

/** The far end of a plus wire that feeds nothing: it is open, or only the parts of a lead and the plug of the source hang on it. */
function placeAtFreeEnd(circuit: CircuitDocument, source: CircuitPartInstance, { report, stopsAt }: SupplyStatus): Place[] {
  if (report || stopsAt) return [];
  if (!source.pinNets['+']) return [{ way: [] }];
  const places = followWire(circuit, '+', source.pinNets['+']).points;
  const isFree = places.every(({ net }) => circuit.nets.find((n) => n.id === net)?.scope !== 'board');
  return isFree ? places.slice(-1) : [];
}

function hasRightVoltage(source: SupplySource, load: SupplyLoad, { way }: Place): boolean {
  const stages = way.flatMap((link) => link.stages);
  const report = computeSupplyReport({ sourceRef: '', source, lead: [], loads: [{ load, stages, hasWayBack: true }], boardMa: 0, measuredMa: 0, modulesOnInput: false });
  return report.consumers.every((c) => c.fit === 'ok' && !c.motorsTooFast);
}

/** A source that suits a module, and the net of its plus wire the module joins, if it has one already. */
export interface SupplyChoice {
  readonly supply: SupplyStatus;
  readonly plusNet?: string;
}

/** The source a module can join: one that feeds other modules already, or one that feeds nothing yet. The voltage that arrives there has to fit, and none may be shorted. */
export function pickOwnSupply(circuit: CircuitDocument | null | undefined, supplies: ReadonlyArray<SupplyStatus>, load: SupplyLoad): SupplyChoice | null {
  const choices = (placesOf: typeof placeAtFreeEnd): SupplyChoice[] => supplies.filter(({ state }) => state !== 'short').flatMap((supply) => {
    const source = circuit?.parts.find((p) => p.id === supply.partId);
    const places = circuit && source ? placesOf(circuit, source, supply) : [];
    return places.filter((place) => hasRightVoltage(supply.source, load, place)).map(({ net }) => ({ supply, plusNet: net }));
  });
  return choices(placesBesideModules)[0] ?? choices(placeAtFreeEnd)[0] ?? null;
}

/** Nets on which the plus wire of a source arrives, through whatever lies in between. `VIN` also gets what is plugged in at the jack; 5 V is there without a source. */
function netsWithSource(board: BoardProfile, circuit: CircuitDocument): Set<string> {
  const passOn = (net: string): string[] => listInputsBehind(board, findInputAt(board, net)).map(({ netId }) => netId).filter((id) => !FIXED_RAIL_IDS.includes(id));
  const reached = new Set(circuit.parts.filter(isSourcePart).flatMap((p) => p.pinNets['+'] ?? []));
  for (let size = -1; size !== reached.size; ) {
    size = reached.size;
    for (const part of circuit.parts) {
      if (isSourcePart(part)) continue;
      const nets = Object.values(part.pinNets).filter((n) => n && n !== GND);
      if (nets.some((n) => reached.has(n))) nets.forEach((n) => reached.add(n));
    }
    [...reached].flatMap(passOn).forEach((net) => reached.add(net));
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
  board: BoardProfile,
  prev: CircuitDocument | null,
  next: CircuitDocument | null,
  active: ReadonlyArray<ModuleInstance>,
  getDef: ModuleLookup
): SupplyNetMove[] {
  const live = next ? netsWithSource(board, next) : new Set<string>();
  const wasLive = prev ? netsWithSource(board, prev) : new Set<string>();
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
