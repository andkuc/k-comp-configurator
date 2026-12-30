// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The voltages of all nets, from the ways the current can take
import type { CurrentPath } from './part-models';

const LEAK_S = 1e-7;

/** Moves every net 60 times towards its neighbors. */
export function solveNetwork(paths: ReadonlyArray<CurrentPath>, fixed: ReadonlyMap<string, number>): Map<string, number> {
  const voltages = new Map(fixed);
  const at = (netId: string): number => voltages.get(netId) ?? 0;
  for (let i = 0; i < 60; i++) {
    const [num, den] = [new Map<string, number>(), new Map<string, number>()];
    const pull = (netId: string, volts: number, siemens: number): void => {
      num.set(netId, (num.get(netId) ?? 0) + siemens * volts);
      den.set(netId, (den.get(netId) ?? 0) + siemens);
    };
    for (const path of paths) {
      const isOn = conducts(path, at);
      const siemens = isOn ? 1 / path.ohm : LEAK_S;
      const dropV = isOn ? path.dropV : 0;
      pull(path.from, at(path.to) + dropV, siemens);
      pull(path.to, at(path.from) - dropV, siemens);
    }
    for (const [netId, sum] of den) if (!fixed.has(netId)) voltages.set(netId, (num.get(netId) ?? 0) / sum);
  }
  return voltages;
}

/** The current through a path, in either direction. */
export function currentMaOf(path: CurrentPath, voltageOf: (netId: string) => number): number {
  if (!conducts(path, voltageOf)) return 0;
  const ma = ((voltageOf(path.from) - voltageOf(path.to) - path.dropV) / path.ohm) * 1000;
  return path.dropV ? Math.max(0, ma) : Math.abs(ma);
}

function conducts({ from, opensAt }: CurrentPath, voltageOf: (netId: string) => number): boolean {
  return !opensAt || voltageOf(opensAt.plus) - voltageOf(opensAt.minus) >= opensAt.volts * (opensAt.plus === from ? 0.85 : 1);
}
