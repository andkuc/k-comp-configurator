// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Connectors on the Shield for the lead of a source (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance } from '../../types';

/** The connectors a load can hang on. */
export const LOAD_CONNECTORS: ReadonlyArray<string> = ['terminal', 'jst-xh', 'pin-header'];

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

/** Any connector, also one the project brings along itself. */
export const isConnector = ({ customParts }: Pick<CircuitDocument, 'customParts'>, { partDefId }: Pick<CircuitPartInstance, 'partDefId'>): boolean => {
  const own = customParts?.find(({ id }) => id === partDefId);
  return own ? own.modelKind === 'connector' : LOAD_CONNECTORS.includes(partDefId) || isShieldConnector(partDefId);
};

/** The connector on the Shield both wires of a source end in. */
export function findSourceConnector(doc: CircuitDocument, source: CircuitPartInstance): CircuitPartInstance | undefined {
  const { '+': plus, '-': minus } = source.pinNets;
  if (!plus || !minus) return undefined;
  return doc.parts.find((p) => isShieldConnector(p.partDefId) && [plus, minus].every((net) => Object.values(p.pinNets).includes(net)));
}
