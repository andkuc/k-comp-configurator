// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The circuit of the project. How a circuit is put together is in core/circuit, which loads only with the circuit tools.
import { getDisplayLabel, syncModulesWithCircuit } from '../../core/hardware';
import { t } from '../../i18n/index';
import type { CircuitDocument, ProjectState } from '../../types';
import { appBus } from '../bus';
import { changeProject, type ChangeOptions } from './change';

/** Something else that belongs into the same undo step as a new circuit. */
export type AlsoInStep = (p: ProjectState) => void;

/** Stores the circuit as it is now. Modules on its nets follow, and one that lost its battery is back on the board and named. */
export function setCircuit(next: CircuitDocument, alsoInStep?: AlsoInStep, opts?: Pick<ChangeOptions<unknown>, 'redraw'>): void {
  const { result: lost } = changeProject((p) => {
    const prev = p.circuit;
    p.circuit = next;
    alsoInStep?.(p);
    return syncModulesWithCircuit(p, prev, next);
  }, opts);
  if (lost.length > 0) appBus.emit('ui:toast', { msg: t('supply.sourceGone', { name: lost.map((def) => getDisplayLabel(def)).join(', ') }) });
}
