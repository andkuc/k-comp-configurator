// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Immutable Part & Net Operations for CircuitDocument (100% DOM-Free)
import {
  CIRCUIT_SCHEMA_ID,
  type BoardProfile,
  type CircuitDocument,
  type CircuitNetDef,
  type CircuitPartInstance
} from '../../types';
import { getDiscretePartDef, normalizePartParamsAndLabel, resolvePartPins } from './parts-registry';

export function createEmptyCircuit(boardId: string): CircuitDocument {
  return {
    schema: CIRCUIT_SCHEMA_ID,
    boardId,
    parts: [],
    patterns: [],
    nets: []
  };
}

export function resolveBoardPinNetDef(board: BoardProfile, bpId: string): CircuitNetDef {
  const meta = board.pins[bpId];
  const caps = meta?.caps || [];
  if (caps.includes('5V')) {
    return { id: 'NET_5V', label: '+5V', kind: 'power', scope: 'board', boardPinIds: [bpId], nominalVoltageV: 5 };
  }
  if (caps.includes('3V3')) {
    return { id: 'NET_3V3', label: '+3.3V', kind: 'power', scope: 'board', boardPinIds: [bpId], nominalVoltageV: 3.3 };
  }
  if (caps.includes('GND')) {
    return { id: 'NET_GND', label: 'GND', kind: 'gnd', scope: 'board', boardPinIds: [bpId], nominalVoltageV: 0 };
  }
  if (caps.includes('I2C_SDA')) {
    return { id: 'NET_I2C_SDA', label: 'I2C_SDA', kind: 'i2c', scope: 'board', boardPinIds: [bpId] };
  }
  if (caps.includes('I2C_SCL')) {
    return { id: 'NET_I2C_SCL', label: 'I2C_SCL', kind: 'i2c', scope: 'board', boardPinIds: [bpId] };
  }
  if (caps.includes('RESET')) {
    return { id: 'NET_RESET', label: 'RESET', kind: 'reset', scope: 'board', boardPinIds: [bpId] };
  }
  return {
    id: `NET_${bpId}`,
    label: meta?.label || bpId,
    kind: 'signal',
    scope: 'board',
    boardPinIds: [bpId]
  };
}

export function allocateNextCircuitRefDes(doc: CircuitDocument, prefix: string): string {
  const used = new Set(doc.parts.map((p) => p.refDes));
  let idx = 1;
  while (used.has(`${prefix}${idx}`)) idx++;
  return `${prefix}${idx}`;
}

function allocateNextInternalNodeNet(doc: CircuitDocument, customLabel?: string): CircuitNetDef {
  const usedIds = new Set(doc.nets.map((n) => n.id));
  let idx = 1;
  while (usedIds.has(`NET_K${idx}`)) idx++;
  return {
    id: `NET_K${idx}`,
    label: customLabel?.trim() || `K${idx}`,
    kind: 'signal',
    scope: 'circuit-internal',
    boardPinIds: []
  };
}

export function upsertNet(nets: ReadonlyArray<CircuitNetDef>, next: CircuitNetDef): CircuitNetDef[] {
  const idx = nets.findIndex((n) => n.id === next.id);
  if (idx === -1) return [...nets, next];
  const prev = nets[idx];
  const mergedPins = Array.from(new Set([...prev.boardPinIds, ...next.boardPinIds]));
  const updated: CircuitNetDef = { ...prev, ...next, boardPinIds: mergedPins };
  return nets.map((n, i) => (i === idx ? updated : n));
}

export function pruneUnusedNets(parts: ReadonlyArray<CircuitPartInstance>, nets: ReadonlyArray<CircuitNetDef>): CircuitNetDef[] {
  const used = new Set<string>();
  for (const p of parts) {
    for (const netId of Object.values(p.pinNets)) {
      if (netId) used.add(netId);
    }
  }
  return nets.filter((n) => used.has(n.id));
}

export interface AddDiscretePartOptions {
  readonly refDes?: string;
  readonly params?: Readonly<Record<string, number | string | boolean>>;
  readonly pinNets?: Readonly<Record<string, string>>;
  readonly preferredPackageId?: string;
  readonly workbenchPos?: { readonly x: number; readonly y: number } | null;
  /** Rotation in 90° steps (click-to-place `R`, #71); 0 is not stored. */
  readonly rotation?: number;
}

export function addDiscretePart(
  doc: CircuitDocument,
  partDefId: string,
  opts?: AddDiscretePartOptions
): { readonly doc: CircuitDocument; readonly part: CircuitPartInstance } {
  const def = getDiscretePartDef(partDefId, doc.customParts);
  const prefix = def?.refPrefix || 'X';
  const refDes = opts?.refDes?.trim() || allocateNextCircuitRefDes(doc, prefix);
  const { params, valueLabel } = normalizePartParamsAndLabel(def, opts?.params || {});
  const rotation = ((Math.round((opts?.rotation || 0) / 90) * 90) % 360 + 360) % 360;
  const part: CircuitPartInstance = {
    id: `cpart_${refDes.toLowerCase()}_${Date.now().toString(36)}_${doc.parts.length}`,
    refDes,
    partDefId,
    valueLabel,
    params,
    pinNets: opts?.pinNets ? { ...opts.pinNets } : {},
    ...(opts?.preferredPackageId ? { preferredPackageId: opts.preferredPackageId } : {}),
    ...(opts?.workbenchPos ? { workbenchPos: opts.workbenchPos } : {}),
    ...(rotation ? { rotation } : {})
  };
  return {
    doc: {
      ...doc,
      parts: [...doc.parts, part]
    },
    part
  };
}

export function updateDiscretePartParams(
  doc: CircuitDocument,
  partId: string,
  patch: Readonly<Record<string, number | string | boolean>>,
  explicitValueLabel?: string
): CircuitDocument {
  const parts = doc.parts.map((p) => {
    if (p.id !== partId) return p;
    const def = getDiscretePartDef(p.partDefId, doc.customParts);
    const { params, valueLabel } = normalizePartParamsAndLabel(def, { ...p.params, ...patch });
    // Prune wires attached to pins that no longer exist after pinCount / relay model changes
    const validPinIds = def ? new Set(resolvePartPins(def, params).map((pin) => pin.id)) : null;
    const nextPinNets: Record<string, string> = {};
    for (const [k, v] of Object.entries(p.pinNets)) {
      if (!validPinIds || validPinIds.has(k)) nextPinNets[k] = v;
    }
    const { preferredPackageId: _clearPkg, ...rest } = p;
    const clearPkg =
      'pinCount' in patch ||
      'gender' in patch ||
      'orientation' in patch ||
      'relayModel' in patch ||
      'switchType' in patch ||
      'model' in patch;
    return {
      ...(clearPkg ? rest : p),
      params,
      pinNets: nextPinNets,
      valueLabel: explicitValueLabel !== undefined ? explicitValueLabel : valueLabel
    };
  });
  return {
    ...doc,
    parts,
    nets: pruneUnusedNets(parts, doc.nets)
  };
}

export function updateDiscretePartMeta(
  doc: CircuitDocument,
  partId: string,
  patch: { readonly refDes?: string; readonly valueLabel?: string }
): CircuitDocument {
  const nextRef = patch.refDes?.trim();
  const hasVal = patch.valueLabel !== undefined;
  return {
    ...doc,
    parts: doc.parts.map((p) => {
      if (p.id !== partId) return p;
      return {
        ...p,
        ...(nextRef ? { refDes: nextRef } : {}),
        ...(hasVal ? { valueLabel: patch.valueLabel!.trim() } : {})
      };
    })
  };
}

export function setPartPreferredPackage(
  doc: CircuitDocument,
  partId: string,
  footprintId: string | undefined
): CircuitDocument {
  return {
    ...doc,
    parts: doc.parts.map((p) => {
      if (p.id !== partId) return p;
      const next: CircuitPartInstance = { ...p };
      if (footprintId) return { ...next, preferredPackageId: footprintId };
      const { preferredPackageId: _removed, ...rest } = next;
      return rest;
    })
  };
}

export function assignPartPinNet(
  doc: CircuitDocument,
  board: BoardProfile,
  partId: string,
  pinId: string,
  target:
    | { readonly kind: 'none' }
    | { readonly kind: 'board-pin'; readonly boardPinId: string }
    | { readonly kind: 'net'; readonly netId: string }
    | { readonly kind: 'new-node'; readonly label?: string }
): CircuitDocument {
  let nets = [...doc.nets];
  let resolvedNetId = '';

  if (target.kind === 'board-pin') {
    const netDef = resolveBoardPinNetDef(board, target.boardPinId);
    nets = upsertNet(nets, netDef);
    resolvedNetId = netDef.id;
  } else if (target.kind === 'net') {
    resolvedNetId = target.netId;
  } else if (target.kind === 'new-node') {
    const nodeNet = allocateNextInternalNodeNet(doc, target.label);
    nets = upsertNet(nets, nodeNet);
    resolvedNetId = nodeNet.id;
  }

  const parts = doc.parts.map((p) => {
    if (p.id !== partId) return p;
    const nextPinNets: Record<string, string> = { ...p.pinNets };
    if (!resolvedNetId) delete nextPinNets[pinId];
    else nextPinNets[pinId] = resolvedNetId;
    return { ...p, pinNets: nextPinNets };
  });

  return {
    ...doc,
    parts,
    nets: pruneUnusedNets(parts, nets)
  };
}

export function connectPartPins(
  doc: CircuitDocument,
  partAId: string,
  pinAId: string,
  partBId: string,
  pinBId: string
): { readonly doc: CircuitDocument; readonly netId: string } {
  if (partAId === partBId && pinAId === pinBId) {
    return { doc, netId: '' };
  }
  const partA = doc.parts.find((p) => p.id === partAId);
  const partB = doc.parts.find((p) => p.id === partBId);
  if (!partA || !partB) return { doc, netId: '' };

  const netA = partA.pinNets[pinAId] || '';
  const netB = partB.pinNets[pinBId] || '';
  if (netA && netA === netB) return { doc, netId: netA };

  const netDefA = doc.nets.find((n) => n.id === netA);
  const netDefB = doc.nets.find((n) => n.id === netB);

  let nets = [...doc.nets];
  let chosenNetId: string;
  let replaceNetId: string | null = null;

  if (netA && !netB) {
    chosenNetId = netA;
  } else if (!netA && netB) {
    chosenNetId = netB;
  } else if (netA && netB) {
    const preferA = netDefA?.scope === 'board' || netDefB?.scope !== 'board';
    chosenNetId = preferA ? netA : netB;
    replaceNetId = preferA ? netB : netA;
  } else {
    const created = allocateNextInternalNodeNet(doc);
    nets = upsertNet(nets, created);
    chosenNetId = created.id;
  }

  const parts = doc.parts.map((p) => {
    let changed = false;
    const nextPinNets: Record<string, string> = { ...p.pinNets };
    if (replaceNetId) {
      for (const [k, v] of Object.entries(nextPinNets)) {
        if (v === replaceNetId) {
          nextPinNets[k] = chosenNetId;
          changed = true;
        }
      }
    }
    if (p.id === partAId) {
      nextPinNets[pinAId] = chosenNetId;
      changed = true;
    }
    if (p.id === partBId) {
      nextPinNets[pinBId] = chosenNetId;
      changed = true;
    }
    return changed ? { ...p, pinNets: nextPinNets } : p;
  });

  return {
    doc: {
      ...doc,
      parts,
      nets: pruneUnusedNets(parts, nets)
    },
    netId: chosenNetId
  };
}

export function rotateCircuitPart(doc: CircuitDocument, partId: string, deltaDeg = 90): CircuitDocument {
  return {
    ...doc,
    parts: doc.parts.map((p) => {
      if (p.id !== partId) return p;
      const nextRot = ((((p.rotation || 0) + deltaDeg) % 360) + 360) % 360;
      const { wireWaypoints: _resetWires, ...rest } = p;
      return nextRot ? { ...rest, rotation: nextRot } : { ...rest, rotation: 0 };
    })
  };
}

export function setCircuitWireWaypoints(
  doc: CircuitDocument,
  partId: string,
  wireKey: string,
  waypoints: ReadonlyArray<{ readonly x: number; readonly y: number }> | null
): CircuitDocument {
  return {
    ...doc,
    parts: doc.parts.map((p) => {
      if (p.id !== partId) return p;
      const nextMap: Record<string, ReadonlyArray<{ readonly x: number; readonly y: number }>> = {
        ...(p.wireWaypoints || {})
      };
      if (!waypoints || waypoints.length === 0) {
        delete nextMap[wireKey];
      } else {
        nextMap[wireKey] = waypoints.map((pt) => ({ x: Math.round(pt.x * 10) / 10, y: Math.round(pt.y * 10) / 10 }));
      }
      if (Object.keys(nextMap).length === 0) {
        const { wireWaypoints: _empty, ...rest } = p;
        return rest;
      }
      return { ...p, wireWaypoints: nextMap };
    })
  };
}

export function disconnectCircuitPin(doc: CircuitDocument, partId: string, pinId: string): CircuitDocument {
  const parts = doc.parts.map((p) => {
    if (p.id !== partId) return p;
    const nextPinNets: Record<string, string> = { ...p.pinNets };
    delete nextPinNets[pinId];
    const nextWp = p.wireWaypoints ? { ...p.wireWaypoints } : undefined;
    if (nextWp) delete nextWp[pinId];
    return {
      ...p,
      pinNets: nextPinNets,
      ...(nextWp && Object.keys(nextWp).length > 0 ? { wireWaypoints: nextWp } : {})
    };
  });
  return {
    ...doc,
    parts,
    nets: pruneUnusedNets(parts, doc.nets)
  };
}

export function disconnectCircuitInternalEdge(
  doc: CircuitDocument,
  netId: string,
  partAId: string,
  pinAId: string,
  partBId: string,
  pinBId: string
): CircuitDocument {
  // Count how many endpoints remain on this internal net; if <= 2, disconnect both pins cleanly, else detach pinB
  const endpoints: Array<{ partId: string; pinId: string }> = [];
  for (const p of doc.parts) {
    for (const [pid, nid] of Object.entries(p.pinNets)) {
      if (nid === netId) endpoints.push({ partId: p.id, pinId: pid });
    }
  }
  let next = disconnectCircuitPin(doc, partBId, pinBId);
  if (endpoints.length <= 2) {
    next = disconnectCircuitPin(next, partAId, pinAId);
  }
  return next;
}

export function removeCircuitPart(
  doc: CircuitDocument,
  partId: string,
  removeWholePattern = false
): CircuitDocument {
  const target = doc.parts.find((p) => p.id === partId);
  if (!target) return doc;

  const patId = removeWholePattern ? target.patternInstanceId : undefined;
  const parts = patId
    ? doc.parts.filter((p) => p.patternInstanceId !== patId)
    : doc.parts.filter((p) => p.id !== partId);

  const patterns = doc.patterns
    .filter((pat) => (patId ? pat.id !== patId : true))
    .map((pat) => ({ ...pat, partIds: pat.partIds.filter((id) => parts.some((p) => p.id === id)) }))
    .filter((pat) => pat.partIds.length > 0);

  return {
    ...doc,
    parts,
    patterns,
    nets: pruneUnusedNets(parts, doc.nets)
  };
}
