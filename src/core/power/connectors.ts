// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Connectors on the Shield for the lead of a source (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance } from '../../types';
import { followWire } from './lead-wire';

/** Part, and its pins for plus and minus. */
export const SHIELD_CONNECTORS = [
  { partDefId: 'jst-xh', plus: '1', minus: '2' },
  { partDefId: 'terminal', plus: '1', minus: '2' },
  { partDefId: 'dc-jack', plus: '+', minus: '-' }
] as const;

export type ShieldConnector = (typeof SHIELD_CONNECTORS)[number]['partDefId'];

export function isShieldConnector(partDefId: string): partDefId is ShieldConnector {
  return SHIELD_CONNECTORS.some((c) => c.partDefId === partDefId);
}

/** True for a part of a lead that hangs in the cable of the source instead of lying on the Shield. */
export const isInCable = (params: CircuitPartInstance['params']): boolean => params.place === 'cable';

/** Any connector, also one the project brings along itself. */
const isConnector = ({ customParts }: Pick<CircuitDocument, 'customParts'>, { partDefId }: Pick<CircuitPartInstance, 'partDefId'>): boolean => {
  const own = customParts?.find(({ id }) => id === partDefId);
  return own ? own.modelKind === 'connector' : partDefId === 'pin-header' || isShieldConnector(partDefId);
};

/** The connector on the Shield both wires of a source end in, straight or behind what hangs in its cable. Any other connector is a load or an output. */
export function findSourceConnector(doc: CircuitDocument, source: CircuitPartInstance): CircuitPartInstance | undefined {
  const ends = (['+', '-'] as const).map((pole) =>
    followWire(doc, pole, source.pinNets[pole]).points.filter(({ way }) => way.every(({ part }) => part && isInCable(part.params))).map(({ net }) => net));
  return doc.parts.find((p) => isConnector(doc, p) && ends.every((nets) => Object.values(p.pinNets).some((net) => nets.includes(net))));
}
