// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The supply card and the warnings of a circuit whose first part is the source
import type { CircuitDocument, WarningItem } from '../../types';
import { renderCircuitInspectorHtml } from '../../ui/circuit/inspector-panel';
import { derive, state } from './project-state';

/** Puts the circuit into the project and shows the card of its first part. */
export function showSupplyCard(circuit: CircuitDocument): HTMLElement {
  state.circuit = circuit;
  const host = document.createElement('div');
  host.innerHTML = String(renderCircuitInspectorHtml(state, derive().supplies, circuit.parts[0].id, null));
  return host.querySelector<HTMLElement>('.supply-card')!;
}

/** The first module of the project hangs on these nets of the circuit, with the pins named here. */
export function wireFirstModule(supplyNets: Readonly<Record<string, string>>): void {
  const [inst] = state.active;
  const pinMap = Object.fromEntries(Object.entries(inst.pinMap).filter(([pin]) => !(pin in supplyNets)));
  state.active[0] = { ...inst, pinMap, supplyNets: Object.fromEntries(Object.entries(supplyNets).map(([pin, net]) => [pin, `NET_${net}`])) };
}

/** What the warnings of the project say about its first part. */
export const warningsOfSource = (): WarningItem[] => derive().warnings.filter((w) => w.target?.circuitPartId === state.circuit!.parts[0].id);

export const textOf = (at: Element | null): string => at?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

/** The one sentence of the card that is always there. */
export const summaryOf = (card: HTMLElement): string => textOf(card.querySelector('summary') ?? card.querySelector('div'));
