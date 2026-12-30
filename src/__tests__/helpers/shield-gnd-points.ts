// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pads of one net on the Shield, as the app has them: test points of the circuit on GND (#240)
import { CATALOG } from '../../catalog';
import { syncHardwareAndCircuitToShield } from '../../core/circuit';
import { state } from './project-state';
import { circuitOf, KCOMP, placedAt } from './section-scenes';

/** Puts a test point on GND into the circuit for every part of the Shield with this footprint, at the place that part had. */
export function swapForGndPoints(footprintId: string): void {
  const shield = state.shield!;
  const places = shield.parts.filter((p) => p.footprintId === footprintId).map(({ xUm, yUm }) => ({ xUm, yUm }));
  const ids = places.map((_, i) => `tp${i + 1}`);
  const circuit = circuitOf(KCOMP, Object.fromEntries(ids.map((id) => [id, ['testpoint', { pinNets: { '1': 'NET_GND' } }] as const])));
  const existingShield = { ...shield, parts: shield.parts.filter((p) => p.footprintId !== footprintId) };
  const { doc } = syncHardwareAndCircuitToShield({ board: KCOMP, catalog: CATALOG, activeModules: [], circuit, existingShield });
  state.circuit = circuit;
  state.shield = placedAt(doc, Object.fromEntries(ids.map((id, i) => [id, places[i]])));
}
