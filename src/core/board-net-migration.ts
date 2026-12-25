// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Opens circuits and Shields saved before pins like PWR_VIN and EXT_VIN shared one net (NET_PWR_VIN → NET_VIN)
import { getBoardById } from '../boards';
import type { CircuitDocument, ShieldDocument } from '../types';
import { boardNetAliases, type BoardNet } from './board-nets';

type Aliases = ReadonlyMap<string, BoardNet>;
type NetDef = CircuitDocument['nets'][number] | ShieldDocument['nets'][number];

function aliasesInUse(boardId: string, nets: ReadonlyArray<NetDef>, used: Iterable<string | undefined>): Aliases | null {
  const board = getBoardById(boardId);
  if (!board) return null;
  const aliases = boardNetAliases(board);
  if (nets.some((n) => aliases.has(n?.id))) return aliases;
  for (const id of used) if (id && aliases.has(id)) return aliases;
  return null;
}

function renameValues(raw: Readonly<Record<string, string>> | undefined, aliases: Aliases): Record<string, string> {
  return Object.fromEntries(Object.entries(raw ?? {}).map(([k, id]) => [k, aliases.get(id)?.id ?? id]));
}

function renameNetId<T extends { readonly netId?: string }>(item: T, aliases: Aliases): T {
  const net = item.netId ? aliases.get(item.netId) : undefined;
  return net ? { ...item, netId: net.id } : item;
}

/** Renames the definitions and joins those that are one net now, with the board pins of both. */
function mergeNetDefs<T extends NetDef>(nets: ReadonlyArray<T>, aliases: Aliases): T[] {
  const out = new Map<string, T>();
  for (const def of nets) {
    const net = aliases.get(def.id);
    const { nominalVoltageV: _old, ...rest } = def;
    const next = (net ? { ...rest, ...net } : def) as T;
    const prev = out.get(next.id);
    out.set(next.id, prev ? { ...next, ...prev, boardPinIds: [...new Set([...prev.boardPinIds, ...next.boardPinIds])] } : next);
  }
  return [...out.values()];
}

export function migrateCircuitNets(doc: CircuitDocument): CircuitDocument {
  const aliases = aliasesInUse(doc.boardId, doc.nets, doc.parts.flatMap((p) => Object.values(p.pinNets)));
  if (!aliases) return doc;
  return {
    ...doc,
    nets: mergeNetDefs(doc.nets, aliases),
    parts: doc.parts.map((p) => ({ ...p, pinNets: renameValues(p.pinNets, aliases) }))
  };
}

export function migrateShieldNets(doc: ShieldDocument): ShieldDocument {
  const onCopper = [...doc.traces, ...doc.vias, ...doc.zones, ...doc.graphics];
  const used = [...doc.parts.flatMap((p) => Object.values(p?.padNets ?? {})), ...onCopper.map((c) => c?.netId)];
  const aliases = aliasesInUse(doc.boardId, doc.nets, used);
  if (!aliases) return doc;
  return {
    ...doc,
    nets: mergeNetDefs(doc.nets, aliases),
    parts: doc.parts.map((p) => ({ ...p, padNets: renameValues(p.padNets, aliases) })),
    traces: doc.traces.map((x) => renameNetId(x, aliases)),
    vias: doc.vias.map((x) => renameNetId(x, aliases)),
    zones: doc.zones.map((x) => renameNetId(x, aliases)),
    graphics: doc.graphics.map((x) => renameNetId(x, aliases))
  };
}
